import { BadRequestException } from '@nestjs/common';
import { learningId } from '../learning/learning.contract';
import { resumeWorkspaceId } from '../learning/learning-resume.contract';
import { tutorCursor } from '../learning/tutor.contract';

const nodeId = /^[A-Za-z0-9_:.~-]{1,600}$/;
const revisionMax = 2147483647;
export const guideDraftTextLimit = 4000;
const historyFilters = ['all', 'general', 'lesson', 'curriculum', 'classwork', 'career'] as const;
export type GuideHistoryFilter = typeof historyFilters[number];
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

export function turnInput(input: unknown) {
  const value = record(input, ['version', 'commandId', 'expectedRevision', 'retryRunId']);
  return { ...command(value), expectedRevision: integer(value.expectedRevision, 1, revisionMax - 1),
    retryRunId: value.retryRunId === undefined ? null : guideId(value.retryRunId) };
}

export function cancelTurnInput(input: unknown) {
  return command(record(input, ['version', 'commandId']));
}

export function historyCursor(after: unknown) {
  if (after === null || after === undefined) return null;
  if (typeof after !== 'string' || after.length !== 61 || after[24] !== '~') throw invalid();
  const id = guideId(after.slice(25));
  const timestamp = after.slice(0, 24);
  const updatedAt = new Date(timestamp);
  if (!Number.isFinite(updatedAt.valueOf()) || updatedAt.toISOString() !== timestamp) throw invalid();
  return { updatedAt, id };
}

function searchText(input: unknown, limit: number) {
  if (typeof input !== 'string' || input.length > limit || /[\p{Cc}\p{Surrogate}]/u.test(input)) throw invalid();
  const normalized = input.trim().normalize('NFC');
  if (normalized.length > limit) throw invalid();
  return normalized;
}

function historyFilter(filter: unknown): GuideHistoryFilter {
  if (!historyFilters.includes(filter as GuideHistoryFilter)) throw invalid();
  return filter as GuideHistoryFilter;
}

export function historyQuery(input: unknown) {
  const { after, archived, filter, resume, search } = record(input, ['after', 'archived', 'filter', 'resume', 'search']);
  if (archived !== undefined && archived !== '1' || search !== undefined && search !== '1' || resume !== undefined &&
      (resume !== '1' || [after, archived, search, filter].some(value => value !== undefined))) throw invalid();
  return { cursor: historyCursor(after), archived: archived === '1', filter: historyFilter(filter ?? 'all'),
    resume: resume === '1', search: search === '1' };
}

export const emptyGuidePosition = () => ({
  q: '', filter: 'all' as GuideHistoryFilter, archived: false, after: null as string | null,
  conversationId: null as string | null, before: null as number | null, anchor: null as number | null,
  offset: 0, listScroll: 0,
});
function guideModelView(value: unknown) {
  const { runId, cardIndex, mode, camera, hotspot } = record(value, ['runId', 'cardIndex', 'mode', 'camera', 'hotspot']);
  try {
    const cursor = tutorCursor({ step: cardIndex, mode, camera, hotspot });
    return { runId: guideId(runId), cardIndex: cursor.step, mode: cursor.mode, camera: cursor.camera, hotspot: cursor.hotspot };
  } catch { throw invalid(); }
}

export type GuidePosition = ReturnType<typeof emptyGuidePosition> & { modelView?: ReturnType<typeof guideModelView> };

export function readGuidePosition(input: unknown): GuidePosition {
  const { q, filter, archived, after, conversationId, before, anchor, offset, listScroll, modelView } =
    record(input, [...Object.keys(emptyGuidePosition()), 'modelView']);
  if (typeof archived !== 'boolean' || after === undefined) throw invalid();
  historyCursor(after);
  const result = { q: searchText(q, 120), filter: historyFilter(filter), archived, after: after as string | null,
    conversationId: conversationId === null ? null : guideId(conversationId),
    before: before === null ? null : integer(before, 1, revisionMax),
    anchor: anchor === null ? null : integer(anchor, 1, revisionMax),
    offset: integer(offset, 0, 1000000), listScroll: integer(listScroll, 0, 1000000),
    ...(modelView !== undefined && { modelView: guideModelView(modelView) }) };
  if (!result.conversationId && (result.before !== null || result.anchor !== null || result.modelView) ||
      result.anchor === null && result.offset !== 0 ||
      result.before !== null && result.anchor !== null && result.anchor >= result.before) throw invalid();
  return result;
}

export function guideViewInput(input: unknown) {
  const value = record(input, ['version', 'commandId', 'expectedRevision', 'position']);
  return { ...command(value), expectedRevision: integer(value.expectedRevision, 0, revisionMax - 1),
    position: readGuidePosition(value.position) };
}

export function guideTitleInput(input: unknown) {
  const value = record(input, ['version', 'commandId', 'expectedRevision', 'title']);
  const title = searchText(value.title, 180);
  if (!title) throw invalid();
  return { ...command(value), expectedRevision: integer(value.expectedRevision, 0, revisionMax - 1), title };
}

export function sequenceQuery(input: unknown, name: 'before' | 'after') {
  const value = record(input, [name])[name];
  if (value === undefined) return null;
  if (typeof value !== 'string' || !/^\d{1,10}$/.test(value)) throw invalid();
  return integer(Number(value), 1, revisionMax);
}
