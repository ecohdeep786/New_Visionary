import { createHash } from 'node:crypto';
import { IngestionError } from './ingestion-errors';

export interface ArtifactPointer {
  generation: string;
  sha256: string;
  byteSize: number;
}

export interface IngestionArtifactStorage {
  put(name: string, bytes: Buffer): Promise<string>;
  read(name: string, generation: string, byteSize: number): Promise<Uint8Array>;
}

export const artifactKeys = ['parsed', 'plan', 'vectors', 'result'] as const;
export type ArtifactKey = typeof artifactKeys[number];
export const maxArtifactBytes = 200 * 1024 * 1024;
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const validGeneration = (value: string) => /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
const unavailable = () => new IngestionError('RUNNER_CONTEXT_LOST', 'The saved ingestion output is unavailable.');

function target(jobId: string, key: ArtifactKey, pointer: Omit<ArtifactPointer, 'generation'>) {
  if (!/^ing_[a-f0-9-]{36}$/.test(jobId) || !/^[a-f0-9]{64}$/.test(pointer.sha256) ||
      !Number.isSafeInteger(pointer.byteSize) || pointer.byteSize < 1 || pointer.byteSize > maxArtifactBytes) {
    throw unavailable();
  }
  return `curriculum/ingestion-output/${jobId}/${key}/${pointer.sha256}.json`;
}

export async function saveArtifact(storage: IngestionArtifactStorage, jobId: string, key: ArtifactKey, value: unknown): Promise<ArtifactPointer> {
  const bytes = Buffer.from(JSON.stringify(value), 'utf8');
  const pointer = { sha256: digest(bytes), byteSize: bytes.length };
  const name = target(jobId, key, pointer);
  try {
    const generation = await storage.put(name, bytes);
    if (!validGeneration(generation)) throw unavailable();
    return { ...pointer, generation };
  } catch {
    throw unavailable();
  }
}

export async function loadArtifact<T>(storage: IngestionArtifactStorage, jobId: string, key: ArtifactKey, pointer: ArtifactPointer): Promise<T> {
  try {
    const name = target(jobId, key, pointer);
    if (!validGeneration(pointer.generation)) throw unavailable();
    const bytes = await storage.read(name, pointer.generation, pointer.byteSize);
    if (bytes.byteLength !== pointer.byteSize || digest(bytes) !== pointer.sha256) throw unavailable();
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;
  } catch {
    throw unavailable();
  }
}
