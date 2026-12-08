import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { classroomConflict, classroomRevisionConflict, classroomUnavailable, type ClassroomActor,
  type ClassroomStep, type assignmentPublish, type workDraft, type reviewDraft, type releaseReview } from './classroom-contract';
import { ClassroomDatabase, type ClassroomTx } from './classroom-database';
import { assignmentById, assignmentVersion, classEnvelope, classRole, classView, classroomCommand, enrollment, enrollmentAuthority,
  scopedAssignment, scopedClassroom } from './classroom-scope';

type SubmissionRow = { id: string; classroom_id: string; assignment_id: string; learner_uid: string; learner_workspace_id: string;
  assignment_version: number; current_revision: number; state: 'draft' | 'submitted' | 'returned' | 'graded' };
type DraftRow = { revision: number; answer: string; step: ClassroomStep; updated_at: Date };
type ReviewRow = { revision: number; feedback: string; points: number | null; updated_at: Date };
type HistoryRow = { revision_no: number; assignment_version: number; answer: string; submitted_at: Date;
  decision: 'returned' | 'graded' | null; feedback: string | null; points: number | null; released_at: Date | null };
const unavailableState = () => classroomConflict('classwork_state_changed', 'The submission status changed. Reopen the saved work.');
const writable = (submission: SubmissionRow) => submission.state === 'draft' || submission.state === 'returned';

async function submissionById(tx: ClassroomTx, id: string) {
  const [row] = await tx.$queryRaw<SubmissionRow[]>`SELECT * FROM submissions WHERE id=${id}::uuid`;
  if (!row) throw classroomUnavailable();
  return row;
}

async function scopedSubmission(tx: ClassroomTx, actor: ClassroomActor, id: string, write: boolean) {
  const initial = await submissionById(tx, id);
  if (actor.role === 'learner' && (initial.learner_uid !== actor.uid || initial.learner_workspace_id !== actor.workspaceId))
    throw classroomUnavailable();
  const learner = { uid: initial.learner_uid, workspaceId: initial.learner_workspace_id };
  const classroom = await scopedClassroom(tx, actor, initial.classroom_id, write, [learner]);
  await enrollment(tx, classroom.id, learner);
  const submission = await submissionById(tx, id);
  if (actor.role === 'teacher' && !submission.current_revision) throw classroomUnavailable();
  return { classroom, submission };
}

async function learnerDraft(tx: ClassroomTx, id: string) {
  const [row] = await tx.$queryRaw<DraftRow[]>`SELECT revision,answer,step,updated_at FROM classwork_drafts WHERE submission_id=${id}::uuid`;
  if (!row) throw classroomUnavailable();
  return row;
}

async function teacherDraft(tx: ClassroomTx, id: string, revision: number) {
  const [row] = await tx.$queryRaw<ReviewRow[]>`SELECT revision,feedback,points,updated_at FROM submission_review_drafts
    WHERE submission_id=${id}::uuid AND submission_revision=${revision}`;
  return row;
}

@Injectable()
export class ClassworkService {
  constructor(private readonly db: ClassroomDatabase) {}

  start(actor: ClassroomActor, assignmentId: string, input: { commandId: string }) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const { classroom, assignment } = await scopedAssignment(tx, actor, assignmentId, true);
      const [prior] = await tx.$queryRaw<SubmissionRow[]>`SELECT * FROM submissions WHERE assignment_id=${assignmentId}::uuid
        AND learner_uid=${actor.uid}`;
      if (prior && prior.learner_workspace_id !== actor.workspaceId) throw classroomUnavailable();
      return classroomCommand(tx, actor, 'start_classwork', assignmentId, input, async () => {
        if (prior) return { id: prior.id, assignmentVersion: prior.assignment_version };
        const id = randomUUID();
        await tx.$executeRaw`INSERT INTO submissions(id,classroom_id,assignment_id,learner_uid,learner_workspace_id,assignment_version)
          VALUES (${id}::uuid,${classroom.id}::uuid,${assignmentId}::uuid,${actor.uid},${actor.workspaceId},${assignment.current_version})`;
        await tx.$executeRaw`INSERT INTO classwork_drafts(submission_id) VALUES (${id}::uuid)`;
        return { id, assignmentVersion: assignment.current_version };
      });
    });
  }

  read(actor: ClassroomActor, id: string) {
    return this.db.transaction(async tx => {
      const { classroom, submission } = await scopedSubmission(tx, actor, id, false);
      const current = await assignmentById(tx, submission.assignment_id);
      const assignment = await assignmentVersion(tx, submission.assignment_id, submission.assignment_version);
      const [learner] = await tx.$queryRaw<{ learner_name: string }[]>`SELECT learner_name FROM classroom_enrollments
        WHERE classroom_id=${classroom.id}::uuid AND learner_uid=${submission.learner_uid} AND revoked_at IS NULL`;
      if (!learner) throw classroomUnavailable();
      const history = await tx.$queryRaw<HistoryRow[]>`
        SELECT r.revision_no,r.assignment_version,r.answer,r.submitted_at,v.decision,v.feedback,v.points,v.released_at
        FROM submission_revisions r LEFT JOIN submission_reviews v
          ON v.submission_id=r.submission_id AND v.submission_revision=r.revision_no
        WHERE r.submission_id=${id}::uuid ORDER BY r.revision_no DESC LIMIT 10`;
      const draft = actor.role === 'learner' && writable(submission) ? await learnerDraft(tx, id) : null;
      const review = actor.role === 'teacher' && submission.state === 'submitted'
        ? await teacherDraft(tx, id, submission.current_revision) : null;
      return {
        ...classEnvelope(actor), classroom: classView(actor, classroom), assignment,
        currentAssignmentVersion: current.current_version,
        submission: { submissionId: id, state: submission.state, revision: submission.current_revision },
        learnerName: actor.role === 'teacher' ? learner.learner_name : null,
        draft: draft ? { revision: draft.revision, answer: draft.answer, step: draft.step, updatedAt: draft.updated_at.toISOString() } : null,
        reviewDraft: actor.role === 'teacher' && submission.state === 'submitted'
          ? { revision: review?.revision ?? 0, feedback: review?.feedback ?? '', points: review?.points ?? null,
              updatedAt: review?.updated_at.toISOString() ?? null } : null,
        history: history.map(row => ({ revision: row.revision_no, assignmentVersion: row.assignment_version,
          answer: row.answer, submittedAt: row.submitted_at.toISOString(), review: row.decision ?
            { decision: row.decision, feedback: row.feedback, points: row.points, releasedAt: row.released_at?.toISOString() } : null })),
      };
    });
  }

  save(actor: ClassroomActor, id: string, input: ReturnType<typeof workDraft>) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const { submission } = await scopedSubmission(tx, actor, id, true);
      return classroomCommand(tx, actor, 'save_classwork', id, input, async () => {
        if (!writable(submission)) throw unavailableState();
        if (input.step === 'revise' && submission.state !== 'returned') throw unavailableState();
        const [updated] = await tx.$queryRaw<{ revision: number }[]>`
          UPDATE classwork_drafts SET revision=revision+1,answer=${input.answer},step=${input.step},updated_at=clock_timestamp()
          WHERE submission_id=${id}::uuid AND revision=${input.expectedRevision} RETURNING revision`;
        if (!updated) throw classroomRevisionConflict();
        return { id, revision: updated.revision };
      });
    });
  }

  adopt(actor: ClassroomActor, id: string, input: ReturnType<typeof assignmentPublish>) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const { submission } = await scopedSubmission(tx, actor, id, true);
      return classroomCommand(tx, actor, 'adopt_assignment_version', id, input, async () => {
        if (submission.state !== 'draft') throw unavailableState();
        const draft = await learnerDraft(tx, id);
        if (draft.revision !== input.expectedRevision) throw classroomRevisionConflict();
        const assignment = await assignmentById(tx, submission.assignment_id);
        if (assignment.current_version !== submission.assignment_version) {
          await tx.$executeRaw`UPDATE submissions SET assignment_version=${assignment.current_version} WHERE id=${id}::uuid`;
          await tx.$executeRaw`UPDATE classwork_drafts SET step='understand',revision=revision+1,updated_at=clock_timestamp()
            WHERE submission_id=${id}::uuid`;
        }
        return { id, assignmentVersion: assignment.current_version };
      });
    });
  }

  submit(actor: ClassroomActor, id: string, input: ReturnType<typeof assignmentPublish>) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const { submission } = await scopedSubmission(tx, actor, id, true);
      return classroomCommand(tx, actor, 'submit_classwork', id, input, async () => {
        if (!writable(submission)) throw unavailableState();
        const draft = await learnerDraft(tx, id);
        if (draft.revision !== input.expectedRevision) throw classroomRevisionConflict();
        const latest = await assignmentById(tx, submission.assignment_id);
        if (submission.state === 'draft' && latest.current_version !== submission.assignment_version)
          throw classroomConflict('assignment_version_changed', 'A newer assignment version is available. Review it before submitting.');
        if (!draft.answer.trim()) throw classroomConflict('answer_required', 'Write and save your response before submitting.');
        const revision = submission.current_revision + 1;
        await tx.$executeRaw`INSERT INTO submission_revisions(submission_id,revision_no,assignment_id,assignment_version,answer)
          VALUES (${id}::uuid,${revision},${submission.assignment_id}::uuid,${submission.assignment_version},${draft.answer})`;
        await tx.$executeRaw`UPDATE submissions SET current_revision=${revision},state='submitted' WHERE id=${id}::uuid`;
        return { id, revision, state: 'submitted' };
      });
    });
  }

  saveReview(actor: ClassroomActor, id: string, input: ReturnType<typeof reviewDraft>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      const { submission } = await scopedSubmission(tx, actor, id, true);
      return classroomCommand(tx, actor, 'save_review', id, input, async () => {
        if (submission.state !== 'submitted' || submission.current_revision !== input.submissionRevision) throw unavailableState();
        const version = await assignmentVersion(tx, submission.assignment_id, submission.assignment_version);
        if (input.points !== null && input.points > version.maxPoints)
          throw classroomConflict('review_points_invalid', 'Points exceed the published maximum.');
        const prior = await teacherDraft(tx, id, submission.current_revision);
        if ((prior?.revision ?? 0) !== input.expectedRevision) throw classroomRevisionConflict();
        const revision = input.expectedRevision + 1;
        await tx.$executeRaw`INSERT INTO submission_review_drafts(submission_id,submission_revision,revision,feedback,points)
          VALUES (${id}::uuid,${submission.current_revision},${revision},${input.feedback},${input.points}::integer)
          ON CONFLICT(submission_id,submission_revision) DO UPDATE SET revision=EXCLUDED.revision,feedback=EXCLUDED.feedback,
            points=EXCLUDED.points,updated_at=clock_timestamp()`;
        return { id, revision };
      });
    });
  }

  releaseReview(actor: ClassroomActor, id: string, decision: 'returned' | 'graded', input: ReturnType<typeof releaseReview>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      const { submission } = await scopedSubmission(tx, actor, id, true);
      return classroomCommand(tx, actor, decision, id, input, async () => {
        if (submission.state !== 'submitted' || submission.current_revision !== input.submissionRevision) throw unavailableState();
        const draft = await teacherDraft(tx, id, input.submissionRevision);
        if (!draft || draft.revision !== input.expectedRevision) throw classroomRevisionConflict();
        if (decision === 'returned' && !draft.feedback.trim())
          throw classroomConflict('review_feedback_required', 'Save feedback before returning the submission.');
        if (decision === 'graded' && draft.points === null)
          throw classroomConflict('review_points_required', 'Save a point total before releasing the grade.');
        const points = decision === 'returned' ? null : draft.points;
        await tx.$executeRaw`INSERT INTO submission_reviews(submission_id,submission_revision,decision,feedback,points)
          VALUES (${id}::uuid,${input.submissionRevision},${decision},${draft.feedback},${points}::integer)`;
        await tx.$executeRaw`UPDATE submissions SET state=${decision} WHERE id=${id}::uuid`;
        if (decision === 'returned') await tx.$executeRaw`UPDATE classwork_drafts SET step='revise',revision=revision+1,
          updated_at=clock_timestamp() WHERE submission_id=${id}::uuid`;
        return { id, revision: input.submissionRevision, state: decision };
      });
    });
  }

  gradebook(actor: ClassroomActor, classId: string, after: string | null) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, false);
      const entries = await tx.$queryRaw<{ id: string; learner_name: string; title: string; state: SubmissionRow['state'];
        points: number | null; max_points: number; assignment_id: string; current_revision: number }[]>`
        SELECT s.id,s.assignment_id,e.learner_name,v.title,s.state,r.points,v.max_points,s.current_revision
        FROM submissions s JOIN classroom_enrollments e ON e.classroom_id=s.classroom_id AND e.learner_uid=s.learner_uid AND e.revoked_at IS NULL
        JOIN assignment_versions v ON v.assignment_id=s.assignment_id AND v.version_no=s.assignment_version
        LEFT JOIN submission_reviews r ON r.submission_id=s.id AND r.submission_revision=s.current_revision
        WHERE s.classroom_id=${classId}::uuid AND s.current_revision>0 AND (${enrollmentAuthority})
          ${after ? Prisma.sql`AND s.id>${after}::uuid` : Prisma.empty} ORDER BY s.id LIMIT 21`;
      return { ...classEnvelope(actor), classId, items: entries.slice(0, 20).map(entry => ({
        submissionId: entry.id, assignmentId: entry.assignment_id, title: entry.title, learnerName: entry.learner_name,
        state: entry.state, points: entry.points, maxPoints: entry.max_points, revision: entry.current_revision })),
      nextAfter: entries.length > 20 ? entries[19].id : null };
    });
  }
}
