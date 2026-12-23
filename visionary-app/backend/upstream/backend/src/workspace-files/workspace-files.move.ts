import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { eligibleRecipient, liveFileShare } from './workspace-files.access';
import { capability, workspaceFileMissing } from './workspace-files.contract';

type Grant = ReturnType<typeof capability>;
type DestinationGrant = { id: string; who: string | null; role: Grant; expiry?: string | null };
type Path = { id: string; parent_id: string | null; stamp: string; side: 'before' | 'after' };
type Share = {
  id: string; item_id: string; recipient_uid: string; recipient_email: string; capability: Grant;
  link_id: string | null; active: boolean; expiry: string | null;
};
type Link = { id: string; item_id: string; capability: Grant; expiry: string | null };
export type MoveTransition = {
  recipientEmail: string; before: Grant | null; after: Grant | null; direct: boolean; viaLink: boolean;
  itemCount: number; includesRoot: boolean;
};
type Snapshot = {
  tree: { id: string; parent_id: string | null; kind: string; stamp: string }[];
  paths: Path[];
  shares: Share[];
  links: Link[];
  assignments: { assignment_id: string; item_id: string; draft_revision: number; current_version: number }[];
  people: MoveTransition[];
};

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Keep the existing destination picker and guarded copies on the same digest.
// Both callers supply grants ordered by UUID, including dormant grants.
export const destinationFingerprint = (root: string, grants: DestinationGrant[]) =>
  hash(['destination', root, grants.map(({ id, who, role, expiry }) => ({ id, who, role, ...(expiry && { expiry }) }))]);

/**
 * Only call for the verified personal owner while holding the workspace lock.
 * Compute both possible trees from a single database snapshot. A grant on a
 * moved node stays attached. A grant on an ancestor applies to only the path
 * that still contains that ancestor. Unredeemed links never invent recipients.
 */
export async function inspectMove(tx: Prisma.TransactionClient, actor: { uid: string; workspaceId: string },
  source: { id: string; parent_id: string | null; updated_at: Date }, parentId: string | null) {
  const scope = Prisma.sql`i.workspace_id = ${actor.workspaceId} AND i.owner_uid = ${actor.uid} AND i.trashed_at IS NULL`;
  const [snapshot] = await tx.$queryRaw<Snapshot[]>`
    WITH RECURSIVE tree AS (
      SELECT i.id, i.parent_id, i.kind, i.updated_at AS stamp FROM workspace_items i
      WHERE i.id = ${source.id}::uuid AND ${scope}
      UNION
      SELECT i.id, i.parent_id, i.kind, i.updated_at FROM workspace_items i JOIN tree t ON t.id = i.parent_id
      WHERE t.kind = 'folder' AND ${scope}
    ), paths AS (
      SELECT start.side, i.id, i.parent_id, i.updated_at AS stamp FROM (
        VALUES ('before', ${source.parent_id}::uuid), ('after', ${parentId}::uuid)
      ) start(side, id) JOIN workspace_items i ON i.id = start.id
      WHERE i.kind = 'folder' AND ${scope}
      UNION
      SELECT p.side, i.id, i.parent_id, i.updated_at FROM paths p JOIN workspace_items i ON i.id = p.parent_id
      WHERE i.kind = 'folder' AND ${scope}
    ), relevant AS (
      SELECT id FROM tree UNION SELECT id FROM paths
    ), shares AS (
      SELECT s.id, s.item_id, s.recipient_uid, s.recipient_email, s.capability, s.link_id, s.expires_at AS expiry,
        (${eligibleRecipient(Prisma.sql`${actor.uid}::text`, Prisma.sql`s.recipient_uid`, Prisma.sql`s.link_id IS NOT NULL`)}) AS active
      FROM relevant r JOIN workspace_item_shares s ON s.item_id = r.id
      LEFT JOIN workspace_item_links l ON l.id = s.link_id WHERE ${liveFileShare}
    ), links AS (
      SELECT l.id, l.item_id, l.capability, l.expires_at AS expiry FROM relevant r
      JOIN workspace_item_links l ON l.item_id = r.id
      WHERE l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())
    ), origins AS (
      SELECT t.id AS item_id, s.id AS grant_id, true AS prior, true AS future
      FROM tree t JOIN shares s ON s.item_id = t.id WHERE s.active
      UNION ALL
      SELECT ${source.id}::uuid, s.id, p.side = 'before', p.side = 'after'
      FROM paths p JOIN shares s ON s.item_id = p.id WHERE s.active
    ), inherited AS (
      SELECT * FROM origins
      UNION ALL
      SELECT t.id, g.grant_id, g.prior, g.future FROM inherited g JOIN tree t ON t.parent_id = g.item_id
    ), per_item AS (
      SELECT g.item_id, s.recipient_uid, max(s.recipient_email) AS email,
        max(array_position(ARRAY['viewer','commenter','editor'], s.capability)) FILTER (WHERE g.prior) AS prior,
        max(array_position(ARRAY['viewer','commenter','editor'], s.capability)) FILTER (WHERE g.future) AS future,
        bool_or(s.link_id IS NULL AND s.item_id = g.item_id) AS direct, bool_or(s.link_id IS NOT NULL) AS linked
      FROM inherited g JOIN shares s ON s.id = g.grant_id GROUP BY g.item_id, s.recipient_uid
    ), transitions AS (
      SELECT max(email) AS "recipientEmail", (ARRAY['viewer','commenter','editor'])[prior] AS "before",
        (ARRAY['viewer','commenter','editor'])[future] AS "after", direct, linked AS "viaLink",
        count(*)::int AS "itemCount", bool_or(item_id = ${source.id}::uuid) AS "includesRoot"
      FROM per_item GROUP BY recipient_uid, prior, future, direct, linked
    ), assignments_using_originals AS (
      SELECT DISTINCT a.id AS assignment_id, i.id AS item_id, a.draft_revision, a.current_version
      FROM classrooms c JOIN assignments a ON a.classroom_id = c.id
      LEFT JOIN assignment_versions v ON v.assignment_id = a.id AND v.version_no = a.current_version
      CROSS JOIN LATERAL jsonb_array_elements(
        (CASE WHEN a.draft_revision IS DISTINCT FROM v.draft_revision THEN a.materials ELSE '[]'::jsonb END)
          || COALESCE(v.materials, '[]'::jsonb)) material
      JOIN tree t ON t.id::text = material->>'content' AND t.kind = 'file'
      JOIN workspace_items i ON i.id = t.id
      WHERE c.teacher_uid = ${actor.uid} AND c.workspace_id = ${actor.workspaceId} AND NOT c.archived
        AND material->>'kind' = 'file' AND i.created_by = ${actor.uid}
        AND i.origin_kind IS NULL AND i.origin_id IS NULL
    )
    SELECT
      (SELECT jsonb_agg(t ORDER BY t.id) FROM tree t) AS tree,
      COALESCE((SELECT jsonb_agg(p ORDER BY p.side, p.id) FROM paths p), '[]') AS paths,
      COALESCE((SELECT jsonb_agg(s ORDER BY s.id) FROM shares s), '[]') AS shares,
      COALESCE((SELECT jsonb_agg(l ORDER BY l.id) FROM links l), '[]') AS links,
      COALESCE((SELECT jsonb_agg(a ORDER BY a.assignment_id, a.item_id) FROM assignments_using_originals a), '[]') AS assignments,
      COALESCE((SELECT jsonb_agg(g ORDER BY g."recipientEmail", g."before", g."after", g.direct, g."viaLink", g."includesRoot", g."itemCount")
        FROM transitions g), '[]') AS people`;
  if (!snapshot?.tree?.length) throw workspaceFileMissing();

  const { tree, paths, shares, links, assignments, people } = snapshot;
  const prior = new Set(paths.filter(path => path.side === 'before').map(path => path.id));
  const future = new Set(paths.filter(path => path.side === 'after').map(path => path.id));
  if ((parentId && !future.has(parentId)) || (source.parent_id && !prior.has(source.parent_id)) ||
      paths.some(path => path.parent_id && !(path.side === 'before' ? prior : future).has(path.parent_id)))
    throw workspaceFileMissing();
  const destination: DestinationGrant[] = [];
  for (const share of shares) {
    if (future.has(share.item_id))
      destination.push({ id: share.id, who: share.recipient_uid, role: share.capability, expiry: share.expiry });
  }
  let gained = 0, lost = 0;
  for (const link of links) {
    if (future.has(link.item_id)) {
      destination.push({ id: link.id, who: null, role: link.capability });
      if (!prior.has(link.item_id)) gained++;
    } else if (prior.has(link.item_id)) lost++;
  }
  destination.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const retained = links.length - gained - lost;

  // Do not serialize the raw snapshot into responses or command receipts. It
  // includes internal identifiers, eligibility and exact microsecond versions.
  return {
    itemId: source.id, parentId, expectedUpdatedAt: source.updated_at.toISOString(),
    audience: destination.length ? destinationFingerprint(parentId, destination) : null,
    sourceAudience: hash(['move-review-v1', actor.uid, actor.workspaceId, source.id, parentId, snapshot]),
    itemCount: tree.length, people, suspendedCount: shares.filter(share => !share.active).length,
    // Moving a shortcut only changes its own grants. Do not probe who can
    // independently open an original, which can be owned by someone else.
    shortcutCount: tree.filter(item => item.kind === 'shortcut').length,
    links: { before: retained + lost, after: retained + gained, gained, lost, retained },
    classworkCount: new Set(assignments.map(row => row.assignment_id)).size,
  };
}
