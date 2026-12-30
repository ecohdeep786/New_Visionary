import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma } from '@prisma/client';
import { teacherApproval } from '../classroom/teacher-approval';
import { fileScope } from '../file/file-store.sql';

// The separate Computer File schema stops at v106, has no hosted roster and
// only permits adult sharing. Narrow eligibility for that request only.
const adultsOnly = new AsyncLocalStorage<true>();
export const adultFileSharingOnly = <T>(perform: () => T) => adultsOnly.run(true, perform);

/** The caller's active personal workspace is the inbox for personal grants.
 * An organization file stays inside its workspace, even after membership ends.
 * A link must still match the granting item and be active at the time of use.
 */
// Managers can see and renew an expired named permission. Every authority
// check, including inherited access and Classroom preflight, uses liveFileShare.
export const managedFileShare = Prisma.sql`
  s.revoked_at IS NULL AND s.capability IN ('viewer', 'commenter', 'editor')
  AND (s.link_id IS NULL OR (l.id IS NOT NULL AND l.item_id = s.item_id
    AND l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())))`;
export const liveFileShare = Prisma.sql`
  ${managedFileShare} AND (s.expires_at IS NULL OR s.expires_at > clock_timestamp())`;

export const validFileOwner = (owner: Prisma.Sql, workspace: Prisma.Sql) => Prisma.sql`
  EXISTS (SELECT 1 FROM workspaces source_workspace
    WHERE source_workspace.id = ${workspace} AND source_workspace.uid = ${owner} AND source_workspace."isPersonal"
      AND ${fileScope(Prisma.sql`source_workspace.uid`, Prisma.sql`source_workspace.id`)})`;

// Account admission does not confer permission to exchange arbitrary files.
// For minors, a direct grant also needs the corresponding active class.
export const eligibleRecipient = (owner: Prisma.Sql, recipient: Prisma.Sql, link: Prisma.Sql) => Prisma.sql`
  EXISTS (SELECT 1 FROM workspaces receiver WHERE receiver.uid = ${recipient} AND receiver."isPersonal"
    AND ${fileScope(Prisma.sql`receiver.uid`, Prisma.sql`receiver.id`)})
  AND NOT EXISTS (
    SELECT 1 FROM admission_assurances proof
    WHERE proof.uid IN (${owner}, ${recipient}) AND proof.classification = 'minor'
      AND (${link} OR proof."revokedAt" IS NOT NULL OR proof."expiresAt" <= clock_timestamp()
        OR NOT EXISTS (
          SELECT 1 FROM classrooms course
          JOIN classroom_enrollments enrollment ON enrollment.classroom_id = course.id
          WHERE NOT course.archived AND enrollment.status = 'active' AND enrollment.revoked_at IS NULL
            AND ${adultsOnly.getStore() ? Prisma.sql`FALSE` : teacherApproval(Prisma.sql`course.teacher_uid`, Prisma.sql`course.workspace_id`)}
            AND ${fileScope(Prisma.sql`course.teacher_uid`, Prisma.sql`course.workspace_id`)}
            AND ${fileScope(Prisma.sql`enrollment.learner_uid`, Prisma.sql`enrollment.learner_workspace_id`)}
            AND enrollment.learner_uid = proof.uid
            AND course.teacher_uid = CASE WHEN proof.uid = ${owner} THEN ${recipient} ELSE ${owner} END
        ))
  )`;

const grantLevel = (permission: Prisma.Sql) => Prisma.sql`
  CASE ${permission} WHEN 'editor' THEN 2 WHEN 'commenter' THEN 1 ELSE 0 END`;

/** A request is actionable only while the requester remains eligible and
 * still needs the role. Inspect this item's ancestry rather than expanding
 * every requester's entire shared library. The caller must verify manager
 * access separately. The public list uses EXISTS and never projects requests.
 */
export const actionableFileRequests = (itemId: Prisma.Sql) => Prisma.sql`
  SELECT request.* FROM workspace_file_requests request
  JOIN workspace_items requested ON requested.id = request.item_id
  WHERE request.item_id = ${itemId} AND requested.trashed_at IS NULL
    AND request.recipient_uid <> requested.owner_uid
    AND ${validFileOwner(Prisma.sql`requested.owner_uid`, Prisma.sql`requested.workspace_id`)}
    AND ${eligibleRecipient(Prisma.sql`requested.owner_uid`, Prisma.sql`request.recipient_uid`, Prisma.sql`FALSE`)}
    AND NOT EXISTS (
      WITH RECURSIVE chain AS (
        SELECT requested.id, requested.parent_id, requested.trashed_at
        UNION
        SELECT parent.id, parent.parent_id, parent.trashed_at
        FROM workspace_items parent JOIN chain c ON c.parent_id = parent.id
        WHERE parent.workspace_id = requested.workspace_id AND parent.kind = 'folder'
      )
      SELECT 1 FROM chain c WHERE c.trashed_at IS NOT NULL OR EXISTS (
        SELECT 1 FROM workspace_item_shares s LEFT JOIN workspace_item_links l ON l.id = s.link_id
        WHERE s.item_id = c.id AND s.recipient_uid = request.recipient_uid
          AND ${liveFileShare}
          AND ${grantLevel(Prisma.sql`s.capability`)} >= ${grantLevel(Prisma.sql`request.capability`)}
          AND (s.link_id IS NULL OR ${eligibleRecipient(Prisma.sql`requested.owner_uid`, Prisma.sql`request.recipient_uid`, Prisma.sql`TRUE`)})
      )
    )`;

/** One row per reachable item. A stronger grant wins. Same-level ties prefer
 * direct grants over links, then the closest source and stable creation order.
 * A direct item share never reveals a private parent, including its identifier.
 */
export function incomingWorkspaceFiles(uid: Prisma.Sql, workspaceId: Prisma.Sql) {
  return Prisma.sql`
    WITH RECURSIVE inbox AS (
      SELECT ${uid}::text AS actor_uid, ${workspaceId}::text AS actor_workspace
    ), grants AS (
      SELECT i.id AS item_id, i.workspace_id, i.kind, s.id AS share_id, s.item_id AS source_id,
        i.name AS source_name, s.capability, s.link_id IS NOT NULL AS via_link, s.created_at,
        COALESCE(s.expires_at, l.expires_at) AS expires_at, 0 AS distance
      FROM inbox
      JOIN workspace_item_shares s ON s.recipient_uid = inbox.actor_uid
      LEFT JOIN workspace_item_links l ON l.id = s.link_id
      JOIN workspace_items i ON i.id = s.item_id
      WHERE i.trashed_at IS NULL AND i.workspace_id <> inbox.actor_workspace
        AND ${validFileOwner(Prisma.sql`inbox.actor_uid`, Prisma.sql`inbox.actor_workspace`)}
        AND ${validFileOwner(Prisma.sql`i.owner_uid`, Prisma.sql`i.workspace_id`)}
        AND ${eligibleRecipient(Prisma.sql`i.owner_uid`, Prisma.sql`inbox.actor_uid`, Prisma.sql`s.link_id IS NOT NULL`)}
        AND ${liveFileShare}
      UNION ALL
      SELECT child.id, child.workspace_id, child.kind, g.share_id, g.source_id, g.source_name,
        g.capability, g.via_link, g.created_at, g.expires_at, g.distance + 1
      FROM grants g JOIN workspace_items child ON child.parent_id = g.item_id
      WHERE g.kind = 'folder' AND child.workspace_id = g.workspace_id AND child.trashed_at IS NULL
    ), ranked AS (
      SELECT g.*,
        bool_or(distance = 0) OVER (PARTITION BY item_id) AS direct,
        bool_or(distance > 0) OVER (PARTITION BY item_id) AS parent_visible,
        row_number() OVER (PARTITION BY item_id ORDER BY
          ${grantLevel(Prisma.sql`capability`)} DESC,
          via_link, distance, created_at DESC, share_id) AS priority
      FROM grants g
    )
    SELECT * FROM ranked WHERE priority = 1`;
}

/** Classroom preflight uses the same grants as File and never awards access.
 * Values may reference columns of the caller's query. Alias them once before
 * nesting to avoid shadowing outer SQL names in the authority checks.
 */
export function canReadWorkspaceFile(uid: Prisma.Sql, workspaceId: Prisma.Sql, itemId: Prisma.Sql) {
  return Prisma.sql`EXISTS (
    WITH file_check AS (
      SELECT ${uid}::text AS actor_uid, ${workspaceId}::text AS actor_workspace, ${itemId}::uuid AS item_id
    )
    SELECT 1 FROM file_check fc JOIN workspace_items fi ON fi.id = fc.item_id
    WHERE fi.trashed_at IS NULL AND fi.kind = 'file' AND (
      (fi.workspace_id = fc.actor_workspace AND ${fileScope(Prisma.sql`fc.actor_uid`, Prisma.sql`fc.actor_workspace`)})
      OR EXISTS (SELECT 1 FROM (
        ${incomingWorkspaceFiles(Prisma.sql`fc.actor_uid`, Prisma.sql`fc.actor_workspace`)}
      ) granted WHERE granted.item_id = fi.id)
    )
  )`;
}
