import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { onboardingProfile, onboardingRoles } from './profile';

const steps = ['identity', 'about', 'focus', 'context', 'preferences', 'review'] as const;
const laterStudentSteps = ['focus', 'context'];
const textLimits: Readonly<Record<string, number>> = {
  identity: 20, age_band: 5, full_name: 80, education_stage: 20, preferred_language: 80,
  board: 100, state: 100, grade_level: 32, degree_program: 120, target_exam: 120, career_goal: 2000,
  teacher_category: 20, org_type: 20, org_name: 120, medium: 80,
};
const listFields = new Set(['subjects', 'teacher_subjects']);
const stageOptions = ['school', 'higher_ed', 'competitive', 'professional'];
const availableRevision = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

type Step = typeof steps[number];
type DraftValue = { step: Step; data: Record<string, unknown> };
export type StoredOnboardingDraft = {
  revision: number; value: DraftValue; lastCommand: string; fingerprint: string;
};
export const draftProjection = ({ revision, value }: StoredOnboardingDraft) => ({ revision, value });

export function onboardingChanged() {
  return new ConflictException({ code: 'onboarding_changed', message: 'Your setup changed. Review the saved setup before continuing.' });
}

export function onboardingDraftCommand(input: unknown) {
  if (!isRecord(input) || Object.keys(input).sort().join(',') !== 'commandId,expectedRevision,value' ||
      typeof input.commandId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(input.commandId) ||
      !availableRevision(input.expectedRevision) || !isRecord(input.value) ||
      Object.keys(input.value).sort().join(',') !== 'data,step' ||
      !steps.includes(input.value.step as Step) || !isRecord(input.value.data)) {
    throw new BadRequestException('Send a setup step and its expected revision.');
  }
  const step = input.value.step as Step;
  const data = input.value.data;
  if (typeof data.identity !== 'string' || !onboardingRoles.includes(data.identity) ||
      (data.age_band !== undefined && data.age_band !== 'adult' && data.age_band !== 'minor') ||
      (data.age_band !== 'adult' &&
        (Object.keys(data).some(key => key !== 'identity' && key !== 'age_band') || !['identity', 'about'].includes(step))) ||
      (data.identity !== 'student' && laterStudentSteps.includes(step)) ||
      (data.identity === 'student' && (step === 'preferences' || step === 'context' && !stageOptions.includes(String(data.education_stage))))) {
    throw new BadRequestException('Review your role, age range and setup step.');
  }
  for (const [key, value] of Object.entries(data)) {
    if (listFields.has(key) && Array.isArray(value) && value.length <= 20 &&
        value.every(item => typeof item === 'string' && item.length > 0 && item.length <= 100)) continue;
    if (key === 'state' && value === null) continue;
    if (!Object.prototype.hasOwnProperty.call(textLimits, key) || typeof value !== 'string' || value.length > textLimits[key]) {
      throw new BadRequestException('Send only the setup fields shown on this page.');
    }
  }
  if (step === 'review') onboardingProfile(data);
  const value = { step, data: Object.fromEntries(Object.entries(data).sort(([left], [right]) => left.localeCompare(right))) };
  const expectedRevision = Number(input.expectedRevision);
  const fingerprint = createHash('sha256').update(JSON.stringify({ expectedRevision, value })).digest('hex');
  return { value, expectedRevision, commandId: input.commandId, fingerprint };
}

export function onboardingFinishRevision(input: unknown): number | undefined {
  if (!isRecord(input) || !Object.prototype.hasOwnProperty.call(input, 'expectedDraftRevision')) return undefined;
  if (Object.keys(input).length !== 1 || !availableRevision(input.expectedDraftRevision) ||
      input.expectedDraftRevision === 0) throw new BadRequestException('Send the reviewed setup revision.');
  return Number(input.expectedDraftRevision);
}
