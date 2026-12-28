import { BadRequestException } from '@nestjs/common';
import { learningId } from '../learning/learning.contract';

const invalid = () => new BadRequestException('This earlier direction could not be checked.');
const sourceId = /^(?:saved-goal:[a-f0-9-]{36}|new:(?:goal|career-direction)(?::tab:[a-f0-9-]{36})?)$/;
const text = (input: unknown, maximum: number, required = false) => {
  if (typeof input !== 'string' || Buffer.byteLength(input) > maximum ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u.test(input) ||
      required && !input.trim()) throw invalid();
  return input;
};

function fields(input: unknown, required: string[], optional: string[] = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !required.includes(key) && !optional.includes(key)) ||
      required.some(key => !Object.hasOwn(input, key))) throw invalid();
  return input as Record<string, unknown>;
}

function copy(input: unknown) {
  const value = fields(input, ['title', 'outcome', 'savedAt'], ['conceptId', 'status']);
  const savedAt = value.savedAt;
  if (typeof savedAt !== 'string' || savedAt.length !== 24 || !Number.isFinite(Date.parse(savedAt)) ||
      new Date(savedAt).toISOString() !== savedAt) throw invalid();
  const title = text(value.title, 640);
  if (title.length > 160) throw invalid();
  const outcome = text(value.outcome, 24000);
  if (outcome.length > 6000) throw invalid();
  const { status } = value;
  if (status !== undefined && status !== 'draft' && status !== 'reviewed') throw invalid();
  return { title, outcome, savedAt, ...(value.conceptId === undefined ? {} : { conceptId: text(value.conceptId, 256, true) }),
    ...(status === undefined ? {} : { status }) };
}

export function earlierCareerDirection(input: unknown) {
  const value = fields(input, ['id', 'base', 'draft']);
  if (typeof value.id !== 'string' || !sourceId.test(value.id) || value.id.startsWith('saved-goal:') !== (value.base !== null)) throw invalid();
  if (value.id.startsWith('saved-goal:') && !learningId.test(value.id.slice('saved-goal:'.length)) ||
      value.id.includes(':tab:') && !learningId.test(value.id.slice(value.id.lastIndexOf(':tab:') + 5))) throw invalid();
  const base = value.base === null ? null : copy(value.base);
  const draft = copy(value.draft);
  if (base && !base.title.trim() || !base && !draft.title.trim() && !draft.outcome.trim() && !draft.conceptId) throw invalid();
  const direction = { id: value.id, base, draft };
  if (Buffer.byteLength(JSON.stringify(direction)) > 48000) throw invalid();
  return direction;
}

export const supportsCareerDirections = (role: string) => role === 'professional' || role === 'teacher';
export type EarlierCareerDirection = ReturnType<typeof earlierCareerDirection>;
