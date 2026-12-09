import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { cohortConflict, cohortUnavailable, defaultCohortPosition, emptyCohortDraft, savedCohortFields,
  type CohortCommand, type CohortDraft, type CohortPosition, type cohortQuery } from './cohort.contract';
import { OrganizationService, type OrganizationScope } from './organization.service';

type Tx = Prisma.TransactionClient;
type Editor = { draft: { revision: number; value: CohortDraft }; view: { revision: number; value: CohortPosition } };
type Cohort = { id: string; name: string; purpose: string; revision: number; size: number; createdAt: Date; archivedAt: Date | null };
type Person = { id: string; uid: string; role: 'OWNER' | 'ADMIN' | 'MEMBER' };
type Receipt = { version: 1; uid: string; workspaceId: string; revision: number; commandId: string;
  action: CohortCommand['action']; cohortId: string | null; replayed: boolean };
const pageSize = 15;
const memberPageSize = 20;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const organizationCohortLockKey = (workspaceId: string) => 'org-cohorts:' + workspaceId;

const eligibleMember = Prisma.sql`m.role IN ('OWNER','ADMIN','MEMBER')
  AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d WHERE d.uid=m.uid AND d."resourceType"='person')`;
const rosterJoin = Prisma.sql`FROM organization_cohort_members r
  JOIN workspace_memberships m ON m."workspaceId"=r.workspace_id AND m.uid=r.member_uid`;
const cohortFields = Prisma.sql`c.id::text, c.name, c.purpose, c.revision, c.created_at AS "createdAt", c.archived_at AS "archivedAt",
  (SELECT count(*)::int ${rosterJoin} WHERE r.cohort_id=c.id AND r.workspace_id=c.workspace_id AND ${eligibleMember}) AS size`;
const card = (row: Cohort) => ({ ...row, createdAt: row.createdAt.toISOString(), archivedAt: row.archivedAt?.toISOString() ?? null });

export async function verifyCohortAccess(tx: Tx) {
  const [result] = await tx.$queryRaw<{ safe: boolean }[]>`
    WITH editable(table_name, column_name) AS (VALUES
      ('organization_cohorts','name'), ('organization_cohorts','purpose'), ('organization_cohorts','revision'),
      ('organization_cohorts','updated_at'), ('organization_cohorts','archived_at'),
      ('organization_cohort_editors','draft_revision'), ('organization_cohort_editors','draft_name'),
      ('organization_cohort_editors','draft_purpose'), ('organization_cohort_editors','draft_cohort_id'),
      ('organization_cohort_editors','draft_base_revision'), ('organization_cohort_editors','draft_saved_at'), ('organization_cohort_editors','view_revision'),
      ('organization_cohort_editors','view_status'), ('organization_cohort_editors','view_search'),
      ('organization_cohort_editors','view_after'), ('organization_cohort_editors','view_cohort_id')),
    records(name) AS (VALUES ('organization_cohorts'), ('organization_cohort_editors'), ('organization_cohort_members')),
    immutable(table_name, column_name) AS (VALUES ('organization_cohorts','id'), ('organization_cohorts','workspace_id'),
      ('organization_cohorts','approval_id'), ('organization_cohorts','created_at'), ('organization_cohort_editors','membership_id'),
      ('organization_cohort_editors','approval_id'))
    SELECT (SELECT bool_and(has_table_privilege(name, 'SELECT') AND has_table_privilege(name, 'INSERT') AND
      NOT has_table_privilege(name, 'TRUNCATE,TRIGGER')) FROM records)
      AND (SELECT bool_and(has_column_privilege(table_name, column_name, 'UPDATE')) FROM editable)
      AND has_column_privilege('organization_cohort_editors','draft_saved_at','SELECT')
      AND NOT EXISTS (SELECT 1 FROM immutable WHERE has_column_privilege(table_name, column_name, 'UPDATE'))
      AND NOT has_table_privilege('organization_cohorts', 'DELETE')
      AND NOT has_table_privilege('organization_cohort_editors', 'DELETE')
      AND has_table_privilege('organization_cohort_members', 'DELETE')
      AND NOT has_any_column_privilege('organization_cohort_members', 'UPDATE')
      AND has_column_privilege('command_results', 'resultJson', 'SELECT')
      AND has_column_privilege('command_results', 'resultJson', 'INSERT')
      AND has_column_privilege('audit_events', 'resourceId', 'INSERT') AS safe`;
  if (!result?.safe) throw Error('Organization cohort access is unavailable.');
}

@Injectable()
export class CohortService {
  constructor(private readonly config: ConfigService, private readonly organization: OrganizationService) {}

  private approved<T>(uid: string, workspace: string, run: (tx: Tx, scope: OrganizationScope) => Promise<T>) {
    if (this.config.get('DATA_ORGANIZATION_COHORTS_ENABLED') !== 'true') throw cohortUnavailable();
    return this.organization.withApproval(uid, workspace, 'academic', run);
  }

  private async editor(tx: Tx, scope: OrganizationScope): Promise<Editor> {
    const [row] = await tx.$queryRaw<{
      draftRevision: number; name: string; purpose: string; draftCohort: string | null; baseRevision: number | null;
      viewRevision: number; status: CohortPosition['status']; search: string; after: string | null; cohortId: string | null;
    }[]>`SELECT draft_revision AS "draftRevision", draft_name AS name, draft_purpose AS purpose,
        draft_cohort_id::text AS "draftCohort", draft_base_revision AS "baseRevision",
        view_revision AS "viewRevision", view_status AS status, view_search AS search,
        view_after::text AS after, view_cohort_id::text AS "cohortId"
      FROM organization_cohort_editors WHERE membership_id=${scope.membership} AND approval_id=${scope.approval}`;
    return {
      draft: { revision: row?.draftRevision ?? 0, value: row ? { name: row.name, purpose: row.purpose,
        cohortId: row.draftCohort, baseRevision: row.baseRevision } : emptyCohortDraft },
      view: { revision: row?.viewRevision ?? 0, value: row ? { status: row.status, search: row.search,
        after: row.after, cohortId: row.cohortId } : defaultCohortPosition },
    };
  }

  private async cohort(tx: Tx, scope: OrganizationScope, id: string) {
    const [row] = await tx.$queryRaw<Cohort[]>`
      SELECT ${cohortFields} FROM organization_cohorts c WHERE c.workspace_id=${scope.id} AND c.id=${id}::uuid`;
    if (!row) throw cohortUnavailable();
    return row;
  }

  private async listPage(tx: Tx, scope: OrganizationScope, view: CohortPosition) {
    const phrase = '%' + view.search.replace(/[\\%_]/gu, token => '\\' + token) + '%';
    const filter = Prisma.sql`c.workspace_id=${scope.id} AND
      (${view.status}='all' OR (c.archived_at IS NULL)=(${view.status}='active'))
      ${view.search ? Prisma.sql`AND c.name ILIKE ${phrase}` : Prisma.empty}`;
    const [boundary] = view.after ? await tx.$queryRaw<{ at: Date; id: string }[]>`
      SELECT c.created_at AS at, c.id::text FROM organization_cohorts c WHERE ${filter} AND c.id=${view.after}::uuid` : [];
    const rows = await tx.$queryRaw<Cohort[]>`
      SELECT ${cohortFields} FROM organization_cohorts c WHERE ${filter}
        ${boundary ? Prisma.sql`AND (c.created_at,c.id)<(${boundary.at},${boundary.id}::uuid)` : Prisma.empty}
      ORDER BY c.created_at DESC, c.id DESC LIMIT ${pageSize + 1}`;
    return { items: rows.slice(0, pageSize).map(card), pageReset: Boolean(view.after && !boundary),
      next: rows.length > pageSize ? rows[pageSize - 1].id : null };
  }

  private async roster(tx: Tx, scope: OrganizationScope, cohort: string, after: string | null) {
    const filter = Prisma.sql`r.cohort_id=${cohort}::uuid AND r.workspace_id=${scope.id} AND ${eligibleMember}`;
    const [boundary] = after ? await tx.$queryRaw<{ id: string }[]>`
      SELECT m.id ${rosterJoin} WHERE ${filter} AND m.id=${after}` : [];
    const rows = await tx.$queryRaw<Person[]>`
      SELECT m.id, m.uid, m.role::text ${rosterJoin} WHERE ${filter}
        ${boundary ? Prisma.sql`AND m.id>${boundary.id}` : Prisma.empty}
      ORDER BY m.id LIMIT ${memberPageSize + 1}`;
    const page = rows.slice(0, memberPageSize);
    const names = await this.organization.displayNames(page.map(row => row.uid));
    return {
      members: page.map(row => ({ id: row.id, name: names.get(row.uid) ?? null, role: row.role })),
      membersAfter: boundary?.id ?? null,
      nextMember: rows.length > memberPageSize ? page[page.length - 1].id : null,
    };
  }

  list(uid: string, workspaceId: string, query: ReturnType<typeof cohortQuery>) {
    return this.approved(uid, workspaceId, async (tx, scope) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(hashtextextended(${organizationCohortLockKey(scope.id)},0))`;
      const saved = await this.editor(tx, scope);
      const position = query.view ?? saved.view.value;
      const page = await this.listPage(tx, scope, position);
      const selected = position.cohortId ? await this.cohort(tx, scope, position.cohortId) : null;
      return { version: 1, uid, workspaceId, workspaceName: scope.name, draft: saved.draft, viewRevision: saved.view.revision,
        position: { ...position, after: page.pageReset ? null : position.after }, ...page,
        selected: selected ? { ...card(selected), ...await this.roster(tx, scope, selected.id, query.membersAfter) } : null };
    });
  }

  private writeDraft(tx: Tx, scope: OrganizationScope, revision: number, value: CohortDraft) {
    return tx.$executeRaw`INSERT INTO organization_cohort_editors
        (membership_id, approval_id, draft_revision, draft_name, draft_purpose, draft_cohort_id, draft_base_revision, draft_saved_at)
      VALUES (${scope.membership}, ${scope.approval}, ${revision}, ${value.name}, ${value.purpose}, ${value.cohortId}::uuid, ${value.baseRevision}, clock_timestamp())
      ON CONFLICT (membership_id, approval_id) DO UPDATE SET draft_revision=EXCLUDED.draft_revision, draft_name=EXCLUDED.draft_name,
        draft_purpose=EXCLUDED.draft_purpose, draft_cohort_id=EXCLUDED.draft_cohort_id, draft_base_revision=EXCLUDED.draft_base_revision,
        draft_saved_at=EXCLUDED.draft_saved_at`;
  }

  private writePosition(tx: Tx, scope: OrganizationScope, revision: number, view: CohortPosition) {
    return tx.$executeRaw`INSERT INTO organization_cohort_editors
        (membership_id, approval_id, view_revision, view_status, view_search, view_after, view_cohort_id)
      VALUES (${scope.membership},${scope.approval},${revision},${view.status},${view.search},${view.after}::uuid,${view.cohortId}::uuid)
      ON CONFLICT (membership_id, approval_id) DO UPDATE SET view_revision=EXCLUDED.view_revision, view_status=EXCLUDED.view_status,
        view_search=EXCLUDED.view_search, view_after=EXCLUDED.view_after, view_cohort_id=EXCLUDED.view_cohort_id`;
  }

  private audit(tx: Tx, scope: OrganizationScope, uid: string, cohort: string, action: string) {
    return tx.$executeRaw`INSERT INTO audit_events(id,uid,"workspaceId",operation,"actorType","actorUid","resourceType","resourceId",outcome)
      VALUES (${randomUUID()},${uid},${scope.id},${action},'user',${uid},'organizationCohort',${cohort},'SUCCESS')`;
  }

  private async uniqueName(tx: Tx, scope: OrganizationScope, name: string, excluding: string | null) {
    const [existing] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text FROM organization_cohorts WHERE workspace_id=${scope.id} AND archived_at IS NULL AND lower(name)=lower(${name})
        AND (${excluding}::uuid IS NULL OR id<>${excluding}::uuid)`;
    if (existing) throw cohortConflict('cohort_name_in_use', 'An active cohort already uses this name.');
  }

  private async saveCohort(tx: Tx, scope: OrganizationScope, uid: string, editor: Editor, revision: number) {
    const draft = editor.draft.value;
    const { name, purpose } = savedCohortFields(draft);
    const existing = draft.cohortId ? await this.cohort(tx, scope, draft.cohortId) : null;
    if (existing && (existing.revision !== draft.baseRevision || existing.archivedAt)) {
      throw cohortConflict('cohort_draft_base_changed', 'This cohort has a newer version. Review your edits against it before saving.');
    }
    await this.uniqueName(tx, scope, name, existing?.id ?? null);
    const id = existing?.id ?? randomUUID();
    if (existing) {
      await tx.$executeRaw`UPDATE organization_cohorts SET name=${name}, purpose=${purpose}, revision=revision+1, updated_at=clock_timestamp()
        WHERE workspace_id=${scope.id} AND id=${id}::uuid`;
    } else {
      await tx.$executeRaw`INSERT INTO organization_cohorts (id, workspace_id, approval_id, name, purpose)
        VALUES (${id}::uuid,${scope.id},${scope.approval},${name},${purpose})`;
    }
    await this.writeDraft(tx, scope, revision, emptyCohortDraft);
    await this.writePosition(tx, scope, editor.view.revision + 1, { ...defaultCohortPosition, cohortId: id });
    await this.audit(tx, scope, uid, id, existing ? 'organization.cohort.updated' : 'organization.cohort.created');
    return id;
  }

  private async changeMembership(tx: Tx, scope: OrganizationScope, uid: string, cohort: Cohort,
    command: Extract<CohortCommand, { action: 'member' }>) {
    if (cohort.archivedAt) throw cohortConflict();
    const [member] = await tx.$queryRaw<{ uid: string }[]>`
      SELECT m.uid FROM workspace_memberships m WHERE m.id=${command.memberId}
        AND m."workspaceId"=${scope.id} AND ${eligibleMember}`;
    if (!member) throw cohortUnavailable();
    const changed = command.add
      ? await tx.$executeRaw`INSERT INTO organization_cohort_members(cohort_id,workspace_id,member_uid)
        VALUES (${cohort.id}::uuid,${scope.id},${member.uid}) ON CONFLICT (cohort_id,member_uid) DO NOTHING`
      : await tx.$executeRaw`DELETE FROM organization_cohort_members WHERE workspace_id=${scope.id}
        AND cohort_id=${cohort.id}::uuid AND member_uid=${member.uid}`;
    if (changed !== 1) throw cohortConflict('cohort_members_changed', 'The cohort roster has changed.');
    await tx.$executeRaw`UPDATE organization_cohorts SET revision=revision+1, updated_at=clock_timestamp()
      WHERE workspace_id=${scope.id} AND id=${cohort.id}::uuid`;
    await this.audit(tx, scope, uid, cohort.id, command.add ? 'organization.cohort.member_added' : 'organization.cohort.member_removed');
  }

  private async archive(tx: Tx, scope: OrganizationScope, uid: string, cohort: Cohort, archived: boolean) {
    if (Boolean(cohort.archivedAt) === archived) throw cohortConflict();
    if (!archived) await this.uniqueName(tx, scope, cohort.name, cohort.id);
    await tx.$executeRaw`UPDATE organization_cohorts SET archived_at=CASE WHEN ${archived} THEN clock_timestamp() ELSE NULL END,
      revision=revision+1, updated_at=clock_timestamp() WHERE workspace_id=${scope.id} AND id=${cohort.id}::uuid`;
    await this.audit(tx, scope, uid, cohort.id, archived ? 'organization.cohort.archived' : 'organization.cohort.restored');
  }

  private async apply(tx: Tx, scope: OrganizationScope, uid: string, command: CohortCommand, revision: number) {
    if (command.action === 'member' || command.action === 'archive') {
      const cohort = await this.cohort(tx, scope, command.cohortId);
      if (cohort.revision !== command.expectedRevision) throw cohortConflict();
      if (command.action === 'member') await this.changeMembership(tx, scope, uid, cohort, command);
      else await this.archive(tx, scope, uid, cohort, command.archived);
      return cohort.id;
    }
    const editor = await this.editor(tx, scope);
    if (command.action === 'position') {
      if (editor.view.revision !== command.expectedRevision) throw cohortConflict('cohort_view_changed');
      if (command.value.cohortId) await this.cohort(tx, scope, command.value.cohortId);
      if (command.value.after && (await this.listPage(tx, scope, command.value)).pageReset) throw cohortConflict('cohort_view_changed');
      await this.writePosition(tx, scope, revision, command.value);
      return command.value.cohortId;
    }
    if (editor.draft.revision !== command.expectedRevision) throw cohortConflict('cohort_draft_changed');
    if (command.action === 'save') return this.saveCohort(tx, scope, uid, editor, revision);
    if (command.value.cohortId) await this.cohort(tx, scope, command.value.cohortId);
    await this.writeDraft(tx, scope, revision, command.value);
    return command.value.cohortId;
  }

  command(uid: string, workspaceId: string, command: CohortCommand) {
    return this.approved(uid, workspaceId, async (tx, scope): Promise<Receipt> => {
      const kind = 'organization.cohort.' + command.action;
      const key = 'org-cohort-v1-' + digest([uid, scope.id, command.commandId]);
      const payloadDigest = digest([scope.membership, scope.approval, command]);
      const revision = command.expectedRevision + 1;
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${organizationCohortLockKey(scope.id)},0))`;
      const previous = await tx.commandResult.findUnique({ where: { commandId: key },
        select: { uid: true, workspaceId: true, kind: true, status: true, payloadDigest: true, revision: true, resultJson: true } });
      if (previous) {
        const receipt = previous.resultJson as Receipt | null;
        if (previous.uid !== uid || previous.workspaceId !== workspaceId || previous.kind !== kind ||
            previous.status !== 'COMMITTED' || previous.revision !== revision || previous.payloadDigest !== payloadDigest ||
            receipt?.revision !== revision || receipt.commandId !== command.commandId || receipt.uid !== uid ||
            receipt.workspaceId !== workspaceId || receipt.action !== command.action) throw cohortConflict('cohort_command_changed');
        return { ...receipt, replayed: true };
      }
      const cohortId = await this.apply(tx, scope, uid, command, revision);
      const receipt: Receipt = { version: 1, uid, workspaceId, revision, commandId: command.commandId, action: command.action, cohortId, replayed: false };
      await tx.commandResult.create({ select: { id: true }, data: { uid, workspaceId, commandId: key, kind, payloadDigest,
        status: 'COMMITTED', revision, committedAt: new Date(), resultJson: receipt } });
      return receipt;
    });
  }
}
