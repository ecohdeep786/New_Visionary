import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { type ClassroomActor } from '../classroom/classroom-contract';
import { lockClassroomScopes, type ClassroomScope, type ClassroomTx } from '../classroom/classroom-database';
import { classHostAuthority, enrollmentAuthority, scopedSubmission } from '../classroom/classroom-scope';
import { saveLockedReviewDraft, teacherDraft } from '../classroom/classwork.service';
import { migrationDigest, type LegacyTeacherReview } from './local-migration.contract';

type ReviewMatch = Omit<LegacyTeacherReview, 'feedback' | 'points'> & { title: string; maxPoints: number; usesRubric: boolean };
type ReviewItem = { objectId: string; sourceId: string; fingerprint: string };
const changed = () => new ConflictException('The submission or its saved review changed. Your device draft was kept.');
const teacher = (owner: ClassroomScope): ClassroomActor => ({ ...owner, role: 'teacher', name: 'Teacher', photo: '' });

function reviewFingerprint({ id, classId, assignmentId, assignmentVersion, submissionRevision }: Omit<LegacyTeacherReview, 'feedback' | 'points'>,
  feedback: string, points: number | null) {
  return migrationDigest({ id, classId, assignmentId, assignmentVersion, submissionRevision, feedback, points });
}

function appliedFingerprint(owner: ClassroomScope) {
  return Prisma.sql`SELECT i.fingerprint FROM local_migration_items i JOIN local_migrations m ON m.id=i."migrationId"
    JOIN local_migration_batches b ON b."migrationId"=i."migrationId" AND b."batchIndex"=i."batchIndex"
    WHERE i.kind='reviewDrafts' AND i."sourceId"=s.id::text AND i."objectId"=s.id::text
      AND m.uid=${owner.uid} AND m."workspaceId"=${owner.workspaceId} AND b."appliedAt" IS NOT NULL`;
}

export async function previewDeviceReviews(tx: ClassroomTx, owner: ClassroomScope, ids: string[]) {
  const rows = await tx.$queryRaw<(ReviewMatch & { revision: number | null; feedback: string; points: number | null;
    original: string | null; unchangedPosition: boolean; emptyScores: boolean })[]>`
    SELECT s.id, c.id AS "classId", a.id AS "assignmentId", v.version_no AS "assignmentVersion", s.current_revision AS "submissionRevision",
      v.title, v.max_points AS "maxPoints", (v.rubric <> '[]'::jsonb) AS "usesRubric", d.revision,d.feedback,d.points,
      d.editor_position IS NULL AS "unchangedPosition", (d.rubric_scores='[]'::jsonb) AS "emptyScores",
      (${appliedFingerprint(owner)} LIMIT 1) AS original
    FROM submissions s JOIN classrooms c ON c.id=s.classroom_id JOIN assignments a ON a.id=s.assignment_id
    JOIN assignment_versions v ON v.assignment_id=a.id AND v.version_no=s.assignment_version
    JOIN classroom_enrollments e ON e.classroom_id=c.id AND e.learner_uid=s.learner_uid
      AND e.learner_workspace_id=s.learner_workspace_id AND e.revoked_at IS NULL
    LEFT JOIN submission_review_drafts d ON d.submission_id=s.id AND d.submission_revision=s.current_revision
    WHERE s.id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})
      AND c.teacher_uid=${owner.uid} AND c.workspace_id=${owner.workspaceId}
      AND s.state='submitted' AND s.current_revision>0 AND (${classHostAuthority}) AND (${enrollmentAuthority})
    ORDER BY s.id`;
  return rows.flatMap(({ revision, feedback, points, original, unchangedPosition, emptyScores, ...match }) => {
    if (revision === null) return [match];
    if (revision === 1 && original && unchangedPosition && emptyScores && reviewFingerprint(match, feedback, points) === original) {
      return [{ ...match, importedFingerprint: original }];
    }
    return [];
  });
}

export async function verifyDeviceReview(tx: ClassroomTx, owner: ClassroomScope, item: ReviewItem) {
  if (item.objectId !== item.sourceId) throw changed();
  const { classroom, submission } = await scopedSubmission(tx, teacher(owner), item.objectId, false);
  if (submission.state !== 'submitted') throw changed();
  const draft = await teacherDraft(tx, submission.id, submission.current_revision);
  if (!draft || draft.revision !== 1 || draft.rubric_scores.length || draft.editor_position !== null ||
      reviewFingerprint({ id: submission.id, classId: classroom.id, assignmentId: submission.assignment_id,
        assignmentVersion: submission.assignment_version, submissionRevision: submission.current_revision }, draft.feedback, draft.points) !== item.fingerprint) {
    throw changed();
  }
}

export async function verifyDeviceReviewBatch(tx: ClassroomTx, owner: ClassroomScope, items: ReviewItem[]) {
  if (!items.length) return;
  const learners = await tx.$queryRaw<ClassroomScope[]>`
    SELECT DISTINCT s.learner_uid AS uid, s.learner_workspace_id AS "workspaceId" FROM submissions s
    JOIN classrooms c ON c.id=s.classroom_id AND NOT c.archived WHERE c.teacher_uid=${owner.uid} AND c.workspace_id=${owner.workspaceId}
      AND s.id IN (${Prisma.join(items.map(item => Prisma.sql`${item.objectId}::uuid`))})`;
  await lockClassroomScopes(tx, [owner, ...learners]);
  for (const item of items) await verifyDeviceReview(tx, owner, item);
}

export async function importDeviceReview(tx: ClassroomTx, owner: ClassroomScope, item: ReviewItem, draft: LegacyTeacherReview) {
  const { classroom, submission } = await scopedSubmission(tx, teacher(owner), draft.id, true);
  if (classroom.id !== draft.classId || submission.assignment_id !== draft.assignmentId ||
      submission.assignment_version !== draft.assignmentVersion || submission.current_revision !== draft.submissionRevision) throw changed();
  const [prior] = await tx.$queryRaw<{ fingerprint: string }[]>`SELECT prior.fingerprint FROM submissions s
    CROSS JOIN LATERAL (${appliedFingerprint(owner)}) prior WHERE s.id=${draft.id}::uuid AND prior.fingerprint=${item.fingerprint} LIMIT 1`;
  if (!prior) await saveLockedReviewDraft(tx, submission, { submissionRevision: draft.submissionRevision, expectedRevision: 0,
    feedback: draft.feedback, points: draft.points, rubricScores: undefined, editorPosition: undefined });
  await verifyDeviceReview(tx, owner, item);
}
