import { createHash } from 'node:crypto';
import { maxArtifactBytes, type IngestionArtifactStorage } from './ingestion-artifacts';

const origin = 'https://storage.googleapis.com';
const namespace = /^curriculum\/ingestion-output\/ing_[a-f0-9-]{36}\/(parsed|plan|vectors|result)\/([a-f0-9]{64})\.json$/;
const generationPattern = /^[1-9][0-9]{0,18}$/;

export class GcsIngestionArtifactStorage implements IngestionArtifactStorage {
  constructor(private readonly bucket: string, private readonly accessToken: () => Promise<string | null>,
    private readonly request: typeof fetch = fetch) {
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('A private ingestion output bucket is required.');
  }

  private async call(url: URL, init: RequestInit = {}) {
    const signal = AbortSignal.timeout(30_000);
    let abort!: () => void;
    const timeout = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once:true });
    });
    let token: string | null;
    try {
      token = await Promise.race([this.accessToken(), timeout]);
    } finally {
      signal.removeEventListener('abort', abort);
    }
    signal.throwIfAborted();
    if (!token?.trim()) throw new Error('Private ingestion identity is unavailable.');
    return this.request(url, {
      ...init, headers: { ...init.headers, Authorization: 'Bearer ' + token },
      cache: 'no-store', redirect: 'error', signal,
    });
  }

  private objectUrl(name: string) {
    return new URL(`/storage/v1/b/${this.bucket}/o/${encodeURIComponent(name)}`, origin);
  }

  private target(name: string, byteSize: number) {
    const digest = namespace.exec(name)?.[2];
    if (!digest || !Number.isSafeInteger(byteSize) || byteSize < 1 || byteSize > maxArtifactBytes) {
      throw new Error('Invalid ingestion output reference.');
    }
    return digest;
  }

  async put(name: string, bytes: Buffer) {
    const digest = this.target(name, bytes.byteLength);
    if (createHash('sha256').update(bytes).digest('hex') !== digest) throw new Error('Invalid ingestion output digest.');
    const url = new URL(`/upload/storage/v1/b/${this.bucket}/o`, origin);
    url.search = new URLSearchParams({ uploadType: 'media', name, ifGenerationMatch: '0' }).toString();
    let response = await this.call(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: bytes as unknown as BodyInit,
    });
    const exists = response.status === 412;
    if (exists) {
      await response.body?.cancel();
      response = await this.call(this.objectUrl(name));
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Ingestion output storage is unavailable.');
    }
    const receipt = await response.json();
    if (receipt.bucket !== this.bucket || receipt.name !== name || receipt.size !== String(bytes.byteLength) ||
        typeof receipt.generation !== 'string' || !generationPattern.test(receipt.generation)) throw new Error('Invalid ingestion output receipt.');
    if (exists) {
      const saved = await this.read(name, receipt.generation, bytes.byteLength);
      if (createHash('sha256').update(saved).digest('hex') !== digest) throw new Error('Existing ingestion output changed.');
    }
    return receipt.generation as string;
  }

  async read(name: string, generation: string, byteSize: number) {
    this.target(name, byteSize);
    if (!generationPattern.test(generation)) throw new Error('Invalid ingestion output generation.');
    const url = this.objectUrl(name);
    url.search = new URLSearchParams({ alt: 'media', generation, ifGenerationMatch: generation }).toString();
    const response = await this.call(url, { headers: { 'Accept-Encoding': 'identity' } });
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw new Error('Ingestion output is unavailable.');
    }
    const reader = response.body.getReader();
    const bytes = new Uint8Array(byteSize);
    let offset = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.byteLength > byteSize) throw new Error('Ingestion output exceeds its verified size.');
        bytes.set(value, offset);
        offset += value.byteLength;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    if (offset !== byteSize) throw new Error('Incomplete ingestion output.');
    return bytes;
  }
}
