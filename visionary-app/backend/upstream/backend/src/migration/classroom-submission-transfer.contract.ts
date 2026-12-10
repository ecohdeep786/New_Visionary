import { BadRequestException } from '@nestjs/common';
import { classroomId, classroomWorkspace } from '../classroom/classroom-contract';

const invalid = () => new BadRequestException('This earlier submission contains unsupported or invalid records.');
const fingerprint = /^sha256:[a-f0-9]{64}$/;
const date = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/;
const unsafeText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u;
const statuses = ['submitted', 'revision_requested', 'graded'] as const;

function fields(input: unknown, keys: string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) throw invalid();
  return input as Record<string, unknown>;
}

function text(input: unknown, maximum: number, required = true) {
  if (typeof input !== 'string' || input.length > maximum || required && !input.trim() || unsafeText.test(input)) throw invalid();
  return input;
}

function recordedDate(input: unknown) {
  if (typeof input !== 'string' || !date.test(input)) throw invalid();
  const instant = new Date(input);
  if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, input.length) !== input) throw invalid();
  return input;
}

function ref({ id, classId, assignmentId, sourceFingerprint }: Record<string, unknown>) {
  if (typeof sourceFingerprint !== 'string' || !fingerprint.test(sourceFingerprint)) throw invalid();
  return { id: classroomId(id), classId: classroomId(classId), assignmentId: classroomId(assignmentId), sourceFingerprint };
}

export function earlierSubmissionReference(input: unknown) {
  return ref(fields(input, ['id', 'classId', 'assignmentId', 'sourceFingerprint']));
}

export function earlierSubmissionPreview(input: unknown) {
  const { workspaceId, submissions } = fields(input, ['workspaceId', 'submissions']);
  if (!Array.isArray(submissions) || !submissions.length || submissions.length > 20) throw invalid();
  const references = submissions.map(earlierSubmissionReference);
  if (new Set(references.map(row => row.id)).size !== references.length ||
      new Set(references.map(row => row.assignmentId)).size !== references.length) throw invalid();
  return { workspaceId: classroomWorkspace(workspaceId), references };
}

export function earlierSubmissionQuery(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some(key => !['workspaceId', 'record', 'after'].includes(key)) ||
      value.record !== undefined && value.after !== undefined) throw invalid();
  return { workspaceId: classroomWorkspace(value.workspaceId), record: value.record === undefined ? null : classroomId(value.record),
    after: value.after === undefined ? null : classroomId(value.after) };
}

export function earlierClassroomSubmission(input: unknown) {
  const value = fields(input, ['id', 'classId', 'assignmentId', 'sourceFingerprint', 'assignmentVersion', 'earlierStatus', 'attempts']);
  const { assignmentVersion, attempts } = value;
  const earlierStatus = statuses.find(status => status === value.earlierStatus);
  if (!earlierStatus || typeof assignmentVersion !== 'number' || !Number.isInteger(assignmentVersion) ||
      assignmentVersion < 1 || assignmentVersion > 2147483647 || !Array.isArray(attempts) ||
      attempts.length < 1 || attempts.length > 30) throw invalid();
  let previous = 0;
  let priorDate = '';
  const timeline = attempts.map(attempt => {
    const { number, at, answer, responses, selfReview } = fields(attempt, ['number', 'at', 'answer', 'responses', 'selfReview']);
    const stamp = recordedDate(at);
    if (typeof number !== 'number' || !Number.isSafeInteger(number) || number <= previous || number > 2147483647 ||
        stamp < priorDate || !Array.isArray(responses) || responses.length > 10 ||
        !Array.isArray(selfReview) || selfReview.length > 20) throw invalid();
    previous = number;
    priorDate = stamp;
    const written = responses.map(response => {
      const row = fields(response, ['questionId', 'text']);
      return { questionId: classroomId(row.questionId), text: text(row.text, 5000) };
    });
    const reflection = selfReview.map(entry => {
      const row = fields(entry, ['criterionId', 'text']);
      const criterionId = text(row.criterionId, 128);
      if (!/^[A-Za-z0-9._:~-]+$/.test(criterionId)) throw invalid();
      return { criterionId, text: text(row.text, 5000, false) };
    });
    if (new Set(written.map(row => row.questionId)).size !== written.length ||
        new Set(reflection.map(row => row.criterionId)).size !== reflection.length) throw invalid();
    return { number, at: stamp, answer: text(answer, 50000), responses: written, selfReview: reflection };
  });
  const record = { ...ref(value), assignmentVersion, earlierStatus, attempts: timeline };
  if (Buffer.byteLength(JSON.stringify(record), 'utf8') > 192 * 1024) throw invalid();
  return record;
}

export type EarlierSubmissionReference = ReturnType<typeof earlierSubmissionReference>;
export type EarlierClassroomSubmission = ReturnType<typeof earlierClassroomSubmission>;
