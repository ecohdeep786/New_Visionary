import { Prisma, type PrismaClient } from '@prisma/client';
import { fileScope, lockUpload, projectUploadAccess, type ProjectScope } from './file-store.sql';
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
// A live project owns its uploaded file independently of document revisions. Its binding cascades on project deletion.
// Delivery lifetime belongs to FILE-03. Look up only the grants or exports linked to this revision.
const unattached = Prisma.sql`NOT EXISTS (SELECT 1 FROM build_revision_files rf WHERE (rf.object_id,rf.generation)=(m.object_id,m.generation)) AND NOT EXISTS (SELECT 1 FROM project_file_uploads a WHERE a.upload_id=m.upload_id) AND NOT EXISTS (
  SELECT 1 FROM file_original_references r
  WHERE (r.object_id,r.generation)=(m.object_id,m.generation) AND r.retired_at IS NULL AND CASE r.kind
    WHEN 'download' THEN EXISTS (SELECT 1 FROM download_grants g WHERE g.id=r.reference_id AND g.state='ACTIVE'
      AND g."revokedAt" IS NULL AND g."remainingReads">0 AND g."expiresAt">timezone('UTC',clock_timestamp()))
    WHEN 'export' THEN EXISTS (SELECT 1 FROM download_exports e WHERE e.id=r.reference_id AND e.state='ACTIVE'
      AND e."expiresAt">timezone('UTC',clock_timestamp()))
    ELSE TRUE END)`;

type Reference = { kind: FileReference['kind'] | 'download' | 'export'; id: string };
type ReceiptRow = { attachedAt: Date; retiredAt: Date | null };
const receiptColumns = Prisma.sql`attached_at AS "attachedAt", retired_at AS "retiredAt"`;
const transactionOptions = { timeout: 120000 };

async function readyUpload(tx: Tx, uid: string, uploadId: string, revision: number, project?: ProjectScope) {
  if (!(await lockUpload(tx, uid, uploadId, project))) throw new ManifestError('not_found');
  const [row] = await tx.$queryRaw<FileRecord[]>`SELECT u.* FROM file_uploads u WHERE ${projectUploadAccess(project)} AND id=${uploadId} AND uid=${uid}
    AND revision=${revision} AND state='READY' AND "scanResult"='clean'`;
  if (!row) throw new ManifestError('not_ready');
  return row;
}

export class PostgresManifestStore {
  constructor(private readonly db: PrismaClient, private readonly project?: ProjectScope) {}

  async reserve(uid: string, objectId: string, record: FileRecord, bucket: string): Promise<ObjectManifest> {
    if (typeof objectId !== 'string' || !/^[a-zA-Z0-9_:~-][a-zA-Z0-9_.:~-]{0,159}$/.test(objectId))
      throw new ManifestError('invalid_reference');
    return this.db.$transaction(async (tx) => {
      const source = await readyUpload(tx, uid, record.id, record.revision, this.project);
      if (!source.digest || !source.sniffedType) throw new ManifestError('not_ready');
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
    purpose: 'active' | 'retirement' = 'active',
  ): Promise<T> {
    const pinnedKey = { objectId: key.objectId, generation: key.generation };
    return this.transaction(async (tx) => {
      const [manifest] = await tx.$queryRaw<ObjectManifest[]>`SELECT ${columns} FROM ${joined}
        WHERE ${keyWhere(pinnedKey)} AND o.uid=${uid} FOR UPDATE OF m`;
      if (!manifest) throw new ManifestError('not_found');
      if (purpose === 'active' && manifest.state !== 'reserved' && manifest.state !== 'ready')
        throw new ManifestError('not_ready');
      // Do not hold the authority rows across network IO. Check again under row locks at commit.
      const [allowed] =
        (await tx.$queryRaw`SELECT id FROM file_uploads u WHERE u.id=${manifest.uploadId} AND u.uid=${uid}
        AND u."workspaceId" IS NOT DISTINCT FROM ${manifest.workspaceId} AND u.digest=${manifest.digest}
        AND u.state='READY' AND u.revision=${manifest.uploadRevision} AND ${projectUploadAccess(this.project)} AND ${fileScope(Prisma.sql`u.uid`, Prisma.sql`u."workspaceId"`)}`) as unknown[];
      if (!allowed) throw new ManifestError('not_found');
      const result = await operation(tx, manifest);
      const current = await readyUpload(tx, uid, manifest.uploadId, manifest.uploadRevision, this.project);
      if (current.workspaceId !== manifest.workspaceId || current.digest !== manifest.digest)
        throw new ManifestError('not_found');
      return result;
    });
  }

  transaction<T>(operation: (tx: Tx) => Promise<T>) {
    return this.db.$transaction(operation, transactionOptions);
  }

  async activate(
    tx: Tx,
    m: ObjectManifest,
    storageGeneration: string,
    evidence: {scannedAt: string; scanner: string; archiveEntries: number; parserOutputBytes: number},
  ): Promise<ObjectManifest> {
    const {scannedAt, scanner, archiveEntries, parserOutputBytes} = evidence;
    // Keep the immutable promotion receipt and its final parser counts in the same commit.
    await readyUpload(tx, m.ownerUid, m.uploadId, m.uploadRevision, this.project);
    const count = await tx.$executeRaw`UPDATE file_uploads SET "archiveEntries"=${archiveEntries}, "parserOutputBytes"=${parserOutputBytes}
      WHERE id=${m.uploadId} AND uid=${m.ownerUid} AND revision=${m.uploadRevision} AND state='READY' AND "scanResult"='clean'`;
    if (count !== 1) throw new ManifestError('conflict');
    await tx.$executeRaw`UPDATE file_original_manifests SET state='ready',storage_generation=${storageGeneration},
      scanned_at=${new Date(scannedAt)},scanner_id=${scanner},touched_at=clock_timestamp()
      WHERE object_id=${m.objectId} AND generation=${m.generation} AND state='reserved'`;
    return { ...m, state: 'ready', storageGeneration, scannedAt: new Date(scannedAt), scannerId: scanner };
  }

  async lockDelivery(tx: Tx, uid: string, keys: readonly ManifestKey[]) {
    const pairs = keys.map((k) => Prisma.sql`(${k.objectId},${k.generation}::int)`);
    return tx.$queryRaw<
      ObjectManifest[]
    >`SELECT ${columns} FROM ${joined} JOIN file_uploads u ON u.id=m.upload_id
      WHERE (m.object_id,m.generation) IN (${Prisma.join(pairs)}) AND m.state='ready' AND o.uid=${uid}
        AND u.uid=o.uid AND u."workspaceId" IS NOT DISTINCT FROM o.workspace_id AND u.digest=m.digest
        AND u.revision=m.upload_revision AND u.state='READY' AND u."scanResult"='clean' AND ${projectUploadAccess(this.project)}
        AND ${fileScope(Prisma.sql`u.uid`, Prisma.sql`u."workspaceId"`)}
      ORDER BY m.object_id COLLATE "C",m.generation FOR UPDATE OF m`;
  }

  async recheckDeliveryScope(tx: Tx, uid: string, manifests: readonly ObjectManifest[]) {
    const spaces = [...new Set(manifests.flatMap((m) => (m.workspaceId === null ? [] : [m.workspaceId])))];
    const includes = (column: Prisma.Sql) =>
      spaces.length ? Prisma.sql`${column} IN (${Prisma.join(spaces)})` : Prisma.sql`FALSE`;
    // Match FILE-01's person ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ workspace ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ membership ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ upload lock order, across the entire export.
    const people = await tx.$queryRaw<{ uid: string }[]>`SELECT p.uid FROM persons p WHERE p.uid=${uid}
      OR p.uid IN (SELECT w.uid FROM workspaces w WHERE ${includes(Prisma.sql`w.id`)}) ORDER BY p.uid FOR UPDATE`;
    const owners = new Set(people.map((p) => p.uid));
    const workspaces = await tx.$queryRaw<
      { uid: string }[]
    >`SELECT uid FROM workspaces WHERE ${includes(Prisma.sql`id`)} ORDER BY id FOR SHARE`;
    if (!owners.has(uid) || workspaces.length !== spaces.length || workspaces.some((w) => !owners.has(w.uid)))
      throw new ManifestError('not_found');
    await tx.$queryRaw`SELECT id FROM workspace_memberships WHERE uid=${uid} AND ${includes(Prisma.sql`"workspaceId"`)} ORDER BY id FOR SHARE`;
    const ids = Prisma.join(manifests.map((m) => m.uploadId));
    await tx.$queryRaw`SELECT id FROM file_uploads WHERE id IN (${ids}) ORDER BY id FOR UPDATE`;
    const rows = await tx.$queryRaw<
      unknown[]
    >`SELECT u.id FROM file_uploads u JOIN file_original_manifests m ON u.id=m.upload_id
      JOIN file_original_objects o ON o.id=m.object_id WHERE u.id IN (${ids}) AND m.state='ready'
        AND u.uid=o.uid AND o.uid=${uid} AND u."workspaceId" IS NOT DISTINCT FROM o.workspace_id AND u.digest=m.digest
        AND u.revision=m.upload_revision AND u.state='READY' AND u."scanResult"='clean' AND ${projectUploadAccess(this.project)}
        AND ${fileScope(Prisma.sql`u.uid`, Prisma.sql`u."workspaceId"`)}`;
    if (rows.length !== manifests.length) throw new ManifestError('not_found');
  }

  async retainDelivery(
    tx: Tx,
    manifests: readonly ObjectManifest[],
    reference: { kind: 'download' | 'export'; id: string },
  ) {
    const rows = manifests.map(
      (m) => Prisma.sql`(${m.objectId},${m.generation}::int,${reference.kind},${reference.id})`,
    );
    await tx.$executeRaw`INSERT INTO file_original_references(object_id,generation,kind,reference_id)
      VALUES ${Prisma.join(rows)}`;
  }

  async changeReference(tx: Tx, key: ManifestKey, ref: Reference, attach: boolean) {
    if (!ref.id?.trim() || ref.id.length > 180) throw new ManifestError('invalid_reference');
    const match = Prisma.sql`object_id=${key.objectId} AND generation=${key.generation} AND kind=${ref.kind} AND reference_id=${ref.id}`;
    const changed = attach
      ? await tx.$queryRaw<
          ReceiptRow[]
        >`INSERT INTO file_original_references(object_id,generation,kind,reference_id)
          VALUES(${key.objectId},${key.generation},${ref.kind},${ref.id}) ON CONFLICT DO NOTHING RETURNING ${receiptColumns}`
      : await tx.$queryRaw<ReceiptRow[]>`UPDATE file_original_references SET retired_at=clock_timestamp()
          WHERE ${match} AND retired_at IS NULL RETURNING ${receiptColumns}`;
    const row =
      changed[0] ??
      (
        await tx.$queryRaw<ReceiptRow[]>`SELECT ${receiptColumns} FROM file_original_references WHERE ${match}`
      )[0];
    if (!row) throw new ManifestError('not_found');
    if (attach && row.retiredAt) throw new ManifestError('conflict');
    return {
      changed: changed.length === 1,
      receipt: { objectId: key.objectId, generation: key.generation, ...ref, ...row },
    };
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
          AND ${unattached}
        ORDER BY m.touched_at,m.object_id,m.generation LIMIT 1 FOR UPDATE OF m SKIP LOCKED`;
      if (!m) return null;
      // A reference transaction can commit between the first SELECT snapshot and its row lock.
      const n =
        await tx.$executeRaw`UPDATE file_original_manifests m SET state='collecting',cleanup_after=clock_timestamp()+interval '5 minutes'
        WHERE ${keyWhere(m)} AND ${unattached}`;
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
      return false;
    }
    const updated = await this.db
      .$executeRaw`UPDATE file_original_manifests m SET state='collected',cleanup_after=NULL
      WHERE ${keyWhere(m)} AND state='collecting' AND storage_generation=${generation}`;
    return updated === 1;
  }
}

/** Construct only inside the private owning-domain retirement worker, using its service identity. */
export class OriginalReferenceMaintenance {
  private readonly store: PostgresManifestStore;
  constructor(db: PrismaClient) {
    this.store = new PostgresManifestStore(db);
  }

  async retire(
    owner: { uid: string; workspaceId: string | null },
    key: ManifestKey,
    ref: FileReference,
    retireOwningRow: (tx: Tx) => Promise<boolean>,
  ) {
    const scope = { ...owner },
      pinned = { objectId: key.objectId, generation: key.generation },
      reference = { ...ref };
    if (!['revision', 'submission', 'source', 'hold'].includes(reference.kind))
      throw new ManifestError('invalid_reference');
    return this.store.transaction(async (tx) => {
      const rows = await tx.$queryRaw<unknown[]>`SELECT 1 FROM ${joined} WHERE ${keyWhere(pinned)}
        AND o.uid=${scope.uid} AND o.workspace_id IS NOT DISTINCT FROM ${scope.workspaceId} FOR UPDATE OF m`;
      if (!rows.length) throw new ManifestError('not_found');
      const result = await this.store.changeReference(tx, pinned, reference, false);
      if (result.changed && !(await retireOwningRow(tx))) throw new ManifestError('conflict');
      return result.receipt;
    });
  }
}
