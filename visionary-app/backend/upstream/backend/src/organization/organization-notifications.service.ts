import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { OrganizationService, type OrganizationScope } from './organization.service';
import { firstNotificationView, notificationsUnavailable, notificationViewChanged,
  type NotificationCommand, type NotificationSection, type NotificationView } from './organization-notifications.contract';

type Tx = Prisma.TransactionClient;
type SavedView = { revision: number; position: NotificationView };
type NotificationRow = { id: string; operation: string; section: NotificationSection; targetId: string; subject: string | null;
  createdAt: Date; readAt: Date | null };
type Receipt = { version: 1; uid: string; workspaceId: string; commandId: string; action: NotificationCommand['action'];
  revision: number | null; replayed: boolean };
const limit = 20;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const record = (row: NotificationRow) => ({
  ...row, createdAt: row.createdAt.toISOString(), readAt: row.readAt?.toISOString() ?? null,
});
const samePage = (a: NotificationView, b: NotificationView) =>
  a.filter === b.filter && a.after === b.after && a.selectedId === b.selectedId;

const noticeColumns = Prisma.sql`n.id,n.operation,n.section,n.target_id AS "targetId",
  n.created_at AT TIME ZONE current_setting('TimeZone') AS "createdAt", r.read_at AS "readAt",
  CASE n.section WHEN 'cohorts' THEN (SELECT c.name FROM organization_cohorts c
      WHERE c.workspace_id=n.workspace_id AND c.id::text=n.target_id)
    WHEN 'curriculum' THEN (SELECT a.topic_title FROM organization_curriculum_assignments a
      WHERE a.workspace_id=n.workspace_id AND a.id::text=n.target_id)
    ELSE NULL END AS subject`;

export async function verifyOrganizationNotificationsAccess(tx: Tx) {
  const [result] = await tx.$queryRaw<{ safe: boolean }[]>`
    SELECT strpos(pg_get_viewdef(to_regclass('organization_notifications')), 'workspace.membership.revoked') > 0
      AND has_table_privilege('organization_notifications','SELECT')
      AND NOT has_any_column_privilege('organization_notifications','INSERT,UPDATE')
      AND NOT has_table_privilege('organization_notifications','DELETE,TRUNCATE,TRIGGER')
      AND has_table_privilege('organization_notification_reads','SELECT')
      AND NOT has_table_privilege('organization_notification_reads','INSERT,DELETE,TRUNCATE,TRIGGER')
      AND NOT has_any_column_privilege('organization_notification_reads','UPDATE')
      AND NOT has_column_privilege('organization_notification_reads','read_at','INSERT')
      AND (SELECT bool_and(has_column_privilege('organization_notification_reads',name,'INSERT'))
        FROM (VALUES ('membership_id'),('approval_id'),('event_id')) AS receipt(name))
      AND has_table_privilege('organization_notification_positions','SELECT')
      AND has_table_privilege('organization_notification_positions','INSERT')
      AND NOT has_table_privilege('organization_notification_positions','DELETE,TRUNCATE,TRIGGER')
      AND NOT has_column_privilege('organization_notification_positions','membership_id','UPDATE')
      AND NOT has_column_privilege('organization_notification_positions','approval_id','UPDATE')
      AND (SELECT bool_and(has_column_privilege('organization_notification_positions',name,'UPDATE'))
        FROM (VALUES ('revision'),('filter'),('after_id'),('selected_id'),('scroll_top')) AS editable(name))
      AND (SELECT bool_and(has_column_privilege('audit_events',name,'SELECT'))
        FROM (VALUES ('id'),('workspaceId'),('operation'),('resourceType'),('resourceId'),('outcome'),('createdAt')) AS feed(name))
      AND has_column_privilege('institution_approvals','approvedAt','SELECT')
      AND has_column_privilege('organization_cohorts','name','SELECT')
      AND has_column_privilege('organization_curriculum_assignments','topic_title','SELECT')
      AND has_column_privilege('command_results','resultJson','SELECT')
      AND has_column_privilege('command_results','resultJson','INSERT') AS safe`;
  if (!result?.safe) throw Error('Organization notification access is unavailable.');
}

@Injectable()
export class OrganizationNotificationsService {
  constructor(private readonly config: ConfigService, private readonly organization: OrganizationService) {}

  private approved<T>(uid: string, workspaceId: string, run: (tx: Tx, scope: OrganizationScope) => Promise<T>) {
    if (this.config.get('DATA_ORGANIZATION_NOTIFICATIONS_ENABLED') !== 'true') throw notificationsUnavailable();
    return this.organization.withApproval(uid, workspaceId, 'workspace', run);
  }

  private visible(scope: OrganizationScope) {
    const cohorts = this.config.get('DATA_ORGANIZATION_COHORTS_ENABLED') === 'true';
    const curriculum = cohorts && this.config.get('DATA_ORGANIZATION_CURRICULUM_ENABLED') === 'true';
    const analytics = curriculum && this.config.get('DATA_ORGANIZATION_ANALYTICS_ENABLED') === 'true';
    const billing = scope.role === 'OWNER' && this.config.get('DATA_ORGANIZATION_SEAT_REQUESTS_ENABLED') === 'true';
    return Prisma.sql`FROM organization_notifications n
      JOIN institution_approvals a ON a.id=${scope.approval} AND a."workspaceId"=n.workspace_id
      LEFT JOIN organization_notification_reads r
        ON r.membership_id=${scope.membership} AND r.approval_id=a.id AND r.event_id=n.id
      WHERE n.workspace_id=${scope.id} AND n.created_at>=a."approvedAt"
        AND (n.section='people' OR n.section='cohorts' AND ${cohorts}
          OR n.section='curriculum' AND ${curriculum} OR n.section='analytics' AND ${analytics}
          OR n.section='billing' AND ${billing})`;
  }

  private async saved(tx: Tx, scope: OrganizationScope): Promise<SavedView> {
    const [row] = await tx.$queryRaw<(NotificationView & { revision: number })[]>`
      SELECT revision,filter,after_id AS after,selected_id AS "selectedId",scroll_top AS "scrollTop"
      FROM organization_notification_positions WHERE membership_id=${scope.membership} AND approval_id=${scope.approval}`;
    if (!row) return { revision: 0, position: firstNotificationView };
    const { revision, ...position } = row;
    return { revision, position };
  }

  private async exists(tx: Tx, visible: Prisma.Sql, id: string) {
    const [result] = await tx.$queryRaw<{ id: string }[]>`SELECT n.id ${visible} AND n.id=${id}`;
    return Boolean(result);
  }

  private async counts(tx: Tx, visible: Prisma.Sql) {
    const [result] = await tx.$queryRaw<{ unread: number; through: string | null }[]>`
      SELECT (SELECT count(*)::int ${visible} AND r.read_at IS NULL) AS unread,
        (SELECT n.id ${visible} ORDER BY n.created_at DESC,n.id DESC LIMIT 1) AS through`;
    return result;
  }

  summary(uid: string, workspaceId: string) {
    return this.approved(uid, workspaceId, async (tx, scope) =>
      ({ version: 1, uid, workspaceId, ...await this.counts(tx, this.visible(scope)) }));
  }

  async homeUnread(tx: Tx, scope: OrganizationScope) {
    if (this.config.get('DATA_ORGANIZATION_NOTIFICATIONS_ENABLED') !== 'true') return null;
    return (await this.counts(tx, this.visible(scope))).unread;
  }

  list(uid: string, workspaceId: string, view: NotificationView | null) {
    return this.approved(uid, workspaceId, async (tx, scope) => {
      const saved = await this.saved(tx, scope);
      const current = !view || samePage(view, saved.position) ? saved.position : view;
      const visible = this.visible(scope);
      const boundary = current.after && await this.exists(tx, visible, current.after);
      if (view?.after && !boundary) throw notificationViewChanged();
      const [selected] = current.selectedId ? await tx.$queryRaw<NotificationRow[]>`
        SELECT ${noticeColumns} ${visible} AND n.id=${current.selectedId}` : [];
      if (view?.selectedId && !selected) throw notificationsUnavailable();
      const recovered = Boolean(current.after && !boundary || current.selectedId && !selected);
      const page = recovered ? { ...current, after: boundary ? current.after : null, selectedId: selected?.id ?? null, scrollTop: 0 } : current;
      const rows = await tx.$queryRaw<NotificationRow[]>`
        SELECT ${noticeColumns} ${visible}
          ${page.filter === 'unread' ? Prisma.sql`AND r.read_at IS NULL` : Prisma.empty}
          ${page.after ? Prisma.sql`AND (n.created_at,n.id) < (SELECT created_at,id FROM organization_notifications
            WHERE id=${page.after} AND workspace_id=${scope.id})` : Prisma.empty}
        ORDER BY n.created_at DESC,n.id DESC LIMIT ${limit + 1}`;
      return { version: 1, uid, workspaceId, workspaceName: scope.name, ...await this.counts(tx, visible), saved,
        page, recovered, selected: selected ? record(selected) : null, items: rows.slice(0,limit).map(record),
        next: rows.length > limit ? rows[limit - 1].id : null };
    });
  }

  private async read(tx: Tx, scope: OrganizationScope, visible: Prisma.Sql, id: string, all: boolean) {
    if (!await this.exists(tx, visible, id)) throw notificationsUnavailable();
    const through = all ? Prisma.sql`(n.created_at,n.id) <= (SELECT created_at,id FROM organization_notifications
      WHERE id=${id} AND workspace_id=${scope.id})` : Prisma.sql`n.id=${id}`;
    await tx.$executeRaw`INSERT INTO organization_notification_reads(membership_id,approval_id,event_id)
      SELECT ${scope.membership},${scope.approval},n.id ${visible} AND r.read_at IS NULL AND ${through}
      ON CONFLICT(membership_id,approval_id,event_id) DO NOTHING`;
  }

  command(uid: string, workspaceId: string, command: NotificationCommand) {
    return this.approved(uid, workspaceId, async (tx, scope): Promise<Receipt> => {
      const key = 'org-notifications-v1-' + digest([uid, scope.id, command.commandId]);
      const payloadDigest = digest([scope.membership, scope.approval, command]);
      const kind = 'organization.notifications.' + command.action;
      const revision = 'expectedRevision' in command ? command.expectedRevision + 1 : null;
      const receiptRevision = revision ?? 1;
      const visible = this.visible(scope);
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'org-notifications:' + scope.membership},0))`;
      const prior = await tx.commandResult.findUnique({ where: { commandId: key },
        select: { uid: true, workspaceId: true, kind: true, status: true, payloadDigest: true, revision: true } });
      const response: Receipt = { version: 1, uid, workspaceId, commandId: command.commandId, action: command.action, revision, replayed: Boolean(prior) };
      if (prior) {
        if (prior.uid !== uid || prior.workspaceId !== workspaceId || prior.kind !== kind || prior.status !== 'COMMITTED' ||
            prior.payloadDigest !== payloadDigest || prior.revision !== receiptRevision) throw notificationViewChanged();
        return response;
      }
      if (command.action === 'read' || command.action === 'read-all') {
        await this.read(tx, scope, visible, command.action === 'read' ? command.eventId : command.through, command.action === 'read-all');
      } else {
        const { after, selectedId, filter, scrollTop } = command.position;
        if ((await this.saved(tx, scope)).revision !== command.expectedRevision) throw notificationViewChanged();
        if (after && !await this.exists(tx, visible, after)) throw notificationViewChanged();
        if (command.action === 'open' && selectedId) await this.read(tx, scope, visible, selectedId, false);
        else if (selectedId && !await this.exists(tx, visible, selectedId)) throw notificationsUnavailable();
        await tx.$executeRaw`INSERT INTO organization_notification_positions
          (membership_id,approval_id,revision,filter,after_id,selected_id,scroll_top)
          VALUES(${scope.membership},${scope.approval},${revision},${filter},${after},${selectedId},${scrollTop})
          ON CONFLICT(membership_id,approval_id) DO UPDATE SET revision=EXCLUDED.revision,filter=EXCLUDED.filter,
            after_id=EXCLUDED.after_id,selected_id=EXCLUDED.selected_id,scroll_top=EXCLUDED.scroll_top`;
      }
      await tx.commandResult.create({ select: { id: true }, data: { uid, workspaceId, commandId: key, kind,
        status: 'COMMITTED', payloadDigest, revision: receiptRevision, committedAt: new Date(), resultJson: response } });
      return response;
    });
  }
}
