import { pedagogies, type Pedagogy } from './teaching-policy';

export const studyPracticeLimit = 8;
const contentError = (field: string): never => {
  throw new Error(`Invalid published study field: ${field}.`);
};
const id = /^[a-z0-9][a-z0-9-]{0,79}$/;
export const studyDigestPattern = /^[a-f0-9]{64}$/;

function record(input: unknown, keys: readonly string[], field: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) {
    return contentError(field);
  }
  return input as Record<string, unknown>;
}

function text(input: unknown, max: number, field: string): string {
  if (typeof input !== 'string' || !input.trim() || input.length > max || /[\u0000-\u001f\u007f]/.test(input)) {
    return contentError(field);
  }
  return input.trim();
}

function list(input: unknown, min: number, max: number, field: string): unknown[] {
  if (!Array.isArray(input) || input.length < min || input.length > max) return contentError(field);
  return input;
}

function question(input: unknown, field: string, check: boolean) {
  const keys = ['id', 'prompt', 'options', 'answerIndex', 'feedback'];
  const row = record(input, check ? [...keys, 'strategy'] : keys, field);
  const questionId = text(row.id, 80, field + '.id');
  const options = list(row.options, 2, 8, field + '.options').map(value => text(value, 256, field + '.options'));
  const answerIndex = row.answerIndex;
  if (!id.test(questionId) || new Set(options).size !== options.length || typeof answerIndex !== 'number' ||
      !Number.isSafeInteger(answerIndex) || answerIndex < 0 || answerIndex >= options.length) return contentError(field);
  return { id: questionId, prompt: text(row.prompt, 512, field + '.prompt'), options, answerIndex,
    feedback: text(row.feedback, 1000, field + '.feedback') };
}

export function normalizePublishedStudy(input: unknown) {
  const row = record(input, ['version', 'reviewReference', 'sourceSection', 'answerKeySalt', 'explanation', 'checks', 'practice'], 'study');
  const answerKeySalt = text(row.answerKeySalt, 64, 'answerKeySalt');
  if (row.version !== 1 || !studyDigestPattern.test(answerKeySalt)) return contentError('version or answerKeySalt');
  const checks = list(row.checks, 1, 3, 'checks').map((item, index) => {
    const field = 'checks.' + index;
    const normalized = question(item, field, true);
    const strategy = (item as Record<string, unknown>).strategy as Pedagogy;
    if (!pedagogies.includes(strategy)) return contentError(field + '.strategy');
    return { ...normalized, strategy };
  });
  const practice = list(row.practice, 1, studyPracticeLimit, 'practice').map((item, index) =>
    question(item, 'practice.' + index, false));
  const ids = [...checks, ...practice].map(item => item.id);
  if (new Set(ids).size !== ids.length || checks.some((item, index) => item.strategy === checks[index - 1]?.strategy)) {
    return contentError('question identity or retry strategy');
  }
  const result = {
    version: 1 as const, answerKeySalt, reviewReference: text(row.reviewReference, 180, 'reviewReference'),
    sourceSection: text(row.sourceSection, 300, 'sourceSection'),
    explanation: list(row.explanation, 1, 8, 'explanation').map(item => text(item, 1000, 'explanation')),
    checks, practice,
  };
  if (Buffer.byteLength(JSON.stringify(result)) > 60_000) return contentError('study size');
  return result;
}

export type PublishedStudyContent = ReturnType<typeof normalizePublishedStudy>;
