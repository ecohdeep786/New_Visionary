import { BadRequestException } from '@nestjs/common';
import { learningId } from './learning.contract';

export const resumeWorkspaceId = /^[A-Za-z0-9:._-]{1,128}$/;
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
    'sourceVersion', 'criteriaVersion', 'step', 'position'], ['answerDraft']);
  const step = resumeSteps.find(candidate => candidate === value.step);
  if (value.version !== 1 || typeof value.commandId !== 'string' || !learningId.test(value.commandId) ||
      typeof value.workspaceId !== 'string' || !resumeWorkspaceId.test(value.workspaceId) ||
      !revision(value.expectedRevision) || !revision(value.expectedTeachingRevision) ||
      !reference(value.sourceVersion) || !reference(value.criteriaVersion) || !step) throw invalid();
  const position = fields(value.position, ['anchor', 'offset']);
  if (position.anchor !== 'lesson-view' || typeof position.offset !== 'number' ||
      !Number.isInteger(position.offset) || position.offset < 0 || position.offset > 100_000) throw invalid();
  const draft = answerDraft(value.answerDraft);
  return { version: 1 as const, commandId: value.commandId, workspaceId: value.workspaceId,
    expectedRevision: value.expectedRevision, expectedTeachingRevision: value.expectedTeachingRevision,
    sourceVersion: value.sourceVersion, criteriaVersion: value.criteriaVersion, step,
    position: { anchor: 'lesson-view' as const, offset: position.offset },
    ...(draft === undefined ? {} : { answerDraft: draft }) };
}

export type SavedLearningPosition = {
  version: 1;
  revision: number;
  teachingRevision: number;
  step: ResumeStep;
  position: { anchor: 'lesson-view'; offset: number };
  updatedAt: string;
  answerDraft?: AnswerDraft;
};

export function isSavedLearningPosition(value: unknown): value is SavedLearningPosition {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { version, revision: savedRevision, teachingRevision, step, position, updatedAt, answerDraft } = value as SavedLearningPosition;
  return version === 1 && revision(savedRevision) && savedRevision > 0 && revision(teachingRevision) && resumeSteps.includes(step) &&
    position?.anchor === 'lesson-view' && Number.isInteger(position.offset) && position.offset >= 0 &&
    position.offset <= 100_000 && typeof updatedAt === 'string' && Number.isFinite(Date.parse(updatedAt)) &&
    (answerDraft === undefined || isAnswerDraft(answerDraft));
}
