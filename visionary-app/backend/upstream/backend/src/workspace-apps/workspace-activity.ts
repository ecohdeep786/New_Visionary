import { Prisma } from '@prisma/client';
import { fileScope } from '../file/file-store.sql';
import { incomingWorkspaceFiles, validFileOwner } from '../workspace-files/workspace-files.access';
import type { Actor, WorkspaceAppsAuthority } from './workspace-apps.authority';
import { invalidAppRequest, nativeApps, taskListKind } from './workspace-apps.contract';

const itemApps = { ...nativeApps, tasks: taskListKind };
const apps = new Set([...Object.keys(itemApps), 'files', 'calendar', 'meetings', 'messages']);
const itemKinds = Prisma.join(Object.entries(itemApps).map(([app, kind]) => Prisma.sql`(${app}::text, ${kind}::text)`));

function filters(query: Record<string, unknown>) {
  const { q = '', app = '', limit = '24' } = query;
  if (Object.keys(query).some(key => !['q', 'app', 'limit', 'after'].includes(key))
    || typeof q !== 'string' || q.length > 120 || /[\x00-\x1f\x7f\ud800-\udfff]/u.test(q)
    || typeof app !== 'string' || (app && !apps.has(app))
    || typeof limit !== 'string' || !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit)) {
    throw invalidAppRequest();
  }
  let after: { at: Date; app: string; id: string } | null = null;
  if (query.after !== undefined) {
    if (typeof query.after !== 'string' || query.after.length > 100 || q) throw invalidAppRequest();
    const [time, source, id, ...extra] = query.after.split('~');
    if (extra.length || !/^\d{13}$/.test(time) || !apps.has(source) || (app && source !== app)
      || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) throw invalidAppRequest();
    after = { at: new Date(Number(time)), app: source, id };
  }
  return { q: q.trim(), app, limit: Number(limit), after };
}

type ActivityRow = {
  id: string; app: string; kind: string; name: string; action: string; at: Date;
  list_id: string | null; starts_at: Date | null; shared_folder: boolean;
};

// Keep the newest action attributable to this account, even after collaborators
// have edited the same resource. A title match without an action is searchable
// but never a recent. Use a stable tie break for timestamps with equal precision.
const latest = (actions: Prisma.Sql) => Prisma.sql`
  LEFT JOIN LATERAL (
    SELECT action, happened_at FROM (VALUES ${actions}) AS activity(action, happened_at)
    WHERE happened_at IS NOT NULL ORDER BY happened_at DESC, action LIMIT 1
  ) recent ON TRUE`;

export async function workspaceActivity(
  authority: WorkspaceAppsAuthority, actor: Actor, query: Record<string, unknown>, filesEnabled: boolean,
) {
  const { q, app, limit, after } = filters(query);
  const uid = Prisma.sql`${actor.uid}::text`;
  const workspace = Prisma.sql`${actor.workspaceId}::text`;
  const personal = validFileOwner(uid, workspace);

  return authority.transaction(async tx => {
    await authority.requireWorkspaceRead(tx, actor);
    // Check authority and resolve current titles in the same snapshot. Receipts
    // prove who made an edit when the live row lacks an editor, never access.
    // Scope File by indexed workspace or live grants before collecting actions.
    const rows = await tx.$queryRaw<ActivityRow[]>`
      WITH RECURSIVE incoming AS (${incomingWorkspaceFiles(uid, workspace)}),
      hidden AS (
        SELECT id FROM workspace_items
        WHERE trashed_at IS NOT NULL AND (workspace_id = ${workspace}
          OR workspace_id IN (SELECT workspace_id FROM incoming))
        UNION
        SELECT i.id FROM workspace_items i JOIN hidden h ON h.id = i.parent_id
      ), accessible AS (
        SELECT id FROM workspace_items WHERE workspace_id = ${workspace} AND trashed_at IS NULL
        UNION ALL SELECT item_id FROM incoming
      ), visible AS (
        SELECT i.id, i.workspace_id, i.kind, i.name, i.created_by, i.updated_by,
          i.created_at, i.updated_at, i.current_revision, i.origin_kind, i.origin_id,
          COALESCE(d.app, 'files') AS app
        FROM accessible a JOIN workspace_items i ON i.id = a.id
        LEFT JOIN workspace_native_documents d ON d.item_id = i.id
        WHERE NOT EXISTS (SELECT 1 FROM hidden h WHERE h.id = i.id)
          AND ((d.app, i.kind) IN (${itemKinds})
            OR (${filesEnabled} AND d.item_id IS NULL AND i.kind IN ('folder', 'file', 'shortcut')))
      ), receipts AS (
        SELECT CASE WHEN kind = 'apps.meetings.join' AND "resultJson"->>'state' = 'waiting'
          THEN 'apps.meetings.wait' ELSE kind END AS kind, CASE
          WHEN kind = 'apps.tasks.complete' THEN "resultJson"->'task'->>'id'
          WHEN kind = 'apps.messages.conversation.update' THEN "resultJson"->'conversation'->>'id'
          ELSE "resultJson"->>'id' END AS target,
          -- recordCommand stores CURRENT_TIMESTAMP in a local timestamp column.
          max("committedAt")::timestamptz AS acted_at
        FROM command_results
        WHERE uid = ${uid} AND "workspaceId" = ${workspace} AND status = 'COMMITTED'
          AND kind IN ('apps.tasks.list.create', 'apps.tasks.update', 'apps.tasks.complete',
            'apps.calendar.update', 'apps.messages.conversation.update', 'apps.meetings.join')
        GROUP BY 1, 2
      ), work AS (
        SELECT i.app, i.id, i.kind, i.name, recent.action, recent.happened_at,
          i.updated_at AS changed_at, NULL::uuid AS list_id, NULL::timestamptz AS starts_at
        FROM visible i
        LEFT JOIN workspace_file_opens o ON o.item_id = i.id AND o.uid = ${uid}
        LEFT JOIN workspace_item_stars s ON s.item_id = i.id AND s.uid = ${uid}
        LEFT JOIN receipts l ON l.kind = 'apps.tasks.list.create' AND l.target = i.id::text
        LEFT JOIN LATERAL (
          SELECT max(created_at) FILTER (WHERE revision = 1) AS initial,
            max(created_at) FILTER (WHERE revision > 1 AND created_by = ${uid}) AS saved
          FROM workspace_item_revisions WHERE item_id = i.id
        ) edits ON TRUE
        ${latest(Prisma.sql`
          ('opened', o.opened_at),
          ('starred', s.created_at),
          -- Reading Tasks may initialize a default list without a user command.
          ('created', CASE WHEN i.created_by = ${uid} AND (i.kind <> 'tasklist' OR l.acted_at IS NOT NULL)
            THEN i.created_at END),
          ('updated', edits.saved),
          ('updated', CASE WHEN i.updated_by = ${uid} AND (i.current_revision > 1
            OR i.created_by <> i.updated_by OR i.updated_at > edits.initial) THEN i.updated_at END),
          ('commented', (SELECT max(created_at) FROM workspace_resource_comments
            WHERE item_id = i.id AND author_uid = ${uid})),
          ('submitted', CASE WHEN i.kind = 'form' THEN (SELECT max(submitted_at) FROM workspace_form_responses
            WHERE form_item_id = i.id AND respondent_uid = ${uid}) END)
        `)}
        WHERE (i.kind <> 'shortcut' OR (i.origin_kind = 'shortcut' AND EXISTS (
          SELECT 1 FROM visible target WHERE target.id::text = i.origin_id AND target.kind <> 'shortcut')))
          AND (${Boolean(q)} OR NOT EXISTS (SELECT 1 FROM workspace_file_dismissals d
            WHERE d.uid = ${uid} AND d.workspace_id = ${workspace} AND d.area = 'suggestions' AND d.item_id = i.id))

        UNION ALL
        SELECT 'tasks', t.id, 'task', t.title, recent.action, recent.happened_at, t.updated_at, t.list_item_id, NULL
        FROM visible l JOIN workspace_tasks t ON t.list_item_id = l.id AND t.workspace_id = l.workspace_id
        LEFT JOIN receipts u ON u.kind = 'apps.tasks.update' AND u.target = t.id::text
        LEFT JOIN receipts c ON c.kind = 'apps.tasks.complete' AND c.target = t.id::text
        ${latest(Prisma.sql`
          ('created', CASE WHEN t.created_by = ${uid} THEN t.created_at END),
          ('completed', CASE WHEN t.completed_by = ${uid} THEN t.completed_at END),
          ('updated', u.acted_at),
          ('updated', CASE WHEN t.completed_at IS NULL THEN c.acted_at END)
        `)}
        WHERE l.kind = 'tasklist' AND t.deleted_at IS NULL

        UNION ALL
        SELECT 'calendar', e.id, 'event', e.title, recent.action, recent.happened_at, e.updated_at, NULL, e.starts_at
        FROM workspace_calendar_events e
        LEFT JOIN workspace_event_attendees a ON a.event_id = e.id AND a.uid = ${uid}
        LEFT JOIN receipts r ON r.kind = 'apps.calendar.update' AND r.target = e.id::text
        ${latest(Prisma.sql`
          ('created', CASE WHEN e.created_by = ${uid} THEN e.created_at END),
          ('updated', r.acted_at),
          ('responded', CASE WHEN a.status <> 'invited' THEN a.updated_at END)
        `)}
        WHERE e.workspace_id = ${workspace} OR (a.uid IS NOT NULL AND ${personal}
          AND ${validFileOwner(Prisma.sql`e.created_by`, Prisma.sql`e.workspace_id`)})


        UNION ALL
        SELECT 'meetings', m.id, 'meeting', m.title, recent.action, recent.happened_at, m.updated_at, NULL, NULL
        FROM workspace_meetings m
        LEFT JOIN workspace_meeting_participants p ON p.meeting_id = m.id AND p.uid = ${uid}
        LEFT JOIN receipts j ON j.kind = 'apps.meetings.join' AND j.target = m.id::text
        LEFT JOIN receipts w ON w.kind = 'apps.meetings.wait' AND w.target = m.id::text
        ${latest(Prisma.sql`
          ('created', CASE WHEN m.host_uid = ${uid} THEN m.created_at END),
          ('joined', j.acted_at),
          ('opened', w.acted_at),
          ('updated', CASE WHEN m.host_uid = ${uid} THEN m.ended_at END),
          ('sent', (SELECT max(created_at) FROM workspace_meeting_messages
            WHERE meeting_id = m.id AND author_uid = ${uid}))
        `)}
        WHERE (m.host_uid = ${uid} OR p.uid IS NOT NULL) AND (m.workspace_id = ${workspace}
          OR (${personal} AND ${validFileOwner(Prisma.sql`m.host_uid`, Prisma.sql`m.workspace_id`)}))

        UNION ALL
        SELECT 'messages', c.id, 'conversation', CASE WHEN c.kind = 'direct' THEN 'Direct message' ELSE c.title END,
          recent.action, recent.happened_at, c.updated_at, NULL, NULL
        FROM workspace_conversations c
        JOIN workspace_conversation_members m ON m.conversation_id = c.id AND m.uid = ${uid} AND m.left_at IS NULL
        LEFT JOIN receipts r ON r.kind = 'apps.messages.conversation.update' AND r.target = c.id::text
        LEFT JOIN LATERAL (
          SELECT max(created_at) AS sent_at, max(edited_at) AS edited_at FROM workspace_messages
          WHERE conversation_id = c.id AND author_uid = ${uid} AND deleted_at IS NULL
        ) mine ON TRUE
        ${latest(Prisma.sql`
          ('created', CASE WHEN c.created_by = ${uid} THEN c.created_at END),
          ('updated', r.acted_at),
          ('sent', mine.sent_at),
          ('updated', mine.edited_at),
          -- Sending also marks a conversation as read. Only count a read if
          -- another member wrote after our last message.
          ('opened', CASE WHEN EXISTS (SELECT 1 FROM workspace_messages msg WHERE msg.conversation_id = c.id
            AND msg.author_uid <> ${uid} AND msg.deleted_at IS NULL AND msg.created_at <= m.last_read_at
            AND (mine.sent_at IS NULL OR msg.created_at > mine.sent_at)) THEN m.last_read_at END)
        `)}
        WHERE c.workspace_id = ${workspace}
      )
      SELECT id, app, kind, name, COALESCE(action, 'available') AS action,
        COALESCE(happened_at, changed_at) AS at, list_id, starts_at,
        kind = 'folder' AND EXISTS (SELECT 1 FROM incoming grant_path WHERE grant_path.item_id = work.id) AS shared_folder
      FROM work
      WHERE (${fileScope(uid, workspace)}) AND (${app} = '' OR app = ${app})
        AND ${q ? Prisma.sql`position(lower(${q}) in lower(name)) > 0` : Prisma.sql`happened_at IS NOT NULL`}
        ${after ? Prisma.sql`AND (
          date_trunc('milliseconds', happened_at) < ${after.at}
          OR (date_trunc('milliseconds', happened_at) = ${after.at}
            AND (app, id) > (${after.app}::text, ${after.id}::uuid))
        )` : Prisma.empty}
      ORDER BY ${q ? Prisma.sql`CASE WHEN lower(name) = lower(${q}) THEN 0
        WHEN position(lower(${q}) in lower(name)) = 1 THEN 1 ELSE 2 END,` : Prisma.empty}
        date_trunc('milliseconds', COALESCE(happened_at, changed_at)) DESC, app, id
      LIMIT ${limit + 1}`;

    return {
      items: rows.slice(0, limit).map(row => ({
        id: row.id, app: row.app, kind: row.kind, name: row.name, action: row.action, at: row.at.toISOString(),
        ...(row.shared_folder ? { shared: true } : {}),
        ...(row.list_id ? { listId: row.list_id } : {}),
        ...(row.starts_at ? { startsAt: row.starts_at.toISOString() } : {}),
      })),
      hasMore: rows.length > limit,
    };
  });
}
