import { ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { accountDocument } from '../auth/firebase-product/account-storage';
import { classroomProfileRole } from '../classroom/classroom-contract';
import { INSTITUTION_INVITATION_POLICY } from '../invitations/institution-approval';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { lockAccountWorkspacePreference } from '../preferences/account-preference.store';
import { membershipRevision } from '../workspaces/membership-revision';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { cohortUnavailable } from './cohort.contract';
import { changedAudit, initialAuditPosition, organizationAdministratorProfile, OrganizationAuditCursor, organizationId, type AuditPosition, type memberRevocation, type OrganizationRole } from './organization.contract';

type Tx = Prisma.TransactionClient;
type AccountProfile = Awaited<ReturnType<FirebaseProductService['me']>>;
export type OrganizationScope = { id: string; name: string; owner: string; membership: string; approval: string; role: 'OWNER' | 'ADMIN' };
type AuditRow = {
  id: string; source: Exclude<AuditPosition['source'], 'all'>; operation: string; outcome: 'SUCCESS' | 'DENIED' | 'FAILED';
  actorKind: 'you' | 'owner' | 'member' | 'reviewer' | 'system' | 'former'; actor: string | null;
  resourceType: string; resourceId: string | null; at: Date;
};
type Grant = { id: string; uid: string; role: OrganizationRole; rowVersion: string; updatedAt: Date };
type Member = Grant & { joinedAt: Date };
type View = AuditPosition & { revision: number; approval: string };
const pageSize = 20;
const dayMs = 86400000;
type Scope = OrganizationScope;
type CurriculumAudience = Pick<Scope, 'id' | 'membership' | 'approval'> & { role: 'ADMIN' | 'MEMBER' };
const topics = {
  'invitation.issued': 'membership', 'invitation.accepted': 'membership', 'invitation.accept': 'membership',
  'invitation.revoked': 'membership', 'invitation.expired': 'membership', 'workspace.membership.left': 'membership',
  'workspace.membership.revoked': 'membership',
  'workspace.create': 'workspace', 'institution.approved': 'workspace', 'institution.revoked': 'workspace',
  'organization.seats.submitted': 'billing', 'organization.seats.withdrawn': 'billing', 'organization.seats.transferred': 'billing',
  'organization.cohort.created': 'workspace', 'organization.cohort.updated': 'workspace',
  'organization.cohort.archived': 'workspace', 'organization.cohort.restored': 'workspace',
  'organization.cohort.member_added': 'membership', 'organization.cohort.member_removed': 'membership',
  'organization.curriculum.assigned': 'curriculum', 'organization.curriculum.withdrawn': 'curriculum',
  'organization.analytics.captured': 'workspace',
  'organization.report_export.requested': 'workspace', 'organization.report_export.ready': 'workspace',
  'organization.report_export.failed': 'workspace', 'organization.report_export.download_authorized': 'workspace',
} as const;
const topicSQL = Prisma.join(Object.entries(topics).map(([operation, source]) => Prisma.sql`(${operation}, ${source})`));
const digest = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const noAccess = () => new NotFoundException('Choose an approved organization workspace with administrator access.');
const memberChanged = () => new ConflictException('The workspace membership changed. Refresh People before confirming.');
const removableGrant = (owner: string, row: Grant) => row.uid !== owner && ['ADMIN', 'MEMBER', 'GUEST'].includes(row.role);
const grantRevision = (row: Grant) => membershipRevision(row.id, row.rowVersion, row.updatedAt, row.role);
type ApprovalKey = { membership: string; approval: string; role: string };
const sameApproval = (first: ApprovalKey | null, latest: ApprovalKey | null) =>
  first?.membership === latest?.membership && first?.approval === latest?.approval && first?.role === latest?.role;

export async function verifyOrganizationAccess(tx: Tx) {
  const [result] = await tx.$queryRaw<{ safe: boolean }[]>`
    SELECT has_column_privilege('institution_approvals', 'administratorUid', 'SELECT')
      AND has_column_privilege('audit_events', 'actorUid', 'SELECT')
      AND has_table_privilege('organization_audit_positions', 'SELECT')
      AND has_table_privilege('organization_audit_positions', 'INSERT')
      AND has_column_privilege('organization_audit_positions', 'page_cursor', 'UPDATE')
      AND NOT has_table_privilege('organization_audit_positions', 'DELETE')
      AND NOT has_any_column_privilege('audit_events', 'UPDATE')
      AND NOT has_table_privilege('audit_events', 'DELETE')
      AND NOT has_table_privilege('audit_events', 'TRUNCATE')
      AND has_table_privilege('workspace_memberships', 'DELETE')
      AND has_column_privilege('persons', 'updatedAt', 'UPDATE')
      AND has_column_privilege('workspaces', 'updatedAt', 'UPDATE')
      AND has_column_privilege('workspace_memberships', 'updatedAt', 'UPDATE')
      AND has_column_privilege('account_preferences', 'lastWorkspaceId', 'UPDATE')
      AND has_column_privilege('audit_events', 'resourceId', 'INSERT')
      AND has_column_privilege('command_results', 'resultJson', 'INSERT')
      AND has_column_privilege('outbox_events', 'payload', 'INSERT') AS safe`;
  if (!result?.safe) throw Error('Organization data access is unavailable.');
}

@Injectable()
export class OrganizationService {
  constructor(private readonly config: ConfigService, private readonly accounts: FirebaseProductService,
    private readonly connection: WorkspaceRuntimeConnection) {}

  private approvedScopes(uid: string, audience: 'administrator' | 'curriculum' = 'administrator') {
    const membership = audience === 'curriculum' ? Prisma.sql`m.role IN ('ADMIN','MEMBER')`
      : Prisma.sql`((w.uid=${uid} AND m.role='OWNER') OR (w.uid<>${uid} AND m.role='ADMIN'))`;
    return Prisma.sql`
      SELECT w.id, w.name, w.uid AS owner, m.id AS membership, a.id AS approval, m.role::text AS role
      FROM workspaces w
      JOIN workspace_memberships m ON m."workspaceId"=w.id AND m.uid=${uid}
      JOIN workspace_memberships o ON o."workspaceId"=w.id AND o.uid=w.uid AND o.role='OWNER'
      JOIN LATERAL (
        SELECT s.id FROM institution_approvals s
        WHERE s."workspaceId"=w.id AND s."administratorUid"=w.uid AND s.policy=${INSTITUTION_INVITATION_POLICY}
          AND s."revokedAt" IS NULL AND s."approvedAt" <= timezone('UTC',clock_timestamp())
          AND s."expiresAt" > timezone('UTC',clock_timestamp())
        ORDER BY s."approvedAt" DESC, s.id DESC LIMIT 1
      ) a ON true
      WHERE NOT w."isPersonal"
        AND ${membership}
        AND NOT EXISTS (SELECT 1 FROM deletion_tombstones t WHERE
          (t."resourceType"='workspace' AND t."resourceId"=w.id)
          OR (t."resourceType"='person' AND t.uid IN (w.uid,${uid})))`;
  }

  private async scope(tx: Tx, uid: string, workspaceId: string) {
    const [scope] = await tx.$queryRaw<Scope[]>`${this.approvedScopes(uid)} AND w.id=${workspaceId}`;
    return scope ?? null;
  }

  async withApproval<T>(uid: string, workspaceId: string, section: 'workspace' | 'academic' | 'analytics' | 'billing', work: (tx: Tx, scope: Scope) => Promise<T>) {
    if (!organizationId.test(workspaceId)) throw noAccess();
    return this.authorized(uid, async tx => {
      const scope = await this.scope(tx, uid, workspaceId);
      if (!scope || (section === 'billing' && scope.role !== 'OWNER')) throw noAccess();
      const value = await work(tx, scope);
      if (!sameApproval(scope, await this.scope(tx, uid, workspaceId))) throw noAccess();
      return value;
    });
  }

  async seatTransferScope(tx: Tx, uid: string, workspaceId: string) {
    if (this.config.get('DATA_ORGANIZATION_ENABLED') !== 'true' ||
        this.config.get('DATA_ORGANIZATION_SEAT_REQUESTS_ENABLED') !== 'true') throw noAccess();
    const scope = await this.scope(tx, uid, workspaceId);
    if (!scope || scope.role !== 'OWNER') throw noAccess();
    // The retired form stored records under one owner address, with no institution identifier.
    const [other] = await tx.$queryRaw<{ id: string }[]>`${this.approvedScopes(uid)} AND m.role='OWNER' AND w.id<>${workspaceId} LIMIT 1`;
    if (other) throw new ConflictException({ code: 'seat_transfer_ambiguous',
      message: 'Earlier seat requests could not be matched to one approved organization.' });
    return scope;
  }

  withCurriculumAudience<T>(uid: string, workspaceId: string, work: (tx: Tx, scope: CurriculumAudience, profile: AccountProfile) => Promise<T>) {
    if (!organizationId.test(workspaceId)) throw cohortUnavailable();
    return this.authorized(uid, async (tx, profile) => {
      const audience = () => tx.$queryRaw<CurriculumAudience[]>`${this.approvedScopes(uid, 'curriculum')} AND w.id=${workspaceId}`;
      const [scope] = await audience();
      if (!scope) throw cohortUnavailable();
      const value = await work(tx, scope, profile);
      const [latest] = await audience();
      if (!latest || !sameApproval(scope, latest)) throw cohortUnavailable();
      return value;
    }, 'curriculum');
  }

  withHomeApproval<T>(uid: string, workspaceId: string,
    read: (tx: Tx, active: Scope | null, approvals: Prisma.Sql) => Promise<{ value: T; target: Scope | null }>) {
    return this.authorized(uid, async tx => {
      const active = await this.scope(tx, uid, workspaceId);
      const { value, target } = await read(tx, active, this.approvedScopes(uid));
      if (!sameApproval(active, await this.scope(tx, uid, workspaceId))) throw noAccess();
      if (target && !sameApproval(target, target.id === workspaceId ? active : await this.scope(tx, uid, target.id))) throw noAccess();
      return value;
    });
  }

  private async authorized<T>(uid: string, read: (tx: Tx, profile: AccountProfile) => Promise<T>, audience: 'administrator' | 'curriculum' = 'administrator') {
    const denied = audience === 'curriculum' ? cohortUnavailable : noAccess;
    if (this.config.get('DATA_ORGANIZATION_ENABLED') !== 'true') throw denied();
    try {
      const profile = await this.accounts.me(uid);
      if (audience === 'curriculum' ? !classroomProfileRole(profile) : !organizationAdministratorProfile(profile.identity)) throw denied();
      const { client, identity } = this.connection.connect();
      return await client.$transaction(async tx => {
        await assertWorkspaceRuntimeIdentity(tx, identity);
        await tx.$queryRaw`SELECT set_config('statement_timeout', '4500', true)`;
        return read(tx, profile);
      }, { isolationLevel: 'ReadCommitted', maxWait: 3000, timeout: 6000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Organization records are unavailable. Try again in a moment.');
    }
  }

  // Resolve names only after the SQL read has scoped the counterparties to
  // current memberships. Query masks keep account identifiers and evidence private.
  async displayNames(uids: string[]) {
    const ids = [...new Set(uids.filter(uid => organizationId.test(uid) && !/^__.*__$/.test(uid)))];
    if (!ids.length) return new Map<string, string>();
    const db = this.accounts.getDatabase();
    const snapshots = await db.getAll(...ids.map(uid => accountDocument(db, uid)),
      { fieldMask: ['uid', 'profile.full_name', 'identity.displayName'] });
    const entries = snapshots.flatMap(row => {
      const account = row.data();
      const name = account?.profile?.full_name || account?.identity?.displayName;
      return account?.uid === row.id && typeof name === 'string' && name.trim()
        ? [[row.id, name.trim().slice(0, 120)] as const] : [];
    });
    return new Map(entries);
  }

  people(uid: string, workspaceId: string, { role, after }: { role: OrganizationRole | 'all'; after: string | null }) {
    return this.withApproval(uid, workspaceId, 'workspace', async (tx, scope) => {
      const rows = await tx.$queryRaw<Member[]>`
        WITH roster AS NOT MATERIALIZED (
          SELECT m.id, m.uid, m.role::text, m."joinedAt", m."updatedAt", m.xmin::text AS "rowVersion" FROM workspace_memberships m
          WHERE m."workspaceId"=${scope.id} AND (${role}='all' OR m.role::text=${role})
            AND ((m.role='OWNER' AND m.uid=${scope.owner}) OR m.role<>'OWNER')
            AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d WHERE d.uid=m.uid AND d."resourceType"='person')
        )
        SELECT id, uid, role, "joinedAt", "updatedAt", "rowVersion" FROM roster
        WHERE (${after}::text IS NULL OR (id>${after} AND EXISTS (SELECT 1 FROM roster WHERE id=${after})))
        ORDER BY id ASC LIMIT ${pageSize + 1}`;
      if (after && !rows.length) throw new NotFoundException('Refresh People to open the current membership list.');
      const page = rows.slice(0, pageSize);
      const names = await this.displayNames(page.map(row => row.uid));
      return { version: 1, uid, workspaceId, workspaceName: scope.name, role, after,
        entries: page.map(row => ({ id: row.id, role: row.role, name: names.get(row.uid) ?? null,
          currentAccount: row.uid === uid, joinedAt: row.joinedAt.toISOString(),
          ...(scope.role === 'OWNER' && removableGrant(scope.owner, row) && { membershipRevision: grantRevision(row) }) })),
        nextCursor: rows.length > pageSize ? page[pageSize - 1].id : null,
      };
    });
  }

  revokeMember(uid: string, workspaceId: string, command: ReturnType<typeof memberRevocation>) {
    return this.withApproval(uid, workspaceId, 'workspace', async (tx, scope) => {
      if (scope.role !== 'OWNER') throw noAccess();
      const { membershipId, expectedMembershipRevision, commandId } = command;
      const [candidate] = await tx.$queryRaw<{ uid: string }[]>`
        SELECT uid FROM workspace_memberships WHERE id=${membershipId} AND "workspaceId"=${scope.id}`;
      // An account preference write takes this advisory lock before its foreign keys.
      // Person, workspace and membership locks then follow the invitation order.
      if (candidate && candidate.uid !== uid) await lockAccountWorkspacePreference(tx, candidate.uid);
      const actors = [...new Set(candidate ? [uid, candidate.uid] : [uid])];
      const people = await tx.$queryRaw<{ uid: string }[]>`
        SELECT uid FROM persons WHERE uid IN (${Prisma.join(actors)}) ORDER BY uid FOR UPDATE`;
      if (people.length !== actors.length) throw memberChanged();
      const [workspace] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM workspaces WHERE id=${scope.id} AND uid=${uid} AND NOT "isPersonal" FOR UPDATE`;
      if (!workspace || !sameApproval(scope, await this.scope(tx, uid, workspaceId))) throw noAccess();

      const kind = 'workspace.membership.revoked';
      const key = 'org-member-v1-' + digest([uid, commandId]);
      const payloadDigest = digest([scope.id, scope.membership, scope.approval, membershipId, expectedMembershipRevision]);
      const result = { version: 1, uid, workspaceId, commandId, membershipId, membershipRevision: expectedMembershipRevision, state: 'revoked' };
      const prior = await tx.commandResult.findUnique({ where: { commandId: key },
        select: { uid: true, workspaceId: true, kind: true, status: true, payloadDigest: true } });
      if (prior) {
        if (prior.uid !== uid || prior.workspaceId !== workspaceId || prior.kind !== kind ||
            prior.status !== 'COMMITTED' || prior.payloadDigest !== payloadDigest) throw memberChanged();
        return { ...result, replayed: true };
      }

      const [grant] = await tx.$queryRaw<Grant[]>`
        SELECT id, uid, role::text, xmin::text AS "rowVersion", "updatedAt" FROM workspace_memberships
        WHERE id=${membershipId} AND "workspaceId"=${scope.id} FOR UPDATE`;
      if (!grant || grant.uid !== candidate?.uid || !removableGrant(scope.owner, grant) ||
          grantRevision(grant) !== expectedMembershipRevision) throw memberChanged();
      await tx.$executeRaw`DELETE FROM workspace_memberships WHERE id=${grant.id}`;
      await tx.$executeRaw`UPDATE account_preferences SET "lastWorkspaceId"=NULL, revision=LEAST(revision::bigint+1,2147483647)::int, "updatedAt"=CURRENT_TIMESTAMP
        ${this.config.get('DATA_WORKSPACE_SETTINGS_ENABLED') === 'true' ? Prisma.sql`, "lastActivityId"=NULL` : Prisma.empty}
        WHERE uid=${grant.uid} AND "lastWorkspaceId"=${scope.id}`;
      await tx.$executeRaw`INSERT INTO command_results(id,uid,"workspaceId","commandId",kind,"payloadDigest",status,"committedAt","resultJson")
        VALUES (${randomUUID()},${uid},${scope.id},${key},${kind},${payloadDigest},'COMMITTED',CURRENT_TIMESTAMP,${JSON.stringify(result)}::jsonb)`;
      await tx.$executeRaw`INSERT INTO audit_events(id,uid,"workspaceId",operation,"actorType","actorUid","resourceType","resourceId",outcome,"createdAt")
        VALUES (${randomUUID()},${grant.uid},${scope.id},${kind},'user',${uid},'membership',${grant.id},'SUCCESS',date_trunc('milliseconds',clock_timestamp())::timestamp)`;
      await tx.$executeRaw`INSERT INTO outbox_events(id,uid,"workspaceId",topic,payload)
        VALUES (${randomUUID()},${grant.uid},${scope.id},${kind},${JSON.stringify({ membershipId: grant.id })}::jsonb)`;
      return { ...result, replayed: false };
    });
  }

  private async saved(tx: Tx, scope: Scope) {
    const [row] = await tx.$queryRaw<View[]>`
      SELECT approval_id AS approval, revision, period_days AS period, source, page_cursor AS cursor, event_id AS "eventId"
      FROM organization_audit_positions WHERE membership_id=${scope.membership}`;
    return { revision: row?.revision ?? 0, position: row?.approval === scope.approval
      ? { period: row.period, source: row.source, cursor: row.cursor, eventId: row.eventId } : initialAuditPosition };
  }

  private async auditPage(tx: Tx, scope: Scope, uid: string, position: AuditPosition) {
    const [clock] = await tx.$queryRaw<{ at: Date }[]>`SELECT date_trunc('milliseconds', clock_timestamp()) AS at`;
    const tokens = new OrganizationAuditCursor(this.config.get<string>('AUTH_RATE_LIMIT_KEY') || '',
      [uid, scope.id, scope.membership, scope.approval], position);
    const cursor = position.cursor ? tokens.read(position.cursor, clock.at) : null;
    const asOf = cursor?.asOf ?? clock.at.toISOString();
    const from = new Date(Date.parse(asOf) - position.period * dayMs).toISOString();
    const newer = cursor?.direction === 'newer';
    const seek = !cursor?.boundary ? Prisma.empty : newer
      ? Prisma.sql`AND (a."createdAt", a.id) > (${cursor.boundary.at}::timestamptz AT TIME ZONE current_setting('TimeZone'), ${cursor.boundary.id})`
      : Prisma.sql`AND (a."createdAt", a.id) < (${cursor.boundary.at}::timestamptz AT TIME ZONE current_setting('TimeZone'), ${cursor.boundary.id})`;
    const direction = newer ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    // Existing audit writers use the database clock for the timestamp column.
    // Convert the UTC page bounds into that clock's zone before using the index.
    const rows = await tx.$queryRaw<AuditRow[]>`
      SELECT a.id, kind.source, a.operation, a.outcome::text, a."resourceType", a."resourceId", a."createdAt" AT TIME ZONE current_setting('TimeZone') AS at,
        CASE WHEN actor.id IS NOT NULL THEN actor.uid END AS actor,
        CASE WHEN a."actorType"='system' THEN 'system'
          WHEN COALESCE(a."actorUid",a.uid)=${uid} THEN 'you'
          WHEN a.operation IN ('institution.approved','institution.revoked') THEN 'reviewer'
          WHEN actor.uid=${scope.owner} THEN 'owner' WHEN actor.id IS NOT NULL THEN 'member'
          ELSE 'former' END AS "actorKind"
      FROM audit_events a
      JOIN (VALUES ${topicSQL}) AS kind(operation,source) ON kind.operation=a.operation
      LEFT JOIN workspace_memberships actor ON actor."workspaceId"=a."workspaceId"
        AND actor.uid=COALESCE(a."actorUid",CASE WHEN a."actorType"='user' THEN a.uid END)
        AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d WHERE d.uid=actor.uid AND d."resourceType"='person')
      WHERE a."workspaceId"=${scope.id} AND (${position.source}='all' OR kind.source=${position.source})
        AND a."createdAt" BETWEEN (${from}::timestamptz AT TIME ZONE current_setting('TimeZone'))
          AND (${asOf}::timestamptz AT TIME ZONE current_setting('TimeZone')) ${seek}
      ORDER BY a."createdAt" ${direction}, a.id ${direction} LIMIT ${pageSize + 1}`;
    const page = rows.slice(0, pageSize);
    if (newer) page.reverse();
    if (cursor?.boundary && !page.length) throw changedAudit();
    const olderPage = newer || rows.length > pageSize;
    const newerPage = newer ? rows.length > pageSize : cursor?.direction === 'older';
    const token = (row: AuditRow, direction: 'older' | 'newer') =>
      tokens.sign({ asOf, boundary: { at: row.at.toISOString(), id: row.id }, direction });
    return { page, from, asOf, first: tokens.sign({ asOf, boundary: null, direction: 'first' }),
      older: olderPage ? token(page[page.length - 1], 'older') : null, newer: newerPage ? token(page[0], 'newer') : null };
  }

  audit(uid: string, workspaceId: string, query: AuditPosition | null) {
    return this.withApproval(uid, workspaceId, 'workspace', async (tx, scope) => {
      const saved = await this.saved(tx, scope);
      let position = query ?? saved.position;
      let pageExpired = false;
      const result = await this.auditPage(tx, scope, uid, position).catch(error => {
        if (query || !position.cursor || !(error instanceof HttpException) || error.getStatus() !== 409) throw error;
        pageExpired = true;
        position = { ...position, cursor: null, eventId: null };
        return this.auditPage(tx, scope, uid, position);
      });
      const names = await this.displayNames(result.page.flatMap(row =>
        ['owner', 'member', 'you'].includes(row.actorKind) && row.actor ? [row.actor] : []));
      const entries = result.page.map(row => ({
        id: row.id, source: row.source, operation: row.operation, outcome: row.outcome, actorKind: row.actorKind,
        actorName: row.actor && ['owner', 'member'].includes(row.actorKind) ? names.get(row.actor) ?? null : null,
        target: ['invitation', 'workspace', 'institutionApproval', 'membership', 'billingSeatRequest', 'organizationCohort', 'organizationCurriculum', 'organizationAnalytics', 'organizationReportExport'].includes(row.resourceType) ? row.resourceType : 'workspace',
        reference: row.resourceId && organizationId.test(row.resourceId) ? row.resourceId : null, at: row.at.toISOString(),
      }));
      const eventId = entries.some(row => row.id === position.eventId) ? position.eventId : null;
      return { version: 1, uid, workspaceId, workspaceName: scope.name, revision: saved.revision,
        position: { ...position, eventId }, pageExpired, from: result.from, asOf: result.asOf, older: result.older, newer: result.newer, entries };
    });
  }

  saveAudit(uid: string, workspaceId: string, command: { commandId: string; expectedRevision: number; position: AuditPosition }) {
    return this.withApproval(uid, workspaceId, 'workspace', async (tx, scope) => {
      if (command.position.source === 'billing' && this.config.get('DATA_ORGANIZATION_SEAT_REQUESTS_ENABLED') !== 'true') throw noAccess();
      if (command.position.source === 'curriculum' && this.config.get('DATA_ORGANIZATION_CURRICULUM_ENABLED') !== 'true') throw noAccess();
      const operation = 'organization.audit.position';
      const key = 'org-audit-v1-' + digest([uid, command.commandId]);
      const payloadDigest = digest([scope.id, scope.membership, scope.approval, command.expectedRevision, command.position]);
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${scope.membership}::text, 0))`;
      const existing = await tx.commandResult.findUnique({ where: { commandId: key },
        select: { uid: true, workspaceId: true, kind: true, status: true, payloadDigest: true, revision: true } });
      const revision = command.expectedRevision + 1;
      if (existing) {
        if (existing.uid !== uid || existing.workspaceId !== workspaceId || existing.kind !== operation ||
            existing.status !== 'COMMITTED' || existing.revision !== revision || existing.payloadDigest !== payloadDigest) throw changedAudit();
        return { version: 1, uid, workspaceId, revision, commandId: command.commandId, replayed: true };
      }
      const current = await this.saved(tx, scope);
      if (current.revision !== command.expectedRevision) throw changedAudit();
      const { period, source, cursor, eventId } = command.position;
      const { first, page } = await this.auditPage(tx, scope, uid, command.position);
      if (eventId && !page.some(row => row.id === eventId)) throw changedAudit();
      await tx.$executeRaw`
        INSERT INTO organization_audit_positions(membership_id, approval_id, revision, period_days, source, page_cursor, event_id)
          VALUES (${scope.membership}, ${scope.approval}, ${revision}, ${period}, ${source}, ${cursor ?? first}, ${eventId})
        ON CONFLICT (membership_id) DO UPDATE SET approval_id=EXCLUDED.approval_id, revision=EXCLUDED.revision,
          period_days=EXCLUDED.period_days, source=EXCLUDED.source, page_cursor=EXCLUDED.page_cursor,
          event_id=EXCLUDED.event_id, updated_at=CURRENT_TIMESTAMP`;
      const receipt = { version: 1, uid, workspaceId, revision, commandId: command.commandId, replayed: false };
      await tx.commandResult.create({ select: { id: true }, data: { uid, workspaceId, commandId: key, kind: operation,
        status: 'COMMITTED', payloadDigest, revision, committedAt: new Date(), resultJson: receipt } });
      return receipt;
    });
  }
}
