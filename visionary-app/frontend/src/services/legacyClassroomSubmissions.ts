import { validWrittenQuestions, type WrittenResponse } from './classroomWrittenQuestions.ts';

export const earlierSubmissionKey = 'visionary_entity_Submission';
export const earlierAssignmentKey = 'visionary_entity_Assignment';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const unsafeText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u;
const recordedDate = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/;
const statuses = ['submitted', 'revision_requested', 'graded'] as const;
const encoder = new TextEncoder();

export const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));
const isId = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
const text = (value: unknown, maximum: number, required = true): value is string =>
  typeof value === 'string' && value.length <= maximum && (!required || Boolean(value.trim())) && !unsafeText.test(value);
const editorialAttempt = new Set(['attempt', 'submitted_date', 'text', 'responses', 'self_review']);
const editorialSubmission = new Set([...editorialAttempt, 'id', 'assignment_id', 'class_id', 'teacher_id', 'teacher_email',
  'student_id', 'student_email', 'student_name', 'status', 'createdAt', 'created_date', 'updatedAt', 'updated_date', 'revision_history']);

function mayNeedBackup(value: Record<string, unknown>, known: Set<string>) {
  return Object.entries(value).some(([key, data]) => !known.has(key) && data !== undefined && data !== null &&
    data !== '' && !(typeof data === 'object' && Object.keys(data).length === 0));
}

function attempt(value: unknown, onlyAttempt: boolean) {
  if (!record(value)) return null;
  const { submitted_date: at, text: answer } = value;
  const number = value.attempt ?? (onlyAttempt ? 1 : undefined);
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 1 || number > 2147483647 ||
    typeof at !== 'string' || !recordedDate.test(at) || !text(answer, 50000)) return null;
  const time = new Date(at);
  if (!Number.isFinite(time.getTime()) || time.toISOString().slice(0, at.length) !== at) return null;
  const input = value.responses ?? [];
  const responses: WrittenResponse[] = [];
  if (!Array.isArray(input) || input.length > 10) return null;
  for (const row of input) {
    if (!record(row) || Object.keys(row).sort().join(',') !== 'questionId,text' || !isId(row.questionId) ||
        !text(row.text, 5000) || responses.some(saved => saved.questionId === row.questionId)) return null;
    responses.push({ questionId: row.questionId, text: row.text });
  }
  const reflection = value.self_review ?? {};
  if (!record(reflection) || Object.keys(reflection).length > 20) return null;
  const selfReview = [];
  for (const [criterionId, content] of Object.entries(reflection)) {
    if (!/^[A-Za-z0-9._:~-]{1,128}$/.test(criterionId) || !text(content, 5000, false)) return null;
    selfReview.push({ criterionId, text: content });
  }
  return { number, at, answer, responses, selfReview };
}

export function reviewLegacyClassroomSubmission(value: Record<string, unknown>, assigned: unknown) {
  const { id, assignment_id: assignmentId, class_id: classId } = value;
  const earlierStatus = statuses.find(status => status === value.status);
  if (!isId(id) || !isId(assignmentId) || !isId(classId) || !earlierStatus || !record(assigned) ||
      assigned.id !== assignmentId || assigned.class_id !== classId ||
      assigned.status !== undefined && !['published', 'closed', 'archived'].some(status => status === assigned.status)) return null;
  const teacherUid = assigned.teacher_id ?? assigned.created_by_id;
  const { title, description: instructions } = assigned;
  const maxPoints = assigned.points ?? 100;
  const checks = assigned.checks ?? [];
  if (!text(teacherUid, 128) || value.teacher_id !== teacherUid || !text(title, 180) || !text(instructions, 12000) ||
      encoder.encode(instructions).length > 12000 || typeof maxPoints !== 'number' || !Number.isInteger(maxPoints) ||
      maxPoints < 1 || maxPoints > 10000 || !validWrittenQuestions(checks)) return null;
  if (assigned.source_revision !== undefined && assigned.source_revision !== JSON.stringify([
    assigned.source_version, title, instructions, assigned.checks ?? [], assigned.objective_snapshot ?? null, assigned.source_provenance ?? null,
  ])) return null;
  const history = value.revision_history ?? [];
  if (!Array.isArray(history) || history.length > 29) return null;
  const attempts = [];
  let retain = mayNeedBackup(value, editorialSubmission);
  let previous = 0;
  let priorDate = '';
  for (const [index, raw] of [...history, value].entries()) {
    const row = attempt(raw, !history.length || index === 0);
    if (!row || row.number <= previous || row.at < priorDate) return null;
    attempts.push(row);
    retain ||= record(raw) && raw !== value && mayNeedBackup(raw, editorialAttempt);
    previous = row.number;
    priorDate = row.at;
  }
  const latest = attempts.at(-1)!;
  const answers = new Map(latest.responses.map(response => [response.questionId, response]));
  if (checks.length !== answers.size || checks.some(question => !answers.has(question.id))) return null;
  latest.responses = checks.map(question => answers.get(question.id)!);
  const source = [assignmentId, classId, teacherUid, title, instructions, String(maxPoints),
    ...checks.flatMap(({ id, prompt }) => [id, prompt])];
  const row = { id, classId, assignmentId, earlierStatus, attempts };
  if (encoder.encode(JSON.stringify({ ...row, sourceFingerprint: 'sha256:' + 'a'.repeat(64), assignmentVersion: 2147483647 })).length > 192 * 1024) return null;
  return { ...row, source, retain };
}

export type ReviewedClassroomSubmission = NonNullable<ReturnType<typeof reviewLegacyClassroomSubmission>>;
export type TransferredClassroomSubmission = Omit<ReviewedClassroomSubmission, 'retain' | 'source'> & {
  sourceFingerprint: string; assignmentVersion: number;
};
