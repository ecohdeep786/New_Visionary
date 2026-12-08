import { BadRequestException } from '@nestjs/common';
import { learningId } from '../learning/learning.contract';
import { resumeWorkspaceId } from '../learning/learning-resume.contract';

const nodeId = /^[A-Za-z0-9_:.~-]{1,600}$/;
const revisionMax = 2147483647;
export const guideDraftTextLimit = 4000;
const invalid = () => new BadRequestException('Invalid Guide request.');

function record(input: unknown, allowed: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !allowed.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}

function integer(input: unknown, min: number, max: number) {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < min || input > max) throw invalid();
  return input;
}

export function guideId(input: unknown) {
  if (typeof input !== 'string' || !learningId.test(input)) throw invalid();
  return input;
}

export function guideWorkspace(id: string) {
  if (!resumeWorkspaceId.test(id)) throw invalid();
  return id;
}

export type GuideContextInput = { kind: 'lesson' | 'curriculum'; id: string };
export function createConversation(input: unknown) {
  const value = record(input, ['version', 'commandId', 'conversationId', 'context']);
  const envelope = command(value);
  const conversationId = guideId(value.conversationId);
  let context: GuideContextInput | null = null;
  if (value.context !== undefined && value.context !== null) {
    const { kind, id } = record(value.context, ['kind', 'id']);
    if ((kind !== 'lesson' && kind !== 'curriculum') || typeof id !== 'string' ||
        !(kind === 'lesson' ? learningId : nodeId).test(id)) throw invalid();
    context = { id, kind };
  }
  return { ...envelope, conversationId, context };
}

function command(value: Record<string, unknown>) {
  if (value.version !== 1) throw invalid();
  return { commandId: guideId(value.commandId) };
}

export function draftInput(input: unknown) {
  const value = record(input, ['version', 'commandId', 'expectedRevision', 'text', 'selectionStart', 'selectionEnd', 'scrollTop']);
  const { text } = value;
  if (typeof text !== 'string' || text.length > guideDraftTextLimit || /[\u0000\p{Surrogate}]/u.test(text)) throw invalid();
  const selectionStart = integer(value.selectionStart, 0, text.length);
  return { ...command(value), expectedRevision: integer(value.expectedRevision, 0, revisionMax - 1), text,
    selectionStart, selectionEnd: integer(value.selectionEnd, selectionStart, text.length),
    scrollTop: integer(value.scrollTop, 0, 1000000) };
}

export function archiveInput(input: unknown) {
  const value = record(input, ['version', 'commandId', 'expectedRevision']);
  return { ...command(value), expectedRevision: integer(value.expectedRevision, 0, revisionMax) };
}

export function historyQuery(input: unknown) {
  const { after, archived } = record(input, ['after', 'archived']);
  if (archived !== undefined && archived !== '1') throw invalid();
  if (after === undefined) return { cursor: null, archived: archived === '1' };
  if (typeof after !== 'string' || after.length !== 61 || after[24] !== '~') throw invalid();
  const id = guideId(after.slice(25));
  const timestamp = after.slice(0, 24);
  const updatedAt = new Date(timestamp);
  if (!Number.isFinite(updatedAt.valueOf()) || updatedAt.toISOString() !== timestamp) throw invalid();
  return { cursor: { updatedAt, id }, archived: archived === '1' };
}

export function sequenceQuery(input: unknown, name: 'before' | 'after') {
  const value = record(input, [name])[name];
  if (value === undefined) return null;
  if (typeof value !== 'string' || !/^\d{1,10}$/.test(value)) throw invalid();
  return integer(Number(value), 1, revisionMax);
}
