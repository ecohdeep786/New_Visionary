import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { assignedCurriculum, browsePublishedCurriculum, publishedCurriculumTopic, sameCurriculumReference } from '../classroom/classroom-curriculum';
import { canonicalCurriculumSelection, curriculumSelectionKey } from '../learning/curriculum-selection';
import { cohortUnavailable, type memberCohortQuery } from './cohort.contract';
import { organizationCohortLockKey } from './cohort.service';
import { OrganizationService, type OrganizationScope } from './organization.service';
import { curriculumConflict, curriculumDraftChanged, curriculumUnavailable, emptyCurriculumDraft, initialCatalogue, initialCurriculumView,
  organizationCurriculumDraft, organizationCurriculumView, sourceChanged, type CurriculumCommand, type CurriculumDraft, type CurriculumView,
  type organizationCurriculumQuery } from './organization-curriculum.contract';

type Tx = Prisma.TransactionClient;
type Cohort = { id: string; name: string; revision: number; archived: boolean };
type Assignment = {
  id: string; cohortId: string; cohortName: string; cohortRevision: number; cohortArchived: boolean;
  releaseId: string; releaseRevision: number; topicId: string; digest: string; title: string;
  revision: number; assignedAt: Date; withdrawnAt: Date | null;
};
type MemberCohort = { id: string; name: string };
type MemberAssignment = Pick<Assignment, 'id' | 'releaseId' | 'topicId' | 'digest' | 'title'>;
type Receipt = { version: 1; uid: string; workspaceId: string; commandId: string; revision: number;
  action: CurriculumCommand['action']; assignmentId: string | null; replayed: boolean };

const pageSize = 15;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const changed = () => curriculumConflict('curriculum_assignment_changed', 'The curriculum assignment changed. Review the latest record.');
const viewChanged = () => curriculumConflict('curriculum_view_changed', 'The saved curriculum view changed.');
const cohortChanged = () => curriculumConflict('curriculum_cohort_changed', 'The cohort changed. Choose the current cohort to continue.');
const referenceOf = (row: Pick<Assignment, 'releaseId' | 'topicId' | 'digest'>) => ({ releaseId: row.releaseId, topicId: row.topicId, digest: row.digest });
const viewOf = (row: Assignment) => ({ id: row.id, cohortId: row.cohortId, cohortName: row.cohortName,
  cohortRevision: row.cohortRevision, cohortArchived: row.cohortArchived, releaseRevision: row.releaseRevision, title: row.title,
  reference: referenceOf(row), revision: row.revision, assignedAt: row.assignedAt.toISOString(),
  withdrawnAt: row.withdrawnAt?.toISOString() ?? null });
const projection = Prisma.sql`a.id::text, a.cohort_id::text AS "cohortId", c.name AS "cohortName",
  a.cohort_revision AS "cohortRevision", (c.archived_at IS NOT NULL) AS "cohortArchived",
  a.release_id AS "releaseId", a.release_revision AS "releaseRevision", a.topic_id AS "topicId",
  a.source_digest AS digest, a.topic_title AS title, a.revision, a.assigned_at AS "assignedAt", a.withdrawn_at AS "withdrawnAt"`;
const from = Prisma.sql`FROM organization_curriculum_assignments a
  JOIN organization_cohorts c ON c.id=a.cohort_id AND c.workspace_id=a.workspace_id`;

export async function verifyOrganizationCurriculumAccess(tx: Tx) {
  const [result] = await tx.$queryRaw<{ safe: boolean }[]>`
    WITH catalogue(name) AS (VALUES ('curriculum_releases'), ('curriculum_sources'), ('board_master'), ('grade_master'),
      ('subject_master'), ('book_master'), ('chapter_master'), ('topic_master')),
    writable(table_name,column_name) AS (VALUES ('organization_curriculum_assignments','revision'),
      ('organization_curriculum_assignments','withdrawn_at'), ('organization_curriculum_editors','draft_revision'),
      ('organization_curriculum_editors','draft'), ('organization_curriculum_editors','draft_saved_at'),
      ('organization_curriculum_editors','view_revision'), ('organization_curriculum_editors','view')),
    fixed(table_name,column_name) AS (VALUES ('organization_curriculum_assignments','id'), ('organization_curriculum_assignments','workspace_id'),
      ('organization_curriculum_assignments','cohort_id'), ('organization_curriculum_assignments','approval_id'),
      ('organization_curriculum_assignments','cohort_revision'), ('organization_curriculum_assignments','release_id'),
      ('organization_curriculum_assignments','topic_id'), ('organization_curriculum_assignments','source_digest'),
      ('organization_curriculum_assignments','topic_title'), ('organization_curriculum_assignments','release_revision'),
      ('organization_curriculum_assignments','assigned_at'), ('organization_curriculum_editors','membership_id'), ('organization_curriculum_editors','approval_id'))
    SELECT EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid=to_regclass('organization_curriculum_assignments')
        AND conname='organization_curriculum_topic_reference_check' AND convalidated)
      AND (SELECT bool_and(has_table_privilege(name,'SELECT')) FROM catalogue)
      AND (SELECT bool_and(has_table_privilege(name,'SELECT') AND has_table_privilege(name,'INSERT') AND
        NOT has_table_privilege(name,'DELETE,TRUNCATE,TRIGGER'))
        FROM (VALUES ('organization_curriculum_assignments'), ('organization_curriculum_editors')) AS records(name))
      AND (SELECT bool_and(has_column_privilege(table_name,column_name,'UPDATE')) FROM writable)
      AND has_column_privilege('organization_curriculum_editors','draft_saved_at','SELECT')
      AND NOT EXISTS (SELECT 1 FROM fixed WHERE has_column_privilege(table_name,column_name,'UPDATE'))
      AND (SELECT bool_and(has_column_privilege('audit_events',name,'INSERT'))
        FROM (VALUES ('id'),('uid'),('workspaceId'),('operation'),('actorType'),('actorUid'),('resourceType'),('resourceId'),('outcome')) AS audit(name))
      AND has_column_privilege('command_results','resultJson','INSERT')
      AND has_column_privilege('command_results','resultJson','SELECT') AS safe`;
  if (!result?.safe) throw Error('Organization curriculum access is unavailable.');
}

@Injectable()
export class OrganizationCurriculumService {
  constructor(private readonly config: ConfigService, private readonly organization: OrganizationService) {}

  private approved<T>(uid: string, workspace: string, run: (tx: Tx, scope: OrganizationScope) => Promise<T>) {
    if (this.config.get('DATA_ORGANIZATION_COHORTS_ENABLED') !== 'true' ||
        this.config.get('DATA_ORGANIZATION_CURRICULUM_ENABLED') !== 'true') throw curriculumUnavailable();
    return this.organization.withApproval(uid, workspace, 'academic', run);
  }

  private async editor(tx: Tx, scope: OrganizationScope) {
    const [row] = await tx.$queryRaw<{ draftRevision: number; draft: unknown; viewRevision: number; view: unknown }[]>`
      SELECT draft_revision AS "draftRevision", draft, view_revision AS "viewRevision", view
      FROM organization_curriculum_editors WHERE membership_id=${scope.membership} AND approval_id=${scope.approval}`;
    return { draft: { revision: row?.draftRevision ?? 0, value: row?.draft ? organizationCurriculumDraft(row.draft) : emptyCurriculumDraft },
      position: row?.view ? organizationCurriculumView(row.view) : initialCurriculumView, viewRevision: row?.viewRevision ?? 0 };
  }

  private async cohort(tx: Tx, scope: OrganizationScope, id: string) {
    const [row] = await tx.$queryRaw<Cohort[]>`SELECT id::text, name, revision, archived_at IS NOT NULL AS archived
      FROM organization_cohorts WHERE workspace_id=${scope.id} AND id=${id}::uuid`;
    if (!row) throw curriculumUnavailable();
    return row;
  }

  private async targets(tx: Tx, scope: OrganizationScope, after: string | null) {
    const rows = await tx.$queryRaw<Cohort[]>`SELECT id::text, name, revision, false AS archived
      FROM organization_cohorts WHERE workspace_id=${scope.id} AND archived_at IS NULL
      ${after ? Prisma.sql`AND id>${after}::uuid` : Prisma.empty}
      ORDER BY id LIMIT ${pageSize + 1}`;
    return { items: rows.slice(0, pageSize), next: rows.length > pageSize ? rows[pageSize - 1].id : null };
  }

  private async readAssignment(tx: Tx, scope: OrganizationScope, id: string, cohortId: string | null = null) {
    const [row] = await tx.$queryRaw<Assignment[]>`SELECT ${projection} ${from}
      WHERE a.workspace_id=${scope.id} AND a.id=${id}::uuid
        ${cohortId ? Prisma.sql`AND a.cohort_id=${cohortId}::uuid` : Prisma.empty}`;
    if (!row) throw curriculumUnavailable();
    return row;
  }

  private async assignmentPage(tx: Tx, scope: OrganizationScope, view: CurriculumView) {
    const filter = Prisma.sql`a.workspace_id=${scope.id}
      AND (${view.status}='all' OR (a.withdrawn_at IS NULL)=(${view.status}='active'))
      ${view.cohortId ? Prisma.sql`AND a.cohort_id=${view.cohortId}::uuid` : Prisma.empty}`;
    const [cursor] = view.after ? await tx.$queryRaw<{ at: Date; id: string }[]>`
      SELECT assigned_at AS at,id::text FROM organization_curriculum_assignments a WHERE ${filter} AND id=${view.after}::uuid` : [];
    const rows = await tx.$queryRaw<Assignment[]>`SELECT ${projection} ${from} WHERE ${filter}
      ${cursor ? Prisma.sql`AND (a.assigned_at,a.id)<(${cursor.at},${cursor.id}::uuid)` : Prisma.empty}
      ORDER BY a.assigned_at DESC, a.id DESC LIMIT ${pageSize + 1}`;
    return { items: rows.slice(0, pageSize).map(viewOf), next: rows.length > pageSize ? rows[pageSize - 1].id : null,
      pageReset: Boolean(view.after && !cursor) };
  }

  list(uid: string, workspaceId: string, query: ReturnType<typeof organizationCurriculumQuery>) {
    return this.approved(uid, workspaceId, async (tx, scope) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(hashtextextended(${organizationCohortLockKey(scope.id)},0))`;
      const editor = await this.editor(tx, scope);
      const position = query.view ?? editor.position;
      const selectedCohort = position.cohortId ? await this.cohort(tx, scope, position.cohortId) : null;
      const selected = position.assignmentId ? await this.readAssignment(tx, scope, position.assignmentId, position.cohortId) : null;
      const page = await this.assignmentPage(tx, scope, position);
      const catalogue = await browsePublishedCurriculum(tx, position.source);
      const draft = editor.draft.value;
      const draftCohort = draft.cohortId ? await this.cohort(tx, scope, draft.cohortId) : null;
      const verifiedDraft = draft.reference ? await publishedCurriculumTopic(tx, draft.reference.releaseId, draft.reference.topicId, true) : null;
      const draftSource = verifiedDraft && sameCurriculumReference(verifiedDraft.reference, draft.reference) ? verifiedDraft : null;
      return { version: 1, uid, workspaceId, workspaceName: scope.name, ...editor,
        position: { ...position, source: catalogue ? position.source : initialCatalogue, after: page.pageReset ? null : position.after },
        catalogue: catalogue ?? await browsePublishedCurriculum(tx, initialCatalogue),
        sourceReset: catalogue === null, page, targets: await this.targets(tx, scope, query.targetAfter),
        draftCohort, draftSource, selectedCohort,
        selected: selected ? { ...viewOf(selected), source: await assignedCurriculum(tx, referenceOf(selected)) } : null };
    });
  }

  memberCohorts(uid: string, workspaceId: string, query: ReturnType<typeof memberCohortQuery>) {
    if (this.config.get('DATA_ORGANIZATION_COHORTS_ENABLED') !== 'true' ||
        this.config.get('DATA_ORGANIZATION_CURRICULUM_ENABLED') !== 'true') throw cohortUnavailable();
    return this.organization.withCurriculumAudience(uid, workspaceId, async (tx, scope, profile) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(hashtextextended(${organizationCohortLockKey(scope.id)},0))`;
      const { cohortId, assignmentId, after } = query;
      const envelope = { version: 1, uid, workspaceId };
      const enrolled = Prisma.sql`FROM organization_cohort_members m JOIN organization_cohorts c
        ON c.id=m.cohort_id AND c.workspace_id=m.workspace_id
        WHERE m.member_uid=${uid} AND m.workspace_id=${scope.id} AND c.archived_at IS NULL`;
      if (!cohortId) {
        const cohorts = await tx.$queryRaw<MemberCohort[]>`SELECT c.id::text,c.name ${enrolled}
          ${after ? Prisma.sql`AND c.id>${after}::uuid AND EXISTS (SELECT 1 ${enrolled} AND c.id=${after}::uuid)` : Prisma.empty}
          ORDER BY c.id LIMIT ${pageSize + 1}`;
        return { ...envelope, cohorts: cohorts.slice(0, pageSize), cohort: null, items: [], selected: null,
          nextAfter: cohorts.length > pageSize ? cohorts[pageSize - 1].id : null };
      }
      const [cohort] = await tx.$queryRaw<MemberCohort[]>`SELECT c.id::text,c.name ${enrolled} AND c.id=${cohortId}::uuid`;
      if (!cohort) throw cohortUnavailable();
      const assigned = Prisma.sql`FROM organization_curriculum_assignments a WHERE a.workspace_id=${scope.id}
        AND a.cohort_id=${cohortId}::uuid AND a.approval_id=${scope.approval} AND a.withdrawn_at IS NULL`;
      const [selected] = assignmentId ? await tx.$queryRaw<MemberAssignment[]>`
        SELECT a.id::text,a.topic_title AS title,a.release_id AS "releaseId",a.topic_id AS "topicId",a.source_digest AS digest
        ${assigned} AND a.id=${assignmentId}::uuid` : [];
      if (assignmentId && !selected) throw cohortUnavailable();
      const items = await tx.$queryRaw<Pick<MemberAssignment, 'id' | 'title'>[]>`
        SELECT a.id::text,a.topic_title AS title ${assigned}
        ${after ? Prisma.sql`AND a.id>${after}::uuid AND EXISTS (SELECT 1 ${assigned} AND a.id=${after}::uuid)` : Prisma.empty}
        ORDER BY a.id LIMIT ${pageSize + 1}`;
      const source = selected ? await assignedCurriculum(tx, referenceOf(selected)) : null;
      const selection = source?.status === 'ready' && this.config.get('DATA_PERSONAL_CURRICULUM_ENABLED') === 'true'
        ? canonicalCurriculumSelection(profile) : null;
      const [personal] = selection && source?.status === 'ready' ? await tx.$queryRaw<{ workspaceId: string }[]>`
        SELECT w.id AS "workspaceId" FROM workspaces w
        JOIN workspace_memberships m ON m."workspaceId"=w.id AND m.uid=${uid} AND m.role='OWNER'
        JOIN curriculum_releases r ON r.id=${source.reference.releaseId}
          AND r."selectionKey"=${curriculumSelectionKey(selection)} AND r.status='published' AND r."isCurrent"
        WHERE w.uid=${uid} AND w."isPersonal"
          AND NOT EXISTS (SELECT 1 FROM deletion_tombstones t
            WHERE t."resourceType"='workspace' AND t."resourceId"=w.id)
        ORDER BY w.id LIMIT 1` : [];
      return { ...envelope, cohort, cohorts: [], items: items.slice(0, pageSize),
        selected: selected ? { id: selected.id, title: selected.title, source,
          learn: personal ? { workspaceId: personal.workspaceId, topicId: selected.topicId } : null } : null,
        nextAfter: items.length > pageSize ? items[pageSize - 1].id : null };
    });
  }

  private writeDraft(tx: Tx, scope: OrganizationScope, revision: number, draft: CurriculumDraft) {
    return tx.$executeRaw`INSERT INTO organization_curriculum_editors(membership_id,approval_id,draft_revision,draft,draft_saved_at)
      VALUES (${scope.membership},${scope.approval},${revision},${JSON.stringify(draft)}::jsonb,clock_timestamp())
      ON CONFLICT (membership_id,approval_id) DO UPDATE SET draft_revision=EXCLUDED.draft_revision, draft=EXCLUDED.draft,
        draft_saved_at=EXCLUDED.draft_saved_at`;
  }

  private writeView(tx: Tx, scope: OrganizationScope, revision: number, view: CurriculumView) {
    return tx.$executeRaw`INSERT INTO organization_curriculum_editors(membership_id,approval_id,view_revision,view)
      VALUES (${scope.membership},${scope.approval},${revision},${JSON.stringify(view)}::jsonb)
      ON CONFLICT (membership_id,approval_id) DO UPDATE SET view_revision=EXCLUDED.view_revision, view=EXCLUDED.view`;
  }

  private audit(tx: Tx, scope: OrganizationScope, uid: string, id: string, operation: string) {
    return tx.$executeRaw`INSERT INTO audit_events(id,uid,"workspaceId",operation,"actorType","actorUid","resourceType","resourceId",outcome)
      VALUES (${randomUUID()},${uid},${scope.id},${operation},'user',${uid},'organizationCurriculum',${id},'SUCCESS')`;
  }

  private async saveDraft(tx: Tx, scope: OrganizationScope, current: CurriculumDraft, next: CurriculumDraft, revision: number) {
    if (next.cohortId && (next.cohortId !== current.cohortId || next.cohortRevision !== current.cohortRevision)) {
      const cohort = await this.cohort(tx, scope, next.cohortId);
      if (cohort.archived || cohort.revision !== next.cohortRevision) throw cohortChanged();
    }
    if (next.reference && !sameCurriculumReference(current.reference, next.reference)) {
      const material = await publishedCurriculumTopic(tx, next.reference.releaseId, next.reference.topicId, true);
      if (!material || !sameCurriculumReference(material.reference, next.reference)) throw sourceChanged();
    }
    await this.writeDraft(tx, scope, revision, next);
  }

  private async assign(tx: Tx, scope: OrganizationScope, uid: string, editor: Awaited<ReturnType<OrganizationCurriculumService['editor']>>, revision: number) {
    const { cohortId, cohortRevision, reference } = editor.draft.value;
    if (!cohortId || !cohortRevision || !reference) throw new BadRequestException('Choose a published topic and a cohort.');
    const cohort = await this.cohort(tx, scope, cohortId);
    if (cohort.archived || cohort.revision !== cohortRevision) throw cohortChanged();
    const material = await publishedCurriculumTopic(tx, reference.releaseId, reference.topicId, true);
    if (!material || !sameCurriculumReference(material.reference, reference)) throw sourceChanged();
    const [existing] = await tx.$queryRaw<{ id: string }[]>`SELECT id::text FROM organization_curriculum_assignments
      WHERE workspace_id=${scope.id} AND cohort_id=${cohortId}::uuid AND topic_id=${reference.topicId} AND withdrawn_at IS NULL`;
    if (existing) throw curriculumConflict('curriculum_already_assigned', 'This topic already has an active assignment for the cohort.');
    const id = randomUUID();
    await tx.$executeRaw`INSERT INTO organization_curriculum_assignments
        (id,workspace_id,cohort_id,approval_id,cohort_revision,release_id,topic_id,source_digest,topic_title,release_revision)
      VALUES (${id}::uuid,${scope.id},${cohortId}::uuid,${scope.approval},${cohortRevision},${reference.releaseId},${reference.topicId},
        ${reference.digest},${material.topic.title},${material.release.revision})`;
    await this.writeDraft(tx, scope, revision, emptyCurriculumDraft);
    await this.writeView(tx, scope, editor.viewRevision + 1, { ...editor.position, cohortId, assignmentId: id, status: 'active', after: null });
    await this.audit(tx, scope, uid, id, 'organization.curriculum.assigned');
    return id;
  }

  private async apply(tx: Tx, scope: OrganizationScope, uid: string, command: CurriculumCommand, revision: number) {
    if (command.action === 'withdraw') {
      const record = await this.readAssignment(tx, scope, command.assignmentId);
      if (record.withdrawnAt || record.revision !== command.expectedRevision) throw changed();
      await tx.$executeRaw`UPDATE organization_curriculum_assignments SET revision=2, withdrawn_at=clock_timestamp()
        WHERE workspace_id=${scope.id} AND id=${record.id}::uuid`;
      await this.audit(tx, scope, uid, record.id, 'organization.curriculum.withdrawn');
      return record.id;
    }
    const editor = await this.editor(tx, scope);
    if (command.action === 'position') {
      if (editor.viewRevision !== command.expectedRevision) throw viewChanged();
      const view = command.value;
      if (view.cohortId) await this.cohort(tx, scope, view.cohortId);
      if (view.assignmentId) await this.readAssignment(tx, scope, view.assignmentId, view.cohortId);
      if (view.after && (await this.assignmentPage(tx, scope, view)).pageReset) throw viewChanged();
      if (!await browsePublishedCurriculum(tx, view.source)) throw sourceChanged();
      await this.writeView(tx, scope, revision, view);
      return null;
    }
    if (editor.draft.revision !== command.expectedRevision) throw curriculumDraftChanged();
    if (command.action === 'assign') return this.assign(tx, scope, uid, editor, revision);
    await this.saveDraft(tx, scope, editor.draft.value, command.value, revision);
    return null;
  }

  command(uid: string, workspaceId: string, command: CurriculumCommand) {
    return this.approved(uid, workspaceId, async (tx, scope): Promise<Receipt> => {
      const kind = 'organization.curriculum.' + command.action;
      const key = 'org-curriculum-v1-' + digest([uid, scope.id, command.commandId]);
      const payloadDigest = digest([scope.membership, scope.approval, command]);
      const revision = command.expectedRevision + 1;
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${organizationCohortLockKey(scope.id)},0))`;
      const prior = await tx.commandResult.findUnique({ where: { commandId: key },
        select: { uid: true, workspaceId: true, kind: true, status: true, payloadDigest: true, revision: true, resultJson: true } });
      if (prior) {
        const receipt = prior.resultJson as Receipt | null;
        if (prior.uid !== uid || prior.workspaceId !== workspaceId || prior.kind !== kind || prior.status !== 'COMMITTED' ||
            prior.revision !== revision || prior.payloadDigest !== payloadDigest || receipt?.version !== 1 ||
            receipt.uid !== uid || receipt.workspaceId !== workspaceId || receipt.revision !== revision ||
            receipt.commandId !== command.commandId || receipt.action !== command.action) {
          throw curriculumConflict('curriculum_command_changed', 'This curriculum command has already been used.');
        }
        return { ...receipt, replayed: true };
      }
      const assignmentId = await this.apply(tx, scope, uid, command, revision);
      const receipt: Receipt = { version: 1, uid, workspaceId, revision, commandId: command.commandId,
        action: command.action, assignmentId, replayed: false };
      await tx.commandResult.create({ select: { id: true }, data: { uid, workspaceId, commandId: key, kind, payloadDigest,
        status: 'COMMITTED', revision, committedAt: new Date(), resultJson: receipt } });
      return receipt;
    });
  }
}
