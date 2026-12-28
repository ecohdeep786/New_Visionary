import { Prisma } from '@prisma/client';
import { eligibleRecipient, liveFileShare } from './workspace-files.access';
import { FilePeople } from './workspace-files.contract';

export type FileSearch = {
  people: FilePeople;
  title: string;
  recursive: boolean;
  starred: boolean;
  paths: boolean;
  unresolved: boolean;
};

export function descendantOf(workspace: string, folder: string) {
  return Prisma.sql`i.id IN (
    WITH RECURSIVE subtree AS (
      SELECT id, kind FROM workspace_items
      WHERE workspace_id = ${workspace} AND parent_id = ${folder}::uuid AND trashed_at IS NULL
      UNION
      SELECT child.id, child.kind FROM workspace_items child JOIN subtree node ON child.parent_id = node.id
      WHERE node.kind = 'folder' AND child.workspace_id = ${workspace} AND child.trashed_at IS NULL
    )
    SELECT id FROM subtree
  )`;
}

// Only a personal owner can ask who has access to their items. Expand
// active outgoing grants once, including inherited access and live links.
// Never reveal a peer of a shared item, even to another editor.
function outgoing(actor: { uid: string; workspaceId: string }, person: FilePeople) {
  return Prisma.sql`i.id IN (
    WITH RECURSIVE given AS (
      SELECT root.id, root.kind FROM workspace_item_shares s
      JOIN workspace_items root ON root.id = s.item_id
      LEFT JOIN workspace_item_links l ON l.id = s.link_id
      WHERE root.workspace_id = ${actor.workspaceId} AND root.owner_uid = ${actor.uid}
        AND root.trashed_at IS NULL AND ${liveFileShare}
        ${person.to ? Prisma.sql`AND s.recipient_uid = ${person.to}` : Prisma.empty}
        ${person.from ? Prisma.sql`AND s.created_by = ${person.from}` : Prisma.empty}
        AND ${eligibleRecipient(Prisma.sql`root.owner_uid`, Prisma.sql`s.recipient_uid`, Prisma.sql`s.link_id IS NOT NULL`)}
      UNION
      SELECT child.id, child.kind FROM given g JOIN workspace_items child ON child.parent_id = g.id
      WHERE g.kind = 'folder' AND child.workspace_id = ${actor.workspaceId} AND child.trashed_at IS NULL
    )
    SELECT id FROM given
  )`;
}

export function searchPredicates(actor: { uid: string; workspaceId: string }, personalOwner: boolean, search: FileSearch) {
  if (search.unresolved) return Prisma.sql`AND FALSE`;
  const clauses: Prisma.Sql[] = [];
  const { owner, creator, from, to } = search.people;
  if (owner) clauses.push(Prisma.sql`i.owner_uid = ${owner}`);
  if (creator) clauses.push(Prisma.sql`i.created_by = ${creator}`);
  if (search.starred) clauses.push(Prisma.sql`EXISTS (
    SELECT 1 FROM workspace_item_stars st WHERE st.item_id = i.id AND st.uid = ${actor.uid}
  )`);
  if (from === actor.uid || (to && to !== actor.uid)) {
    if (!personalOwner || to === actor.uid || (from && from !== actor.uid)) return Prisma.sql`AND FALSE`;
    clauses.push(outgoing(actor, search.people));
  } else if (from || to) {
    // Use the effective incoming share, with its access and expiry checks.
    clauses.push(Prisma.sql`incoming.item_id IS NOT NULL`);
    if (from) clauses.push(Prisma.sql`EXISTS (
      SELECT 1 FROM workspace_item_shares source
      WHERE source.id = incoming.share_id AND source.created_by = ${from}
    )`);
  }
  return clauses.length ? Prisma.sql`AND ${Prisma.join(clauses, ' AND ')}` : Prisma.empty;
}

// Disambiguate folders with the same name. Walk upward only while each
// parent is itself visible. Never expose a hidden parent's name or id.
export function folderPath(workspace: string) {
  return Prisma.sql`, ARRAY(
    WITH RECURSIVE path AS (
      SELECT i.id, i.parent_id, i.name, 0 AS depth, ARRAY[i.id] AS visited
      UNION ALL
      SELECT p.id, p.parent_id, p.name, path.depth + 1, path.visited || p.id
      FROM path JOIN workspace_items p ON p.id = path.parent_id
      WHERE p.workspace_id = i.workspace_id AND p.trashed_at IS NULL AND p.kind = 'folder'
        AND NOT p.id = ANY(path.visited)
        AND (p.workspace_id = ${workspace} OR EXISTS (SELECT 1 FROM available a WHERE a.item_id = p.id))
    )
    SELECT name FROM path WHERE depth > 0 ORDER BY depth DESC
  ) AS parent_names`;
}
