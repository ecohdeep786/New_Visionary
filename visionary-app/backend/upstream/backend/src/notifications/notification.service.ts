import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { classHostAuthority, enrollmentAuthority, type SubmissionRow } from '../classroom/classroom-scope';
import { initialInbox, updateMissing, type InboxFilter, type InboxPosition } from './account-updates.contract';
import { AccountUpdatesStore, readPosition, type UpdatesTx } from './account-updates.store';
import type { ClassroomNotificationKind } from './classroom-notifications';

export type NotificationActor = { uid: string; role: 'learner' | 'teacher' | null };
type NoticeRow = {
  id: string; kind: ClassroomNotificationKind; workspace_id: string; class_id: string; class_name: string;
  assignment_id: string; assignment_title: string; submission_id: string; submission_revision: number;
  current_revision: number; state: SubmissionRow['state']; created_at: Date; read_at: Date | null;
};
const pageSize = 20;
const account = (uid: string) => ({ version: 1, uid });

function visible(actor: NotificationActor) {
  return Prisma.sql`FROM notifications n
    JOIN submissions s ON s.id=n.submission_id
    JOIN classrooms c ON c.id=s.classroom_id
    JOIN classroom_enrollments e ON e.classroom_id=c.id AND e.learner_uid=s.learner_uid
      AND e.learner_workspace_id=s.learner_workspace_id AND e.status='active' AND e.revoked_at IS NULL
    JOIN submission_revisions r ON r.submission_id=n.submission_id AND r.revision_no=n.submission_revision
    JOIN assignment_versions v ON v.assignment_id=r.assignment_id AND v.version_no=r.assignment_version
    LEFT JOIN notification_reads d ON d.notification_id=n.id AND d.uid=n.uid
    WHERE n.uid=${actor.uid} AND (${classHostAuthority}) AND (${enrollmentAuthority})
      AND ((${actor.role}::text='teacher' AND n.kind='classwork_submitted'
        AND n.uid=c.teacher_uid AND n.workspace_id=c.workspace_id)
        OR (${actor.role}::text='learner' AND n.kind<>'classwork_submitted'
        AND n.uid=s.learner_uid AND n.workspace_id=s.learner_workspace_id))`;
}

async function anchor(tx: UpdatesTx, scope: Prisma.Sql, id: string) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT n.id ${scope} AND n.id=${id}::uuid`;
  return row?.id;
}

async function counts(tx: UpdatesTx, scope: Prisma.Sql) {
  const [result] = await tx.$queryRaw<{ unread: number; through: string | null }[]>`
    WITH visible AS (SELECT n.id,n.created_at,d.read_at ${scope})
    SELECT (SELECT count(*)::integer FROM visible WHERE read_at IS NULL) AS unread,
      (SELECT id FROM visible ORDER BY created_at DESC,id DESC LIMIT 1) AS through`;
  return result;
}

function present(row: NoticeRow) {
  const target = new URLSearchParams({ assignment: row.assignment_id, submission: row.submission_id });
  if (row.kind === 'classwork_submitted') target.set('tab', row.state === 'submitted' ? 'review' : 'gradebook');
  else target.set('step', row.kind === 'classwork_returned' && row.state === 'returned' &&
    row.current_revision === row.submission_revision ? 'revise' : 'review');
  return { id: row.id, kind: row.kind, workspaceId: row.workspace_id, className: row.class_name,
    assignmentTitle: row.assignment_title, href: `/dashboard/class/${row.class_id}?${target}`,
    createdAt: row.created_at.toISOString(), readAt: row.read_at?.toISOString() ?? null };
}

@Injectable()
export class NotificationService {
  constructor(private readonly store: AccountUpdatesStore) {}

  summary(actor: NotificationActor) {
    return this.store.scoped(actor.uid, async tx => ({
      ...account(actor.uid), ...await counts(tx, visible(actor)),
    }));
  }

  inbox(actor: NotificationActor, query: { filter: InboxFilter | null; after: string | null }) {
    return this.store.scoped(actor.uid, async tx => {
      const scope = visible(actor);
      const stored = await readPosition(tx, actor.uid, 'notifications', initialInbox);
      // An account bookmark can outlive the enrollment or teacher approval.
      // Keep the revision for the next save but never send an inaccessible ID.
      const cursor = stored.position.after;
      const saved = cursor && !await anchor(tx, scope, cursor)
        ? { revision: stored.revision, position: { ...initialInbox, filter: stored.position.filter } }
        : stored;
      const filter = query.filter ?? saved.position.filter;
      const after = query.after ? await anchor(tx, scope, query.after) ?? null
        : query.filter === null ? saved.position.after : null;
      const rows = await tx.$queryRaw<NoticeRow[]>`
        SELECT n.id,n.kind,n.workspace_id,c.id AS class_id,c.name AS class_name,
          r.assignment_id,v.title AS assignment_title,n.submission_id,n.submission_revision,
          s.current_revision,s.state,n.created_at,d.read_at
        ${scope}
        ${filter === 'unread' ? Prisma.sql`AND d.read_at IS NULL` : Prisma.empty}
        ${after ? Prisma.sql`AND (n.created_at,n.id) < (SELECT created_at,id FROM notifications WHERE id=${after}::uuid AND uid=${actor.uid})` : Prisma.empty}
        ORDER BY n.created_at DESC,n.id DESC LIMIT ${pageSize + 1}`;
      return { ...account(actor.uid), ...await counts(tx, scope), saved, page: { filter, after },
        items: rows.slice(0, pageSize).map(present), next: rows.length > pageSize ? rows[pageSize - 1].id : null };
    });
  }

  mark(actor: NotificationActor, id: string, input: { commandId: string }) {
    return this.store.command(actor.uid, 'notification_read', id, input, async tx => {
      await tx.$executeRaw`INSERT INTO notification_reads(notification_id,uid) VALUES (${id}::uuid,${actor.uid})
        ON CONFLICT(notification_id,uid) DO NOTHING`;
      return { id };
    }, async tx => {
      if (!await anchor(tx, visible(actor), id)) throw updateMissing();
    });
  }

  markAll(actor: NotificationActor, input: { commandId: string; through: string }) {
    const scope = visible(actor);
    return this.store.command(actor.uid, 'notifications_read_all', null, input, async tx => {
      await tx.$executeRaw`
        INSERT INTO notification_reads(notification_id,uid)
        SELECT n.id,n.uid ${scope} AND d.read_at IS NULL
          AND (n.created_at,n.id) <= (SELECT created_at,id FROM notifications WHERE id=${input.through}::uuid AND uid=${actor.uid})
        ON CONFLICT(notification_id,uid) DO NOTHING`;
      return { id: input.through };
    }, async tx => {
      if (!await anchor(tx, scope, input.through)) throw updateMissing();
    });
  }

  position(actor: NotificationActor, input: { commandId: string; expectedRevision: number; position: InboxPosition }) {
    return this.store.savePosition(actor.uid, 'notifications', input, initialInbox, async tx => {
      if (input.position.after && !await anchor(tx, visible(actor), input.position.after)) throw updateMissing();
    });
  }
}
