import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { GoogleAuth } from 'google-auth-library';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { workspaceCloudSqlTarget } from '../workspaces/workspace-sql-target';
import { GcsPrivateJsonExports, maxOrganizationExportBytes, type PrivacyExportStorage } from '../privacycore/privacy-export.gcs';
import type { ExportArtifact } from '../privacycore/privacy-jobs.store';
import { OrganizationService, type OrganizationScope } from './organization.service';
import { exportConflict, exportQueueFull, exportUnavailable, organizationExportsEnabled, reportBytes, reportExportId,
  type PinnedReport, type reportExportCommand } from './organization-export.contract';

type Tx = Prisma.TransactionClient;
type Job = { id: string; snapshotId: string; sourceRevision: string; state: 'queued' | 'processing' | 'ready' | 'failed' | 'expired';
  requestedAt: Date; updatedAt: Date; downloadUntil: Date | null; generation: string | null; digest: string | null; size: number | null };
type Claim = { id: string; uid: string; workspaceId: string; membership: string; approval: string; snapshotId: string;
  sourceRevision: string; attempt: number; lease: string };
const hash = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');
const historyFields = Prisma.sql`e.id,e.snapshot_id::text AS "snapshotId",e.source_revision AS "sourceRevision",
  CASE WHEN e.state='ready' AND e.download_until<=clock_timestamp() THEN 'expired'
    WHEN e.state IN ('queued','processing') AND e.deadline_at<=clock_timestamp() THEN 'failed' ELSE e.state END AS state,
  e.requested_at AS "requestedAt",e.updated_at AS "updatedAt",e.download_until AS "downloadUntil",e.generation,e.digest,e.byte_size AS size`;
const grantColumns = ['id','snapshot_id','workspace_id','approval_id','source_revision','membership_id'];
const workerColumns = ['state','updated_at','due_at','lease','attempt','generation','digest','byte_size','download_until'];
const unavailable = () => new ServiceUnavailableException('The report export could not be confirmed. Try again in a moment.');
const jobView = (job: Job) => ({ id: job.id, snapshotId: job.snapshotId, sourceRevision: job.sourceRevision, state: job.state,
  requestedAt: job.requestedAt.toISOString(), updatedAt: job.updatedAt.toISOString(),
  downloadUntil: job.state === 'ready' ? job.downloadUntil?.toISOString() ?? null : null });

export async function verifyOrganizationExportAccess(tx: Tx, worker = false) {
  const table = 'organization_report_exports';
  const [check] = await tx.$queryRaw<{ safe: boolean }[]>`
    WITH worker_reads(relation, required) AS (VALUES
      ('workspaces', ARRAY['id','uid','name','isPersonal']),
      ('workspace_memberships', ARRAY['id','uid','workspaceId','role']),
      ('institution_approvals', ARRAY['id','workspaceId','administratorUid','policy','approvedAt','expiresAt','revokedAt']),
      ('deletion_tombstones', ARRAY['uid','resourceType','resourceId']))
    SELECT has_table_privilege(${table},'SELECT') AND NOT has_table_privilege(${table},'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
      AND (SELECT bool_and(has_column_privilege(${table},attname,'INSERT')=(attname=ANY(ARRAY[${Prisma.join(grantColumns)}]::text[]) AND NOT ${worker})
        AND has_column_privilege(${table},attname,'UPDATE')=(attname=ANY(ARRAY[${Prisma.join(workerColumns)}]::text[]) AND ${worker}))
        FROM pg_attribute WHERE attrelid=to_regclass(${table}) AND attnum>0 AND NOT attisdropped)
      AND (NOT ${worker} OR (
        (SELECT bool_and(has_column_privilege(relation, name, 'SELECT'))
          FROM worker_reads CROSS JOIN LATERAL unnest(required) AS columns(name))
        AND has_table_privilege('organization_analytics_snapshots', 'SELECT')
        AND (SELECT bool_and(has_column_privilege('audit_events', name, 'INSERT'))
          FROM unnest(ARRAY['id','uid','workspaceId','operation','actorType','actorUid','resourceType','resourceId','outcome']) AS audit(name)))) AS safe`;
  if (!check?.safe) throw Error('Organization export job grants are unavailable.');
}

@Injectable()
export class OrganizationExportService {
  private storage?: PrivacyExportStorage;

  constructor(private readonly config: ConfigService, private readonly organization: OrganizationService,
    private readonly connection: WorkspaceRuntimeConnection) {}

  /** Resolve a private, generation-pinned object through the reviewed runtime. */
  exportStorage(): PrivacyExportStorage {
    if (this.storage) return this.storage;
    const { project } = workspaceCloudSqlTarget(this.config);
    const bucket = this.config.get<string>('DATA_PRIVACY_EXPORT_BUCKET');
    if (bucket !== project + '-privacy-exports') throw Error('Invalid organization export bucket binding.');
    const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_write'] });
    return this.storage = new GcsPrivateJsonExports(bucket, () => auth.getAccessToken(), fetch, 'organization');
  }

  private approved<T>(uid: string, workspaceId: string, run: (tx: Tx, scope: OrganizationScope) => Promise<T>) {
    if (!organizationExportsEnabled(this.config)) throw exportUnavailable();
    return this.organization.withApproval(uid, workspaceId, 'analytics', run);
  }

  private async workerTransaction<T>(run: (tx: Tx) => Promise<T>) {
    const { client, identity } = this.connection.connect();
    return client.$transaction(async tx => {
      await assertWorkspaceRuntimeIdentity(tx, identity);
      await tx.$queryRaw`SELECT set_config('statement_timeout','4500',true)`;
      return run(tx);
    }, { maxWait: 3000, timeout: 6000 });
  }

  checkWorkerGrants() { return this.workerTransaction(tx => verifyOrganizationExportAccess(tx, true)); }

  private scope(scope: OrganizationScope) {
    return Prisma.sql`e.workspace_id=${scope.id} AND e.approval_id=${scope.approval} AND e.membership_id=${scope.membership}`;
  }

  private async snapshot<T extends { sourceRevision: string }>(tx: Tx, scope: OrganizationScope, id: string, columns: Prisma.Sql) {
    const [row] = await tx.$queryRaw<T[]>`SELECT source_revision AS "sourceRevision"${columns}
      FROM organization_analytics_snapshots WHERE id=${id}::uuid AND workspace_id=${scope.id} AND approval_id=${scope.approval}`;
    if (!row) throw exportUnavailable();
    return row;
  }

  private async job(tx: Tx, scope: OrganizationScope, id: string) {
    const [row] = await tx.$queryRaw<Job[]>`SELECT ${historyFields} FROM organization_report_exports e
      WHERE e.id=${id} AND ${this.scope(scope)}`;
    if (!row) throw exportUnavailable();
    return row;
  }

  private async audit(tx: Tx, uid: string, workspaceId: string, id: string, operation: string, actor: 'user' | 'system') {
    await tx.$executeRaw`INSERT INTO audit_events(id,uid,"workspaceId",operation,"actorType","actorUid","resourceType","resourceId",outcome)
      VALUES (${randomUUID()},${uid},${workspaceId},${operation},${actor},${actor === 'user' ? uid : null},'organizationReportExport',${id},
        ${operation.endsWith('.failed') ? 'FAILED' : 'SUCCESS'}::"AuditOutcome")`;
  }

  status(uid: string, workspaceId: string, snapshotId: string) {
    return this.approved(uid, workspaceId, async (tx, scope) => {
      const snapshot = await this.snapshot(tx, scope, snapshotId, Prisma.empty);
      const [job] = await tx.$queryRaw<Job[]>`SELECT ${historyFields} FROM organization_report_exports e
        WHERE ${this.scope(scope)} AND e.snapshot_id=${snapshotId}::uuid ORDER BY e.requested_at DESC,e.id DESC LIMIT 1`;
      return { version: 1, uid, workspaceId, snapshotId, sourceRevision: snapshot.sourceRevision, job: job ? jobView(job) : null };
    });
  }

  start(uid: string, workspaceId: string, command: ReturnType<typeof reportExportCommand>) {
    return this.approved(uid, workspaceId, async (tx, scope) => {
      try { this.exportStorage(); } catch { throw unavailable(); }
      const { commandId, snapshotId } = command;
      const snapshot = await this.snapshot(tx, scope, snapshotId, Prisma.empty);
      const id = hash(JSON.stringify([uid,scope.id,commandId]));
      const key = 'org-report-v1-' + id;
      const payloadDigest = hash(JSON.stringify([scope.membership,scope.approval,snapshotId,snapshot.sourceRevision]));
      const kind = 'organization.report_export.requested';
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(current_schema() || ':organization-report-admission',0))`;
      const prior = await tx.commandResult.findUnique({ where: { commandId: key },
        select: { uid: true, workspaceId: true, status: true, kind: true, payloadDigest: true, resultJson: true } });
      if (prior) {
        const priorId = (prior.resultJson as { id?: string } | null)?.id;
        if (prior.uid !== uid || prior.workspaceId !== scope.id || prior.kind !== kind || prior.status !== 'COMMITTED' ||
            prior.payloadDigest !== payloadDigest || !priorId || !reportExportId.test(priorId)) throw exportConflict();
        return { version: 1, uid, workspaceId, commandId, created: false, job: jobView(await this.job(tx, scope, priorId)) };
      }
      const [live] = await tx.$queryRaw<Job[]>`SELECT ${historyFields} FROM organization_report_exports e
        WHERE ${this.scope(scope)} AND e.snapshot_id=${snapshotId}::uuid
          AND (e.state IN ('queued','processing') AND e.deadline_at>clock_timestamp()
            OR e.state='ready' AND e.download_until>clock_timestamp())
        ORDER BY e.requested_at DESC,e.id DESC LIMIT 1`;
      let job = live;
      if (!job) {
        const [count] = await tx.$queryRaw<{ workspace: number; member: number; fleet: number }[]>`SELECT
          count(*)::int AS fleet, count(*) FILTER (WHERE workspace_id=${scope.id})::int AS workspace,
          count(*) FILTER (WHERE membership_id=${scope.membership})::int AS member
          FROM organization_report_exports WHERE state IN ('queued','processing') AND deadline_at>clock_timestamp()`;
        if (count.fleet >= 80 || count.workspace >= 12 || count.member >= 3) throw exportQueueFull();
        await tx.$executeRaw`INSERT INTO organization_report_exports
          (id,snapshot_id,workspace_id,approval_id,source_revision,membership_id)
          VALUES(${id},${snapshotId}::uuid,${scope.id},${scope.approval},${snapshot.sourceRevision},${scope.membership})`;
        job = await this.job(tx, scope, id);
        await this.audit(tx, uid, scope.id, job.id, kind, 'user');
      }
      await tx.commandResult.create({ select: { id: true }, data: { uid, workspaceId, commandId: key, kind,
        status: 'COMMITTED', payloadDigest, committedAt: new Date(), resultJson: { id: job.id } } });
      return { version: 1, uid, workspaceId, commandId, created: !live, job: jobView(job) };
    });
  }

  private artifact(job: Job): ExportArtifact {
    if (job.state !== 'ready' || !job.generation || !job.digest || !job.size || !job.downloadUntil) throw exportUnavailable();
    return { generation: job.generation, digest: job.digest, size: job.size };
  }

  async download(uid: string, workspaceId: string, id: string, verifySession: () => Promise<unknown>) {
    if (!reportExportId.test(id)) throw exportUnavailable();
    const artifact = await this.approved(uid, workspaceId, async (tx, scope) => this.artifact(await this.job(tx, scope, id)));
    let bytes: Buffer;
    try { bytes = await this.exportStorage().read(id, artifact); } catch { throw unavailable(); }
    await verifySession();
    await this.approved(uid, workspaceId, async (tx, scope) => {
      const current = this.artifact(await this.job(tx, scope, id));
      if (current.generation !== artifact.generation || current.digest !== artifact.digest || current.size !== artifact.size) throw exportUnavailable();
      await this.audit(tx, uid, scope.id, id, 'organization.report_export.download_authorized', 'user');
    });
    return bytes;
  }

  private claim() {
    return this.workerTransaction(async tx => {
      const [due] = await tx.$queryRaw<(Omit<Claim,'lease'> & { expired: boolean })[]>`
        SELECT e.id,m.uid,e.workspace_id AS "workspaceId",e.membership_id AS membership,e.approval_id AS approval,
          e.snapshot_id::text AS "snapshotId",e.source_revision AS "sourceRevision",e.attempt,e.deadline_at<=clock_timestamp() AS expired
        FROM organization_report_exports e JOIN workspace_memberships m ON m.id=e.membership_id AND m."workspaceId"=e.workspace_id
        WHERE e.state IN ('queued','processing') AND e.due_at<=clock_timestamp()
        ORDER BY e.due_at,e.id LIMIT 1 FOR UPDATE OF e SKIP LOCKED`;
      if (!due) return null;
      if (due.expired || due.attempt >= 3) {
        await tx.$executeRaw`UPDATE organization_report_exports SET state='failed',due_at=NULL,lease=NULL,updated_at=clock_timestamp() WHERE id=${due.id}`;
        await this.audit(tx, due.uid, due.workspaceId, due.id, 'organization.report_export.failed', 'system');
        return 'processed' as const;
      }
      const lease = randomUUID();
      await tx.$executeRaw`UPDATE organization_report_exports SET state='processing',lease=${lease}::uuid,
        due_at=clock_timestamp()+INTERVAL '90 seconds',attempt=attempt+1,updated_at=clock_timestamp() WHERE id=${due.id}`;
      return { ...due, lease, attempt: due.attempt + 1 };
    });
  }

  private async settle(tx: Tx, claim: Claim, artifact: ExportArtifact | null, retry: boolean) {
    const next = artifact ? 'ready' : retry && claim.attempt < 3 ? 'queued' : 'failed';
    const [row] = await tx.$queryRaw<{ state: string }[]>`
      UPDATE organization_report_exports SET state=${next}, lease=NULL, updated_at=clock_timestamp(),
        due_at=CASE WHEN ${next}='queued' THEN clock_timestamp()+make_interval(secs => ${15 * 2 ** (claim.attempt - 1)}::int) ELSE NULL END,
        generation=${artifact?.generation ?? null},digest=${artifact?.digest ?? null},byte_size=${artifact?.size ?? null},
        download_until=CASE WHEN ${next}='ready' THEN clock_timestamp()+INTERVAL '24 hours' ELSE NULL END
      WHERE id=${claim.id} AND state='processing' AND lease=${claim.lease}::uuid AND due_at>clock_timestamp()
        AND (${next}<>'ready' OR deadline_at>clock_timestamp()) RETURNING state`;
    if (row) await this.audit(tx, claim.uid, claim.workspaceId, claim.id, 'organization.report_export.' + row.state, 'system');
  }

  /** Run from the private scheduled worker. Only its leased attempt can publish. */
  async processOne(): Promise<boolean> {
    if (!organizationExportsEnabled(this.config)) throw exportUnavailable();
    const storage = this.exportStorage();
    const claim = await this.claim();
    if (!claim) return false;
    if (claim === 'processed') return true;
    const requireClaim = (scope: OrganizationScope) => {
      if (scope.approval !== claim.approval || scope.membership !== claim.membership) throw exportUnavailable();
    };
    try {
      const bytes = await this.approved(claim.uid, claim.workspaceId, async (tx, scope) => {
        requireClaim(scope);
        const report = await this.snapshot<PinnedReport>(tx, scope, claim.snapshotId, Prisma.sql`,id::text,cohort_id::text AS "cohortId",
          cohort_name AS "cohortName",period_days AS period,source,period_start AS "periodStart",captured_at AS "capturedAt",metrics,activity`);
        if (report.sourceRevision !== claim.sourceRevision) throw exportUnavailable();
        return reportBytes(claim.id, claim.workspaceId, report);
      });
      if (bytes.length > maxOrganizationExportBytes) throw exportUnavailable();
      const artifact = await storage.put(claim.id, bytes);
      if (artifact.size !== bytes.length || artifact.digest !== hash(bytes)) throw exportUnavailable();
      await this.approved(claim.uid, claim.workspaceId, async (tx, scope) => {
        requireClaim(scope);
        await this.settle(tx, claim, artifact, false);
      });
    } catch (error) {
      await this.workerTransaction(tx => this.settle(tx, claim, null, !(error instanceof NotFoundException)));
    }
    return true;
  }
}
