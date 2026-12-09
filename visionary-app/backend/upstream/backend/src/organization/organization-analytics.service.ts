import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { OrganizationService, type OrganizationScope } from './organization.service';
import { organizationCohortLockKey } from './cohort.service';
import { analyticsConflict, analyticsUnavailable, initialAnalyticsFilters, initialAnalyticsPosition, type AnalyticsCommand,
  type AnalyticsFilter, type AnalyticsPosition, type analyticsQuery } from './organization-analytics.contract';

type Tx = Prisma.TransactionClient;
type Day = { day: string; cohortChanges: number; assigned: number; withdrawn: number };
type Metrics = { activeCohorts: number; activeAssignments: number; cohortMembers: number | null;
  cohortChanges: number; assigned: number; withdrawn: number };
type SnapshotHead = AnalyticsFilter & { id: string; cohortName: string | null; periodStart: Date; capturedAt: Date; sourceRevision: string };
type Snapshot = SnapshotHead & { metrics: Metrics; activity: Day[] };
type Receipt = { version: 1; uid: string; workspaceId: string; commandId: string; revision: number;
  action: AnalyticsCommand['action']; snapshotId: string | null; replayed: boolean };

const historySize = 10;
const daySize = 7;
const dayMilliseconds = 86400000;
const minimumMembers = 5;
const hash = (parts: unknown) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const fields = Prisma.sql`id::text, cohort_id::text AS "cohortId", cohort_name AS "cohortName",
  period_days AS period, source, period_start AS "periodStart", captured_at AS "capturedAt", source_revision AS "sourceRevision"`;
const snapshotHead = (record: SnapshotHead) => ({
  id: record.id, period: record.period, cohortId: record.cohortId, cohortName: record.cohortName, source: record.source,
  periodStart: record.periodStart.toISOString(), capturedAt: record.capturedAt.toISOString(), sourceRevision: record.sourceRevision,
});

export async function verifyOrganizationAnalyticsAccess(tx: Tx) {
  const [result] = await tx.$queryRaw<{ safe: boolean }[]>`
    SELECT has_table_privilege('organization_analytics_snapshots','SELECT')
      AND has_table_privilege('organization_analytics_snapshots','INSERT')
      AND NOT has_table_privilege('organization_analytics_snapshots','DELETE,TRUNCATE,TRIGGER')
      AND NOT has_any_column_privilege('organization_analytics_snapshots','UPDATE')
      AND has_table_privilege('organization_analytics_positions','SELECT')
      AND has_table_privilege('organization_analytics_positions','INSERT')
      AND NOT has_table_privilege('organization_analytics_positions','DELETE,TRUNCATE,TRIGGER')
      AND NOT has_column_privilege('organization_analytics_positions','membership_id','UPDATE')
      AND NOT has_column_privilege('organization_analytics_positions','approval_id','UPDATE')
      AND (SELECT bool_and(has_column_privilege('organization_analytics_positions',name,'UPDATE'))
        FROM (VALUES ('revision'),('snapshot_id'),('detail'),('history_after'),('activity_after')) AS writable(name))
      AND has_table_privilege('organization_cohorts','SELECT')
      AND has_table_privilege('organization_cohort_members','SELECT')
      AND has_table_privilege('organization_curriculum_assignments','SELECT')
      AND (SELECT bool_and(has_column_privilege('audit_events',name,'SELECT'))
        FROM (VALUES ('id'),('workspaceId'),('operation'),('resourceId'),('resourceType'),('outcome'),('createdAt')) AS evidence(name))
      AND (SELECT bool_and(has_column_privilege('audit_events',name,'INSERT'))
        FROM (VALUES ('id'),('uid'),('workspaceId'),('operation'),('actorType'),('actorUid'),('resourceId'),('resourceType'),('outcome')) AS audit(name))
      AND has_column_privilege('command_results','resultJson','SELECT')
      AND has_column_privilege('command_results','resultJson','INSERT') AS safe`;
  if (!result?.safe) throw Error('Organization analytics access is unavailable.');
}

function aggregateDays(from: Date, period: AnalyticsFilter['period'], bins: Day[]) {
  const counted = new Map(bins.map(row => [row.day, row]));
  return Array.from({ length: period }, (_, index) => {
    const day = new Date(from.getTime() + index * dayMilliseconds).toISOString().slice(0, 10);
    const row = counted.get(day);
    return { day, cohortChanges: row?.cohortChanges ?? 0, assigned: row?.assigned ?? 0, withdrawn: row?.withdrawn ?? 0 };
  }).reverse();
}

function activityPage(rows: Day[], after: string | null) {
  const start = after ? rows.findIndex(row => row.day === after) + 1 : 0;
  if (after && (start === 0 || start >= rows.length)) throw analyticsConflict();
  const entries = rows.slice(start, start + daySize);
  return { items: entries, older: start + daySize < rows.length ? entries[entries.length - 1].day : null,
    newer: start > daySize ? rows[start - daySize - 1].day : null, hasNewer: start > 0 };
}

@Injectable()
export class OrganizationAnalyticsService {
  constructor(private readonly config: ConfigService, private readonly organization: OrganizationService) {}

  private approved<T>(uid: string, workspaceId: string, run: (tx: Tx, scope: OrganizationScope) => Promise<T>) {
    if (['DATA_ORGANIZATION_ANALYTICS_ENABLED','DATA_ORGANIZATION_COHORTS_ENABLED','DATA_ORGANIZATION_CURRICULUM_ENABLED']
      .some(flag => this.config.get(flag) !== 'true')) throw analyticsUnavailable();
    return this.organization.withApproval(uid, workspaceId, 'analytics', run);
  }

  private async saved(tx: Tx, scope: OrganizationScope) {
    const [row] = await tx.$queryRaw<(AnalyticsPosition & { revision: number })[]>`
      SELECT revision, snapshot_id::text AS "snapshotId", detail, history_after::text AS "historyAfter",
        to_char(activity_after,'YYYY-MM-DD') AS "activityAfter"
      FROM organization_analytics_positions WHERE membership_id=${scope.membership} AND approval_id=${scope.approval}`;
    return { revision: row?.revision ?? 0, position: row ? { snapshotId: row.snapshotId, detail: row.detail,
      historyAfter: row.historyAfter, activityAfter: row.activityAfter } : initialAnalyticsPosition };
  }

  private async snapshot(tx: Tx, scope: OrganizationScope, id: string) {
    const [row] = await tx.$queryRaw<Snapshot[]>`
      SELECT ${fields}, metrics, activity FROM organization_analytics_snapshots
      WHERE workspace_id=${scope.id} AND approval_id=${scope.approval} AND id=${id}::uuid`;
    if (!row) throw analyticsUnavailable();
    return row;
  }

  private async history(tx: Tx, scope: OrganizationScope, after: string | null) {
    const prior = after ? await this.snapshot(tx, scope, after) : null;
    const rows = await tx.$queryRaw<SnapshotHead[]>`SELECT ${fields} FROM organization_analytics_snapshots
      WHERE workspace_id=${scope.id} AND approval_id=${scope.approval}
        ${prior ? Prisma.sql`AND (captured_at,id)<(${prior.capturedAt},${prior.id}::uuid)` : Prisma.empty}
      ORDER BY captured_at DESC, id DESC LIMIT ${historySize + 1}`;
    return { items: rows.slice(0, historySize).map(snapshotHead), next: rows.length > historySize ? rows[historySize - 1].id : null };
  }

  private async targets(tx: Tx, scope: OrganizationScope, after: string | null) {
    const rows = await tx.$queryRaw<{ id: string; name: string; archived: boolean }[]>`
      SELECT id::text,name,archived_at IS NOT NULL AS archived FROM organization_cohorts
      WHERE workspace_id=${scope.id} ${after ? Prisma.sql`AND id>${after}::uuid` : Prisma.empty} ORDER BY id LIMIT 16`;
    return { items: rows.slice(0,15), next: rows.length > 15 ? rows[14].id : null };
  }

  list(uid: string, workspaceId: string, query: ReturnType<typeof analyticsQuery>, mode: 'analytics' | 'insights') {
    return this.approved(uid, workspaceId, async (tx, scope) => {
      const saved = await this.saved(tx, scope);
      const position = query.position ?? saved.position;
      const current = position.snapshotId ? await this.snapshot(tx, scope, position.snapshotId) : null;
      const filters = current ? { period: current.period, cohortId: current.cohortId, source: current.source } : initialAnalyticsFilters;
      if (query.filters && (query.filters.period !== filters.period || query.filters.cohortId !== filters.cohortId ||
          query.filters.source !== filters.source)) throw analyticsConflict();
      const history = await this.history(tx, scope, position.historyAfter);
      const report = current ? { ...snapshotHead(current), metrics: current.metrics,
        activity: position.detail === 'activity' ? activityPage(current.activity, position.activityAfter) : null } : null;
      return { version: 1, mode, uid, workspaceId, workspaceName: scope.name, revision: saved.revision, position, filters, report,
        history, targets: await this.targets(tx, scope, query.targetAfter), insights: mode === 'insights' && current ? {
          sourceRevision: current.sourceRevision, busiest: current.activity.reduce<Day | null>((peak, row) =>
            row.cohortChanges + row.assigned + row.withdrawn > (peak ? peak.cohortChanges + peak.assigned + peak.withdrawn : 0) ? row : peak, null),
          activityDays: current.activity.filter(row => row.cohortChanges + row.assigned + row.withdrawn > 0).length,
        } : null };
    });
  }

  private async census(tx: Tx, scope: OrganizationScope, selection: AnalyticsFilter) {
    const [row] = await tx.$queryRaw<{
      periodStart: Date; capturedAt: Date; cohortName: string | null; activeCohorts: number; activeAssignments: number;
      cohortMembers: number; bins: Day[];
    }[]>`
      WITH clock AS (SELECT date_trunc('milliseconds',statement_timestamp()) AS at),
      bounds AS (SELECT at,
        (date_trunc('day',at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') - make_interval(days => ${selection.period - 1}::int) AS since
        FROM clock),
      cohorts AS MATERIALIZED (
        SELECT c.id,c.name,c.archived_at FROM organization_cohorts c
        WHERE c.workspace_id=${scope.id} AND (${selection.cohortId}::uuid IS NULL OR c.id=${selection.cohortId}::uuid)),
      membership_total AS (
        SELECT count(DISTINCT m.uid)::int AS value FROM organization_cohort_members l
        JOIN cohorts c ON c.id=l.cohort_id AND c.archived_at IS NULL
        JOIN workspace_memberships m ON m.uid=l.member_uid AND m."workspaceId"=l.workspace_id
        WHERE l.workspace_id=${scope.id} AND m.role IN ('OWNER','ADMIN','MEMBER')
          AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d WHERE d."resourceType"='person' AND d.uid=m.uid)),
      audit_bins AS (
        SELECT to_char(a."createdAt" AT TIME ZONE current_setting('TimeZone') AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
          count(*) FILTER (WHERE category.kind='cohort')::int AS "cohortChanges",
          count(*) FILTER (WHERE category.kind='assign')::int AS assigned,
          count(*) FILTER (WHERE category.kind='withdraw')::int AS withdrawn
        FROM audit_events a
        JOIN (VALUES ('organization.cohort.created','organizationCohort','cohorts','cohort'),
          ('organization.cohort.updated','organizationCohort','cohorts','cohort'),
          ('organization.cohort.archived','organizationCohort','cohorts','cohort'),
          ('organization.cohort.restored','organizationCohort','cohorts','cohort'),
          ('organization.curriculum.assigned','organizationCurriculum','curriculum','assign'),
          ('organization.curriculum.withdrawn','organizationCurriculum','curriculum','withdraw'))
          AS category(action,resource,source,kind) ON category.action=a.operation AND category.resource=a."resourceType"
        CROSS JOIN bounds b
        WHERE a."workspaceId"=${scope.id} AND a.outcome='SUCCESS'
          AND a."createdAt">=(b.since AT TIME ZONE current_setting('TimeZone'))
          AND a."createdAt"<=(b.at AT TIME ZONE current_setting('TimeZone'))
          AND (${selection.source}='all' OR category.source=${selection.source})
          AND (${selection.cohortId}::uuid IS NULL OR
            (category.source='cohorts' AND a."resourceId"=${selection.cohortId}::text) OR
            (category.source='curriculum' AND EXISTS (SELECT 1 FROM organization_curriculum_assignments l
              WHERE l.workspace_id=${scope.id} AND l.cohort_id=${selection.cohortId}::uuid AND l.id::text=a."resourceId")))
        GROUP BY 1)
      SELECT b.since AS "periodStart", b.at AS "capturedAt",
        (SELECT name FROM cohorts WHERE id=${selection.cohortId}::uuid) AS "cohortName",
        (SELECT count(*)::int FROM cohorts WHERE archived_at IS NULL) AS "activeCohorts",
        (SELECT count(*)::int FROM organization_curriculum_assignments a JOIN cohorts c ON c.id=a.cohort_id
          WHERE a.workspace_id=${scope.id} AND a.withdrawn_at IS NULL AND c.archived_at IS NULL) AS "activeAssignments",
        (SELECT value FROM membership_total) AS "cohortMembers",
        coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.day) FROM audit_bins a),'[]'::jsonb) AS bins
      FROM bounds b`;
    if (!row || (selection.cohortId && !row.cohortName)) throw analyticsUnavailable();
    const activity = aggregateDays(row.periodStart, selection.period, row.bins);
    const totals = activity.reduce((sum, item) => ({ cohortChanges: sum.cohortChanges + item.cohortChanges,
      assigned: sum.assigned + item.assigned, withdrawn: sum.withdrawn + item.withdrawn }), { cohortChanges: 0, assigned: 0, withdrawn: 0 });
    const metrics: Metrics = { activeCohorts: row.activeCohorts, activeAssignments: row.activeAssignments,
      cohortMembers: row.cohortMembers >= minimumMembers ? row.cohortMembers : null, ...totals };
    return { cohortName: row.cohortName, periodStart: row.periodStart, capturedAt: row.capturedAt, metrics, activity,
      sourceRevision: hash(['organization-analytics-v1', scope.id, scope.approval, selection, row.cohortName,
        row.periodStart.toISOString(), row.capturedAt.toISOString(), metrics, activity]) };
  }

  private async capture(tx: Tx, scope: OrganizationScope, uid: string, filter: AnalyticsFilter): Promise<AnalyticsPosition> {
    const source = await this.census(tx, scope, filter);
    const id = randomUUID();
    await tx.$executeRaw`INSERT INTO organization_analytics_snapshots
        (id,workspace_id,approval_id,cohort_id,cohort_name,period_days,source,period_start,captured_at,source_revision,metrics,activity)
      VALUES (${id}::uuid,${scope.id},${scope.approval},${filter.cohortId}::uuid,${source.cohortName},${filter.period},${filter.source},
        ${source.periodStart},${source.capturedAt},${source.sourceRevision},${JSON.stringify(source.metrics)}::jsonb,${JSON.stringify(source.activity)}::jsonb)`;
    await tx.$executeRaw`INSERT INTO audit_events(id,uid,"workspaceId",operation,"actorType","actorUid","resourceType","resourceId",outcome)
      VALUES (${randomUUID()},${uid},${scope.id},'organization.analytics.captured','user',${uid},'organizationAnalytics',${id},'SUCCESS')`;
    return { ...initialAnalyticsPosition, snapshotId: id };
  }

  private async verifyPosition(tx: Tx, scope: OrganizationScope, position: AnalyticsPosition) {
    if (position.snapshotId) {
      const snapshot = await this.snapshot(tx, scope, position.snapshotId);
      if (position.activityAfter) activityPage(snapshot.activity, position.activityAfter);
    }
    if (position.historyAfter) await this.snapshot(tx, scope, position.historyAfter);
    return position;
  }

  command(uid: string, workspaceId: string, command: AnalyticsCommand) {
    return this.approved(uid, workspaceId, async (tx, scope): Promise<Receipt> => {
      const kind = 'organization.analytics.' + command.action;
      const key = 'org-analytics-v1-' + hash([uid, scope.id, command.commandId]);
      const payloadDigest = hash([scope.membership, scope.approval, command]);
      const revision = command.expectedRevision + 1;
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${organizationCohortLockKey(scope.id)},0))`;
      const prior = await tx.commandResult.findUnique({ where: { commandId: key },
        select: { uid: true, workspaceId: true, kind: true, status: true, payloadDigest: true, revision: true, resultJson: true } });
      if (prior) {
        const value = prior.resultJson as Receipt | null;
        if (prior.uid !== uid || prior.workspaceId !== scope.id || prior.kind !== kind || prior.payloadDigest !== payloadDigest ||
            prior.status !== 'COMMITTED' || prior.revision !== revision || value?.version !== 1 || value.uid !== uid ||
            value.workspaceId !== workspaceId || value.commandId !== command.commandId || value.action !== command.action ||
            value.revision !== revision) throw analyticsConflict();
        return { ...value, replayed: true };
      }
      if ((await this.saved(tx, scope)).revision !== command.expectedRevision) throw analyticsConflict();
      const position = command.action === 'capture' ? await this.capture(tx, scope, uid, command.filters) :
        await this.verifyPosition(tx, scope, command.position);
      await tx.$executeRaw`INSERT INTO organization_analytics_positions(membership_id,approval_id,revision,snapshot_id,detail,history_after,activity_after)
        VALUES (${scope.membership},${scope.approval},${revision},${position.snapshotId}::uuid,${position.detail},
          ${position.historyAfter}::uuid,${position.activityAfter}::date)
        ON CONFLICT (membership_id,approval_id) DO UPDATE SET revision=EXCLUDED.revision, snapshot_id=EXCLUDED.snapshot_id,
          detail=EXCLUDED.detail, history_after=EXCLUDED.history_after, activity_after=EXCLUDED.activity_after`;
      const result: Receipt = { version: 1, uid, workspaceId, revision, commandId: command.commandId, action: command.action,
        snapshotId: position.snapshotId, replayed: false };
      await tx.commandResult.create({ select: { id: true }, data: { uid, workspaceId, commandId: key, kind, status: 'COMMITTED',
        payloadDigest, revision, committedAt: new Date(), resultJson: result } });
      return result;
    });
  }
}
