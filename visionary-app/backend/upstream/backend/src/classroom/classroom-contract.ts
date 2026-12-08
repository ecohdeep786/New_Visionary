import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

export type ClassroomActor = { uid: string; workspaceId: string; role: 'teacher' | 'learner'; name: string };
export type ClassroomStep = 'understand' | 'respond' | 'review' | 'revise';
export const classroomUnavailable = () => new NotFoundException({
  code: 'classroom_unavailable', message: 'This class or classroom record is unavailable.',
});
export const classroomConflict = (code: string, message: string) => new ConflictException({ code, message });
export const classroomRevisionConflict = () => classroomConflict('revision_conflict', 'This work changed on another device.');
const invalid = () => new BadRequestException('Invalid classroom request.');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const steps: ClassroomStep[] = ['understand', 'respond', 'review', 'revise'];

export function classroomId(value: unknown) {
  if (typeof value !== 'string' || !uuid.test(value)) throw invalid();
  return value;
}

export function classroomWorkspace(value: unknown) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_:~-]{1,160}$/.test(value)) throw invalid();
  return value;
}

export function classroomActor(uid: string, workspace: string, profile: {
  onboarding_complete?: boolean; age_band?: string; identity?: string; full_name?: string;
}): ClassroomActor | null {
  if (profile.onboarding_complete !== true || profile.age_band !== 'adult') return null;
  const role = profile.identity === 'teacher' ? 'teacher'
    : profile.identity === 'student' || profile.identity === 'professional' ? 'learner' : null;
  if (!role) return null;
  const name = typeof profile.full_name === 'string'
    ? Array.from(profile.full_name.replace(/[\x00-\x1f\x7f\p{Surrogate}]/gu, '').trim()).slice(0, 100).join('') : '';
  return { uid, workspaceId: classroomWorkspace(workspace), role, name: name || 'Learner' };
}

export function classroomPage(query: Record<string, unknown>) {
  if (Object.keys(query).some(key => key !== 'after')) throw invalid();
  return query.after === undefined ? null : classroomId(query.after);
}

function text(value: unknown, length: number, multiline: boolean, required = false) {
  if (typeof value !== 'string' || (multiline ? Buffer.byteLength(value) : value.length) > length ||
      (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(value) : /[\x00-\x1f\x7f]/u.test(value)) ||
      /[\p{Surrogate}]/u.test(value) || (required && !value.trim())) throw invalid();
  return multiline ? value : value.trim();
}

function integer(value: unknown, lower: number, upper = 2147483646) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < lower || value > upper) throw invalid();
  return value;
}

function command(value: unknown, fields: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== fields.length + 2 ||
      !['version', 'commandId', ...fields].every(key => Object.prototype.hasOwnProperty.call(value, key))) throw invalid();
  const row = value as Record<string, unknown>;
  if (row.version !== 1) throw invalid();
  return { row, commandId: classroomId(row.commandId) };
}

export function createClassroom(value: unknown) {
  const { row, commandId } = command(value, ['name', 'subject']);
  return { commandId, name: text(row.name, 100, false, true), subject: text(row.subject, 100, false) };
}

export function joinClassroom(value: unknown) {
  const { row, commandId } = command(value, ['code']);
  const code = typeof row.code === 'string' ? row.code.trim().toLowerCase() : row.code;
  return { commandId, code: classroomId(code) };
}

export function classroomReceipt(value: unknown) {
  const { commandId } = command(value, []);
  return { commandId };
}

export function assignmentDraft(value: unknown, create = false) {
  const fields = ['title', 'instructions', 'maxPoints'];
  const { row, commandId } = command(value, create ? fields : [...fields, 'expectedRevision']);
  return {
    commandId, title: text(row.title, 180, false, true), instructions: text(row.instructions, 12000, true),
    maxPoints: integer(row.maxPoints, 1, 10000), expectedRevision: create ? 0 : integer(row.expectedRevision, 1),
  };
}

export function assignmentPublish(value: unknown) {
  const { row, commandId } = command(value, ['expectedRevision']);
  return { commandId, expectedRevision: integer(row.expectedRevision, 1) };
}

export function workDraft(value: unknown) {
  const { row, commandId } = command(value, ['expectedRevision', 'answer', 'step']);
  if (!steps.includes(row.step as ClassroomStep)) throw invalid();
  return { commandId, expectedRevision: integer(row.expectedRevision, 1), answer: text(row.answer, 12000, true),
    step: row.step as ClassroomStep };
}

export function reviewDraft(value: unknown) {
  const { row, commandId } = command(value, ['submissionRevision', 'expectedRevision', 'feedback', 'points']);
  return { commandId, submissionRevision: integer(row.submissionRevision, 1), expectedRevision: integer(row.expectedRevision, 0),
    feedback: text(row.feedback, 6000, true), points: row.points === null ? null : integer(row.points, 0, 10000) };
}

export function releaseReview(value: unknown) {
  const { row, commandId } = command(value, ['submissionRevision', 'expectedRevision']);
  return { commandId, submissionRevision: integer(row.submissionRevision, 1), expectedRevision: integer(row.expectedRevision, 1) };
}
