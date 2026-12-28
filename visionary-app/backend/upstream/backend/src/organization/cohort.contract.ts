import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { organizationId } from './organization.contract';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const unsafeControls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
const statuses = ['active', 'archived', 'all'] as const;
const invalid = () => new BadRequestException('Check the cohort fields.');
export const cohortUnavailable = () => new NotFoundException('Choose a cohort in the approved organization workspace.');
export const cohortConflict = (code = 'cohort_changed', message = 'This cohort changed. Review the latest version.') =>
  new ConflictException({ code, message });

export type CohortPosition = { status: typeof statuses[number]; search: string; after: string | null; cohortId: string | null };
export type CohortDraft = { name: string; purpose: string; cohortId: string | null; baseRevision: number | null };
export const defaultCohortPosition: CohortPosition = { status: 'active', search: '', after: null, cohortId: null };
export const emptyCohortDraft: CohortDraft = { name: '', purpose: '', cohortId: null, baseRevision: null };

type Change =
  | { action: 'draft'; value: CohortDraft }
  | { action: 'position'; value: CohortPosition }
  | { action: 'save' }
  | { action: 'member'; cohortId: string; memberId: string; add: boolean }
  | { action: 'archive'; cohortId: string; archived: boolean };
export type CohortCommand = Change & { commandId: string; expectedRevision: number };

function fields(input: unknown, keys: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !keys.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}

function id(value: unknown, pattern = uuid) {
  if (typeof value !== 'string' || !pattern.test(value)) throw invalid();
  return value;
}

function text(input: unknown, max: number, singleLine = false) {
  if (typeof input !== 'string' || input.length > max || Buffer.byteLength(input, 'utf8') > max * 4 ||
      unsafeControls.test(input) || (singleLine && /[\r\n\t]/u.test(input))) throw invalid();
  return input;
}

function revision(input: unknown, min = 0) {
  if (typeof input !== 'number' || !Number.isInteger(input) || input < min || input >= 2147483647) throw invalid();
  return input;
}

function position(input: unknown): CohortPosition {
  const value = fields(input, ['status', 'search', 'after', 'cohortId']);
  const status = statuses.find(option => option === value.status);
  if (!status) throw invalid();
  return { status, search: text(value.search, 80, true).trim(), after: value.after === null ? null : id(value.after),
    cohortId: value.cohortId === null ? null : id(value.cohortId) };
}

function draft(input: unknown): CohortDraft {
  const value = fields(input, ['name', 'purpose', 'cohortId', 'baseRevision']);
  const name = text(value.name, 120, true);
  const purpose = text(value.purpose, 1000);
  if (value.cohortId === null) {
    if (value.baseRevision !== null) throw invalid();
    return { name, purpose, cohortId: null, baseRevision: null };
  }
  return { name, purpose, cohortId: id(value.cohortId), baseRevision: revision(value.baseRevision, 1) };
}

export function cohortQuery(query: unknown) {
  const value = fields(query ?? {}, ['status', 'search', 'after', 'cohortId', 'membersAfter']);
  const { membersAfter, ...filters } = value;
  const view = Object.keys(filters).length ? position({ ...defaultCohortPosition, ...filters }) : null;
  if (membersAfter !== undefined && !view?.cohortId) throw invalid();
  return { view, membersAfter: membersAfter === undefined ? null : id(membersAfter, organizationId) };
}

export function memberCohortQuery(query: unknown) {
  const value = fields(query ?? {}, ['cohortId', 'assignmentId', 'after']);
  const cohortId = value.cohortId === undefined ? null : id(value.cohortId);
  const assignmentId = value.assignmentId === undefined ? null : id(value.assignmentId);
  if (assignmentId && !cohortId) throw invalid();
  return { cohortId, assignmentId, after: value.after === undefined ? null : id(value.after) };
}

export function cohortCommand(input: unknown): CohortCommand {
  const common = ['version', 'commandId', 'expectedRevision', 'action'];
  const value = fields(input, [...common, 'value', 'cohortId', 'memberId', 'add', 'archived', 'confirmed']);
  const { action } = value;
  if (value.version !== 1) throw invalid();
  const commandId = id(value.commandId);
  const expectedRevision = revision(value.expectedRevision, action === 'draft' || action === 'position' ? 0 : 1);
  const base = { commandId, expectedRevision };
  switch (action) {
    case 'draft':
      fields(input, [...common, 'value']);
      return { ...base, action, value: draft(value.value) };
    case 'position':
      fields(input, [...common, 'value']);
      return { ...base, action, value: position(value.value) };
    case 'save':
      fields(input, [...common, 'confirmed']);
      if (value.confirmed !== true) throw invalid();
      return { ...base, action };
    case 'member':
      fields(input, [...common, 'cohortId', 'memberId', 'add']);
      if (typeof value.add !== 'boolean') throw invalid();
      return { ...base, action, cohortId: id(value.cohortId), memberId: id(value.memberId, organizationId), add: value.add };
    case 'archive':
      fields(input, [...common, 'cohortId', 'archived', 'confirmed']);
      if (typeof value.archived !== 'boolean' || value.confirmed !== true) throw invalid();
      return { ...base, action, cohortId: id(value.cohortId), archived: value.archived };
    default: throw invalid();
  }
}

export function savedCohortFields(value: CohortDraft) {
  const name = value.name.trim();
  if (!name) throw invalid();
  return { name, purpose: value.purpose.trim() };
}
