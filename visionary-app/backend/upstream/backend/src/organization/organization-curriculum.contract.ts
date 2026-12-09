import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { classroomCurriculumQuery, curriculumReference, type CurriculumReference } from '../classroom/classroom-contract';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const invalid = () => new BadRequestException('Check the curriculum assignment fields.');
export const curriculumUnavailable = () => new NotFoundException('Choose a curriculum assignment in the approved organization workspace.');
export const curriculumConflict = (code: string, message: string) => new ConflictException({ code, message });
export const sourceChanged = () => curriculumConflict('curriculum_source_changed', 'The published source changed. Choose a current topic to continue.');
export const curriculumDraftChanged = () => curriculumConflict('curriculum_draft_changed', 'The saved curriculum assignment draft changed.');

export const assignmentStates = ['active','withdrawn','all'] as const;
export const initialCatalogue: ReturnType<typeof classroomCurriculumQuery> = { releaseId: null, topicId: null, query: '', after: null };
export type CurriculumView = {
  cohortId: string | null; assignmentId: string | null; after: string | null;
  status: typeof assignmentStates[number]; source: ReturnType<typeof classroomCurriculumQuery>;
};
export type CurriculumDraft = { cohortId: string | null; cohortRevision: number | null; reference: CurriculumReference | null };
export const initialCurriculumView: CurriculumView = { cohortId: null, assignmentId: null, after: null, status: 'active', source: initialCatalogue };
export const emptyCurriculumDraft: CurriculumDraft = { cohortId: null, cohortRevision: null, reference: null };

type Change = { action: 'draft'; value: CurriculumDraft } | { action: 'position'; value: CurriculumView } |
  { action: 'assign' } | { action: 'withdraw'; assignmentId: string };
export type CurriculumCommand = Change & { commandId: string; expectedRevision: number };

function fields(input: unknown, keys: readonly string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !keys.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}

function id(input: unknown): string {
  if (typeof input !== 'string' || !uuid.test(input)) throw invalid();
  return input;
}

function revision(input: unknown, min = 0) {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < min || input >= 2147483647) throw invalid();
  return input;
}

const optional = (input: unknown) => input === null ? null : id(input);

function filters(input: unknown) {
  const value = fields(input, ['cohortId','assignmentId','after','status']);
  const status = assignmentStates.find(option => option === value.status);
  if (!status) throw invalid();
  return { cohortId: optional(value.cohortId), assignmentId: optional(value.assignmentId), after: optional(value.after), status };
}

export function organizationCurriculumView(input: unknown): CurriculumView {
  const { source, ...view } = fields(input, ['cohortId','assignmentId','after','status','source']);
  const { releaseId, topicId, query, after } = fields(source, ['releaseId','topicId','query','after']);
  if (typeof query !== 'string') throw invalid();
  const parsed = classroomCurriculumQuery({
    ...(releaseId !== null && { release: releaseId }), ...(topicId !== null && { topic: topicId }),
    ...(query && { q: query }), ...(after !== null && { after }),
  });
  return { ...filters(view), source: parsed };
}

export function organizationCurriculumDraft(input: unknown): CurriculumDraft {
  const value = fields(input, ['cohortId','cohortRevision','reference']);
  const cohortId = optional(value.cohortId);
  if (cohortId === null && value.cohortRevision !== null) throw invalid();
  return { cohortId, cohortRevision: cohortId === null ? null : revision(value.cohortRevision, 1),
    reference: curriculumReference(value.reference) };
}

export function organizationCurriculumQuery(input: unknown) {
  const { targetAfter, release, topic, q, sourceAfter, ...view } = fields(input ?? {},
    ['cohortId','assignmentId','after','status','release','topic','q','sourceAfter','targetAfter']);
  const source = classroomCurriculumQuery(Object.fromEntries(Object.entries({ release, topic, q, after: sourceAfter })
    .filter(([, value]) => value !== undefined)));
  const explicitView = Object.keys(view).length > 0 || release !== undefined || topic !== undefined || q !== undefined || sourceAfter !== undefined;
  const { source: _initialSource, ...defaults } = initialCurriculumView;
  return { view: explicitView ? { ...filters({ ...defaults, ...view }), source } : null,
    targetAfter: targetAfter === undefined ? null : id(targetAfter) };
}

export function organizationCurriculumCommand(input: unknown): CurriculumCommand {
  const common = ['version','action','commandId','expectedRevision'];
  const value = fields(input, [...common,'value','confirmed','assignmentId']);
  if (value.version !== 1) throw invalid();
  const action = value.action;
  const base = { commandId: id(value.commandId), expectedRevision: revision(value.expectedRevision,
    action === 'assign' || action === 'withdraw' ? 1 : 0) };
  if (action === 'draft') {
    fields(input, [...common,'value']);
    return { ...base, action, value: organizationCurriculumDraft(value.value) };
  }
  if (action === 'position') {
    fields(input, [...common,'value']);
    return { ...base, action, value: organizationCurriculumView(value.value) };
  }
  if (value.confirmed !== true) throw invalid();
  if (action === 'assign') {
    fields(input, [...common,'confirmed']);
    return { ...base, action };
  }
  if (action === 'withdraw') {
    fields(input, [...common,'confirmed','assignmentId']);
    return { ...base, action, assignmentId: id(value.assignmentId) };
  }
  throw invalid();
}
