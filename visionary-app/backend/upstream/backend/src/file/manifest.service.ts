import type { Prisma } from '@prisma/client';
import { ManifestError, type FileReference, type ManifestKey, type ObjectManifest } from './manifest-types';
import { PostgresManifestStore } from './manifest-store';
import { OriginalStorage } from './original-storage.gcs';
import { UploadService } from './upload.service';
import type { ObjectResolver } from './download.service';

/** Private worker and owning-domain API. Uploads never confer curriculum rights. */
export class ManifestService implements ObjectResolver {
  constructor(
    private readonly store: PostgresManifestStore,
    private readonly uploads: UploadService,
    private readonly originals: OriginalStorage,
  ) {}

  async promote(ownerUid: string, uploadId: string, objectId: string): Promise<ObjectManifest> {
    const file = await this.uploads.requireReady(uploadId, ownerUid);
    const reservation = await this.store.reserve(ownerUid, objectId, file, this.originals.bucket);
    if (reservation.state === 'ready') return this.verifyReference(ownerUid, reservation);
    if (reservation.state !== 'reserved') throw new ManifestError('not_ready');
    // Inspection and parser work do not hold database locks.
    const checked = await this.uploads.inspectReadyOriginal(uploadId, ownerUid);
    return this.store.locked(ownerUid, reservation, async (tx, m) => {
      if (m.state === 'ready') return this.verifyGeneration(m);
      if (m.uploadRevision !== checked.record.revision || m.digest !== checked.record.digest)
        throw new ManifestError('conflict');
      // The manifest lock fences publication and collection across workers. Lost writes replay create-only.
      const generation = await this.originals.put(m, checked.bytes);
      return this.store.activate(tx, m, generation, checked.scannedAt, checked.scanner);
    });
  }

  private async verifyGeneration(m: ObjectManifest) {
    if (m.state !== 'ready' || !m.storageGeneration || !m.scannedAt || !m.scannerId)
      throw new ManifestError('not_ready');
    if (!(await this.originals.generation(m, m.storageGeneration))) throw new ManifestError('missing_original');
    return m;
  }

  async verifyReference(ownerUid: string, key: ManifestKey) {
    return this.store.locked(ownerUid, key, (_tx, m) => this.verifyGeneration(m));
  }

  /** The consuming row and its retention reference commit or roll back in the same transaction. */
  async commitReference<T>(
    ownerUid: string,
    key: ManifestKey,
    ref: FileReference,
    write: (tx: Prisma.TransactionClient, manifest: Readonly<ObjectManifest>) => Promise<T>,
  ): Promise<T> {
    const reference = { ...ref };
    return this.store.locked(ownerUid, key, async (tx, m) => {
      await this.verifyGeneration(m);
      await this.store.references(tx, m, reference, true);
      const result = await write(tx, structuredClone(m));
      await this.verifyGeneration(m);
      return result;
    });
  }

  /** The owning service removes its row or hold in this transaction, including after storage loss. */
  async releaseReference<T>(
    ownerUid: string,
    key: ManifestKey,
    ref: FileReference,
    remove: (tx: Prisma.TransactionClient, manifest: Readonly<ObjectManifest>) => Promise<T>,
  ): Promise<T> {
    const reference = { ...ref };
    return this.store.locked(ownerUid, key, async (tx, m) => {
      if (m.state !== 'ready') throw new ManifestError('not_ready');
      const result = await remove(tx, structuredClone(m));
      await this.store.references(tx, m, reference, false);
      return result;
    });
  }

  generations(ownerUid: string, objectId: string, after = 0, limit = 50) {
    return this.store.generations(ownerUid, objectId, after, limit);
  }

  /** FILE-03 addresses logical revisions. GCS receives only the unrounded physical generation. */
  async requireReady(ownerUid: string, objectId: string, generation: number) {
    return this.store.locked(ownerUid, { objectId, generation }, async (_tx, m) => {
      if (m.state !== 'ready' || !m.storageGeneration) throw new ManifestError('not_ready');
      const bytes = await this.originals.read(m, m.storageGeneration);
      return { ownerUid, objectId, generation, digest: m.digest, size: m.size, type: m.type, bytes };
    });
  }

  async collectUnattached(before: Date, limit: number) {
    if (
      !(before instanceof Date) ||
      !Number.isFinite(before.getTime()) ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      throw new ManifestError('invalid_reference');
    }
    let collected = 0,
      pending = 0;
    for (let index = 0; index < limit; index++) {
      const m = await this.store.claimCollection(this.originals.bucket, before);
      if (!m) break;
      let generation = m.storageGeneration;
      if (!generation) {
        generation = await this.originals.generation(m);
        if (generation) {
          // A receipt-less, interrupted promotion must prove ownership of the bytes before cleanup.
          await this.originals.read(m, generation);
          await this.store.pinForCollection(m, generation);
        }
      }
      if (generation) await this.originals.remove(m, generation);
      await this.store.finishCollection(m, generation);
      if (generation) collected++;
      else pending++;
    }
    return { collected, pending };
  }
}
