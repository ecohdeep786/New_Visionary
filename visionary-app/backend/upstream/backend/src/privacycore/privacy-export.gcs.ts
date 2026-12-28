import { createHash } from 'node:crypto';
import type { ExportArtifact } from './privacy-jobs.store';

export const maxPrivacyExportBytes = 8 * 1024 * 1024;
export const maxOrganizationExportBytes = 64 * 1024;
const contentType = 'application/json';
const exportId = /^[a-f0-9]{64}$/;
const generationId = /^[1-9][0-9]{0,18}$/;
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export interface PrivacyExportStorage {
  find(id: string): Promise<ExportArtifact | null>;
  put(id: string, bytes: Buffer): Promise<ExportArtifact>;
  read(id: string, artifact: ExportArtifact): Promise<Buffer>;
}

/** Only this service can resolve the object name. Downloads still require the
 * current product session and a matching ready job. No bucket URL is returned. */
export class GcsPrivateJsonExports implements PrivacyExportStorage {
  constructor(private readonly bucket: string, private readonly token: () => Promise<string | null>,
    private readonly request: typeof fetch, private readonly scope: 'account' | 'organization') {
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw Error('Invalid export bucket.');
  }

  private name(id: string) {
    if (!exportId.test(id)) throw Error('Invalid export ID.');
    return this.scope + '-exports/v1/' + id + '.json';
  }

  private get limit() { return this.scope === 'organization' ? maxOrganizationExportBytes : maxPrivacyExportBytes; }

  private url(id: string) {
    return new URL('https://storage.googleapis.com/storage/v1/b/' + this.bucket + '/o/' + encodeURIComponent(this.name(id)));
  }

  private async call(url: URL, init?: RequestInit) {
    const accessToken = await this.token();
    if (!accessToken) throw Error('Private export identity is unavailable.');
    return this.request(url, { ...init, headers: { ...init?.headers, Authorization: 'Bearer ' + accessToken },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12000) });
  }

  private async metadata(id: string, response: Response) {
    if (!response.ok) {
      await response.body?.cancel();
      throw Error('Private export metadata is unavailable.');
    }
    const info = await response.json();
    const size = Number(info.size), digest = info.metadata?.sha256;
    if (info.bucket !== this.bucket || info.name !== this.name(id) || info.contentType !== contentType ||
        typeof info.generation !== 'string' || !generationId.test(info.generation) ||
        !Number.isSafeInteger(size) || size < 1 || size > this.limit ||
        typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw Error('Invalid export metadata.');
    return { generation: info.generation as string, size, digest: digest as string };
  }

  async find(id: string) {
    const url = this.url(id);
    url.searchParams.set('fields', 'bucket,name,generation,size,contentType,metadata');
    const reply = await this.call(url);
    if (reply.status === 404) {
      await reply.body?.cancel();
      return null;
    }
    return this.metadata(id, reply);
  }

  async put(id: string, bytes: Buffer) {
    if (!bytes.length || bytes.length > this.limit) throw Error('Invalid export size.');
    const url = new URL('https://storage.googleapis.com/upload/storage/v1/b/' + this.bucket + '/o');
    url.search = new URLSearchParams({ uploadType: 'multipart', ifGenerationMatch: '0' }).toString();
    const boundary = 'visionary-privacy-' + hash(bytes);
    const metadata = JSON.stringify({ name: this.name(id), contentType, cacheControl: 'private, no-store',
      metadata: { sha256: hash(bytes) } });
    const body = Buffer.concat([
      Buffer.from('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + metadata +
        '\r\n--' + boundary + '\r\nContent-Type: application/json\r\n\r\n'),
      bytes, Buffer.from('\r\n--' + boundary + '--\r\n'),
    ]);
    const reply = await this.call(url, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body });
    if (reply.status !== 412) {
      const artifact = await this.metadata(id, reply);
      if (artifact.digest !== hash(bytes) || artifact.size !== bytes.length) throw Error('Private export write could not be confirmed.');
      return artifact;
    }
    await reply.body?.cancel();
    const prior = await this.find(id);
    if (!prior) throw Error('Private export write could not be confirmed.');
    return prior;
  }

  async read(id: string, artifact: ExportArtifact) {
    if (!generationId.test(artifact.generation) || !Number.isSafeInteger(artifact.size) ||
        artifact.size < 1 || artifact.size > this.limit) throw Error('Invalid export reference.');
    const url = this.url(id);
    url.search = new URLSearchParams({ alt: 'media', generation: artifact.generation, ifGenerationMatch: artifact.generation }).toString();
    const response = await this.call(url);
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw Error('The requested export cannot be read.');
    }
    const bytes = Buffer.alloc(artifact.size);
    let offset = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (offset + value.length > bytes.length) throw Error('Private export size changed.');
        bytes.set(value, offset);
        offset += value.length;
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    if (offset !== bytes.length || hash(bytes) !== artifact.digest) throw Error('Private export integrity could not be confirmed.');
    return bytes;
  }
}

export class GcsPrivacyExports extends GcsPrivateJsonExports {
  constructor(bucket: string, token: () => Promise<string | null>, request: typeof fetch = fetch) {
    super(bucket, token, request, 'account');
  }
}
