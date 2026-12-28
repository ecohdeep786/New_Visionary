import { sha256Hex } from './file-types';
import { ManifestError, originalObjectName, type ObjectManifest } from './manifest-types';

const validGeneration = (value: unknown): value is string =>
  typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
const retiredType = 'application/vnd.visionary.retired';
type Target = Pick<ObjectManifest, 'bucket' | 'objectName' | 'uploadId' | 'digest' | 'size' | 'type'>;

/** A dedicated private original namespace. Curriculum rights and inbox ownership are separate. */
export class OriginalStorage {
  constructor(
    readonly bucket: string,
    private readonly accessToken: () => Promise<string | null>,
    private readonly request: typeof fetch = fetch,
  ) {
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw Error('Invalid private original bucket.');
  }

  private url(target: Target, generation?: string): URL {
    if (
      target.bucket !== this.bucket ||
      !/^file_[a-f0-9-]{36}$/.test(target.uploadId) ||
      !/^[a-f0-9]{64}$/.test(target.digest) ||
      target.objectName !== originalObjectName(target.uploadId, target.digest) ||
      !Number.isSafeInteger(target.size) ||
      target.size < 1 ||
      target.size > 26214400
    )
      throw new ManifestError('invalid_reference');
    const url = new URL(
      'https://storage.googleapis.com/storage/v1/b/' +
        this.bucket +
        '/o/' +
        encodeURIComponent(target.objectName),
    );
    if (generation !== undefined) {
      if (!validGeneration(generation)) throw new ManifestError('invalid_reference');
      url.searchParams.set('generation', generation);
      url.searchParams.set('ifGenerationMatch', generation);
    }
    return url;
  }

  private async call(url: URL, init: RequestInit = {}) {
    const timeout = AbortSignal.timeout(30000);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    signal.throwIfAborted();
    let expired!: () => void;
    const deadline = new Promise<never>((_, reject) => {
      expired = () => reject(signal.reason);
      signal.addEventListener('abort', expired, { once: true });
    });
    let token: string | null;
    try {
      token = await Promise.race([this.accessToken(), deadline]);
    } finally {
      signal.removeEventListener('abort', expired);
    }
    signal.throwIfAborted();
    if (!token?.trim()) throw Error('Private storage identity unavailable.');
    return this.request(url, {
      ...init,
      headers: { ...init.headers, Authorization: 'Bearer ' + token },
      cache: 'no-store',
      redirect: 'error',
      signal,
    });
  }

  private async metadata(response: Response, t: Target, expected?: string): Promise<string> {
    if (!response.ok) {
      await response.body?.cancel();
      throw Error('Private original metadata unavailable.');
    }
    const row = await response.json();
    if (
      row.bucket !== t.bucket ||
      row.name !== t.objectName ||
      row.size !== String(t.size) ||
      row.contentType !== t.type ||
      !validGeneration(row.generation) ||
      (expected !== undefined && row.generation !== expected)
    ) {
      throw new ManifestError('conflict');
    }
    return row.generation;
  }

  async generation(t: Target, expected?: string, signal?: AbortSignal): Promise<string | null> {
    const reply = await this.call(this.url(t, expected), { signal });
    if (reply.status === 404) {
      await reply.body?.cancel();
      return null;
    }
    return this.metadata(reply, t, expected);
  }

  async put(t: Target, bytes: Uint8Array): Promise<string> {
    this.url(t);
    if (bytes.byteLength !== t.size || sha256Hex(bytes) !== t.digest) throw new ManifestError('conflict');
    const url = new URL('https://storage.googleapis.com/upload/storage/v1/b/' + this.bucket + '/o');
    url.search = new URLSearchParams({
      uploadType: 'media',
      ifGenerationMatch: '0',
      name: t.objectName,
    }).toString();
    const reply = await this.call(url, {
      method: 'POST',
      headers: { 'Content-Type': t.type },
      body: Buffer.from(bytes),
    });
    let generation: string | null;
    if (reply.status === 412) {
      await reply.body?.cancel();
      generation = await this.generation(t);
    } else generation = await this.metadata(reply, t);
    if (!generation) throw new ManifestError('missing_original');
    // Replaying after a lost upload response verifies the actual, immutable bytes as well.
    await this.read(t, generation);
    return generation;
  }

  async read(t: Target, generation: string, signal?: AbortSignal): Promise<Uint8Array> {
    const url = this.url(t, generation);
    url.searchParams.set('alt', 'media');
    const reply = await this.call(url, { signal });
    if (reply.status !== 200 || !reply.body) {
      await reply.body?.cancel();
      if (reply.status === 404) throw new ManifestError('missing_original');
      throw Error('Private original read unavailable.');
    }
    const reader = reply.body.getReader(),
      bytes = new Uint8Array(t.size);
    let offset = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.length > bytes.length) throw new ManifestError('conflict');
        bytes.set(value, offset);
        offset += value.length;
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    if (offset !== t.size || sha256Hex(bytes) !== t.digest) throw new ManifestError('conflict');
    return bytes;
  }

  /** A zero-byte live marker permanently closes the create-only name to delayed writes.
   * The original generation is also removed explicitly for versioned buckets.
   * Keep this private prefix outside lifecycle rules that delete live markers.
   */
  async retire(t: Target, generation: string): Promise<boolean> {
    this.url(t, generation);
    const url = new URL('https://storage.googleapis.com/upload/storage/v1/b/' + this.bucket + '/o');
    url.search = new URLSearchParams({
      uploadType: 'media',
      name: t.objectName,
      ifGenerationMatch: generation,
    }).toString();
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await this.call(url, {
        method: 'POST',
        headers: { 'Content-Type': retiredType },
        body: Buffer.alloc(0),
      });
      if (response.ok) {
        await this.metadata(response, { ...t, type: retiredType, size: 0 });
        await this.remove(t, generation);
        return true;
      }
      await response.body?.cancel();
      if (response.status !== 412) throw Error('Private original retirement unavailable.');
      const current = await this.call(this.url(t));
      if (current.status === 404) {
        await current.body?.cancel();
        url.searchParams.set('ifGenerationMatch', '0');
        continue;
      }
      if (!current.ok) {
        await current.body?.cancel();
        throw Error('Private original retirement unavailable.');
      }
      const row = await current.json();
      if (row.bucket !== t.bucket || row.name !== t.objectName || !validGeneration(row.generation))
        throw new ManifestError('conflict');
      if (row.generation === generation) {
        url.searchParams.set('ifGenerationMatch', generation);
        continue;
      }
      const fenced = row.size === '0' && row.contentType === retiredType;
      await this.remove(t, generation);
      // Another writer's replacement is private. Leave it intact and revisit the reservation.
      return fenced;
    }
    throw Error('Private original retirement changed concurrently.');
  }

  async remove(t: Target, generation: string) {
    const reply = await this.call(this.url(t, generation), { method: 'DELETE' });
    await reply.body?.cancel();
    if (reply.status !== 204 && reply.status !== 404) throw Error('Generation deletion unavailable.');
  }
}
