import { BadRequestException } from '@nestjs/common';
import { classroomId } from '../classroom/classroom-contract';
import { learningId } from '../learning/learning.contract';
import { resumeWorkspaceId } from '../learning/learning-resume.contract';

const invalid = () => new BadRequestException('This earlier Guide history record is invalid.');
const reference = /^[A-Za-z0-9:._~-]{1,170}$/;
const opaqueReference = /^ref-[a-f0-9]{16}$/;
const apps = ['LEARN', 'ASK', 'PRACTICE', 'BUILD', 'COMMUNITY'] as const;
const actions = ['view', 'start', 'request', 'response', 'answer', 'save', 'complete', 'resume', 'delete_memory', 'remove', 'report'] as const;

function fields(input: unknown, required: readonly string[], optional: readonly string[] = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      required.some(key => !Object.hasOwn(input, key)) ||
      Object.keys(input).some(key => !required.includes(key) && !optional.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}

function id(value: unknown, pattern: RegExp) {
  if (typeof value !== 'string' || !pattern.test(value)) throw invalid();
  return value;
}

function choice<T extends string>(value: unknown, choices: readonly T[]): T {
  const selected = choices.find(candidate => candidate === value);
  if (selected === undefined) throw invalid();
  return selected;
}

function count(value: unknown, max: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) throw invalid();
  return value;
}

function date(value: unknown) {
  if (typeof value !== 'string' || value.length !== 24 || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString() !== value) throw invalid();
  return value;
}

const optionalIdentity = (value: unknown, pattern: RegExp) => value === null ? null : id(value, pattern);
const locales = ['en', 'hi', 'bn'] as const;

export function mentorHistoryRecord(input: unknown) {
  const base = fields(input, ['id', 'kind', 'at'], ['conceptId','sessionId','outcome','correct','total','verifiedOnDevice','locale',
    'app','action','inputType','pedagogy','verification','latency','board','classLevel','exam','promptVersion','intent','responseStatus','classId']);
  const kind = choice(base.kind, ['evidence', 'event', 'memory'] as const);
  const sourceId = id(base.id, new RegExp('^' + kind + ':[A-Za-z0-9:._~-]{1,170}$'));
  const at = date(base.at);
  if (kind === 'evidence') {
    const value = fields(input, ['id','kind','at','conceptId','sessionId','outcome','correct','total','verifiedOnDevice','locale','board','classLevel'], ['classId']);
    const total = count(value.total, 1_000_000);
    if (typeof value.verifiedOnDevice !== 'boolean') throw invalid();
    return { id: sourceId, kind, at, conceptId: id(value.conceptId, reference), sessionId: id(value.sessionId, reference),
      outcome: choice(value.outcome, ['check','practice','application'] as const), correct: count(value.correct, total), total,
      verifiedOnDevice: value.verifiedOnDevice, locale: value.locale === null ? null : choice(value.locale, locales),
      board: label(value.board), classLevel: label(value.classLevel),
      ...(value.classId !== undefined && { classId: classroomId(value.classId) }) };
  }
  if (kind === 'memory') {
    const value = fields(input, ['id','kind','at','app','action','conceptId']);
    const action = choice(value.action, actions);
    if (action === 'delete_memory' || !opaqueReference.test(sourceId.slice('memory:'.length))) throw invalid();
    return { id: sourceId, kind, at, app: choice(value.app, apps), action, conceptId: optionalIdentity(value.conceptId, reference) };
  }
  const value = fields(input, ['id','kind','at','app','action','sessionId','conceptId','inputType','locale',
    'pedagogy','verification','latency','board','classLevel','exam','promptVersion','intent','responseStatus']);
  if (!opaqueReference.test(sourceId.slice('event:'.length)) || value.latency !== null &&
      (typeof value.latency !== 'number' || !Number.isFinite(value.latency) || value.latency < 0)) throw invalid();
  return { id: sourceId, kind, at, app: choice(value.app, apps), action: choice(value.action, actions),
    sessionId: optionalIdentity(value.sessionId, opaqueReference), conceptId: optionalIdentity(value.conceptId, opaqueReference),
    inputType: choice(value.inputType, ['text','selection','voice','system'] as const), locale: choice(value.locale, locales),
    pedagogy: value.pedagogy === null ? null : choice(value.pedagogy, ['explanation','retrieval','practice','application','reflection'] as const),
    verification: choice(value.verification, ['correct','incorrect','unverified','not_applicable'] as const), latency: value.latency as number | null,
    board: optionalIdentity(value.board, opaqueReference), classLevel: optionalIdentity(value.classLevel, opaqueReference),
    exam: optionalIdentity(value.exam, opaqueReference), promptVersion: optionalIdentity(value.promptVersion, opaqueReference),
    intent: value.intent === null ? null : choice(value.intent, ['understand','solve','check','plan','build'] as const),
    responseStatus: value.responseStatus === null ? null : choice(value.responseStatus, ['ready','not_connected','blocked','error'] as const) };
}

function label(value: unknown) {
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > 100 || /[\u0000-\u001f\ud800-\udfff]/u.test(value)) throw invalid();
  return value;
}

export type MentorHistoryRecord = ReturnType<typeof mentorHistoryRecord>;
export const supportsMentorHistory = (role: string) => ['student', 'teacher', 'professional'].includes(role);

export function mentorClassroomQuery(input: unknown) {
  const { workspaceId, classrooms } = fields(input, ['workspaceId','classrooms']);
  if (typeof classrooms !== 'string' || classrooms.length > 40 * 37) throw invalid();
  const classIds = classrooms.split(',').map(classroomId);
  if (classIds.length > 40 || new Set(classIds).size !== classIds.length) throw invalid();
  return { workspaceId: id(workspaceId, resumeWorkspaceId), classIds };
}

export function mentorClassroomIds(records: readonly MentorHistoryRecord[]) {
  return [...new Set(records.flatMap(record => record.kind === 'evidence' && record.classId ? [record.classId] : []))];
}

export function mentorHistoryQuery(input: unknown) {
  const { workspaceId, after, kind } = fields(input, ['workspaceId'], ['after','kind']);
  return { workspaceId: id(workspaceId, resumeWorkspaceId), after: after === undefined ? undefined : id(after, learningId),
    kind: kind === undefined ? undefined : choice(kind, ['evidence','event','memory'] as const) };
}

export function mentorHistoryCommand(input: unknown) {
  const value = fields(input, ['version','workspaceId','commandId','expectedRevision','action']);
  if (value.version !== 1) throw invalid();
  return { workspaceId: id(value.workspaceId, resumeWorkspaceId), commandId: id(value.commandId, learningId),
    expectedRevision: count(value.expectedRevision, 2147483646),
    action: choice(value.action, ['allow-restore','stop-restore','clear-memory'] as const) };
}
