import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { classroomConflict, classroomRevisionConflict, classroomUnavailable, completePracticeQuestions, storedEditorPosition,
  type ClassroomActor, type ClassroomEditorPosition,
  type CurriculumReference, type PracticeQuestion, type studyAttempt, type studyPosition } from './classroom-contract';
import { ClassroomDatabase, type ClassroomTx } from './classroom-database';
import { assignedCurriculum } from './classroom-curriculum';
import { classEnvelope, classRole, classroomCommand, scopedSubmission } from './classroom-scope';

type Study = { question: string; mode: 'question' | 'practice'; position: number; choice: number | null;
  editorPosition: ClassroomEditorPosition | null; revision: number; round: number; updatedAt: Date | null };
type Attempt = { position: number; round: number; choice: number; correct: boolean; attemptedAt: Date };

const initial: Study = { question: '', mode: 'question', position: 0, choice: null, editorPosition: null, revision: 0, round: 0, updatedAt: null };
const unavailablePractice = () => classroomConflict('study_practice_unavailable', 'This assignment version has no practice for that position.');
const attempted = () => classroomConflict('study_attempt_recorded', 'This answer was already checked. Start another attempt to answer again.');

async function scopedStudy(tx: ClassroomTx, actor: ClassroomActor, submissionId: string, requested: number | null, write = false) {
  const { submission, classroom } = await scopedSubmission(tx, actor, submissionId, write ? 'study' : false);
  const version = requested ?? submission.assignment_version;
  const historic = version !== submission.assignment_version;
  if (write && historic) throw classroomConflict('study_version_changed', 'The assignment version changed. Open the current study to continue.');
  const [stored] = await tx.$queryRaw<Study[]>`
    SELECT question,mode,position,selected_option AS choice,editor_position AS "editorPosition",revision,round,updated_at AS "updatedAt" FROM classwork_studies
    WHERE submission_id=${submissionId}::uuid AND assignment_version=${version}`;
  const [source] = await tx.$queryRaw<{ title: string; instructions: string; practice: PracticeQuestion[]; curriculum: CurriculumReference | null }[]>`
    SELECT title,instructions,practice_questions AS practice,curriculum_link AS curriculum FROM assignment_versions
    WHERE assignment_id=${submission.assignment_id}::uuid AND version_no=${version}`;
  if (!source || !completePracticeQuestions(source.practice)) throw classroomUnavailable();
  return { submission, classroom, source, version, historic, current: stored ?? initial };
}

async function currentAttempt(tx: ClassroomTx, id: string, version: number, study: Study) {
  const [attempt] = await tx.$queryRaw<{ correct: boolean }[]>`
    SELECT correct FROM classwork_study_attempts WHERE submission_id=${id}::uuid AND assignment_version=${version}
      AND position=${study.position} AND round=${study.round}`;
  return attempt;
}

@Injectable()
export class ClassworkStudyService {
  constructor(private readonly db: ClassroomDatabase, private readonly config: ConfigService) {}

  read(actor: ClassroomActor, id: string, requested: number | null) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const { submission, classroom, source, version, historic, current } = await scopedStudy(tx, actor, id, requested);
      const askAvailable = this.config.get('DATA_GUIDE_ENABLED') === 'true';
      const conversations = askAvailable ? await tx.$queryRaw<{ id: string; version: number; archived: boolean }[]>`
        SELECT id,version,archived FROM (
          SELECT DISTINCT ON ("sourceRevision") id,"sourceRevision"::int AS version,"archivedAt" IS NOT NULL AS archived
          FROM guide_conversations WHERE uid=${actor.uid} AND "workspaceId"=${actor.workspaceId}
            AND "contextKind"='classwork' AND "contextId"=${id}
          ORDER BY "sourceRevision","archivedAt" ASC NULLS FIRST,"updatedAt" DESC,id DESC
        ) links WHERE version<=${submission.assignment_version}
        ORDER BY (version=${version}) DESC,version DESC LIMIT 12` : [];
      const conversation = conversations.find(link => link.version === version) ?? null;
      if (historic && current.revision === 0 && !conversation) throw classroomUnavailable();
      const saved = await tx.$queryRaw<{ version: number }[]>`
        SELECT assignment_version AS version FROM classwork_studies WHERE submission_id=${id}::uuid
        ORDER BY assignment_version DESC LIMIT 12`;
      const entries = await tx.$queryRaw<Attempt[]>`
        SELECT position,round,selected_option AS choice,correct,attempted_at AS "attemptedAt" FROM classwork_study_attempts
        WHERE submission_id=${id}::uuid AND assignment_version=${version} ORDER BY round DESC LIMIT 20`;
      const result = entries.find(entry => entry.position === current.position && entry.round === current.round);
      const versions = [...new Set([...saved, ...conversations].map(row => row.version))].sort((a, b) => b - a).slice(0, 12);
      return { ...classEnvelope(actor), submissionId: id, classId: classroom.id, assignmentId: submission.assignment_id,
        title: source.title, instructions: source.instructions, assignmentVersion: version, activeVersion: submission.assignment_version, historic,
        savedVersions: [...new Set([submission.assignment_version, version, ...versions])].sort((a, b) => b - a),
        askAvailable, guideConversation: conversation && { id: conversation.id, archived: conversation.archived },
        draft: { ...current, updatedAt: current.updatedAt?.toISOString() ?? null },
        curriculum: await assignedCurriculum(tx, source.curriculum),
        questions: source.practice.map(({ id, prompt, options }) => ({ id, prompt, options })),
        attempts: entries.map(entry => ({ ...entry, attemptedAt: entry.attemptedAt.toISOString() })),
        result: result ? { ...result, attemptedAt: result.attemptedAt.toISOString(),
          explanation: source.practice[result.position]?.explanation ?? '' } : null };
    });
  }

  save(actor: ClassroomActor, id: string, input: ReturnType<typeof studyPosition>) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const { submission, current, source, version } = await scopedStudy(tx, actor, id, input.assignmentVersion, true);
      return classroomCommand(tx, actor, 'save_classwork_study', id, input, async () => {
        if (input.expectedRevision !== current.revision) throw classroomRevisionConflict();
        const question = source.practice[input.position];
        const moved = input.position !== current.position;
        if ((!question && (input.mode === 'practice' || input.position !== 0 || input.choice !== null)) ||
            (input.choice !== null && !question?.options[input.choice])) throw unavailablePractice();
        if (!moved && input.choice !== current.choice && await currentAttempt(tx, id, version, current)) throw attempted();
        const revision = current.revision + 1;
        const round = moved ? current.round + 1 : current.round;
        const position = storedEditorPosition(input.editorPosition, input.question, current.question, current.editorPosition);
        await tx.$executeRaw`
          INSERT INTO classwork_studies(submission_id,assignment_id,assignment_version,question,mode,position,selected_option,revision,round,editor_position)
          VALUES (${id}::uuid,${submission.assignment_id}::uuid,${version},${input.question},${input.mode},
            ${input.position},${input.choice}::int,${revision},${round},${position}::jsonb)
          ON CONFLICT(submission_id,assignment_version) DO UPDATE SET question=EXCLUDED.question,mode=EXCLUDED.mode,
            position=EXCLUDED.position,selected_option=EXCLUDED.selected_option,revision=EXCLUDED.revision,round=EXCLUDED.round,
            editor_position=EXCLUDED.editor_position,updated_at=clock_timestamp()`;
        return { id, revision, assignmentVersion: version };
      });
    });
  }

  answer(actor: ClassroomActor, id: string, input: ReturnType<typeof studyAttempt>, retry = false) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const { current, source, version } = await scopedStudy(tx, actor, id, input.assignmentVersion, true);
      return classroomCommand(tx, actor, retry ? 'retry_classwork_practice' : 'answer_classwork_practice', id, input, async () => {
        if (current.revision !== input.expectedRevision || current.position !== input.position || current.round !== input.round)
          throw classroomRevisionConflict();
        const question = source.practice[current.position];
        if (current.mode !== 'practice' || !question || current.choice === null) throw unavailablePractice();
        const previous = await currentAttempt(tx, id, version, current);
        if (retry && !previous) throw classroomConflict('study_attempt_missing', 'Check your answer before starting another attempt.');
        if (!retry && previous) throw attempted();
        const revision = current.revision + 1;
        if (!retry) {
          await tx.$executeRaw`
            INSERT INTO classwork_study_attempts(submission_id,assignment_version,position,round,selected_option,correct)
            VALUES (${id}::uuid,${version},${current.position},${current.round},${current.choice},
              ${current.choice === question.answerIndex})`;
        }
        await tx.$executeRaw`
          UPDATE classwork_studies SET revision=${revision},round=${current.round + Number(retry)},
            selected_option=${retry ? null : current.choice}::int,updated_at=clock_timestamp()
          WHERE submission_id=${id}::uuid AND assignment_version=${version}`;
        return { id, revision, assignmentVersion: version };
      });
    });
  }
}
