import { BadRequestException } from '@nestjs/common';
import { learningId } from '../learning/learning.contract';
import { resumeWorkspaceId } from '../learning/learning-resume.contract';

const invalid = () => new BadRequestException('This earlier curriculum outline could not be reviewed.');
const reference = /^[A-Za-z0-9:._~-]{1,180}$/;
const placeholder = { chapter: 'Chapter 1', topic: 'Topic 1', concept: 'Concept 1' };
export const supportsCurriculumDrafts = (role: string) => ['student', 'professional', 'teacher'].includes(role);

function fields(input: unknown, keys: readonly string[], optional: readonly string[] = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || keys.some(key => !Object.hasOwn(input, key)) ||
      Object.keys(input).some(key => !keys.includes(key) && !optional.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}

function text(input: unknown, max: number) {
  if (typeof input !== 'string' || !input.trim() || input !== input.trim() || input.length > max ||
      /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(input)) throw invalid();
  return input;
}

function identifier(input: unknown, pattern: RegExp) {
  if (typeof input !== 'string' || !pattern.test(input)) throw invalid();
  return input;
}

function earlierOutlineId(selection: { board: string; classLevel: string; subject: string }) {
  let hash = 14695981039346656037n;
  for (const byte of new TextEncoder().encode(JSON.stringify(selection))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1099511628211n);
  }
  return 'provisional:' + hash.toString(16).padStart(16, '0');
}

export function curriculumDraftLabels(input: unknown) {
  const { chapter, topic, concept } = fields(input, ['chapter', 'topic', 'concept']);
  return { chapter: text(chapter, 120), topic: text(topic, 120), concept: text(concept, 120) };
}

export function earlierCurriculumDraft(input: unknown) {
  const { id, selection: context, labels: rawLabels, recordedAt, mappedConcept } = fields(input,
    ['id', 'selection', 'labels', 'recordedAt'], ['mappedConcept']);
  const { board, classLevel, subject } = fields(context, ['board', 'classLevel', 'subject']);
  const selection = { board: text(board, 100), classLevel: text(classLevel, 100), subject: text(subject, 100) };
  if (id !== earlierOutlineId(selection) || typeof recordedAt !== 'string' || recordedAt.length !== 24 ||
      !Number.isFinite(Date.parse(recordedAt)) || new Date(recordedAt).toISOString() !== recordedAt) throw invalid();
  const labels = curriculumDraftLabels(rawLabels);
  const mapping = mappedConcept === undefined ? undefined : identifier(mappedConcept, reference);
  if (mapping === id + ':concept:1' || mapping?.startsWith('provisional:') ||
      (!mapping && Object.entries(placeholder).every(([key, label]) => labels[key as keyof typeof labels] === label))) throw invalid();
  return { id, selection, labels, recordedAt, ...(mapping && { mappedConcept: mapping }) };
}

export function curriculumDraftQuery(input: unknown) {
  const { workspaceId, draft, after } = fields(input, ['workspaceId'], ['draft', 'after']);
  if (draft !== undefined && after !== undefined) throw invalid();
  return { workspaceId: identifier(workspaceId, resumeWorkspaceId), draft: draft === undefined ? undefined : identifier(draft, learningId),
    after: after === undefined ? undefined : identifier(after, learningId) };
}

export function curriculumDraftCommand(input: unknown) {
  const { version, workspaceId, draft, commandId, expectedRevision, labels } = fields(input,
    ['version', 'workspaceId', 'draft', 'commandId', 'expectedRevision', 'labels']);
  if (version !== 1 || typeof expectedRevision !== 'number' || !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1 || expectedRevision >= 2_147_483_647) throw invalid();
  return { workspaceId: identifier(workspaceId, resumeWorkspaceId), draft: identifier(draft, learningId),
    commandId: identifier(commandId, learningId), expectedRevision, labels: curriculumDraftLabels(labels) };
}
