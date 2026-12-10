import { ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type LocalMigration, type Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { LearningService } from '../learning/learning.service';
import { planDay, savePlanDeferral } from '../continuity/plan-deferrals.service';
import { OrganizationService, type OrganizationScope } from '../organization/organization.service';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { findPreparationDraft } from '../classroom/classroom-preparation.service';
import { importDevicePreparation, verifyDevicePreparation } from './device-preparation-transfer';
import { DeviceProjectTransfer } from './device-project-transfer';
import { importDeviceClasswork, previewDeviceClasswork, verifyDeviceClasswork, verifyDeviceClassworkBatch } from './device-classwork-transfer';
import { importDeviceConversation, verifyDeviceConversation } from './device-guide-transfer';
import { importDeviceReview, previewDeviceReviews, verifyDeviceReview, verifyDeviceReviewBatch } from './device-review-transfer';
import { importDeviceSeat, previewDeviceSeats, readDeviceSeat, verifyDeviceSeat } from './device-seat-transfer';
import { importDeviceStudy, readDeviceStudies, verifyDeviceStudy } from './device-study-transfer';
import { confirmEarlierSubmissions, importEarlierSubmission, previewEarlierSubmissions, readEarlierSubmissions, verifyEarlierSubmissions } from './device-submission-transfer';
import type { earlierSubmissionPreview, earlierSubmissionQuery } from './classroom-submission-transfer.contract';
import { confirmStageTransitions, importStageRecords, readStageProfile, verifyStageRecords, writeStageProfileDraft } from './device-stage-transfer';
import { confirmMentorRecords, earlierMentorHistory, importMentorRecords, mentorRestoreSettings, requireMentorRestore,
  updateMentorRestoreSettings, verifyMentorRecords } from './device-mentor-history';
import { mentorClassroomIds, supportsMentorHistory, type mentorClassroomQuery, type mentorHistoryCommand,
  type mentorHistoryQuery } from './mentor-history.contract';
import { deviceClassroomMatches, lockDeviceClassrooms, matchStageClassrooms, requireDeviceClassrooms } from './device-classroom-scope';
import { stagePromotionReferences, type stageClassroomPreview, type stageDraftCommand, type stageProfileQuery } from './stage-transfer.contract';
import { supportsCurriculumDrafts, type curriculumDraftCommand, type curriculumDraftQuery } from './curriculum-draft.contract';
import { supportsCareerDirections } from './career-direction-transfer.contract';
import { confirmCareerDirections, importCareerDirection, verifyCareerDirections } from './device-career-direction';
import { confirmCurriculumDrafts, importCurriculumDrafts, readCurriculumDrafts, verifyCurriculumDrafts, writeCurriculumDraft } from './device-curriculum-transfer';
import { migrationDigest, migrationManifestEntry, migrationObjectId, type LocalMigrationBatchCommand, type LocalMigrationCommit,
  type LocalMigrationPlan, type migrationClassroomQuery, type migrationProjectQuery, type migrationReviewQuery,
  type migrationSeatQuery, type migrationStudyQuery } from './local-migration.contract';

const changed = () => new ConflictException('This transfer changed. Your device records were kept.');
const lessonKind = 'learningUnits' as const;
const learnerStage = (role: string) => role === 'student' || role === 'professional';

function manifest(row: LocalMigration): LocalMigrationPlan['batches'] {
  if (!Array.isArray(row.manifest) || !row.manifest.length) throw new ServiceUnavailableException('Your transfer manifest could not be confirmed.');
  // JSONB can reorder keys. Rebuild each entry in the digest's canonical order.
  return (row.manifest as LocalMigrationPlan['batches']).map(migrationManifestEntry);
}

function status(row: LocalMigration) {
  const totals = manifest(row).reduce((counts, batch) => {
    counts[batch.kind ?? lessonKind] += batch.count;
    return counts;
  }, { learningUnits: 0, projectDrafts: 0, guideConversations: 0, classworkDrafts: 0, classworkStudies: 0, reviewDrafts: 0,
    seatRequests: 0, preparationDrafts: 0, planDeferrals: 0, stageRecords: 0, mentorRecords: 0, curriculumDrafts: 0, careerDirections: 0, classworkSubmissions: 0 });
  const counts = { learningUnits: totals.learningUnits,
    ...(totals.projectDrafts ? { projectDrafts: totals.projectDrafts } : {}),
    ...(totals.guideConversations ? { guideConversations: totals.guideConversations } : {}),
    ...(totals.classworkDrafts ? { classworkDrafts: totals.classworkDrafts } : {}),
    ...(totals.classworkStudies ? { classworkStudies: totals.classworkStudies } : {}),
    ...(totals.reviewDrafts ? { reviewDrafts: totals.reviewDrafts } : {}),
    ...(totals.seatRequests ? { seatRequests: totals.seatRequests } : {}),
    ...(totals.preparationDrafts ? { preparationDrafts: totals.preparationDrafts } : {}),
    ...(totals.planDeferrals ? { planDeferrals: totals.planDeferrals } : {}),
    ...(totals.stageRecords ? { stageRecords: totals.stageRecords } : {}),
    ...(totals.mentorRecords ? { mentorRecords: totals.mentorRecords } : {}),
    ...(totals.curriculumDrafts ? { curriculumDrafts: totals.curriculumDrafts } : {}),
    ...(totals.careerDirections ? { careerDirections: totals.careerDirections } : {}),
    ...(totals.classworkSubmissions ? { classworkSubmissions: totals.classworkSubmissions } : {}) };
  return { version: 1, uid: row.uid, workspaceId: row.workspaceId, migrationId: row.id, sourceDigest: row.sourceDigest,
    status: row.completedAt ? 'complete' as const : 'in_progress' as const,
    createdAt: row.createdAt.toISOString(), counts,
    ...(row.completedAt ? { completedAt: row.completedAt.toISOString(), receiptDigest: row.receiptDigest } : {}) };
}

async function confirmedPlanDeferrals(tx: Prisma.TransactionClient, owner: { uid: string; workspaceId: string },
  items: { objectId: string; sourceId: string; fingerprint: string }[]) {
  if (!items.length) return [];
  const rows = await tx.planDeferral.findMany({ where: { ...owner, id: { in: items.map(item => item.objectId) } },
    select: { id: true, day: true, stepKey: true } });
  const byId = new Map(rows.map(row => [row.id, row]));
  return items.map(item => {
    const saved = byId.get(item.objectId);
    if (!saved) throw changed();
    const day = planDay(saved.day);
    const { stepKey } = saved;
    if (item.sourceId !== day + ':' + stepKey || item.fingerprint !== migrationDigest({ id: item.sourceId, day, stepKey })) throw changed();
    return { id: saved.id, sourceId: item.sourceId, day, stepKey };
  });
}

async function projectTransferClaims(tx: Prisma.TransactionClient, uid: string, workspaceId: string, role: string, artifactId: string) {
  const savedId = 'saved-project:' + artifactId;
  const editorPrefix = artifactId + ':tab:';
  const claims = await tx.$queryRaw<{ saved: boolean; fingerprint: string; completed: boolean }[]>`
    WITH copies AS (
      SELECT i."sourceId"=${savedId} AS saved, i.fingerprint, m."completedAt" IS NOT NULL AS completed, m."createdAt"
        FROM local_migration_items i JOIN local_migrations m ON m.id=i."migrationId"
        WHERE m.uid=${uid} AND m."workspaceId"=${workspaceId} AND m.role=${role}
          AND m."sourceWorkspaceId"=${uid + ':' + role} AND i.kind='projectDrafts'
          AND (i."sourceId" IN (${artifactId}, ${savedId}) OR left(i."sourceId",length(${editorPrefix}::text))=${editorPrefix})
    )
    SELECT DISTINCT ON (saved) saved,fingerprint,completed FROM copies ORDER BY saved,completed DESC,"createdAt" DESC`;
  const saved = claims.find(claim => claim.saved);
  return { earlierEditor: claims.some(claim => !claim.saved),
    saved: saved ? { fingerprint: saved.fingerprint, completed: saved.completed } : null };
}

@Injectable()
export class LocalMigrationService {
  constructor(private readonly connection: WorkspaceRuntimeConnection, private readonly workspaces: LearningWorkspaceAccess,
    private readonly learning: LearningService, private readonly projects: DeviceProjectTransfer, private readonly config: ConfigService,
    private readonly organization: OrganizationService) {}

  private get guideAvailable() { return this.config.get('DATA_GUIDE_ENABLED') === 'true'; }

  private planTransferAvailable(role: string) {
    return this.config.get('DATA_PLAN_DEFERRALS_ENABLED') === 'true' && (role === 'student' || role === 'professional');
  }

  private classworkAvailable(eligible: boolean) {
    return eligible && this.config.get('DATA_CLASSROOM_ENABLED') === 'true';
  }

  private requireClasswork(eligible: boolean) {
    if (!this.classworkAvailable(eligible)) throw new NotFoundException('Classroom transfer is unavailable.');
  }

  private careerDirectionsAvailable(role: string, eligible: boolean) {
    return eligible && supportsCareerDirections(role) && this.config.get('DATA_CAREER_ENABLED') === 'true';
  }

  private requireCareerDirections(role: string, eligible: boolean) {
    if (!this.careerDirectionsAvailable(role, eligible)) throw new NotFoundException('Earlier goal drafts are unavailable.');
  }

  private reviewAvailable(role: string) {
    return this.classworkAvailable(role === 'teacher');
  }

  private requireTeachingDrafts(role: string) {
    if (!this.reviewAvailable(role)) throw new NotFoundException('Teacher draft transfer is unavailable.');
  }

  private async transaction<T>(uid: string, operation: (tx: Prisma.TransactionClient) => Promise<T>, write = false) {
    try {
      const { client, identity } = this.connection.connect();
      return await client.$transaction(async tx => {
        await assertWorkspaceRuntimeIdentity(tx, identity);
        if (write) await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('device-transfer:' || ${uid}::text, 0))`;
        return operation(tx);
      }, { maxWait: 3000, timeout: 6000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Your device transfer could not be confirmed. Your device copy was kept.');
    }
  }

  private async owner(tx: Prisma.TransactionClient, uid: string, workspaceId: string) {
    const [owner] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT EXISTS(SELECT 1 FROM workspaces w JOIN workspace_memberships m
        ON m."workspaceId"=w.id AND m.uid=${uid} AND m.role='OWNER'
        WHERE w.id=${workspaceId} AND w.uid=${uid} AND w."isPersonal"
        AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d WHERE
          (d."resourceType"='person' AND d.uid=${uid}) OR (d."resourceType"='workspace' AND d."resourceId"=w.id))) AS allowed`;
    if (!owner?.allowed) throw new NotFoundException('This personal workspace is unavailable.');
  }

  private async transferScope(tx: Prisma.TransactionClient, uid: string, workspaceId: string, role: string) {
    if (role === 'organization') return this.organization.seatTransferScope(tx, uid, workspaceId);
    await this.owner(tx, uid, workspaceId);
    return null;
  }

  private async confirmScope(tx: Prisma.TransactionClient, uid: string, workspaceId: string, role: string, original: OrganizationScope | null) {
    const current = await this.transferScope(tx, uid, workspaceId, role);
    if (original?.approval !== current?.approval || original?.membership !== current?.membership) throw changed();
  }

  private async find(tx: Prisma.TransactionClient, uid: string, role: string, id: string, sourceDigest: string) {
    const row = await tx.localMigration.findFirst({ where: { id, uid, role } });
    if (!row) throw new NotFoundException('This transfer is unavailable.');
    const approval = await this.transferScope(tx, uid, row.workspaceId, role);
    if (row.sourceDigest !== sourceDigest) throw changed();
    return { row, approval };
  }

  private audit(tx: Prisma.TransactionClient, migration: LocalMigration, operation: string) {
    return tx.auditEvent.create({ data: { uid: migration.uid, workspaceId: migration.workspaceId, operation, actorType: 'user',
      resourceType: 'local_migration', resourceId: migration.id, outcome: 'SUCCESS' }, select: { id: true } });
  }

  read(uid: string, role: string, { workspaceId, sourceDigest }: { workspaceId: string; sourceDigest?: string },
    classworkEligible = false, projectEligible = false, careerEligible = false) {
    return this.transaction(uid, async tx => {
      const approval = await this.transferScope(tx, uid, workspaceId, role);
      const transfer = await tx.localMigration.findFirst({ where: { uid, role, workspaceId, sourceDigest },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      const receipt = transfer ? status(transfer) : null;
      let conversationId: string | undefined;
      if (transfer?.completedAt && this.guideAvailable && receipt?.counts.guideConversations === 1) {
        const item = await tx.localMigrationItem.findFirst({
          where: { migrationId: transfer.id, kind: 'guideConversations' }, select: { objectId: true, fingerprint: true },
        });
        if (item) {
          const conversation = await tx.guideConversation.findFirst({
            where: { id: item.objectId, uid, workspaceId, deviceFingerprint: item.fingerprint }, select: { id: true },
          });
          conversationId = conversation?.id;
        }
      }
      let copiedClassworkSubmissions;
      if (sourceDigest && transfer?.completedAt && receipt?.counts.classworkSubmissions && this.classworkAvailable(classworkEligible)) {
        const items = await tx.localMigrationItem.findMany({ where: { migrationId: transfer.id, kind: 'classworkSubmissions' },
          select: { objectId: true, sourceId: true, fingerprint: true } });
        const originals = await verifyEarlierSubmissions(tx, { uid, workspaceId },
          items.map(({ objectId, ...item }) => ({ id: objectId, ...item })), true);
        copiedClassworkSubmissions = originals.map(({ id, sourceId, fingerprint }) => ({ id, sourceId, fingerprint }));
      }
      let studyId: string | undefined;
      if (transfer?.completedAt && receipt?.counts.classworkStudies === 1 && this.classworkAvailable(classworkEligible)) {
        const item = await tx.localMigrationItem.findFirst({
          where: { migrationId: transfer.id, kind: 'classworkStudies' }, select: { objectId: true, fingerprint: true },
        });
        if (item) {
          const [study] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM earlier_classroom_studies WHERE id=${item.objectId}::uuid AND uid=${uid}
              AND workspace_id=${workspaceId} AND fingerprint=${item.fingerprint}`;
          studyId = study?.id;
        }
      }
      let review: { classId: string; assignmentId: string; submissionId: string } | undefined;
      if (transfer?.completedAt && receipt?.counts.reviewDrafts === 1 && this.reviewAvailable(role)) {
        const item = await tx.localMigrationItem.findFirst({ where: { migrationId: transfer.id, kind: 'reviewDrafts' },
          select: { objectId: true } });
        if (item) {
          const [match] = await previewDeviceReviews(tx, { uid, workspaceId }, [item.objectId]);
          if (match) review = { classId: match.classId, assignmentId: match.assignmentId, submissionId: match.id };
        }
      }
      let preparationId: string | undefined;
      if (transfer?.completedAt && receipt?.counts.preparationDrafts === 1 && this.reviewAvailable(role)) {
        const item = await tx.localMigrationItem.findFirst({ where: { migrationId: transfer.id, kind: 'preparationDrafts' },
          select: { objectId: true } });
        if (item) preparationId = (await findPreparationDraft(tx, { uid, workspaceId }, item.objectId))?.id;
      }
      const personalLearner = learnerStage(role);
      const projectTransfer = personalLearner && projectEligible && this.projects.available();
      const planDeferrals = this.planTransferAvailable(role);
      const copiedPlanDeferrals = sourceDigest && transfer && planDeferrals && receipt?.counts.planDeferrals
        ? await confirmedPlanDeferrals(tx, { uid, workspaceId }, await tx.localMigrationItem.findMany({
          where: { migrationId: transfer.id, kind: 'planDeferrals' },
          select: { objectId: true, sourceId: true, fingerprint: true }, orderBy: { sourceId: 'asc' },
        })) : undefined;
      const copiedStageRecords = sourceDigest && transfer && personalLearner && receipt?.counts.stageRecords
        ? (await verifyStageRecords(tx, { uid, workspaceId }, (await tx.localMigrationItem.findMany({
          where: { migrationId: transfer.id, kind: 'stageRecords' },
          select: { objectId: true, sourceId: true, fingerprint: true }, orderBy: { sourceId: 'asc' },
        })).map(({ objectId, ...item }) => ({ ...item, id: objectId })))).map(({ id, sourceId, fingerprint }) =>
          ({ id, sourceId, fingerprint })) : undefined;
      const mentorSettings = supportsMentorHistory(role) ? await mentorRestoreSettings(tx, { uid, workspaceId }) : undefined;
      let copiedMentorRecords: { id: string; sourceId: string; fingerprint: string }[] | undefined;
      if (sourceDigest && transfer && mentorSettings && receipt?.counts.mentorRecords) {
        const items = await tx.localMigrationItem.findMany({
          where: { migrationId: transfer.id, kind: 'mentorRecords' },
          select: { objectId: true, sourceId: true, fingerprint: true }, orderBy: { sourceId: 'asc' },
        });
        const verified = await verifyMentorRecords(tx, { uid, workspaceId },
          items.map(({ objectId, ...item }) => ({ ...item, id: objectId })));
        copiedMentorRecords = verified.map(({ id, sourceId, fingerprint }) => ({ id, sourceId, fingerprint }));
      }
      let copiedCurriculumDrafts: { id: string; sourceId: string; fingerprint: string }[] | undefined;
      if (sourceDigest && transfer && supportsCurriculumDrafts(role) && receipt?.counts.curriculumDrafts) {
        const items = await tx.localMigrationItem.findMany({
          where: { migrationId: transfer.id, kind: 'curriculumDrafts' },
          select: { objectId: true, sourceId: true, fingerprint: true }, orderBy: { sourceId: 'asc' },
        });
        copiedCurriculumDrafts = items.map(({ objectId, ...item }) => ({ ...item, id: objectId }));
        await verifyCurriculumDrafts(tx, { uid, workspaceId }, copiedCurriculumDrafts);
      }
      const careerDirections = this.careerDirectionsAvailable(role, careerEligible);
      let copiedCareerDirections;
      if (sourceDigest && transfer && careerDirections && receipt?.counts.careerDirections) {
        const items = await tx.localMigrationItem.findMany({ where: { migrationId: transfer.id, kind: 'careerDirections' },
          select: { objectId: true, sourceId: true, fingerprint: true } });
        copiedCareerDirections = await verifyCareerDirections(tx, { uid, workspaceId }, role,
          items.map(({ objectId, ...item }) => ({ ...item, id: objectId })));
      }
      await this.confirmScope(tx, uid, workspaceId, role, approval);
      return { version: 1, uid, workspaceId, ...(planDeferrals && { currentPlanDay: planDay() }),
        ...(copiedCareerDirections && { copiedCareerDirections }),
        ...(mentorSettings && { mentorSettings, mentorClassroomEvidence: this.classworkAvailable(classworkEligible) }),
        ...(copiedMentorRecords && { copiedMentorRecords }),
        ...(copiedCurriculumDrafts && { copiedCurriculumDrafts }),
        ...(copiedClassworkSubmissions && { copiedClassworkSubmissions }),
        ...(copiedPlanDeferrals && { copiedPlanDeferrals }), ...(copiedStageRecords && { copiedStageRecords }), transfer: receipt && {
        ...receipt, ...(conversationId && { conversationId }), ...(studyId && { studyId }), ...(review && { review }), ...(preparationId && { preparationId }),
      }, supported: { projectDrafts: projectTransfer, savedProjects: projectTransfer,
        guideConversations: personalLearner && this.guideAvailable,
        ...(approval && { seatRequests: true }),
        ...(planDeferrals && { planDeferrals: true }), ...(personalLearner && { stageRecords: true }),
        ...(supportsCurriculumDrafts(role) && { curriculumDrafts: true }), ...(careerDirections && { careerDirections: true }),
        ...(this.classworkAvailable(classworkEligible) && { classworkDrafts: true, classworkStudies: true, classworkSubmissions: true }),
        ...(this.reviewAvailable(role) && { reviewDrafts: true, preparationDrafts: true }) } };
    });
  }

  previewProjects(uid: string, role: string, { workspaceId, artifactIds }: ReturnType<typeof migrationProjectQuery>) {
    if (!learnerStage(role) || !this.projects.available()) throw new NotFoundException('Build transfer is unavailable.');
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const projects = await Promise.all(artifactIds.map(async id => ({ id, ...await projectTransferClaims(tx, uid, workspaceId, role, id) })));
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, projects };
    });
  }

  curriculumDrafts(uid: string, role: string, query: ReturnType<typeof curriculumDraftQuery>) {
    if (!supportsCurriculumDrafts(role)) throw new NotFoundException('Earlier curriculum drafts are unavailable.');
    const { workspaceId } = query;
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const data = await readCurriculumDrafts(tx, { uid, workspaceId }, query);
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, ...data };
    });
  }

  saveCurriculumDraft(uid: string, role: string, command: ReturnType<typeof curriculumDraftCommand>) {
    if (!supportsCurriculumDrafts(role)) throw new NotFoundException('Earlier curriculum drafts are unavailable.');
    const { workspaceId } = command;
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const draft = await writeCurriculumDraft(tx, { uid, workspaceId }, command);
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, draft };
    }, true);
  }

  stageProfile(uid: string, role: string, { workspaceId, after }: ReturnType<typeof stageProfileQuery>, classworkEligible: boolean) {
    if (!learnerStage(role)) throw new NotFoundException('This learning-stage profile is unavailable.');
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const profile = await readStageProfile(tx, { uid, workspaceId }, after, this.classworkAvailable(classworkEligible));
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, ...profile };
    });
  }

  previewStageClassrooms(uid: string, role: string, { workspaceId, references }: ReturnType<typeof stageClassroomPreview>,
    classworkEligible: boolean) {
    this.requireClasswork(role === 'student' && classworkEligible);
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const classrooms = await deviceClassroomMatches(tx, { uid, workspaceId }, references.map(row => row.promotion.classId));
      const matches = matchStageClassrooms(classrooms, references);
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, matches };
    });
  }

  saveStageProfileDraft(uid: string, role: string, command: ReturnType<typeof stageDraftCommand>) {
    if (!learnerStage(role)) throw new NotFoundException('This learning-stage profile is unavailable.');
    const { workspaceId } = command;
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const draft = await writeStageProfileDraft(tx, { uid, workspaceId }, command);
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, draft };
    }, true);
  }

  mentorHistory(uid: string, role: string, query: ReturnType<typeof mentorHistoryQuery>, classworkEligible: boolean) {
    if (!supportsMentorHistory(role)) throw new NotFoundException('This earlier Guide history is unavailable.');
    const { workspaceId } = query;
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const history = await earlierMentorHistory(tx, { uid, workspaceId }, query, this.classworkAvailable(classworkEligible));
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, ...history };
    });
  }

  previewMentorClassrooms(uid: string, { workspaceId, classIds }: ReturnType<typeof mentorClassroomQuery>, classworkEligible: boolean) {
    this.requireClasswork(classworkEligible);
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const classrooms = (await deviceClassroomMatches(tx, { uid, workspaceId }, classIds)).map(({ id, name }) => ({ id, name }));
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, classrooms };
    });
  }

  saveMentorHistorySettings(uid: string, role: string, command: ReturnType<typeof mentorHistoryCommand>) {
    if (!supportsMentorHistory(role)) throw new NotFoundException('This earlier Guide history is unavailable.');
    const { workspaceId } = command;
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const result = await updateMentorRestoreSettings(tx, { uid, workspaceId }, command);
      if (!result.replayed) await tx.auditEvent.create({ data: { uid, workspaceId, operation: 'mentor_history.' + command.action,
        actorType: 'user', resourceType: 'mentor_history', resourceId: workspaceId, outcome: 'SUCCESS' }, select: { id: true } });
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, ...result };
    }, true);
  }

  previewClassroom(uid: string, { workspaceId, assignmentIds }: ReturnType<typeof migrationClassroomQuery>, classworkEligible: boolean) {
    this.requireClasswork(classworkEligible);
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const matches = await previewDeviceClasswork(tx, { uid, workspaceId }, assignmentIds);
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, matches };
    });
  }

  previewReviews(uid: string, role: string, { workspaceId, submissionIds }: ReturnType<typeof migrationReviewQuery>) {
    this.requireTeachingDrafts(role);
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const matches = await previewDeviceReviews(tx, { uid, workspaceId }, submissionIds);
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, matches };
    });
  }

  earlierSeats(uid: string, role: string, query: ReturnType<typeof migrationSeatQuery>) {
    if (role !== 'organization') throw new NotFoundException('Earlier seat requests are unavailable.');
    const { workspaceId } = query;
    return this.transaction(uid, async tx => {
      const approval = await this.transferScope(tx, uid, workspaceId, role);
      const scope = { uid, workspaceId };
      const result = query.sourceIds
        ? { matches: await previewDeviceSeats(tx, scope, query.sourceIds) }
        : { item: await readDeviceSeat(tx, scope, query.id) };
      await this.confirmScope(tx, uid, workspaceId, role, approval);
      return { version: 1, uid, workspaceId, ...result };
    });
  }

  earlierStudies(uid: string, query: ReturnType<typeof migrationStudyQuery>, classworkEligible: boolean) {
    this.requireClasswork(classworkEligible);
    const { workspaceId } = query;
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const page = await readDeviceStudies(tx, { uid, workspaceId }, query);
      await this.owner(tx, uid, workspaceId);
      return page;
    });
  }

  previewSubmissions(uid: string, { workspaceId, references }: ReturnType<typeof earlierSubmissionPreview>, classworkEligible: boolean) {
    this.requireClasswork(classworkEligible);
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const matches = await previewEarlierSubmissions(tx, { uid, workspaceId }, references);
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, matches };
    });
  }

  earlierSubmissions(uid: string, query: ReturnType<typeof earlierSubmissionQuery>, classworkEligible: boolean) {
    this.requireClasswork(classworkEligible);
    const { workspaceId } = query;
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const page = await readEarlierSubmissions(tx, { uid, workspaceId }, query);
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, ...page };
    });
  }

  begin(uid: string, plan: LocalMigrationPlan, classworkEligible = false, projectEligible = false, careerEligible = false) {
    if (plan.batches.some(entry => entry.kind === 'careerDirections')) this.requireCareerDirections(plan.role, careerEligible);
    if (plan.batches.some(entry => entry.kind === 'reviewDrafts' || entry.kind === 'preparationDrafts')) this.requireTeachingDrafts(plan.role);
    if (plan.batches.some(entry => entry.kind === 'classworkDrafts' || entry.kind === 'classworkStudies' || entry.kind === 'classworkSubmissions')) this.requireClasswork(classworkEligible);
    if (plan.batches.some(entry => entry.kind === 'projectDrafts') && (!projectEligible || !this.projects.available())) {
      throw new NotFoundException('Project draft transfer is unavailable.');
    }
    if (plan.batches.some(entry => entry.kind === 'guideConversations') && !this.guideAvailable) {
      throw new NotFoundException('Conversation transfer is unavailable.');
    }
    return this.transaction(uid, async tx => {
      const { targetWorkspaceId: workspaceId, sourceWorkspaceId, commandId, sourceDigest, role, batches } = plan;
      if (batches.some(batch => batch.kind === 'planDeferrals') && !this.planTransferAvailable(role)) {
        throw new NotFoundException('Daily plan transfer is unavailable.');
      }
      const approval = await this.transferScope(tx, uid, workspaceId, role);
      const prior = await tx.localMigration.findFirst({ where: { uid, OR: [{ sourceDigest }, { commandId }] } });
      if (batches.some(batch => batch.kind === 'mentorRecords') && !prior?.completedAt) {
        if (!supportsMentorHistory(role)) throw new NotFoundException('This earlier Guide history is unavailable.');
        await requireMentorRestore(tx, { uid, workspaceId });
      }
      if (prior) {
        if (prior.sourceDigest !== sourceDigest || prior.workspaceId !== workspaceId || prior.sourceWorkspaceId !== sourceWorkspaceId ||
            prior.role !== role || prior.commandId !== commandId || migrationDigest(manifest(prior)) !== migrationDigest(batches)) throw changed();
        return { ...status(prior), acceptedTargets: 1, blockers: [] };
      }
      const row = await tx.localMigration.create({ data: { id: randomUUID(), uid, workspaceId, sourceWorkspaceId, commandId,
        sourceDigest, role, manifest: batches } });
      await this.audit(tx, row, 'device_transfer.consented');
      await this.confirmScope(tx, uid, workspaceId, role, approval);
      return { ...status(row), acceptedTargets: 1, blockers: [] };
    }, true);
  }

  async batch(uid: string, role: string, migrationId: string, request: LocalMigrationBatchCommand,
    classworkEligible = false, seatEmail?: string, projectEligible = false, careerEligible = false) {
    const { batchIndex, commandId, sourceDigest, sourceWorkspaceId, targetWorkspaceId, kind } = request;
    const keys = { migrationId, batchIndex };
    const records = request.kind === 'guideConversations' ? request.conversations
      : request.kind === 'classworkDrafts' ? request.classwork : request.kind === 'classworkStudies' ? request.studies
        : request.kind === 'classworkSubmissions' ? request.submissions
        : request.kind === 'reviewDrafts' ? request.reviews : request.kind === 'seatRequests' ? request.seats
          : request.kind === 'preparationDrafts' ? request.preparations : request.kind === 'planDeferrals' ? request.deferrals
            : request.kind === 'stageRecords' ? request.stages : request.kind === 'mentorRecords' ? request.history
              : request.kind === 'curriculumDrafts' ? request.drafts
              : request.kind === 'careerDirections' ? request.directions
              : request.kind === 'projectDrafts' ? request.projects : request.units;
    const classroom = kind === 'classworkDrafts' || kind === 'classworkStudies' || kind === 'classworkSubmissions';
    const planTransfer = kind === 'planDeferrals';
    const stageTransfer = kind === 'stageRecords';
    const mentorTransfer = kind === 'mentorRecords';
    const curriculumTransfer = kind === 'curriculumDrafts';
    const careerTransfer = kind === 'careerDirections';
    if (careerTransfer) this.requireCareerDirections(role, careerEligible);
    const classIds = request.kind === 'mentorRecords' ? mentorClassroomIds(request.history)
      : request.kind === 'classworkSubmissions' ? request.submissions.map(record => record.classId) : [];
    const lessonClassrooms = request.kind === 'learningUnits' ? request.units.flatMap(unit => unit.classroom ? [unit.classroom] : []) : [];
    const promotions = request.kind === 'stageRecords' ? stagePromotionReferences(request.stages) : [];
    if (mentorTransfer && !supportsMentorHistory(role)) throw new NotFoundException('This earlier Guide history is unavailable.');
    if (curriculumTransfer && !supportsCurriculumDrafts(role)) throw new NotFoundException('Earlier curriculum drafts are unavailable.');
    if (classIds.length || lessonClassrooms.length) this.requireClasswork(classworkEligible);
    if (promotions.length) this.requireClasswork(role === 'student' && classworkEligible);
    if (stageTransfer && !learnerStage(role)) throw new NotFoundException('Learning-stage transfer is unavailable.');
    if (planTransfer && !this.planTransferAvailable(role)) throw new NotFoundException('Daily plan transfer is unavailable.');
    const atomic = kind === 'guideConversations' || kind === 'reviewDrafts' || kind === 'seatRequests' ||
      kind === 'preparationDrafts' || classroom || planTransfer || stageTransfer || mentorTransfer || curriculumTransfer || careerTransfer;
    if ((kind === 'seatRequests') !== (role === 'organization')) throw new NotFoundException('This transfer is unavailable.');
    if (classroom) this.requireClasswork(classworkEligible);
    if (kind === 'reviewDrafts' || kind === 'preparationDrafts') this.requireTeachingDrafts(role);
    const owner = { uid, workspaceId: targetWorkspaceId };
    const entries = records.map((record, index) => {
      const lesson = request.kind === 'learningUnits' ? request.units[index] : undefined;
      const attachedId = lesson?.stage !== 'completed' ? lesson?.connected?.sessionId : undefined;
      return { sourceId: record.id,
        id: attachedId ?? (kind === 'reviewDrafts' ? record.id : migrationObjectId(uid, sourceWorkspaceId, record.id, kind)),
        fingerprint: migrationDigest(record) };
    });
    if (kind === 'projectDrafts' && (!projectEligible || !this.projects.available())) throw new NotFoundException('Project draft transfer is unavailable.');
    if (kind === 'guideConversations' && !this.guideAvailable) throw new NotFoundException('Conversation transfer is unavailable.');
    const admission = await this.transaction(uid, async tx => {
      const { row, approval } = await this.find(tx, uid, role, migrationId, sourceDigest);
      const confirmed = manifest(row)[batchIndex];
      if (row.workspaceId !== targetWorkspaceId || row.sourceWorkspaceId !== sourceWorkspaceId) throw new ForbiddenException('Use the workspace approved for this transfer.');
      if (!confirmed || (confirmed.kind ?? lessonKind) !== kind || confirmed.count !== records.length || confirmed.digest !== migrationDigest(records)) throw changed();
      if (!row.completedAt) await lockDeviceClassrooms(tx, owner, classIds, promotions, lessonClassrooms);
      const prior = await tx.localMigrationBatch.findUnique({ where: { migrationId_batchIndex: keys } });
      if (prior) {
        if (prior.commandId !== commandId) throw changed();
        if (atomic && !prior.appliedAt) throw changed();
        if (planTransfer) {
          const copies = await confirmedPlanDeferrals(tx, owner, await tx.localMigrationItem.findMany({
            where: { ...keys, kind }, select: { objectId: true, sourceId: true, fingerprint: true },
          }));
          for (const entry of entries) {
            const copy = copies.find(item => item.sourceId === entry.sourceId);
            if (!copy) throw changed();
            entry.id = copy.id;
          }
        }
        if (stageTransfer) await verifyStageRecords(tx, owner, entries);
        if (curriculumTransfer) await verifyCurriculumDrafts(tx, owner, entries);
        if (careerTransfer) await verifyCareerDirections(tx, owner, role, entries);
        if (mentorTransfer) {
          if (!row.completedAt) await requireMentorRestore(tx, owner);
          await verifyMentorRecords(tx, owner, entries);
        }
        if (kind === 'guideConversations') await verifyDeviceConversation(tx, owner, entries[0], Boolean(row.completedAt));
        if (kind === 'classworkStudies') await verifyDeviceStudy(tx, owner, entries[0]);
        if (kind === 'classworkSubmissions') await verifyEarlierSubmissions(tx, owner, entries, Boolean(row.completedAt));
        if (kind === 'seatRequests') await verifyDeviceSeat(tx, owner, entries[0]);
        if (kind === 'reviewDrafts' || kind === 'preparationDrafts') {
          const { id, sourceId, fingerprint } = entries[0];
          const saved = await tx.localMigrationItem.findFirst({ where: { ...keys, kind, sourceId, objectId: id, fingerprint } });
          if (!saved) throw changed();
          if (kind === 'reviewDrafts') await verifyDeviceReview(tx, owner, saved);
          else await verifyDevicePreparation(tx, owner, saved, Boolean(row.completedAt));
        }
        if (kind === 'classworkDrafts') {
          const { sourceId, fingerprint } = entries[0];
          const saved = await tx.localMigrationItem.findFirst({ where: { ...keys, kind, sourceId, fingerprint } });
          if (!saved) throw changed();
          entries[0].id = saved.objectId;
          await verifyDeviceClasswork(tx, owner, entries[0], Boolean(row.completedAt));
        }
        await this.confirmScope(tx, uid, targetWorkspaceId, role, approval);
        return { completed: Boolean(row.completedAt), replayed: true };
      }
      const repeat = await tx.localMigrationItem.findFirst({ where: { migrationId, kind, sourceId: { in: entries.map(entry => entry.sourceId) } } });
      if (row.completedAt || repeat || await tx.localMigrationBatch.findUnique({ where: { migrationId_commandId: { migrationId, commandId } } })) throw changed();
      if (request.kind === 'projectDrafts') {
        const project = request.projects[0];
        const claims = await projectTransferClaims(tx, uid, targetWorkspaceId, role, project.artifactId);
        if (project.history === undefined ? claims.saved !== null
          : claims.earlierEditor || claims.saved && claims.saved.fingerprint !== entries[0].fingerprint) throw changed();
      }
      await tx.localMigrationBatch.create({ data: { ...keys, commandId } });
      if (request.kind === 'classworkDrafts') {
        entries[0].id = await importDeviceClasswork(tx, owner, entries[0], request.classwork[0]);
      }
      if (request.kind === 'reviewDrafts') {
        const { id: objectId, sourceId, fingerprint } = entries[0];
        await importDeviceReview(tx, owner, { objectId, sourceId, fingerprint }, request.reviews[0]);
      }
      if (request.kind === 'preparationDrafts') {
        const { id: objectId, sourceId, fingerprint } = entries[0];
        await importDevicePreparation(tx, owner, { objectId, sourceId, fingerprint }, request.preparations[0]);
      }
      if (request.kind === 'planDeferrals') {
        for (const [index, deferral] of request.deferrals.entries()) {
          entries[index].id = (await savePlanDeferral(tx, owner, deferral)).id;
        }
      }
      if (request.kind === 'stageRecords') await importStageRecords(tx, owner, entries, request.stages);
      if (request.kind === 'mentorRecords') await importMentorRecords(tx, owner, entries, request.history);
      if (request.kind === 'curriculumDrafts') await importCurriculumDrafts(tx, owner, entries, request.drafts);
      if (request.kind === 'careerDirections') await importCareerDirection(tx, owner, role, entries[0], request.directions[0]);
      await tx.localMigrationItem.createMany({ data: entries.map(entry => ({ ...keys, kind, sourceId: entry.sourceId,
        objectId: entry.id, fingerprint: entry.fingerprint })) });
      if (request.kind === 'guideConversations') await importDeviceConversation(tx, owner, entries[0], request.conversations[0]);
      if (request.kind === 'classworkStudies') await importDeviceStudy(tx, owner, entries[0], request.studies[0]);
      if (request.kind === 'classworkSubmissions') await importEarlierSubmission(tx, owner, entries[0], request.submissions[0]);
      if (request.kind === 'seatRequests' && approval) {
        await importDeviceSeat(tx, owner, approval.approval, seatEmail, entries[0], request.seats[0]);
      }
      if (atomic) {
        await tx.localMigrationBatch.update({ where: { migrationId_batchIndex: keys },
          data: { appliedAt: new Date() }, select: { appliedAt: true } });
        await this.audit(tx, row, 'device_transfer.batch_applied');
        await this.confirmScope(tx, uid, targetWorkspaceId, role, approval);
      }
      return { completed: false, replayed: false };
    }, true);
    const reply = (replayed: boolean) => ({
      version: 1, uid, workspaceId: targetWorkspaceId, migrationId, sourceDigest, batchIndex, status: 'applied' as const,
      counts: { [kind]: entries.length }, mapping: Object.fromEntries(entries.map(entry => [entry.sourceId, entry.id])), replayed,
    });

    if (request.kind === 'guideConversations' || request.kind === 'classworkDrafts' || request.kind === 'classworkStudies' ||
        request.kind === 'reviewDrafts' || request.kind === 'seatRequests' || request.kind === 'preparationDrafts' ||
        request.kind === 'planDeferrals' || request.kind === 'stageRecords' || request.kind === 'mentorRecords' ||
        request.kind === 'curriculumDrafts' || request.kind === 'careerDirections' || request.kind === 'classworkSubmissions') return reply(admission.replayed);
    if (request.kind === 'projectDrafts') {
      if (admission.completed) await this.projects.readback(owner, entries, true);
      else await this.projects.import(owner, { ...entries[0], draft: request.projects[0] });
    } else {
      const lessons = entries.map((entry, index) => ({ ...entry, unit: request.units[index] }));
      await this.workspaces.withOwner(uid, targetWorkspaceId, async () => {
        // Firestore owns the lesson. The stable object ID and content digest
        // let a retry recover a write between the two SQL transactions.
        if (!admission.completed) await this.learning.importDeviceLessons(uid, targetWorkspaceId, lessons);
        await this.learning.verifyDeviceLessons(uid, targetWorkspaceId, lessons);
      });
    }

    const replayed = await this.transaction(uid, async tx => {
      const { row } = await this.find(tx, uid, role, migrationId, sourceDigest);
      const prior = await tx.localMigrationBatch.findUnique({ where: { migrationId_batchIndex: keys } });
      if (!prior || prior.commandId !== commandId) throw changed();
      if (!row.completedAt) await lockDeviceClassrooms(tx, owner, [], [], lessonClassrooms);
      if (prior.appliedAt) return true;
      await tx.localMigrationBatch.update({ where: { migrationId_batchIndex: keys }, data: { appliedAt: new Date() }, select: { appliedAt: true } });
      await this.audit(tx, row, 'device_transfer.batch_applied');
      await this.owner(tx, uid, targetWorkspaceId);
      return false;
    }, true);
    return reply(replayed);
  }

  async commit(uid: string, role: string, migrationId: string, { commandId, sourceDigest }: LocalMigrationCommit,
    classworkEligible = false, recordReplay?: (replayed: boolean) => void, projectEligible = false, careerEligible = false) {
    const candidate = await this.transaction(uid, async tx => {
      const { row } = await this.find(tx, uid, role, migrationId, sourceDigest);
      if (row.completedAt && row.commitCommandId !== commandId) throw changed();
      const batches = manifest(row);
      if (batches.some(batch => batch.kind === 'projectDrafts') && (!projectEligible || !this.projects.available()))
        throw new NotFoundException('Project draft transfer is unavailable.');
      if (batches.some(batch => batch.kind === 'classworkDrafts' || batch.kind === 'classworkStudies' || batch.kind === 'classworkSubmissions')) this.requireClasswork(classworkEligible);
      if (batches.some(batch => batch.kind === 'reviewDrafts' || batch.kind === 'preparationDrafts')) this.requireTeachingDrafts(role);
      if (batches.some(batch => batch.kind === 'careerDirections')) this.requireCareerDirections(role, careerEligible);
      const applied = await tx.localMigrationBatch.findMany({ where: { migrationId, appliedAt: { not: null } },
        orderBy: { batchIndex: 'asc' }, select: { batchIndex: true, _count: { select: { items: true } } } });
      if (applied.length !== batches.length || applied.some(({ batchIndex, _count }) => batches[batchIndex]?.count !== _count.items)) {
        throw new ConflictException('Finish moving every reviewed draft before confirming this transfer.');
      }
      const items = await tx.localMigrationItem.findMany({ where: { migrationId }, orderBy: [{ batchIndex: 'asc' }, { sourceId: 'asc' }],
        select: { objectId: true, fingerprint: true, sourceId: true, kind: true, batchIndex: true } });
      if (items.some(item => (batches[item.batchIndex]?.kind ?? lessonKind) !== item.kind)) throw changed();
      return { row, items };
    });
    const owner = { uid, workspaceId: candidate.row.workspaceId };
    const lessons = candidate.items.filter(item => item.kind === lessonKind);
    const projects = candidate.items.filter(item => item.kind === 'projectDrafts');
    const conversations = candidate.items.filter(item => item.kind === 'guideConversations');
    const classwork = candidate.items.filter(item => item.kind === 'classworkDrafts').map(item => ({ ...item, id: item.objectId }));
    const studies = candidate.items.filter(item => item.kind === 'classworkStudies');
    const submissions = candidate.items.filter(item => item.kind === 'classworkSubmissions')
      .map(({ objectId, ...item }) => ({ ...item, id: objectId }));
    const reviews = candidate.items.filter(item => item.kind === 'reviewDrafts');
    const seats = candidate.items.filter(item => item.kind === 'seatRequests');
    const preparations = candidate.items.filter(item => item.kind === 'preparationDrafts');
    const planDeferrals = candidate.items.filter(item => item.kind === 'planDeferrals');
    const stageRecords = candidate.items.filter(item => item.kind === 'stageRecords').map(({ objectId, ...item }) => ({ ...item, id: objectId }));
    const mentorRecords = candidate.items.filter(item => item.kind === 'mentorRecords').map(({ objectId, ...item }) => ({ ...item, id: objectId }));
    const curriculumDrafts = candidate.items.filter(item => item.kind === 'curriculumDrafts').map(({ objectId, ...item }) => ({ ...item, id: objectId }));
    const directions = candidate.items.filter(item => item.kind === 'careerDirections').map(({ objectId, ...item }) => ({ ...item, id: objectId }));
    if (mentorRecords.length && !supportsMentorHistory(role)) throw new NotFoundException('This earlier Guide history is unavailable.');
    if (stageRecords.length && !learnerStage(role)) throw new NotFoundException('Learning-stage transfer is unavailable.');
    if (curriculumDrafts.length && !supportsCurriculumDrafts(role)) throw new NotFoundException('Earlier curriculum drafts are unavailable.');
    if (planDeferrals.length && !this.planTransferAvailable(role)) throw new NotFoundException('Daily plan transfer is unavailable.');
    const lessonClassrooms = lessons.length ? await this.workspaces.withOwner(uid, owner.workspaceId, () =>
      this.learning.verifyDeviceLessons(uid, owner.workspaceId, lessons.map(item => ({ id: item.objectId, fingerprint: item.fingerprint })))) : [];
    if (projects.length) await this.projects.readback(owner,
      projects.map(item => ({ id: item.objectId, fingerprint: item.fingerprint })), Boolean(candidate.row.completedAt));
    const result = await this.transaction(uid, async tx => {
      const { row, approval } = await this.find(tx, uid, role, migrationId, sourceDigest);
      const history = await verifyMentorRecords(tx, owner, mentorRecords);
      const stages = await verifyStageRecords(tx, owner, stageRecords);
      await verifyCurriculumDrafts(tx, owner, curriculumDrafts);
      await verifyCareerDirections(tx, owner, role, directions);
      const originals = await verifyEarlierSubmissions(tx, owner, submissions, Boolean(row.completedAt));
      const classIds = row.completedAt ? [] : [...mentorClassroomIds(history.map(item => item.record)),
        ...originals.filter(item => !item.confirmedAt).map(item => item.classId)];
      const promotions = row.completedAt ? [] : stagePromotionReferences(stages.map(item => item.original));
      const classes = row.completedAt ? [] : lessonClassrooms;
      if (classIds.length || classes.length) this.requireClasswork(classworkEligible);
      if (promotions.length) this.requireClasswork(role === 'student' && classworkEligible);
      const hosts = await requireDeviceClassrooms(tx, owner, classIds, promotions, classes);
      // Hold the same learner and Classroom host locks used to change enrollment.
      await verifyDeviceClassworkBatch(tx, owner, classwork, Boolean(row.completedAt), hosts);
      await requireDeviceClassrooms(tx, owner, classIds, promotions, classes);
      await verifyDeviceReviewBatch(tx, owner, reviews);
      await confirmedPlanDeferrals(tx, owner, planDeferrals);
      if (!row.completedAt) await confirmMentorRecords(tx, owner, mentorRecords);
      for (const draft of preparations) await verifyDevicePreparation(tx, owner, draft, Boolean(row.completedAt));
      for (const seat of seats) await verifyDeviceSeat(tx, owner, { ...seat, id: seat.objectId });
      for (const study of studies) await verifyDeviceStudy(tx, owner, { ...study, id: study.objectId });
      for (const conversation of conversations) {
        await verifyDeviceConversation(tx, owner, { ...conversation, id: conversation.objectId }, Boolean(row.completedAt));
      }
      if (row.completedAt) {
        if (row.commitCommandId !== commandId) throw changed();
        return { view: status(row), replayed: true };
      }
      const typed = candidate.items.some(item => item.kind !== lessonKind);
      const mapping = candidate.items.map(item => typed
        ? [item.kind, item.sourceId, item.objectId, item.fingerprint] : [item.sourceId, item.objectId, item.fingerprint]);
      const receiptDigest = migrationDigest([1, uid, migrationId, sourceDigest, mapping]);
      const completedAt = new Date();
      await confirmStageTransitions(tx, stages, completedAt);
      await confirmCurriculumDrafts(tx, owner, curriculumDrafts, completedAt);
      await confirmCareerDirections(tx, directions, completedAt);
      await confirmEarlierSubmissions(tx, owner, originals, completedAt);
      const complete = await tx.localMigration.update({ where: { id: migrationId },
        data: { commitCommandId: commandId, receiptDigest, completedAt } });
      await this.audit(tx, row, 'device_transfer.completed');
      await this.confirmScope(tx, uid, row.workspaceId, role, approval);
      return { view: status(complete), replayed: false };
    }, true);
    recordReplay?.(result.replayed);
    return result.view;
  }
}
