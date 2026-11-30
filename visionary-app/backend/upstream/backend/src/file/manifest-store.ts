import { Prisma, type PrismaClient } from '@prisma/client';
import { fileScope, lockUpload } from './file-store.sql';
import type { FileRecord } from './file-types';
import {
  ManifestError,
  originalObjectName,
  type FileReference,
  type ManifestKey,
  type ObjectManifest,
} from './manifest-types';

type Tx = Prisma.TransactionClient;
const columns = Prisma.sql`m.object_id AS "objectId",m.generation,m.upload_id AS "uploadId",m.upload_revision AS "uploadRevision",
  o.uid AS "ownerUid",o.workspace_id AS "workspaceId",m.bucket,m.object_name AS "objectName",m.storage_generation AS "storageGeneration",
  m.digest,m.size,m.content_type AS type,m.scanned_at AS "scannedAt",m.scanner_id AS "scannerId",m.state`;
const joined = Prisma.sql`file_original_manifests m JOIN file_original_objects o ON o.id=m.object_id`;
const keyWhere = (key: ManifestKey) =>
  Prisma.sql`m.object_id=${key.objectId} AND m.generation=${key.generation}`;
const transactionOptions = { timeout: 120000 };

async function readyUpload(tx: Tx, uid: string, uploadId: string, revision: number) {
  if (!(await lockUpload(tx, uid, uploadId))) throw new ManifestError('not_found');
  const [row] = await tx.$queryRaw<FileRecord[]>`SELECT * FROM file_uploads WHERE id=${uploadId} AND uid=${uid}
    AND revision=${revision} AND state='READY' AND "scanResult"='clean'`;
  if (!row) throw new ManifestError('not_ready');
  return row;
}

export class PostgresManifestStore {
  constructor(private readonly db: PrismaClient) {}

  async reserve(uid: string, objectId: string, record: FileRecord, bucket: string): Promise<ObjectManifest> {
    if (typeof objectId !== 'string' || !/^[a-zA-Z0-9_:~-][a-zA-Z0-9_.:~-]{0,159}$/.test(objectId))
      throw new ManifestError('invalid_reference');
    return this.db.$transaction(async (tx) => {
      const source = await readyUpload(tx, uid, record.id, record.revision);
      await tx.$executeRaw`INSERT INTO file_original_objects (id,uid,workspace_id) VALUES (${objectId},${uid},${source.workspaceId})
        ON CONFLICT (id) DO NOTHING`;
      const [owner] =
        (await tx.$queryRaw`SELECT id FROM file_original_objects WHERE id=${objectId} AND uid=${uid}
        AND workspace_id IS NOT DISTINCT FROM ${source.workspaceId} FOR UPDATE`) as unknown[];
      if (!owner) throw new ManifestError('not_found');
      const [old] = await tx.$queryRaw<
        ObjectManifest[]
      >`SELECT ${columns} FROM ${joined} WHERE m.upload_id=${record.id}`;
      if (old) {
        if (
          old.objectId !== objectId ||
          old.bucket !== bucket ||
          old.uploadRevision !== source.revision ||
          old.ownerUid !== uid
        )
          throw new ManifestError('conflict');
        return old;
      }
      await tx.$executeRaw`INSERT INTO file_original_manifests
        (object_id,generation,upload_id,upload_revision,bucket,digest,size,content_type,object_name,state)
        SELECT ${objectId},COALESCE(MAX(generation),0)+1,${source.id},${source.revision},${bucket},${source.digest},
          ${source.declaredSize},${source.sniffedType},${originalObjectName(source.id, source.digest)},'reserved'
        FROM file_original_manifests WHERE object_id=${objectId}`;
      const [created] = await tx.$queryRaw<
        ObjectManifest[]
      >`SELECT ${columns} FROM ${joined} WHERE m.upload_id=${record.id}`;
      return created;
    });
  }

  async locked<T>(
    uid: string,
    key: ManifestKey,
    operation: (tx: Tx, m: ObjectManifest) => Promise<T>,
  ): Promise<T> {
    const pinnedKey = { objectId: key.objectId, generation: key.generation };
    return this.db.$transaction(async (tx) => {
      const [manifest] = await tx.$queryRaw<ObjectManifest[]>`SELECT ${columns} FROM ${joined}
        WHERE ${keyWhere(pinnedKey)} AND o.uid=${uid} FOR UPDATE OF m`;
      if (!manifest) throw new ManifestError('not_found');
      if (manifest.state !== 'reserved' && manifest.state !== 'ready') throw new ManifestError('not_ready');
      // Do not hold the authority rows across network IO. Check again under row locks at commit.
      const [allowed] =
        (await tx.$queryRaw`SELECT id FROM file_uploads u WHERE u.id=${manifest.uploadId} AND u.uid=${uid}
        AND u."workspaceId" IS NOT DISTINCT FROM ${manifest.workspaceId} AND u.digest=${manifest.digest}
        AND u.state='READY' AND u.revision=${manifest.uploadRevision} AND ${fileScope(Prisma.sql`u.uid`, Prisma.sql`u."workspaceId"`)}`) as unknown[];
      if (!allowed) throw new ManifestError('not_found');
      const result = await operation(tx, manifest);
      const current = await readyUpload(tx, uid, manifest.uploadId, manifest.uploadRevision);
      if (current.workspaceId !== manifest.workspaceId || current.digest !== manifest.digest)
        throw new ManifestError('not_found');
      return result;
    }, transactionOptions);
  }

  async activate(
    tx: Tx,
    m: ObjectManifest,
    storageGeneration: string,
    scannedAt: string,
    scanner: string,
  ): Promise<ObjectManifest> {
    await tx.$executeRaw`UPDATE file_original_manifests SET state='ready',storage_generation=${storageGeneration},
      scanned_at=${new Date(scannedAt)},scanner_id=${scanner},touched_at=clock_timestamp()
      WHERE object_id=${m.objectId} AND generation=${m.generation} AND state='reserved'`;
    return { ...m, state: 'ready', storageGeneration, scannedAt: new Date(scannedAt), scannerId: scanner };
  }

  async references(tx: Tx, key: ManifestKey, ref: FileReference, add: boolean) {
    if (
      !['hold', 'revision', 'submission', 'source'].includes(ref.kind) ||
      !ref.id?.trim() ||
      ref.id.length > 180
    )
      throw new ManifestError('invalid_reference');
    if (add) {
      await tx.$executeRaw`INSERT INTO file_original_references(object_id,generation,kind,reference_id)
        VALUES(${key.objectId},${key.generation},${ref.kind},${ref.id}) ON CONFLICT DO NOTHING`;
    } else {
      await tx.$executeRaw`DELETE FROM file_original_references WHERE object_id=${key.objectId} AND generation=${key.generation}
        AND kind=${ref.kind} AND reference_id=${ref.id}`;
    }
  }

  async generations(uid: string, objectId: string, after: number, limit: number): Promise<ObjectManifest[]> {
    if (!Number.isSafeInteger(after) || after < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
      throw new ManifestError('invalid_reference');
    return this.db.$queryRaw`SELECT ${columns} FROM ${joined} JOIN file_uploads u ON u.id=m.upload_id
      WHERE o.uid=${uid} AND m.object_id=${objectId} AND m.generation>${after} AND m.state='ready' AND u.state='READY'
        AND u.uid=o.uid AND u."workspaceId" IS NOT DISTINCT FROM o.workspace_id AND u.digest=m.digest
        AND u.revision=m.upload_revision AND ${fileScope(Prisma.sql`u.uid`, Prisma.sql`u."workspaceId"`)}
      ORDER BY m.generation LIMIT ${limit}`;
  }

  async claimCollection(bucket: string, before: Date): Promise<ObjectManifest | null> {
    return this.db.$transaction(async (tx) => {
      const [m] = await tx.$queryRaw<ObjectManifest[]>`SELECT ${columns} FROM ${joined}
        WHERE m.bucket=${bucket} AND m.state<>'collected' AND m.touched_at < LEAST(${before},clock_timestamp())
          AND (m.cleanup_after IS NULL OR m.cleanup_after<=clock_timestamp())
          AND NOT EXISTS(SELECT 1 FROM file_original_references r WHERE (r.object_id,r.generation)=(m.object_id,m.generation))
        ORDER BY m.touched_at,m.object_id,m.generation LIMIT 1 FOR UPDATE OF m SKIP LOCKED`;
      if (!m) return null;
      // A reference transaction can commit between the first SELECT snapshot and its row lock.
      const n =
        await tx.$executeRaw`UPDATE file_original_manifests m SET state='collecting',cleanup_after=clock_timestamp()+interval '5 minutes'
        WHERE ${keyWhere(m)} AND NOT EXISTS(SELECT 1 FROM file_original_references r WHERE (r.object_id,r.generation)=(m.object_id,m.generation))`;
      return n === 1 ? m : null;
    });
  }

  async pinForCollection(m: ObjectManifest, generation: string) {
    const n = await this.db.$executeRaw`UPDATE file_original_manifests m SET storage_generation=${generation}
      WHERE ${keyWhere(m)} AND m.state='collecting' AND (m.storage_generation IS NULL OR m.storage_generation=${generation})`;
    if (n !== 1) throw new ManifestError('conflict');
  }

  async finishCollection(m: ObjectManifest, generation: string | null) {
    if (generation === null) {
      // A timed-out create-only request may arrive after a 404. Leave its unique reservation fenced and revisit it.
      await this.db
        .$executeRaw`UPDATE file_original_manifests m SET cleanup_after=clock_timestamp()+interval '1 day'
        WHERE ${keyWhere(m)} AND state='collecting' AND storage_generation IS NULL`;
      return;
    }
    await this.db.$executeRaw`UPDATE file_original_manifests m SET state='collected',cleanup_after=NULL
      WHERE ${keyWhere(m)} AND state='collecting' AND storage_generation=${generation}`;
  }
}
