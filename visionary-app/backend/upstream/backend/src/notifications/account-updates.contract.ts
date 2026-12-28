import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { learningId } from '../learning/learning.contract';
import { resumeWorkspaceId } from '../learning/learning-resume.contract';

const maximum = 2147483647;
const invalid = () => new BadRequestException('Invalid account updates request.');
const rejectedText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u;
export const updateMissing = () => new NotFoundException({ code: 'account_record_unavailable', message: 'This account record is unavailable.' });
export const updateChanged = () => new ConflictException({ code: 'revision_conflict', message: 'Your saved work changed on another device.' });
export const supportClosed = () => new ConflictException({ code: 'support_case_closed', message: 'This support case is closed.' });
export const supportCategories = ['account','workspace','learning','billing','other'] as const;
export const supportPageSize = 20;
export type InboxFilter = 'all' | 'unread';
export type InboxPosition = { filter: InboxFilter; after: string | null; scrollTop: number };
export type SupportPosition = {
  caseId: string | null; after: string | null; before: number | null; scrollTop: number;
  anchor?: { sequence: number; through: number; offsetRatio: number };
};
export const initialInbox: InboxPosition = { filter: 'all', after: null, scrollTop: 0 };
export const initialSupport: SupportPosition = { caseId: null, after: null, before: null, scrollTop: 0 };
export type SupportIntake = {
  category: typeof supportCategories[number];
  subject: string;
  body: string;
  editor: {
    field: 'subject' | 'body' | null;
    start: number;
    end: number;
    direction: 'none' | 'forward' | 'backward';
    scrollTop: number;
  };
};
export const emptyIntake: SupportIntake = {
  category: 'account', subject: '', body: '', editor: { field: null, start: 0, end: 0, direction: 'none', scrollTop: 0 },
};

function record(input: unknown, fields: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !fields.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}
function integer(input: unknown, min: number, max = maximum) {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < min || input > max) throw invalid();
  return input;
}
function text(input: unknown, byteLimit: number, required = false) {
  if (typeof input !== 'string' || Buffer.byteLength(input) > byteLimit || rejectedText.test(input) ||
      required && !input.trim()) throw invalid();
  return input;
}
export function updateId(input: unknown) {
  if (typeof input !== 'string' || !learningId.test(input)) throw invalid();
  return input;
}
function optionalId(input: unknown) { return input === null || input === undefined ? null : updateId(input); }
function filter(input: unknown): InboxFilter {
  if (input !== 'all' && input !== 'unread') throw invalid();
  return input;
}
function command(input: unknown, allowed: string[]) {
  const value = record(input, ['version','commandId',...allowed]);
  if (value.version !== 1) throw invalid();
  return { value, commandId: updateId(value.commandId) };
}
export function inboxQuery(input: unknown) {
  const value = record(input, ['filter','after']);
  return { filter: value.filter === undefined ? null : filter(value.filter), after: optionalId(value.after) };
}
export function inboxPosition(input: unknown): InboxPosition {
  const value = record(input, ['filter','after','scrollTop']);
  return { filter: filter(value.filter), after: optionalId(value.after), scrollTop: integer(value.scrollTop, 0, 1000000) };
}
export function supportPosition(input: unknown): SupportPosition {
  const value = record(input, ['caseId','after','before','scrollTop','anchor']);
  const caseId = optionalId(value.caseId);
  const before = value.before === null ? null : integer(value.before, 1);
  const position = { caseId, after: optionalId(value.after), before, scrollTop: integer(value.scrollTop, 0, 1000000) };
  if (value.anchor === undefined) return position;
  if (!caseId) throw invalid();
  const { sequence, through, offsetRatio } = record(value.anchor, ['sequence','through','offsetRatio']);
  if (typeof offsetRatio !== 'number' || !Number.isFinite(offsetRatio) || offsetRatio < 0 || offsetRatio > 1) throw invalid();
  const last = integer(through, 1, before === null ? maximum : before - 1);
  return { ...position, anchor: { sequence: integer(sequence, Math.max(1, last - supportPageSize + 1), last), through: last, offsetRatio } };
}
export function savePosition<T>(input: unknown, validate: (value: unknown) => T) {
  const { value, commandId } = command(input, ['expectedRevision','position']);
  return { commandId, expectedRevision: integer(value.expectedRevision, 0, maximum - 1), position: validate(value.position) };
}
export function readCommand(input: unknown) {
  return { commandId: command(input, []).commandId };
}
export function readAllCommand(input: unknown) {
  const { commandId, value } = command(input, ['through']);
  return { commandId, through: updateId(value.through) };
}
export function casesQuery(input: unknown) {
  const value = record(input, ['after','case','workspaceId']);
  return { after: optionalId(value.after), caseId: optionalId(value.case),
    workspaceId: value.workspaceId === undefined ? null : intakeWorkspace(value.workspaceId) };
}
export function threadQuery(input: unknown) {
  const { before } = record(input, ['before']);
  if (before === undefined) return null;
  if (typeof before !== 'string' || !/^[1-9]\d{0,9}$/.test(before)) throw invalid();
  return integer(Number(before), 1);
}
export function openCase(input: unknown): { commandId: string; workspaceId: string; expectedRevision: number } |
  ({ commandId: string; workspaceId: string | null } & Pick<SupportIntake, 'category' | 'subject' | 'body'>) {
  const { value, commandId } = command(input, ['category','subject','body','workspaceId','expectedRevision']);
  if (Object.hasOwn(value, 'expectedRevision')) {
    record(input, ['version','commandId','workspaceId','expectedRevision']);
    return { commandId, workspaceId: intakeWorkspace(value.workspaceId), expectedRevision: integer(value.expectedRevision, 1, maximum - 1) };
  }
  const category = value.category as typeof supportCategories[number];
  const workspaceId = value.workspaceId;
  if (!supportCategories.includes(category) || workspaceId !== null && (typeof workspaceId !== 'string' || !resumeWorkspaceId.test(workspaceId))) throw invalid();
  return { commandId, category, subject: text(value.subject, 180, true).trim(), body: text(value.body, 6000, true).trim(),
    workspaceId: workspaceId as string | null };
}
function intakeWorkspace(input: unknown) {
  if (typeof input !== 'string' || !resumeWorkspaceId.test(input)) throw invalid();
  return input;
}
export function intakeQuery(input: unknown) {
  return intakeWorkspace(record(input, ['workspaceId']).workspaceId);
}
export function intakeValue(input: unknown): SupportIntake {
  const value = record(input, ['category','subject','body','editor']);
  const category = value.category as typeof supportCategories[number];
  if (!supportCategories.includes(category)) throw invalid();
  const subject = text(value.subject, 180);
  const body = text(value.body, 6000);
  const editor = record(value.editor, ['field','start','end','direction','scrollTop']);
  const { field, direction } = editor;
  if (field !== null && field !== 'subject' && field !== 'body' ||
      direction !== 'none' && direction !== 'forward' && direction !== 'backward' || field === null && direction !== 'none') throw invalid();
  const length = field === 'subject' ? subject.length : field === 'body' ? body.length : 0;
  const start = integer(editor.start, 0, length);
  return { category, subject, body, editor: { field: field as SupportIntake['editor']['field'], start, end: integer(editor.end, start, length), direction,
    scrollTop: integer(editor.scrollTop, 0, 1000000) } };
}
export function saveIntake(input: unknown) {
  const { commandId, value } = command(input, ['expectedRevision','workspaceId','value']);
  return { commandId, workspaceId: intakeWorkspace(value.workspaceId), expectedRevision: integer(value.expectedRevision, 0, maximum - 1),
    value: intakeValue(value.value) };
}
export function supportDraft(input: unknown) {
  const { value, commandId } = command(input, ['expectedRevision','text','selectionStart','selectionEnd','scrollTop']);
  const saved = text(value.text, 6000);
  const start = integer(value.selectionStart, 0, saved.length);
  return { commandId, expectedRevision: integer(value.expectedRevision, 0, maximum - 1), text: saved,
    selectionStart: start, selectionEnd: integer(value.selectionEnd, start, saved.length), scrollTop: integer(value.scrollTop, 0, 1000000) };
}
export function sendMessage(input: unknown) {
  const { value, commandId } = command(input, ['expectedRevision']);
  return { commandId, expectedRevision: integer(value.expectedRevision, 1, maximum - 1) };
}
