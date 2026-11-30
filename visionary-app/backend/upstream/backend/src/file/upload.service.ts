import type { InspectionReceipt } from './cloud-run-inspection';
import { randomUUID } from 'node:crypto';
import type { FilePatch, FileStore, QuarantineStorage } from './file-store';
import { uploadPartName } from './file-store';
import { DEFAULT_FILE_POLICY, sha256Hex } from './file-types';
import type { FilePolicy, FileRecord } from './file-types';

export class FilePolicyError extends Error {
  constructor(readonly code: 'not_found' | 'scope_denied' | 'invalid_intent' | 'state_conflict' |
    'part_mismatch' | 'size_mismatch' | 'bounds_exceeded' | 'not_ready' | 'inspection_unavailable') {
    super(code);
  }
}

interface UploadInspection {
  /** Configured scanner and definitions version used for a promotion attestation. */
  readonly identity?: string;
  scan(bytes: Uint8Array, type: string, signal: AbortSignal): Promise<'clean' | 'infected'>;
  expand?(bytes: Uint8Array, type: string, signal: AbortSignal): AsyncIterable<AsyncIterable<Uint8Array>>;
}

const pending = (record: FileRecord) => record.state === 'INTENT' || record.state === 'UPLOADING';
const digestPattern = /^[a-f0-9]{64}$/;

function sniff(bytes: Uint8Array): string | null {
  const header = Buffer.from(bytes.subarray(0, 8));
  if (header.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (header.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) ||
      header.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x05, 0x06]))) return 'application/zip';
  if (header.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (bytes.some(byte => (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) || byte === 127)) return null;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return 'text/plain';
  } catch {
    return null;
  }
}

export interface UploadIntentInput {
  uid: string;
  workspaceId?: string | null;
  name: string;
  declaredType: string;
  declaredSize: number;
  expectedDigest: string;
}

export async function prepareUploadIntent(
  input: UploadIntentInput,
  clock: () => Promise<Date>,
  policy: FilePolicy = DEFAULT_FILE_POLICY,
): Promise<FileRecord> {
  const { uid, name, declaredType, declaredSize, expectedDigest } = input;
  if (typeof name !== 'string' || name.length === 0 || name.length > 180 || /[\u0000-\u001f\u007f\\/]/.test(name) ||
      !policy.allowedTypes.includes(declaredType) || typeof expectedDigest !== 'string' || !digestPattern.test(expectedDigest) ||
      !Number.isSafeInteger(declaredSize) || declaredSize < 1) throw new FilePolicyError('invalid_intent');
  if (declaredSize > policy.maxFileBytes || Math.ceil(declaredSize / policy.chunkBytes) > 128) {
    throw new FilePolicyError('bounds_exceeded');
  }
  const now = await clock();
  return {
    id: 'file_' + randomUUID(), uid, workspaceId: input.workspaceId ?? null, name,
    declaredType, declaredSize, expectedDigest, state: 'INTENT', revision: 0,
    createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + policy.intentLifetimeMs).toISOString(),
    bytesReceived: 0, chunkBytes: policy.chunkBytes, digest: null, sniffedType: null,
    scanResult: null, rejectionReason: null, parserOutputBytes: 0, archiveEntries: 0,
    maxParserOutputBytes: policy.maxParserOutputBytes, maxArchiveEntries: policy.maxArchiveEntries,
  };
}

export class UploadService {
  constructor(
    private readonly store: FileStore,
    private readonly quarantine: QuarantineStorage,
    private readonly inspection?: UploadInspection | {acceptsPreviousScanner?(value: string | null): boolean; inspect(bytes: Uint8Array, type: string, signal: AbortSignal): Promise<InspectionReceipt>},
    private readonly policy: FilePolicy = DEFAULT_FILE_POLICY,
  ) {}

  /** The caller supplies the UID from a verified server session. */
  async createIntent(input: UploadIntentInput): Promise<FileRecord> {
    const record = await prepareUploadIntent(input, () => this.store.clock(), this.policy);
    if (!await this.store.create(record)) throw new FilePolicyError('scope_denied');
    return record;
  }

  async progress(id: string, uid: string): Promise<number> {
    return (await this.find(id, uid)).bytesReceived;
  }

  async appendChunk(id: string, uid: string, offset: number, content: Uint8Array): Promise<FileRecord> {
    const record = await this.find(id, uid);
    if (!pending(record) || !Number.isSafeInteger(offset) || offset < 0 || offset > record.bytesReceived) {
      throw new FilePolicyError('state_conflict');
    }
    const size = Math.min(record.chunkBytes, record.declaredSize - offset);
    if (size < 1 || !(content instanceof Uint8Array) || content.length !== size) throw new FilePolicyError('size_mismatch');
    const bytes = Uint8Array.from(content);
    const digest = sha256Hex(bytes);
    if (offset < record.bytesReceived) return this.replayPart(id, uid, offset, size, digest);
    if (Date.parse(record.expiresAt) <= (await this.store.clock()).getTime()) throw new FilePolicyError('state_conflict');
    const objectName = uploadPartName(id, offset, digest);
    if (!await this.store.reserve(uid, id, record.revision, { offset, size, digest, objectName })) {
      const latest = await this.find(id, uid);
      if (latest.bytesReceived > offset) return this.replayPart(id, uid, offset, size, digest);
      if (!pending(latest) || Date.parse(latest.expiresAt) <= (await this.store.clock()).getTime()) {
        throw new FilePolicyError('state_conflict');
      }
      throw new FilePolicyError('part_mismatch');
    }
    const chunk = await this.quarantine.put(id, offset, bytes, digest);
    if (chunk.offset !== offset || chunk.size !== size || chunk.digest !== digest || chunk.objectName !== objectName) {
      throw Error('Invalid quarantine receipt.');
    }
    const updated = await this.store.append(uid, id, record.revision, chunk);
    return updated ?? this.replayPart(id, uid, offset, size, digest);
  }

  private async replayPart(id: string, uid: string, offset: number, size: number, digest: string): Promise<FileRecord> {
    const committed = await this.store.chunk(uid, id, offset);
    if (!committed) throw new FilePolicyError('state_conflict');
    if (committed.size !== size || committed.digest !== digest) throw new FilePolicyError('part_mismatch');
    return this.find(id, uid);
  }

  async verify(id: string, uid: string): Promise<FileRecord> {
    return (await this.verifyForInspection(id, uid)).record;
  }

  async verifyForInspection(id: string, uid: string): Promise<{record: FileRecord; queued: boolean}> {
    const record = await this.find(id, uid);
    if (!pending(record)) {
      if (record.state === 'SCANNING' || record.state === 'READY' || record.state === 'REJECTED') return {record, queued:false};
      throw new FilePolicyError('state_conflict');
    }
    if (record.bytesReceived !== record.declaredSize) throw new FilePolicyError('size_mismatch');
    if (Date.parse(record.expiresAt) <= (await this.store.clock()).getTime()) throw new FilePolicyError('state_conflict');
    const bytes = await this.assemble(record, AbortSignal.timeout(this.policy.inspectionTimeoutMs));
    const digest = sha256Hex(bytes);
    if (digest !== record.expectedDigest) return {record:await this.change(record, { state: 'REJECTED', rejectionReason: 'digest_mismatch' }), queued:false};
    const sniffedType = sniff(bytes);
    if (sniffedType !== record.declaredType) return {record:await this.change(record, { state: 'REJECTED', rejectionReason: 'type_mismatch' }), queued:false};
    return {record:await this.change(record, { state: 'SCANNING', digest, sniffedType }), queued:true};
  }

  /** A trusted worker calls this entry point. Scanner verdicts never come from the client. */
  async scan(id: string, uid: string): Promise<FileRecord> {
    const record = await this.find(id, uid);
    if (record.state === 'READY' || record.state === 'REJECTED') return record;
    if (record.state !== 'SCANNING' || !record.sniffedType || !record.digest) throw new FilePolicyError('state_conflict');
    if (Date.parse(record.expiresAt) <= (await this.store.clock()).getTime()) throw new FilePolicyError('state_conflict');
    const bytes = await this.assemble(record, AbortSignal.timeout(this.policy.inspectionTimeoutMs));
    const signal = AbortSignal.timeout(this.policy.inspectionTimeoutMs);
    if (sha256Hex(bytes) !== record.digest) throw Error('Verified upload integrity check failed.');
    return this.change(record, (await this.inspect(bytes, record, signal)).patch);
  }

  get verifiesPromotionReplay(): boolean {
    return !!this.inspection && 'inspect' in this.inspection && !!this.inspection.acceptsPreviousScanner;
  }

  acceptsPromotionScanner(scanner: string | null): boolean {
    return !!this.inspection && 'inspect' in this.inspection && this.inspection.acceptsPreviousScanner?.(scanner) === true;
  }

  /** Reinspect the complete READY bytes. This also supports older uploads without a scan timestamp. */
  async inspectReadyOriginal(id: string, uid: string, original?: Uint8Array) {
    const record = await this.requireReady(id, uid);
    if (!this.inspection || (!('inspect' in this.inspection) && !this.inspection.identity?.trim())) throw new FilePolicyError('inspection_unavailable');
    const bytes = original ?? await this.assemble(record, AbortSignal.timeout(this.policy.inspectionTimeoutMs));
    const signal = AbortSignal.timeout(this.policy.inspectionTimeoutMs);
    if (!record.digest || sha256Hex(bytes) !== record.digest || sniff(bytes) !== record.sniffedType) {
      throw new FilePolicyError('state_conflict');
    }
    const {patch, scanner} = await this.inspect(bytes, record, signal);
    if (patch.state !== 'READY') {
      await this.change(record, patch);
      throw new FilePolicyError('not_ready');
    }
    if (typeof scanner !== 'string' || !scanner.trim() || scanner.length > 256) throw new FilePolicyError('inspection_unavailable');
    const scannedAt = (await this.store.clock()).toISOString();
    const current = await this.requireReady(id, uid);
    if (current.revision !== record.revision) throw new FilePolicyError('state_conflict');
    if (patch.archiveEntries === undefined || patch.parserOutputBytes === undefined) throw new FilePolicyError('inspection_unavailable');
    return {bytes, record, scannedAt, scanner, archiveEntries: patch.archiveEntries, parserOutputBytes: patch.parserOutputBytes};
  }

  private async inspect(bytes: Uint8Array, record: FileRecord, signal: AbortSignal): Promise<{patch: FilePatch; scanner?: string}> {
    const type = record.sniffedType;
    if (!type) throw new FilePolicyError('state_conflict');
    const inspection = this.inspection;
    if (!inspection) throw new FilePolicyError('inspection_unavailable');
    if ('inspect' in inspection) {
      let result: InspectionReceipt;
      try { result = await inspection.inspect(bytes.slice(), type, signal); }
      catch { throw new FilePolicyError('inspection_unavailable'); }
      signal.throwIfAborted();
      const {scanner, verdict, parserOutputBytes, archiveEntries} = result;
      if (!scanner?.trim() || scanner.length > 256) throw new FilePolicyError('inspection_unavailable');
      if (verdict === 'infected') return {scanner, patch: {state: 'REJECTED', scanResult: 'infected', rejectionReason: 'scan_infected'}};
      if (verdict === 'uninspectable' || verdict === 'archive_entry_bound' || verdict === 'parser_output_bound')
        return {scanner, patch: {state: 'REJECTED', rejectionReason: verdict}};
      if (verdict !== 'clean' || !Number.isSafeInteger(archiveEntries) || archiveEntries < 0 ||
          !Number.isSafeInteger(parserOutputBytes) || parserOutputBytes < 0) throw new FilePolicyError('inspection_unavailable');
      if (archiveEntries > record.maxArchiveEntries) return {scanner, patch: {state:'REJECTED', rejectionReason:'archive_entry_bound'}};
      if (parserOutputBytes > record.maxParserOutputBytes) return {scanner, patch: {state:'REJECTED', rejectionReason:'parser_output_bound'}};
      return {scanner, patch: {state: 'READY', scanResult: 'clean', parserOutputBytes, archiveEntries}};
    }
    return {scanner: inspection.identity, patch: await this.inspectStream(inspection, bytes, type, record, signal)};
  }

  private async inspectStream(inspection: UploadInspection, bytes: Uint8Array, type: string, record: FileRecord, signal: AbortSignal): Promise<FilePatch> {
    const verdict = await inspection.scan(bytes.slice(), type, signal);
    signal.throwIfAborted();
    if (verdict === 'infected') return {
      state: 'REJECTED', scanResult: 'infected', rejectionReason: 'scan_infected',
    };
    if (verdict !== 'clean') throw new FilePolicyError('inspection_unavailable');
    let parserOutputBytes = 0, archiveEntries = 0;
    if (this.policy.expandableTypes.includes(type)) {
      if (!inspection.expand) throw new FilePolicyError('inspection_unavailable');
      for await (const entry of inspection.expand(bytes.slice(), type, signal)) {
        signal.throwIfAborted();
        if (++archiveEntries > record.maxArchiveEntries) {
          return { state: 'REJECTED', rejectionReason: 'archive_entry_bound' };
        }
        for await (const part of entry) {
          signal.throwIfAborted();
          if (part.length > record.maxParserOutputBytes - parserOutputBytes) {
            return { state: 'REJECTED', rejectionReason: 'parser_output_bound' };
          }
          parserOutputBytes += part.length;
        }
      }
    }
    signal.throwIfAborted();
    return { state: 'READY', scanResult: 'clean', parserOutputBytes, archiveEntries };
  }

  async requireReady(id: string, uid: string): Promise<FileRecord> {
    const record = await this.find(id, uid);
    if (record.state !== 'READY') throw new FilePolicyError('not_ready');
    return record;
  }

  async cancel(id: string, uid: string): Promise<FileRecord> {
    // A part already sent by the browser may commit just before the cancellation.
    for (let attempt = 0; ; attempt++) {
      const record = await this.find(id, uid);
      if (record.state === 'CANCELLED') return record;
      if (!pending(record) && record.state !== 'SCANNING') throw new FilePolicyError('state_conflict');
      try {
        return await this.change(record, { state: 'CANCELLED' });
      } catch (error) {
        if (attempt || !(error instanceof FilePolicyError) || error.code !== 'state_conflict') throw error;
      }
    }
  }

  private async find(id: string, uid: string): Promise<FileRecord> {
    const record = await this.store.get(uid, id);
    if (!record) throw new FilePolicyError('not_found');
    return record;
  }

  private async change(record: FileRecord, patch: FilePatch): Promise<FileRecord> {
    // A new rejection supersedes any clean verdict and parser counts on an older READY upload.
    const decision = patch.state === 'REJECTED' && (record.scanResult !== null || record.archiveEntries !== 0 || record.parserOutputBytes !== 0)
      ? {scanResult: null, archiveEntries: 0, parserOutputBytes: 0, ...patch} : patch;
    const result = await this.store.transition(record.uid, record.id, record.revision, decision);
    if (!result) throw new FilePolicyError('state_conflict');
    return result;
  }

  private async assemble(record: FileRecord, signal: AbortSignal): Promise<Uint8Array> {
    const chunks = await this.store.chunks(record.uid, record.id);
    if (!chunks || chunks.length !== Math.ceil(record.declaredSize / record.chunkBytes)) {
      throw new FilePolicyError('state_conflict');
    }
    const bytes = new Uint8Array(record.declaredSize);
    let offset = 0;
    for (const chunk of chunks) {
      signal.throwIfAborted();
      if (chunk.offset !== offset || chunk.size !== Math.min(record.chunkBytes, record.declaredSize - offset)) {
        throw Error('Upload chunk manifest is incomplete.');
      }
      const part = await this.quarantine.read(chunk, signal);
      if (part.length !== chunk.size || sha256Hex(part) !== chunk.digest) throw Error('Upload chunk integrity check failed.');
      bytes.set(part, offset);
      offset += part.length;
    }
    signal.throwIfAborted();
    return bytes;
  }
}
