import type { Prisma } from '@prisma/client';
import type { LibrarySourceOwners, WorkspaceNavigationNode } from './sql-publication-authority';

const kinds = ['stage','board','grade','source','subject'];
const identifier = /^[A-Za-z0-9_:.~-]{1,180}$/;
const text = (value: unknown) => typeof value==='string' && !!value.trim() && value.length<=256;
const integer = (value: number) => Number.isInteger(value) && value>=0 && value<=2147483647;

/** Apply only the taxonomy owner's revisions. Publishers can request a lookup by ID. */
export async function syncLibraryNavigation(tx: Prisma.TransactionClient, owners: Pick<LibrarySourceOwners,'workspaceNavigation'>,
  workspaceId: string, ids: readonly string[]) {
  const wanted = new Set(ids);
  const verified = new Map<string,WorkspaceNavigationNode>();
  const rows = await owners.workspaceNavigation(workspaceId,[...wanted]);
  for (const row of rows) {
    if (row.workspaceId!==workspaceId || !wanted.has(row.id) || verified.has(row.id) || !identifier.test(row.id) || row.id.startsWith('content:') ||
        !kinds.includes(row.kind) || (row.kind==='stage' ? row.parentId!==null : typeof row.parentId!=='string' || !identifier.test(row.parentId)) ||
        !integer(row.revision) || !integer(row.position) || !text(row.title) || !text(row.approvalRef) || typeof row.available!=='boolean') {
      throw Error('Unverified workspace navigation.');
    }
    verified.set(row.id,row);
  }
  if (verified.size!==wanted.size) throw Error('Reviewed workspace navigation is required.');
  for (const row of verified.values()) {
    const changed = await tx.$executeRaw`INSERT INTO library_navigation(workspace_id,id,parent_id,kind,title,position,revision,available,approval_ref)
      VALUES (${workspaceId},${row.id},${row.parentId},${row.kind},${row.title},${row.position},${row.revision},${row.available},${row.approvalRef})
      ON CONFLICT(workspace_id,id) DO UPDATE SET parent_id=excluded.parent_id,kind=excluded.kind,title=excluded.title,
        position=excluded.position,revision=excluded.revision,available=excluded.available,approval_ref=excluded.approval_ref
      WHERE library_navigation.revision<excluded.revision`;
    if (changed) continue;
    const [existing] = await tx.$queryRaw<{matches:boolean}[]>`SELECT (parent_id IS NOT DISTINCT FROM ${row.parentId}::text AND
      kind=${row.kind} AND title=${row.title} AND position=${row.position} AND revision=${row.revision} AND available=${row.available}
      AND approval_ref=${row.approvalRef}) AS matches FROM library_navigation WHERE workspace_id=${workspaceId} AND id=${row.id}`;
    if (!existing?.matches) throw Error('Workspace navigation changed. Read its current approval.');
  }
  return verified;
}
