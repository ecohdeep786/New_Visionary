import { Prisma } from '@prisma/client';
import { WORKSPACE_FILES_QUOTA_BYTES, workspaceFileConflict } from './workspace-files.contract';

type Tx = Prisma.TransactionClient;
type Total = { current_bytes: number; history_bytes: number; trash_bytes: number };

// Charge logical copies independently, even across workspaces. Within each
// file, restoring or reusing an immutable original adds no new bytes.
export const retainedFiles = (workspace: string) => Prisma.sql`
  WITH files AS (
    SELECT id, storage_key, size_bytes, trashed_at FROM workspace_items
    WHERE workspace_id = ${workspace} AND kind = 'file'
  ), older AS (
    SELECT f.id, r.storage_key, max(r.size_bytes) AS bytes
    FROM files f JOIN workspace_item_revisions r ON r.item_id = f.id
    WHERE r.storage_key IS NOT NULL AND r.storage_key IS DISTINCT FROM f.storage_key
    GROUP BY f.id, r.storage_key
  )
  SELECT f.id, f.trashed_at, f.size_bytes, coalesce(sum(o.bytes), 0)::float8 AS history_bytes
  FROM files f LEFT JOIN older o ON o.id = f.id
  GROUP BY f.id, f.trashed_at, f.size_bytes`;

export async function fileUsage(tx: Tx, workspace: string) {
  const [row] = await tx.$queryRaw<Total[]>`
    SELECT coalesce(sum(size_bytes) FILTER (WHERE trashed_at IS NULL), 0)::float8 AS current_bytes,
      coalesce(sum(history_bytes) FILTER (WHERE trashed_at IS NULL), 0)::float8 AS history_bytes,
      coalesce(sum(size_bytes + history_bytes) FILTER (WHERE trashed_at IS NOT NULL), 0)::float8 AS trash_bytes
    FROM (${retainedFiles(workspace)}) files`;
  const { current_bytes: currentBytes, history_bytes: historyBytes, trash_bytes: trashBytes } = row;
  return {
    currentBytes, historyBytes, trashBytes,
    usedBytes: currentBytes + historyBytes + trashBytes, limitBytes: WORKSPACE_FILES_QUOTA_BYTES,
  };
}

// Called while holding the source workspace owner lock. Check once before
// accepting bytes and again after inspection, immediately before publication.
export async function reserveFileBytes(tx: Tx, workspace: string, size: number, targetId?: string, key?: string | null) {
  if (targetId && key) {
    const [held] = await tx.$queryRaw<{ present: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM workspace_item_revisions WHERE item_id = ${targetId}::uuid AND storage_key = ${key}
      ) AS present`;
    if (held.present) return;
  }
  const { usedBytes, limitBytes } = await fileUsage(tx, workspace);
  if (usedBytes + size > limitBytes)
    throw workspaceFileConflict('storage_quota', 'This workspace does not have enough storage left.');
}
