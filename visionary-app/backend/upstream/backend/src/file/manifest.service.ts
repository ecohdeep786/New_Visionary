import type { Prisma } from '@prisma/client';
import { activeFileDeliveryGrants } from '../consent/delivery-grant';
import { isConsentVersion } from '../consent/consent-types';
import { recognizedUploadScanner } from './cloud-run-inspection';
import { DownloadPolicyError, type ExportResolver, type DeliveryPin } from './download.service';
import { ManifestError, type FileReference, type ManifestKey, type ObjectManifest } from './manifest-types';
import { PostgresManifestStore } from './manifest-store';
import { OriginalStorage } from './original-storage.gcs';
import { UploadService } from './upload.service';

/** Private worker and owning-domain API. Uploads never confer curriculum rights. */
export class ManifestService implements ExportResolver {
  constructor(
    private readonly store: PostgresManifestStore,
    private readonly uploads: UploadService,
    private readonly originals: OriginalStorage,
    private readonly exportConsentVersion?: string,
  ) {}

  async promote(ownerUid: string, uploadId: string, objectId: string): Promise<ObjectManifest> {
    const file = await this.uploads.requireReady(uploadId, ownerUid);
    const reservation = await this.store.reserve(ownerUid, objectId, file, this.originals.bucket);
    if (reservation.state === 'ready' && !this.uploads.verifiesPromotionReplay)
      return this.verifyReference(ownerUid, reservation);
    if (reservation.state !== 'reserved' && reservation.state !== 'ready') throw new ManifestError('not_ready');
    if (reservation.state === 'ready' && (!reservation.storageGeneration || !this.uploads.acceptsPromotionScanner(reservation.scannerId)))
      throw new ManifestError('not_ready');
    // An already promoted upload may no longer have quarantine parts. Inspect its exact retained generation.
    const pinned = reservation.storageGeneration ? await this.originals.read(reservation, reservation.storageGeneration) : undefined;
    const checked = await this.uploads.inspectReadyOriginal(uploadId, ownerUid, pinned);
    return this.store.locked(ownerUid, reservation, async (tx, m) => {
      if (m.uploadRevision !== checked.record.revision || m.digest !== checked.record.digest)
        throw new ManifestError('conflict');
      if (m.state === 'ready') {
        if (this.uploads.verifiesPromotionReplay && !this.uploads.acceptsPromotionScanner(m.scannerId))
          throw new ManifestError('not_ready');
        return this.verifyGeneration(m);
      }
      const generation = await this.originals.put(m, checked.bytes);
      return this.store.activate(tx, m, generation, checked);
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
  async commitReference(
    ownerUid: string,
    key: ManifestKey,
    ref: FileReference,
    write: (tx: Prisma.TransactionClient, manifest: Readonly<ObjectManifest>) => Promise<unknown>,
  ) {
    const reference = { ...ref };
    if (!['hold', 'revision', 'source', 'submission'].includes(reference.kind))
      throw new ManifestError('invalid_reference');
    return this.store.locked(ownerUid, key, async (tx, m) => {
      await this.verifyGeneration(m);
      const result = await this.store.changeReference(tx, m, reference, true);
      if (result.changed) {
        await write(tx, structuredClone(m));
        await this.verifyGeneration(m);
      }
      return result.receipt;
    });
  }

  /** The owning service removes its row or hold in this transaction, including after storage loss. */
  async releaseReference(
    ownerUid: string,
    key: ManifestKey,
    ref: FileReference,
    remove: (tx: Prisma.TransactionClient, manifest: Readonly<ObjectManifest>) => Promise<unknown>,
  ) {
    const reference = { ...ref };
    if (!['hold', 'revision', 'source', 'submission'].includes(reference.kind))
      throw new ManifestError('invalid_reference');
    return this.store.locked(
      ownerUid,
      key,
      async (tx, m) => {
        const result = await this.store.changeReference(tx, m, reference, false);
        if (result.changed && m.state !== 'ready') throw new ManifestError('not_ready');
        if (result.changed) await remove(tx, structuredClone(m));
        return result.receipt;
      },
      'retirement',
    );
  }

  /** FILE-03 writes its grant/export and the protected set inside one private transaction. */
  async commitDelivery(
    ownerUid: string,
    pins: readonly DeliveryPin[],
    ref: { kind: 'download' | 'export'; id: string },
    write: (tx: Prisma.TransactionClient) => Promise<void>,
    confirm?: (tx: Prisma.TransactionClient) => Promise<void>,
  ) {
    if (!['download', 'export'].includes(ref.kind) || !pins.length || pins.length > 500)
      throw new ManifestError('invalid_reference');
    if (ref.kind === 'export' && !confirm) throw new DownloadPolicyError('unauthorized');
    const reference = { ...ref };
    const key = (p: ManifestKey) => JSON.stringify([p.objectId, p.generation]);
    const targets = new Map<string, DeliveryPin>();
    for (const { objectId, generation, digest, size, type } of pins) {
      const pin = { objectId, generation, digest, size, type },
        prior = targets.get(key(pin));
      if (prior && (prior.digest !== digest || prior.size !== size || prior.type !== type))
        throw new ManifestError('conflict');
      targets.set(key(pin), pin);
    }
    await this.store.transaction(async (tx) => {
      const manifests = await this.store.lockDelivery(tx, ownerUid, [...targets.values()]);
      if (manifests.length !== targets.size) throw new ManifestError('not_ready');
      for (const m of manifests) {
        const pin = targets.get(key(m));
        if (!pin || m.digest !== pin.digest || m.size !== pin.size || m.type !== pin.type)
          throw new ManifestError('conflict');
      }
      await this.verifyDeliveryGenerations(manifests);
      await this.store.retainDelivery(tx, manifests, reference);
      await write(tx);
      await this.verifyDeliveryGenerations(manifests);
      await this.store.recheckDeliveryScope(tx, ownerUid, manifests);
      await confirm?.(tx);
    });
  }

  /** No object storage I/O runs while permissions and delivery accounting share these locks. */
  async withExportAccess<T>(uid: string, files: readonly ManifestKey[],
    commit: (ids: string[], tx: Prisma.TransactionClient) => Promise<T>, existing?: Prisma.TransactionClient): Promise<T> {
    const policy = this.exportConsentVersion;
    if (!isConsentVersion(policy)) throw new DownloadPolicyError('unauthorized');
    if (!files.length || files.length > 500) throw new DownloadPolicyError('out_of_bounds');
    const key = (file: ManifestKey) => JSON.stringify([file.objectId, file.generation]);
    const unique = new Map(files.map(file => [key(file), file]));
    const run = async (tx: Prisma.TransactionClient) => {
      const manifests = await this.store.lockDelivery(tx, uid, [...unique.values()]);
      if (manifests.length !== unique.size || manifests.some(m =>
        !m.storageGeneration || !m.scannedAt || !recognizedUploadScanner(m.scannerId))) {
        throw new DownloadPolicyError('not_ready');
      }
      await this.store.recheckDeliveryScope(tx, uid, manifests);
      const uploads = new Map(manifests.map(m => [key(m), m.uploadId]));
      const resources = files.map(file => uploads.get(key(file))!);
      const permissions = async () => {
        const grants = await activeFileDeliveryGrants(tx, uid, resources, policy);
        return resources.map(resource => {
          const id = grants.get(resource);
          if (!id) throw new DownloadPolicyError('unauthorized');
          return id;
        });
      };
      const ids = await permissions();
      const result = await commit([...ids], tx);
      const current = await permissions();
      if (current.some((id, index) => id !== ids[index])) throw new DownloadPolicyError('unauthorized');
      return result;
    };
    return existing ? run(existing) : this.store.transaction(run);
  }

  private async verifyDeliveryGenerations(rows: readonly ObjectManifest[]) {
    for (let i = 0; i < rows.length; i += 8) {
      await Promise.all(rows.slice(i, i + 8).map((m) => this.verifyGeneration(m)));
    }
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
      if (generation && !(await this.originals.retire(m, generation))) {
        pending++;
        continue;
      }
      const finished = await this.store.finishCollection(m, generation);
      if (finished) collected++;
      else if (!generation) pending++;
    }
    return { collected, pending };
  }
}
