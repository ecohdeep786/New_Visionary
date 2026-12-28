import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { GoogleAuth } from 'google-auth-library';
import { isolatedWorkspaceSql } from '../data/migration-identities';
import { workspaceCloudSqlTarget } from '../workspaces/workspace-sql-target';
import { CloudRunUploadInspection, recognizedUploadScanner } from '../file/cloud-run-inspection';
import { DEFAULT_FILE_POLICY, sha256Hex } from '../file/file-types';
import { OriginalStorage } from '../file/original-storage.gcs';
import { originalObjectName } from '../file/manifest-types';
import { declaredSize, digest, fileId, mimeDetails, verifyFileBytes, WORKSPACE_FILE_CHUNK_BYTES as chunkSize,
  MAX_WORKSPACE_FILE_BYTES, workspaceFileConflict } from './workspace-files.contract';

const origin = 'https://storage.googleapis.com';
const generationId = /^[1-9][0-9]{0,18}$/;
const inspectorOrigins = new Set([
  'https://visionary-dev-inspection-911732943361.asia-south1.run.app',
  'https://visionary-dev-inspection-x37rmldtdq-el.a.run.app',
]);

// The development service is the only reviewed scanner target in this repository.
// Never infer storage credentials or a bucket from a browser or Firebase web config.
export function workspaceObjectBinding(config: ConfigService) {
  if (config.get('DATA_WORKSPACE_FILES_STORAGE_MODE') !== 'gcs' ||
      config.get('DATA_WORKSPACE_DATABASE_MODE') !== 'cloud-sql' ||
      config.get('NODE_ENV') !== 'production') return null;
  const { project, environment } = workspaceCloudSqlTarget(config);
  const quarantine = config.get<string>('DATA_WORKSPACE_FILES_QUARANTINE_BUCKET');
  const originals = config.get<string>('DATA_WORKSPACE_FILES_ORIGINALS_BUCKET');
  const scanner = config.get<string>('DATA_WORKSPACE_FILES_SCANNER_ORIGIN');
  if (environment !== 'staging' || project !== isolatedWorkspaceSql.project ||
      quarantine !== project + '-workspace-quarantine' || originals !== project + '-workspace-originals' ||
      !scanner || !inspectorOrigins.has(scanner)) return null;
  return { quarantine, originals, scanner };
}

export function connectWorkspaceObjects(config: ConfigService) {
  const binding = workspaceObjectBinding(config);
  if (!binding) return null;
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_write'] });
  const token = () => auth.getAccessToken();
  return new WorkspaceCloudObjects(binding.quarantine, token, new OriginalStorage(binding.originals, token),
    new CloudRunUploadInspection(binding.scanner));
}

function inspectionType(type: string) {
  const info = mimeDetails(type);
  if (!info) return null;
  if (!info.binary) return 'text/plain';
  if (type.startsWith('application/vnd.openxmlformats-officedocument.')) return 'application/zip';
  return DEFAULT_FILE_POLICY.allowedTypes.includes(type) ? type : null;
}

export type StoredFile = { digest: string | null; mime_type: string | null; size_bytes: number };

// Each quarantine part is immutable and scoped to a server-created upload ID.
// A retry may reuse identical bytes, never overwrite an acknowledged part.
// No bucket listing, public URLs, client credentials or local filesystem fallback.
export class WorkspaceCloudObjects {
  constructor(
    private readonly quarantine: string,
    private readonly token: () => Promise<string | null>,
    private readonly originals: Pick<OriginalStorage, 'bucket' | 'put' | 'read'>,
    private readonly inspector: Pick<CloudRunUploadInspection, 'inspect'>,
    private readonly request: typeof fetch = fetch,
  ) {
    if (!/^[a-z0-9-]{3,63}$/.test(quarantine) || quarantine === originals.bucket) throw Error('Invalid workspace bucket.');
  }

  supports(type: string) { return Boolean(inspectionType(type)); }

  private async call(url: URL, options: RequestInit = {}) {
    const signal = options.signal ?? AbortSignal.timeout(8000);
    signal.throwIfAborted();
    let expired!: () => void;
    const deadline = new Promise<never>((_, reject) => {
      expired = () => reject(signal.reason);
      signal.addEventListener('abort', expired, { once: true });
    });
    let token: string | null;
    try {
      token = await Promise.race([this.token(), deadline]);
    } finally {
      signal.removeEventListener('abort', expired);
    }
    signal.throwIfAborted();
    if (!token?.trim()) throw Error('Workspace storage credentials unavailable.');
    return this.request(url, {
      ...options, headers: { ...options.headers, Authorization: 'Bearer ' + token },
      redirect: 'error', signal, cache: 'no-store',
    });
  }
  private part(id: string, offset: number) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= MAX_WORKSPACE_FILE_BYTES || offset % chunkSize)
      throw Error('Invalid part offset.');
    return 'workspace-v1/' + fileId(id) + '/' + offset;
  }
  private partUrl(name: string) {
    return new URL('/storage/v1/b/' + this.quarantine + '/o/' + encodeURIComponent(name), origin);
  }
  private async receipt(res: Response, name: string, size: number) {
    if (!res.ok) {
      await res.body?.cancel();
      throw Error('Workspace quarantine unavailable.');
    }
    const meta = await res.json();
    if (meta.bucket !== this.quarantine || meta.name !== name || meta.size !== String(size) ||
        typeof meta.generation !== 'string' || !generationId.test(meta.generation)) throw Error('Invalid part receipt.');
    return meta.generation as string;
  }
  private async readPart(name: string, size: number, signal: AbortSignal) {
    const url = this.partUrl(name);
    const generation = await this.receipt(await this.call(url, { signal }), name, size);
    url.search = new URLSearchParams({ generation, ifGenerationMatch: generation, alt: 'media' }).toString();
    const res = await this.call(url, { signal });
    if (res.status !== 200 || !res.body) {
      await res.body?.cancel();
      throw Error('Quarantined part unavailable.');
    }
    const reader = res.body.getReader();
    const bytes = Buffer.alloc(size);
    let written = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (written + value.length > size) throw Error('Oversized quarantine part.');
        bytes.set(value, written);
        written += value.length;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    if (written !== size) throw Error('Incomplete quarantine part.');
    return bytes;
  }
  async appendChunk(id: string, offset: number, bytes: Buffer) {
    if (!bytes.length || bytes.length > chunkSize) throw Error('Invalid part length.');
    const name = this.part(id, offset);
    const url = new URL('/upload/storage/v1/b/' + this.quarantine + '/o', origin);
    url.search = new URLSearchParams({ name, ifGenerationMatch: '0', uploadType: 'media' }).toString();
    // One deadline for credentials, write and any replay check while the SQL row is locked.
    const signal = AbortSignal.timeout(6500);
    const res = await this.call(url, { signal, method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.from(bytes) });
    if (res.status === 412) {
      await res.body?.cancel();
      if (!(await this.readPart(name, bytes.length, signal)).equals(bytes))
        throw workspaceFileConflict('upload_changed', 'Start the upload again.');
      return;
    }
    await this.receipt(res, name, bytes.length);
  }
  async discardUpload(id: string, size: number) {
    if (!size) return;
    declaredSize(size);
    // Delete only the pinned generation of this upload's private parts. The
    // quarantine bucket also needs a lifecycle rule for abandoned uploads.
    const signal = AbortSignal.timeout(3000);
    let cursor = 0;
    const worker = async () => {
      while (cursor < size) {
        signal.throwIfAborted();
        const offset = cursor;
        cursor += chunkSize;
        const name = this.part(id, offset);
        const url = this.partUrl(name);
        const meta = await this.call(url, { signal });
        if (meta.status === 404) { await meta.body?.cancel(); continue; }
        const generation = await this.receipt(meta, name, Math.min(size - offset, chunkSize));
        url.search = new URLSearchParams({ generation, ifGenerationMatch: generation }).toString();
        const response = await this.call(url, { method: 'DELETE', signal });
        await response.body?.cancel();
        if (!response.ok && response.status !== 404) throw Error('Quarantine cleanup unavailable.');
      }
    };
    await Promise.all(Array.from({ length: Math.min(5, Math.ceil(size / chunkSize)) }, worker));
  }
  async readUpload(id: string, size: number) {
    const data = Buffer.alloc(declaredSize(size));
    const signal = AbortSignal.timeout(18000);
    let cursor = 0;
    const worker = async () => {
      while (cursor < size) {
        const offset = cursor;
        cursor += chunkSize;
        data.set(await this.readPart(this.part(id, offset), Math.min(size - offset, chunkSize), signal), offset);
      }
    };
    await Promise.all(Array.from({ length: Math.min(5, Math.ceil(size / chunkSize)) }, worker));
    return data;
  }
  private original(id: string, hash: string, type: string, size: number) {
    const uploadId = 'file_' + fileId(id);
    return { uploadId, bucket: this.originals.bucket, digest: digest(hash), type, size: declaredSize(size),
      objectName: originalObjectName(uploadId, hash) };
  }
  async promote(id: string, hash: string, type: string, bytes: Buffer) {
    const target = this.original(id, hash, type, bytes.length);
    if (sha256Hex(bytes) !== hash) throw workspaceFileConflict('upload_changed', 'Start the upload again.');
    const scanType = inspectionType(type);
    if (!scanType) throw new BadRequestException({ code: 'unsupported_type', message: 'Unsupported file type.' });
    verifyFileBytes(type, bytes);
    const scan = await this.inspector.inspect(bytes, scanType, AbortSignal.timeout(12000));
    if (scan.verdict !== 'clean' || !recognizedUploadScanner(scan.scanner) ||
        scan.archiveEntries > DEFAULT_FILE_POLICY.maxArchiveEntries ||
        scan.parserOutputBytes > DEFAULT_FILE_POLICY.maxParserOutputBytes) {
      throw new BadRequestException({ code: 'file_not_cleared', message: 'The file did not pass inspection.' });
    }
    // OriginalStorage verifies immutable generation, type, length and digest
    // on both the first write and a replay after a lost acknowledgement.
    const generation = await this.originals.put(target, bytes);
    if (!generationId.test(generation)) throw Error('Invalid original generation.');
    return ['gcs-v1', id, generation, scan.scanner].join(':');
  }
  async read(key: string, file: StoredFile) {
    const [version, id, generation, scanner, ...extra] = key.split(':');
    if (version !== 'gcs-v1' || !generationId.test(generation) || extra.length ||
        !recognizedUploadScanner(scanner) || !file.digest || !file.mime_type || !this.supports(file.mime_type))
      throw Error('Invalid workspace original.');
    const target = this.original(id, file.digest, file.mime_type, file.size_bytes);
    return Buffer.from(await this.originals.read(target, generation, AbortSignal.timeout(10000)));
  }
}
