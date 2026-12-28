import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { migrationClassworkStudy, migrationDigest, type LegacyClassworkStudy } from './local-migration.contract';

type WorkspaceOwner = { uid: string; workspaceId: string };
type StudyReceipt = { id: string; sourceId: string; fingerprint: string };
type StoredStudy = { id: string; sourceId: string; fingerprint: string; snapshot: unknown; importedAt: Date };
const changed = () => new ConflictException('This earlier study changed. Your original was kept.');
const unavailable = () => new NotFoundException('This earlier private study is unavailable.');

async function storedStudy(tx: Prisma.TransactionClient, owner: WorkspaceOwner, id: string) {
  const [row] = await tx.$queryRaw<StoredStudy[]>`
    SELECT id, source_id AS "sourceId", fingerprint, snapshot, imported_at AS "importedAt" FROM earlier_classroom_studies
    WHERE id=${id}::uuid AND uid=${owner.uid} AND workspace_id=${owner.workspaceId}`;
  if (!row) throw unavailable();
  const snapshot = migrationClassworkStudy(row.snapshot);
  if (snapshot.id !== row.sourceId || migrationDigest(snapshot) !== row.fingerprint) throw changed();
  return { id: row.id, fingerprint: row.fingerprint, snapshot, importedAt: row.importedAt.toISOString() };
}

export async function verifyDeviceStudy(tx: Prisma.TransactionClient, owner: WorkspaceOwner, receipt: StudyReceipt) {
  const saved = await storedStudy(tx, owner, receipt.id);
  if (saved.snapshot.id !== receipt.sourceId || saved.fingerprint !== receipt.fingerprint) throw changed();
}

export async function importDeviceStudy(tx: Prisma.TransactionClient, owner: WorkspaceOwner, receipt: StudyReceipt, snapshot: LegacyClassworkStudy) {
  await tx.$executeRaw`
    INSERT INTO earlier_classroom_studies(id,uid,workspace_id,source_id,fingerprint,snapshot)
    VALUES (${receipt.id}::uuid,${owner.uid},${owner.workspaceId},${receipt.sourceId},${receipt.fingerprint},${JSON.stringify(snapshot)}::jsonb)
    ON CONFLICT (uid,workspace_id,source_id) DO NOTHING`;
  await verifyDeviceStudy(tx, owner, receipt);
}

export async function readDeviceStudies(tx: Prisma.TransactionClient, owner: WorkspaceOwner,
  { study, after }: { study: string | null; after: string | null }) {
  const envelope = { version: 1, ...owner };
  if (study) return { ...envelope, item: await storedStudy(tx, owner, study) };
  const page = await tx.$queryRaw<{ id: string; title: string; attemptCount: number; importedAt: Date }[]>`
    SELECT id,snapshot->>'title' AS title,jsonb_array_length(snapshot->'attempts') AS "attemptCount",imported_at AS "importedAt"
    FROM earlier_classroom_studies
    WHERE uid=${owner.uid} AND workspace_id=${owner.workspaceId}
    ${after ? Prisma.sql`AND (imported_at,id) < (SELECT imported_at,id FROM earlier_classroom_studies
      WHERE id=${after}::uuid AND uid=${owner.uid} AND workspace_id=${owner.workspaceId})` : Prisma.empty}
    ORDER BY imported_at DESC,id DESC LIMIT 21`;
  return { ...envelope, items: page.slice(0, 20).map(row => ({ ...row, importedAt: row.importedAt.toISOString() })),
    nextAfter: page.length > 20 ? page[19].id : null };
}
