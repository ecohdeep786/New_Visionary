import { BadRequestException } from '@nestjs/common';
import { learningId } from './learning.contract';
import { isPracticeProgress, practiceCommand, type PracticeProgress } from './learning-example-practice';

export const resumeWorkspaceId = /^[A-Za-z0-9:._-]{1,128}$/;
export function learningPageScope(query: Record<string, unknown>) {
  const { workspaceId, after } = query;
  const invalid = () => new BadRequestException('Use the current workspace and a valid learning page cursor.');
  if (Object.keys(query).some(key => key !== 'workspaceId' && key !== 'after') ||
      typeof workspaceId !== 'string' || !resumeWorkspaceId.test(workspaceId)) throw invalid();
  if (after === undefined) return { workspaceId };
  if (typeof after !== 'string' || after.length !== 61) throw invalid();
  const [updatedAt, id] = after.split('~');
  const timestamp = Date.parse(updatedAt);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== updatedAt || !learningId.test(id ?? '')) throw invalid();
  return { workspaceId, cursor: { updatedAt, id } };
}
export const resumeSteps = ['explain', 'check', 'practice', 'build', 'review'] as const;
export type ResumeStep = typeof resumeSteps[number];

const invalid = () => new BadRequestException('This learning position is invalid.');
const reference = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
const revision = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;

function fields(value: unknown, keys: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key) && !optional.includes(key)) ||
      !keys.every(key => Object.prototype.hasOwnProperty.call(value, key))) throw invalid();
  return value as Record<string, unknown>;
}

type AnswerDraft = { checkId: string; selection: number };
type Representation = { mode: 'model' | 'text'; size: number; rotation: number; point?: number };
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export function lessonRepresentation(value: unknown): Representation | undefined {
  if (value === undefined) return undefined;
  const { mode, size, rotation, point } = fields(value, ['mode', 'size', 'rotation'], ['point']);
  if ((mode !== 'model' && mode !== 'text') || !integer(size, 1, 8) || !integer(rotation, 0, 360) ||
      point !== undefined && !integer(point, 0, 16)) throw invalid();
  return { mode, size, rotation, ...(typeof point === 'number' ? { point } : {}) };
}

function isAnswerDraft(value: unknown): value is AnswerDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2) return false;
  const { checkId, selection } = value as AnswerDraft;
  return reference(checkId) && Number.isInteger(selection) && selection >= 0 && selection < 8;
}

function answerDraft(value: unknown): AnswerDraft | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!isAnswerDraft(value)) throw invalid();
  return { checkId: value.checkId, selection: value.selection };
}

export function resumeStepFor(phase: string): ResumeStep {
  if (phase === 'check_passed') return 'practice';
  if (phase === 'review_suggested') return 'review';
  return phase === 'check' ? 'check' : 'explain';
}

export function learningCheckpoint(input: unknown) {
  const value = fields(input, ['version', 'commandId', 'workspaceId', 'expectedRevision', 'expectedTeachingRevision',
    'sourceVersion', 'criteriaVersion', 'step', 'position'], ['answerDraft', 'representation', 'practice']);
  const step = resumeSteps.find(candidate => candidate === value.step);
  if (value.version !== 1 || typeof value.commandId !== 'string' || !learningId.test(value.commandId) ||
      typeof value.workspaceId !== 'string' || !resumeWorkspaceId.test(value.workspaceId) ||
      !revision(value.expectedRevision) || !revision(value.expectedTeachingRevision) ||
      !reference(value.sourceVersion) || !reference(value.criteriaVersion) || !step) throw invalid();
  const position = fields(value.position, ['anchor', 'offset'], ['representationOpen']);
  if (position.anchor !== 'lesson-view' || !integer(position.offset, 0, 100_000) ||
      position.representationOpen !== undefined && typeof position.representationOpen !== 'boolean') throw invalid();
  const draft = answerDraft(value.answerDraft);
  const view = lessonRepresentation(value.representation);
  const practice = practiceCommand(value.practice);
  if (practice && practice.kind !== 'draft' && step !== 'practice') throw invalid();
  return { version: 1 as const, commandId: value.commandId, workspaceId: value.workspaceId,
    expectedRevision: value.expectedRevision, expectedTeachingRevision: value.expectedTeachingRevision,
    sourceVersion: value.sourceVersion, criteriaVersion: value.criteriaVersion, step,
    position: { anchor: 'lesson-view' as const, offset: position.offset,
      ...(typeof position.representationOpen === 'boolean' ? { representationOpen: position.representationOpen } : {}) },
    ...(view === undefined ? {} : { representation: view }),
    ...(practice === undefined ? {} : { practice }),
    ...(draft === undefined ? {} : { answerDraft: draft }) };
}

export type SavedLearningPosition = {
  version: 1;
  revision: number;
  teachingRevision: number;
  step: ResumeStep;
  position: { anchor: 'lesson-view'; offset: number; representationOpen?: boolean };
  updatedAt: string;
  answerDraft?: AnswerDraft;
  representation?: Representation;
  practice?: PracticeProgress;
};

export function isSavedLearningPosition(value: unknown): value is SavedLearningPosition {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { version, revision: savedRevision, teachingRevision, step, position, updatedAt,
    answerDraft, representation: view, practice } = value as SavedLearningPosition;
  try { lessonRepresentation(view); } catch { return false; }
  return version === 1 && revision(savedRevision) && savedRevision > 0 && revision(teachingRevision) && resumeSteps.includes(step) &&
    position?.anchor === 'lesson-view' && Number.isInteger(position.offset) && position.offset >= 0 &&
    position.offset <= 100_000 && typeof updatedAt === 'string' && Number.isFinite(Date.parse(updatedAt)) &&
    (position.representationOpen === undefined || typeof position.representationOpen === 'boolean') &&
    (practice === undefined || isPracticeProgress(practice)) &&
    (answerDraft === undefined || isAnswerDraft(answerDraft));
}
