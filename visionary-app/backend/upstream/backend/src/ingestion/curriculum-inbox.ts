import type { EmbeddingAdapter } from './embedding-adapter';
import type { IngestionStore } from './ingestion-store';
import type { IngestionSource } from './ingestion-types';
import type { IngestionBounds } from './ingestion-bounds';
import { IngestionError } from './ingestion-errors';
import { resolveBounds } from './ingestion-stages';
import { IngestionService } from './ingestion.service';
import { curriculumAuthority, originalName, verifiedLocation, type CurriculumInboxOwners } from './curriculum-authority';

export interface CurriculumInbox {
  bucket: string;
  owners: CurriculumInboxOwners;
  /** Gets a short-lived Google access token for the private worker identity. */
  accessToken: () => Promise<string>;
  bounds?: Partial<IngestionBounds>;
}

export function createCurriculumIngestion(store: IngestionStore, embedder: EmbeddingAdapter, inbox: CurriculumInbox,
  transport: typeof fetch = fetch): IngestionService {
  const {bucket, owners, accessToken} = inbox;
  if (!/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/.test(bucket)) throw new Error('A private inbox bucket is required.');
  const bounds = resolveBounds(inbox.bounds);
  const authority = curriculumAuthority(bucket, owners);
  async function readOriginal(binding: IngestionSource): Promise<Buffer> {
    const file = binding.file;
    if (!verifiedLocation(bucket, binding) || file.byteSize > bounds.maxBytes) {
      throw new IngestionError('OBJECT_UNVERIFIED', 'Invalid private original reference.');
    }
    const path = encodeURIComponent(originalName(file.digest));
    const url = new URL(`https://storage.googleapis.com/storage/v1/b/${bucket}/o/${path}`);
    url.searchParams.set('alt', 'media');
    url.searchParams.set('generation', file.generation);
    url.searchParams.set('ifGenerationMatch', file.generation);
    const token = await accessToken();
    if (!token?.trim()) throw new Error('Private worker credentials unavailable.');
    const response = await transport(url, {
      headers: { Authorization: `Bearer ${token}`, 'Accept-Encoding': 'identity' },
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000),
    });
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw new Error('Private original unavailable.');
    }
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let length = 0;
    try {
      for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > file.byteSize) throw new IngestionError('OBJECT_UNVERIFIED', 'Private original exceeds its verified size.');
        chunks.push(Buffer.from(value));
      }
      if (length !== file.byteSize) throw new IngestionError('OBJECT_UNVERIFIED', 'Incomplete private original.');
      return Buffer.concat(chunks, length);
    } finally {
      try { await reader.cancel(); } finally { reader.releaseLock(); }
    }
  }
  return new IngestionService(store, embedder, {bounds, authority, readOriginal});
}
