import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { fileId, parseCommand, revisionNumber, workspaceFileConflict } from './workspace-files.contract';

type Tx = Prisma.TransactionClient;
type File = { id: string; workspace_id: string; current_revision: number; digest: string; storage_key: string; size_bytes: number };
type Version = {
  id: string; revision: number; name: string; created_at: Date; size_bytes: number; generation: number;
  pinned: boolean; referenced: boolean; reused: boolean; invalid: boolean; deletable: boolean;
};

export const protectionKind = 'files.item.version.protection';
export const historyChanged = () => workspaceFileConflict('history_changed', 'Review the latest versions before continuing.');
const invalid = () => new BadRequestException('Review this version before continuing.');

export function parseVersionChange(raw: unknown) {
  const command = parseCommand(raw, ['action', 'reviewed', 'revisionId', 'expectedHead', 'expectedGeneration', 'expectedSavings'] as const);
  const { action, expectedHead, expectedGeneration, expectedSavings } = command;
  if (typeof action !== 'string' || !['protect', 'release', 'delete'].includes(action) || command.reviewed !== true ||
      !Number.isInteger(expectedHead) || typeof expectedGeneration !== 'number' || !Number.isSafeInteger(expectedGeneration) ||
      expectedGeneration < 0 || typeof expectedSavings !== 'number' || !Number.isSafeInteger(expectedSavings) || expectedSavings < 0)
    throw invalid();
  return { action, expectedHead: revisionNumber(expectedHead), expectedGeneration, expectedSavings,
    revisionId: fileId(command.revisionId), commandId: command.commandId };
}

// Command results are durable, append-only and scoped by workspace. Each
// transition records the immutable revision UUID and its next generation
// under the same owner lock as all File writes. Only an uninterrupted chain
// ending in an explicit release permits deletion. Do not sort by wall time.
function protections(workspace: string, itemId?: string) {
  return Prisma.sql`
    SELECT ref, count(*)::int AS generation, (
      min(step) = 1 AND max(step) = count(*) AND count(DISTINCT step) = count(*)
      AND bool_and(coalesce(intent = CASE WHEN step % 2 = 1 THEN 'protect' ELSE 'release' END, false))
    ) IS NOT TRUE AS invalid
    FROM (
      SELECT "resultJson"->>'revisionId' AS ref, ("resultJson"->>'generation')::int AS step,
        "resultJson"->>'action' AS intent
      FROM command_results WHERE kind = ${protectionKind} AND "workspaceId" = ${workspace} AND status = 'COMMITTED'
        ${itemId ? Prisma.sql`AND "resultJson"->>'itemId' = ${itemId}` : Prisma.empty}
    ) events GROUP BY ref`;
}

// During automatic retention checks, limit the scan to the same trash event.
// Explicit deletion detaches independently trashed children before this check.
export async function hasProtectedHistory(tx: Tx, workspace: string, id: string, token?: string | null) {
  const [row] = await tx.$queryRaw<{ blocked: boolean }[]>`
    WITH RECURSIVE removing AS (
      SELECT id FROM workspace_items WHERE id = ${id}::uuid AND workspace_id = ${workspace}
      UNION ALL SELECT i.id FROM workspace_items i JOIN removing b ON i.parent_id = b.id WHERE i.workspace_id = ${workspace}
        ${token === undefined ? Prisma.empty : Prisma.sql`AND i.trash_token = ${token}::uuid`}
    )
    SELECT EXISTS (
      SELECT 1 FROM removing b JOIN workspace_item_revisions r ON r.item_id = b.id
      JOIN (${protections(workspace)}) p ON p.ref = r.id::text WHERE p.invalid OR p.generation % 2 = 1
    ) AS blocked`;
  return row.blocked;
}

export async function checkProtectedBranch(tx: Tx, workspace: string, id: string) {
  if (await hasProtectedHistory(tx, workspace, id)) throw workspaceFileConflict('protected_history', 'Restore the file and remove version protection first.');
}

export async function reviewVersions(tx: Tx, item: File, query: { before?: number; exact?: number }) {
  const rows = await tx.$queryRaw<Version[]>`
    WITH page AS (
      SELECT id, item_id, revision, name, created_at, size_bytes, storage_key, digest, mime_type FROM workspace_item_revisions
      WHERE item_id = ${item.id}::uuid AND kind = 'file'
        ${query.before ? Prisma.sql`AND revision < ${query.before}` : Prisma.empty}
        ${query.exact ? Prisma.sql`AND revision = ${query.exact}` : Prisma.empty}
      ORDER BY revision DESC LIMIT 41
    )
    SELECT r.id, r.revision, r.name, r.created_at, r.size_bytes, coalesce(p.generation, 0) AS generation,
      coalesce(p.invalid, false) OR r.storage_key IS NULL OR r.digest IS NULL OR r.mime_type IS NULL AS invalid,
      has_table_privilege('workspace_item_revisions', 'DELETE') AS deletable,
      EXISTS (SELECT 1 FROM workspace_resource_comments c WHERE c.item_id = r.item_id
        AND starts_with(c.block_id, 'file-point-v1:' || r.revision::text || ':')) AS pinned,
      EXISTS (SELECT 1 FROM workspace_file_search s WHERE s.item_id = r.item_id AND s.revision = r.revision)
        OR EXISTS (SELECT 1 FROM workspace_file_uploads u WHERE u.target_item_id = r.item_id AND u.target_revision = r.revision
          AND u.state = 'uploading' AND u.expires_at > clock_timestamp()) AS referenced,
      r.storage_key = ${item.storage_key} OR EXISTS (
        SELECT 1 FROM workspace_item_revisions d WHERE d.item_id = r.item_id
          AND d.id <> r.id AND d.storage_key = r.storage_key) AS reused
    FROM page r LEFT JOIN (${protections(item.workspace_id, item.id)}) p ON p.ref = r.id::text
    ORDER BY r.revision DESC`;
  return {
    itemId: item.id, head: item.current_revision, before: rows.length > 40 ? rows[39].revision : null,
    versions: rows.slice(0, 40).map(row => {
      const current = row.revision === item.current_revision;
      const protectedVersion = row.invalid || row.generation % 2 === 1;
      const blocked = row.invalid ? 'unavailable' : current ? 'current' : protectedVersion ? 'protected'
        : row.pinned ? 'comment' : row.referenced ? 'referenced' : !row.deletable ? 'unavailable' : null;
      return { id: row.id, revision: row.revision, name: row.name, createdAt: row.created_at.toISOString(),
        sizeBytes: row.size_bytes, current, protected: protectedVersion, generation: row.generation, blocked,
        savings: row.reused ? 0 : row.size_bytes };
    }),
  };
}

// Queue only the removed revision. The existing worker locks the digest and
// rechecks every item, retained revision and active upload before disk removal.
// A failed SQL write rolls back both the revision change and its cleanup record.
export async function removeVersion(tx: Tx, item: File, revision: number, revisionId: string) {
  const count = await tx.$executeRaw`
    WITH removed AS (
      DELETE FROM workspace_item_revisions r
      WHERE r.item_id = ${item.id}::uuid AND r.id = ${revisionId}::uuid AND r.revision = ${revision}
        AND r.revision < ${item.current_revision} AND r.kind = 'file'
        AND EXISTS (SELECT 1 FROM workspace_item_revisions head WHERE head.item_id = r.item_id
          AND head.revision = ${item.current_revision} AND head.kind = 'file' AND head.digest = ${item.digest}
          AND head.storage_key = ${item.storage_key} AND head.size_bytes = ${item.size_bytes})
      RETURNING storage_key, digest, mime_type, size_bytes
    )
    INSERT INTO workspace_file_cleanup(backend, action, storage_key, digest, mime_type, size_bytes)
    SELECT CASE WHEN starts_with(storage_key, 'gcs-v1:') THEN 'gcs' ELSE 'local' END,
      'original', storage_key, digest, mime_type, size_bytes FROM removed`;
  if (count !== 1) throw historyChanged();
}
