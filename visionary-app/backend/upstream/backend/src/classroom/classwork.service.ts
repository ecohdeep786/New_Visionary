import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { recordClassroomNotification } from '../notifications/classroom-notifications';
import { classroomConflict, classroomRevisionConflict, classroomUnavailable, storedEditorPosition, type ClassroomActor, type ClassroomEditorPosition,
  type ClassroomStep, type RubricCriterion, type RubricScore, type WrittenQuestion, type WrittenResponse, type assignmentPublish, type workDraft, type reviewDraft,
  type releaseReview, type submissionHistoryQuery, type WrittenResponsePosition } from './classroom-contract';
import { ClassroomDatabase, type ClassroomTx } from './classroom-database';
import { requireCurriculum, versionWithCurriculum } from './classroom-curriculum';
import { lifecycleView } from './assignment-lifecycle';
import { assignmentVersion, classEnvelope, classRole, classView, classroomCommand, currentWorkMark, scopedAssignment,
  scopedSubmission, type SubmissionRow } from './classroom-scope';

type DraftRow = { revision: number; answer: string; step: ClassroomStep;
  editor_position: ClassroomEditorPosition | WrittenResponsePosition | null; updated_at: Date };
type ReviewRow = { revision: number; feedback: string; points: number | null; rubric_scores: RubricScore[];
  editor_position: ClassroomEditorPosition | null; updated_at: Date };
type HistoryRow = { revision_no: number; assignment_version: number; answer: string; responses: WrittenResponse[]; submitted_at: Date;
  decision: 'returned' | 'graded' | null; feedback: string | null; points: number | null; released_at: Date | null;
  rubric_scores: RubricScore[] | null; rubric: RubricCriterion[]; max_points: number };
const unavailableState = () => classroomConflict('classwork_state_changed', 'The submission status changed. Reopen the saved work.');
const writable = (submission: SubmissionRow) => submission.state === 'draft' || submission.state === 'returned';

async function learnerDraft(tx: ClassroomTx, id: string) {
  const [row] = await tx.$queryRaw<DraftRow[]>`SELECT revision,answer,step,editor_position,updated_at FROM classwork_drafts WHERE submission_id=${id}::uuid`;
  if (!row) throw classroomUnavailable();
  return row;
}

async function writtenDraft(tx: ClassroomTx, submission: SubmissionRow) {
  const [row] = await tx.$queryRaw<{ responses: WrittenResponse[] }[]>`SELECT responses FROM classwork_response_drafts
    WHERE submission_id=${submission.id}::uuid AND assignment_version=${submission.assignment_version}`;
  return row?.responses ?? [];
}

export async function storeWrittenDraft(tx: ClassroomTx, submission: Pick<SubmissionRow, 'id' | 'assignment_id'>, version: number, responses: WrittenResponse[]) {
  await tx.$executeRaw`INSERT INTO classwork_response_drafts(submission_id,assignment_id,assignment_version,responses)
    VALUES (${submission.id}::uuid,${submission.assignment_id}::uuid,${version},${JSON.stringify(responses)}::jsonb)
    ON CONFLICT (submission_id,assignment_version) DO UPDATE SET responses=EXCLUDED.responses`;
}

export function orderedResponses(checks: WrittenQuestion[], responses: WrittenResponse[]) {
  const answers = new Map(responses.map(row => [row.questionId, row.text]));
  const ordered = checks.filter(check => answers.has(check.id)).map(check => ({ questionId: check.id, text: answers.get(check.id)! }));
  if (ordered.length !== responses.length) throw classroomConflict('written_questions_changed', 'Review the questions in the current assignment version.');
  return ordered;
}

function writtenPosition(position: DraftRow['editor_position']): position is WrittenResponsePosition {
  return position !== null && 'questionId' in position;
}

async function earlierWrittenDraft(tx: ClassroomTx, submission: SubmissionRow, beforeVersion: number) {
  const rows = await tx.$queryRaw<{ assignmentVersion: number; checks: WrittenQuestion[]; responses: WrittenResponse[] }[]>`
    SELECT d.assignment_version AS "assignmentVersion",v.checks,d.responses FROM classwork_response_drafts d
    JOIN assignment_versions v ON v.assignment_id=d.assignment_id AND v.version_no=d.assignment_version
    WHERE d.submission_id=${submission.id}::uuid AND d.assignment_version<${beforeVersion} AND d.responses<>'[]'::jsonb
    ORDER BY d.assignment_version DESC LIMIT 2`;
  return rows[0] && { ...rows[0], hasEarlier: rows.length === 2 };
}

export async function teacherDraft(tx: ClassroomTx, id: string, revision: number) {
  const [row] = await tx.$queryRaw<ReviewRow[]>`SELECT revision,feedback,points,rubric_scores,editor_position,updated_at FROM submission_review_drafts
    WHERE submission_id=${id}::uuid AND submission_revision=${revision}`;
  return row;
}

function scoresForRubric(rubric: RubricCriterion[], scores: RubricScore[]) {
  const criteria = new Map(rubric.map(row => [row.id, row]));
  const byId = new Map(scores.map(row => [row.criterionId, row]));
  if (byId.size !== scores.length || scores.some(row => {
    const criterion = criteria.get(row.criterionId);
    return !criterion || !Number.isSafeInteger(row.points) || row.points < 0 || row.points > criterion.maxPoints;
  })) throw classroomConflict('rubric_scores_invalid', 'Check the scores against the published rubric.');
  return rubric.flatMap(criterion => {
    const score = byId.get(criterion.id);
    return score ? [{ criterionId: score.criterionId, points: score.points }] : [];
  });
}

export async function saveLockedReviewDraft(tx: ClassroomTx, submission: SubmissionRow, input: Omit<ReturnType<typeof reviewDraft>, 'commandId'>) {
  const id = submission.id;
  if (submission.state !== 'submitted' || submission.current_revision !== input.submissionRevision) throw unavailableState();
  const version = await assignmentVersion(tx, submission.assignment_id, submission.assignment_version);
  if (version.rubric.length && input.points !== null)
    throw classroomConflict('rubric_scores_invalid', 'Score the published criteria to calculate the grade.');
  if (input.points !== null && input.points > version.maxPoints)
    throw classroomConflict('review_points_invalid', 'Points exceed the published maximum.');
  const prior = await teacherDraft(tx, id, submission.current_revision);
  if ((prior?.revision ?? 0) !== input.expectedRevision) throw classroomRevisionConflict();
  const scores = scoresForRubric(version.rubric, input.rubricScores ?? prior?.rubric_scores ?? []);
  const revision = input.expectedRevision + 1;
  const position = storedEditorPosition(input.editorPosition, input.feedback, prior?.feedback ?? '', prior?.editor_position ?? null);
  await tx.$executeRaw`INSERT INTO submission_review_drafts(submission_id,submission_revision,revision,feedback,points,rubric_scores,editor_position)
    VALUES (${id}::uuid,${submission.current_revision},${revision},${input.feedback},${input.points}::integer,${JSON.stringify(scores)}::jsonb,${position}::jsonb)
    ON CONFLICT(submission_id,submission_revision) DO UPDATE SET revision=EXCLUDED.revision,feedback=EXCLUDED.feedback,
      points=EXCLUDED.points,rubric_scores=EXCLUDED.rubric_scores,editor_position=EXCLUDED.editor_position,updated_at=clock_timestamp()`;
  return { id, revision };
}

function releasedReview(row: HistoryRow) {
  if (!row.decision) return null;
  const scores = new Map((row.rubric_scores ?? []).map(score => [score.criterionId, score.points]));
  return { decision: row.decision, feedback: row.feedback, points: row.points, maxPoints: row.max_points,
    releasedAt: row.released_at?.toISOString(),
    rubricScores: row.rubric.filter(criterion => scores.has(criterion.id)).map(criterion => ({
      criterionId: criterion.id, label: criterion.label, maxPoints: criterion.maxPoints, points: scores.get(criterion.id)!,
    })) };
}

const historyPageSize = 10;

async function historyPage(tx: ClassroomTx, submission: SubmissionRow, latest: number) {
  const rows = await tx.$queryRaw<HistoryRow[]>`
    SELECT r.revision_no,r.assignment_version,r.answer,r.responses,r.submitted_at,v.decision,v.feedback,v.points,v.released_at,
      v.rubric_scores,a.rubric,a.max_points
    FROM submission_revisions r JOIN assignment_versions a ON a.assignment_id=r.assignment_id AND a.version_no=r.assignment_version
    LEFT JOIN submission_reviews v
      ON v.submission_id=r.submission_id AND v.submission_revision=r.revision_no
    WHERE r.submission_id=${submission.id}::uuid AND r.revision_no<=${latest}
    ORDER BY r.revision_no DESC LIMIT ${historyPageSize + 1}`;
  // Submitted revisions are contiguous and pinned to the original published version.
  if (rows.length !== Math.min(latest, historyPageSize + 1) || rows.some((row, index) =>
    row.revision_no !== latest - index || row.assignment_version !== submission.assignment_version)) throw classroomUnavailable();
  const history = rows.slice(0, historyPageSize).map(row => ({
    revision: row.revision_no, assignmentVersion: row.assignment_version,
    answer: row.answer, ...(row.responses.length > 0 && { responses: row.responses }),
    submittedAt: row.submitted_at.toISOString(), review: releasedReview(row),
  }));
  return { history, ...(rows.length > historyPageSize && { historyBeforeRevision: history.at(-1)!.revision }) };
}

@Injectable()
export class ClassworkService {
  constructor(private readonly db: ClassroomDatabase, private readonly config: ConfigService) {}

  start(actor: ClassroomActor, assignmentId: string, input: { commandId: string }) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const { classroom, assignment } = await scopedAssignment(tx, actor, assignmentId, true);
      const [prior] = await tx.$queryRaw<SubmissionRow[]>`SELECT * FROM submissions WHERE assignment_id=${assignmentId}::uuid
        AND learner_uid=${actor.uid}`;
      if (prior && prior.learner_workspace_id !== actor.workspaceId) throw classroomUnavailable();
      return classroomCommand(tx, actor, 'start_classwork', assignmentId, input, async () => {
        if (prior) return { id: prior.id, assignmentVersion: prior.assignment_version };
        const version = await assignmentVersion(tx, assignmentId, assignment.current_version);
        await requireCurriculum(tx, version.curriculumReference, false);
        const id = randomUUID();
        await tx.$executeRaw`INSERT INTO submissions(id,classroom_id,assignment_id,learner_uid,learner_workspace_id,assignment_version)
          VALUES (${id}::uuid,${classroom.id}::uuid,${assignmentId}::uuid,${actor.uid},${actor.workspaceId},${assignment.current_version})`;
        await tx.$executeRaw`INSERT INTO classwork_drafts(submission_id) VALUES (${id}::uuid)`;
        return { id, assignmentVersion: assignment.current_version };
      });
    });
  }

  read(actor: ClassroomActor, id: string, beforeVersion: number | null = null) {
    return this.db.transaction(async tx => {
      const { classroom, submission, assignment: current } = await scopedSubmission(tx, actor, id, false);
      if (beforeVersion !== null && (actor.role !== 'learner' || beforeVersion > submission.assignment_version)) throw classroomUnavailable();
      const assignment = await versionWithCurriculum(tx, submission.assignment_id, submission.assignment_version);
      const [learner] = await tx.$queryRaw<{ learner_name: string; learner_photo: string }[]>`
        SELECT learner_name,learner_photo FROM classroom_enrollments
        WHERE classroom_id=${classroom.id}::uuid AND learner_uid=${submission.learner_uid} AND status='active' AND revoked_at IS NULL`;
      if (!learner) throw classroomUnavailable();
      const page = await historyPage(tx, submission, submission.current_revision);
      const draft = actor.role === 'learner' && writable(submission) ? await learnerDraft(tx, id) : null;
      const responses = draft && assignment.checks?.length ? await writtenDraft(tx, submission) : undefined;
      const position = draft?.editor_position ?? null;
      const responsePosition = writtenPosition(position) ? position : null;
      const before = beforeVersion ?? submission.assignment_version;
      const earlierResponseDraft = actor.role === 'learner' && before > 1 ? await earlierWrittenDraft(tx, submission, before) : undefined;
      const review = actor.role === 'teacher' && submission.state === 'submitted'
        ? await teacherDraft(tx, id, submission.current_revision) : null;
      return {
        ...classEnvelope(actor), classroom: classView(actor, classroom), assignment,
        currentAssignmentVersion: current.current_version, lifecycle: lifecycleView(current),
        ...await currentWorkMark(tx, actor, submission.assignment_id),
        ...(actor.role === 'teacher' && { commentBankAvailable: true }),
        submission: { submissionId: id, state: submission.state, revision: submission.current_revision },
        learnerName: actor.role === 'teacher' ? learner.learner_name : null,
        learnerPhoto: actor.role === 'teacher' ? learner.learner_photo : null,
        draft: draft ? { revision: draft.revision, answer: draft.answer, step: draft.step,
          editorPosition: responsePosition ? null : position, updatedAt: draft.updated_at.toISOString(),
          ...(responses && { responses }), ...(responsePosition && { responsePosition }) } : null,
        ...(earlierResponseDraft && { earlierResponseDraft }),
        reviewDraft: actor.role === 'teacher' && submission.state === 'submitted'
          ? { revision: review?.revision ?? 0, feedback: review?.feedback ?? '', points: review?.points ?? null,
              rubricScores: review?.rubric_scores ?? [], editorPosition: review?.editor_position ?? null,
              updatedAt: review?.updated_at.toISOString() ?? null } : null,
        ...page,
      };
    });
  }

  history(actor: ClassroomActor, id: string, input: ReturnType<typeof submissionHistoryQuery>) {
    return this.db.transaction(async tx => {
      const { submission } = await scopedSubmission(tx, actor, id, false);
      if (submission.current_revision !== input.currentRevision) throw classroomRevisionConflict();
      return {
        ...classEnvelope(actor), classroomId: submission.classroom_id, assignmentId: submission.assignment_id,
        assignmentVersion: submission.assignment_version, submissionId: id, currentRevision: submission.current_revision,
        ...await historyPage(tx, submission, input.beforeRevision - 1),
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
        const position = input.responsePosition ?? input.editorPosition;
        const [updated] = await tx.$queryRaw<{ revision: number }[]>`
          UPDATE classwork_drafts SET revision=revision+1,answer=${input.answer},step=${input.step},updated_at=clock_timestamp(),
            editor_position=CASE WHEN ${position === undefined} AND
              CASE WHEN editor_position ? 'questionId' THEN ${input.responses === undefined} ELSE answer=${input.answer} END
              THEN editor_position ELSE ${position ? JSON.stringify(position) : null}::jsonb END
          WHERE submission_id=${id}::uuid AND revision=${input.expectedRevision} RETURNING revision`;
        if (!updated) throw classroomRevisionConflict();
        if (input.responses) {
          const version = await assignmentVersion(tx, submission.assignment_id, submission.assignment_version);
          const questionId = input.responsePosition?.questionId;
          if (questionId && !version.checks.some(check => check.id === questionId))
            throw classroomConflict('written_questions_changed', 'Review the questions in the current assignment version.');
          const responses = orderedResponses(version.checks, input.responses);
          if (version.checks.length > 0) await storeWrittenDraft(tx, submission, submission.assignment_version, responses);
        }
        return { id, revision: updated.revision };
      });
    });
  }

  adopt(actor: ClassroomActor, id: string, input: ReturnType<typeof assignmentPublish>) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const { submission, assignment } = await scopedSubmission(tx, actor, id, true);
      return classroomCommand(tx, actor, 'adopt_assignment_version', id, input, async () => {
        if (submission.state !== 'draft') throw unavailableState();
        const draft = await learnerDraft(tx, id);
        if (draft.revision !== input.expectedRevision) throw classroomRevisionConflict();
        if (assignment.current_version !== submission.assignment_version) {
          const version = await assignmentVersion(tx, submission.assignment_id, assignment.current_version);
          await requireCurriculum(tx, version.curriculumReference, false);
          const position = draft.editor_position;
          let clearPosition = writtenPosition(position);
          if (version.checks.length > 0) {
            const previous = await assignmentVersion(tx, submission.assignment_id, submission.assignment_version);
            const matching = new Set(version.checks.filter(check => previous.checks.some(row => row.id === check.id && row.prompt === check.prompt))
              .map(check => check.id));
            if (matching.size > 0) {
              const carried = (await writtenDraft(tx, submission)).filter(row => matching.has(row.questionId));
              if (carried.length > 0) await storeWrittenDraft(tx, submission, version.version, orderedResponses(version.checks, carried));
            }
            if (writtenPosition(position) && matching.has(position.questionId)) clearPosition = false;
          }
          await tx.$executeRaw`UPDATE submissions SET assignment_version=${assignment.current_version} WHERE id=${id}::uuid`;
          await tx.$executeRaw`UPDATE classwork_drafts SET step='understand',revision=revision+1,updated_at=clock_timestamp(),
            editor_position=CASE WHEN ${clearPosition} THEN NULL ELSE editor_position END
            WHERE submission_id=${id}::uuid`;
        }
        return { id, assignmentVersion: assignment.current_version };
      });
    });
  }

  submit(actor: ClassroomActor, id: string, input: ReturnType<typeof assignmentPublish>) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const { classroom, submission, assignment: latest } = await scopedSubmission(tx, actor, id, true);
      return classroomCommand(tx, actor, 'submit_classwork', id, input, async () => {
        if (!writable(submission)) throw unavailableState();
        const draft = await learnerDraft(tx, id);
        if (draft.revision !== input.expectedRevision) throw classroomRevisionConflict();
        if (submission.state === 'draft' && latest.current_version !== submission.assignment_version)
          throw classroomConflict('assignment_version_changed', 'A newer assignment version is available. Review it before submitting.');
        const version = await assignmentVersion(tx, submission.assignment_id, submission.assignment_version);
        const responses = version.checks.length > 0 ? orderedResponses(version.checks, await writtenDraft(tx, submission)) : [];
        if (version.checks.length > 0 && (responses.length !== version.checks.length || responses.some(row => !row.text.trim())))
          throw classroomConflict('written_responses_required', 'Write and save a response to each written question.');
        if (!version.checks.length && !draft.answer.trim()) throw classroomConflict('answer_required', 'Write and save your response before submitting.');
        const revision = submission.current_revision + 1;
        await tx.$executeRaw`INSERT INTO submission_revisions(submission_id,revision_no,assignment_id,assignment_version,answer,responses)
          VALUES (${id}::uuid,${revision},${submission.assignment_id}::uuid,${submission.assignment_version},
            ${version.checks.length > 0 ? '' : draft.answer},${JSON.stringify(responses)}::jsonb)`;
        await tx.$executeRaw`UPDATE submissions SET current_revision=${revision},state='submitted' WHERE id=${id}::uuid`;
        if (classroom.submission_alerts && this.config.get('DATA_NOTIFICATIONS_ENABLED') === 'true') {
          await recordClassroomNotification(tx, { uid: classroom.teacher_uid, workspaceId: classroom.workspace_id },
            id, revision, 'classwork_submitted');
        }
        return { id, revision, state: 'submitted' };
      });
    });
  }

  saveReview(actor: ClassroomActor, id: string, input: ReturnType<typeof reviewDraft>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      const { submission } = await scopedSubmission(tx, actor, id, true);
      return classroomCommand(tx, actor, 'save_review', id, input, () => saveLockedReviewDraft(tx, submission, input));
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
        let points: number | null = null;
        let scores: RubricScore[] = [];
        if (decision === 'graded') {
          const version = await assignmentVersion(tx, submission.assignment_id, submission.assignment_version);
          scores = scoresForRubric(version.rubric, draft.rubric_scores);
          if (scores.length !== version.rubric.length)
            throw classroomConflict('rubric_scores_required', 'Score every published criterion before releasing the grade.');
          points = version.rubric.length ? scores.reduce((total, score) => total + score.points, 0) : draft.points;
          if (points === null || points > version.maxPoints)
            throw classroomConflict('review_points_required', 'Save a valid point total before releasing the grade.');
        }
        await tx.$executeRaw`INSERT INTO submission_reviews(submission_id,submission_revision,decision,feedback,points,rubric_scores)
          VALUES (${id}::uuid,${input.submissionRevision},${decision},${draft.feedback},${points}::integer,${JSON.stringify(scores)}::jsonb)`;
        await tx.$executeRaw`UPDATE submissions SET state=${decision} WHERE id=${id}::uuid`;
        if (decision === 'returned') await tx.$executeRaw`UPDATE classwork_drafts SET step='revise',revision=revision+1,
          updated_at=clock_timestamp() WHERE submission_id=${id}::uuid`;
        if (this.config.get('DATA_NOTIFICATIONS_ENABLED') === 'true') {
          await recordClassroomNotification(tx, { uid: submission.learner_uid, workspaceId: submission.learner_workspace_id },
            id, input.submissionRevision, decision === 'returned' ? 'classwork_returned' : 'classwork_graded');
        }
        return { id, revision: input.submissionRevision, state: decision };
      });
    });
  }

}
