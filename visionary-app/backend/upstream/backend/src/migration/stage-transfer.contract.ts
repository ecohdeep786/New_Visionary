import { BadRequestException } from '@nestjs/common';
import { classroomId } from '../classroom/classroom-contract';
import { learningId } from '../learning/learning.contract';
import { resumeWorkspaceId } from '../learning/learning-resume.contract';

const invalid = () => new BadRequestException('This learning-stage record could not be reviewed.');
const fieldNames = ['board', 'classLevel', 'institution', 'stage', 'exam', 'subjectsText'] as const;
const profileNames = ['board', 'classLevel', 'institution', 'stage', 'exam', 'subjects'] as const;
const states = ['notified', 'applied', 'postponed', 'undone', 'awaiting-confirm', 'suggested', 'superseded'];
const triggers = ['self-confirmation', 'user-declared', 'calendar', 'evidence', 'teacher-promotion'];
const accountId = /^[A-Za-z0-9._:@+-]{1,128}$/;

function record(input: unknown, keys: readonly string[], optional: readonly string[] = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || keys.some(key => !Object.hasOwn(input, key)) ||
      Object.keys(input).some(key => !keys.includes(key) && !optional.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}

function text(input: unknown, maximum: number) {
  if (typeof input !== 'string' || input.length > maximum || /[\u0000\ud800-\udfff]/u.test(input)) throw invalid();
  return input;
}

function stageDate(input: unknown) {
  if (typeof input !== 'string' || input.length !== 24 || !Number.isFinite(Date.parse(input)) ||
      new Date(input).toISOString() !== input) throw invalid();
  return input;
}

function profile(input: unknown) {
  const value = record(input, [], profileNames);
  const subjects = value.subjects ?? [];
  if (!Array.isArray(subjects) || subjects.length > 50) throw invalid();
  return { board: text(value.board ?? '', 100), classLevel: text(value.classLevel ?? '', 100),
    institution: text(value.institution ?? '', 100), stage: text(value.stage ?? '', 40), exam: text(value.exam ?? '', 60),
    subjects: subjects.map(subject => text(subject, 100)) };
}

export function stageDraftFields(input: unknown) {
  const value = record(input, fieldNames);
  return { board: text(value.board, 100), classLevel: text(value.classLevel, 100), institution: text(value.institution, 100),
    stage: text(value.stage, 100), exam: text(value.exam, 100), subjectsText: text(value.subjectsText, 500) };
}

function earlierEvidence(input: unknown) {
  const value = record(input, ['unitsKept', 'planStepsKept', 'openClassworkKept', 'dueDatesRetained']);
  for (const key of ['unitsKept', 'planStepsKept', 'openClassworkKept']) {
    const count = value[key];
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > 1_000_000) throw invalid();
  }
  if (typeof value.dueDatesRetained !== 'boolean') throw invalid();
  return { unitsKept: Number(value.unitsKept), planStepsKept: Number(value.planStepsKept),
    openClassworkKept: Number(value.openClassworkKept), dueDatesRetained: value.dueDatesRetained };
}

function earlierPromotion(input: unknown) {
  const { classId, teacherUid, organization } = record(input, ['classId', 'teacherUid', 'organization']);
  if (typeof teacherUid !== 'string' || !accountId.test(teacherUid) || typeof organization !== 'boolean') throw invalid();
  return { classId: classroomId(classId), teacherUid, organization };
}

export function stageTransferRecord(input: unknown) {
  const kind = input && typeof input === 'object' && 'kind' in input ? input.kind : null;
  if (kind === 'draft') {
    const value = record(input, ['kind', 'id', 'base', 'fields']);
    if (value.id !== 'stage-profile') throw invalid();
    return { kind, id: value.id, base: profile(value.base), fields: stageDraftFields(value.fields) } as const;
  }
  const value = record(input, ['kind', 'id', 'from', 'to', 'policy', 'state', 'trigger', 'reason', 'evidence',
    'notifiedAt', 'appliedAt', 'postponedAt', 'postponedUntil', 'undoneAt', 'eventId', 'boundaryReasons', 'laterWorkCount'], ['promotion']);
  const { id, policy, state, trigger } = value;
  if (kind !== 'transition' || typeof id !== 'string' || !learningId.test(id) ||
      (policy !== 'AUTO' && policy !== 'CONFIRM') || typeof state !== 'string' || !states.includes(state) ||
      (trigger !== null && (typeof trigger !== 'string' || !triggers.includes(trigger)))) throw invalid();
  const notifiedAt = stageDate(value.notifiedAt);
  const appliedAt = value.appliedAt === null ? null : stageDate(value.appliedAt);
  const postponedAt = value.postponedAt === null ? null : stageDate(value.postponedAt);
  const postponedUntil = value.postponedUntil === null ? null : stageDate(value.postponedUntil);
  const undoneAt = value.undoneAt === null ? null : stageDate(value.undoneAt);
  if ([appliedAt, postponedAt, postponedUntil, undoneAt].some(at => at && at < notifiedAt) ||
      (state === 'applied' && !appliedAt) || (state === 'undone' && (!undoneAt || !appliedAt || undoneAt < appliedAt)) ||
      (state === 'postponed' && (!postponedAt || !postponedUntil || postponedUntil < postponedAt))) throw invalid();
  const eventId = value.eventId === null ? null : text(value.eventId, 160);
  if (!Array.isArray(value.boundaryReasons) || value.boundaryReasons.length > 8) throw invalid();
  const boundaryReasons = value.boundaryReasons.map(reason => text(reason, 120));
  const laterWorkCount = value.laterWorkCount;
  if (laterWorkCount !== null && (typeof laterWorkCount !== 'number' || !Number.isSafeInteger(laterWorkCount) ||
      laterWorkCount < 0 || laterWorkCount > 1_000_000)) throw invalid();
  const from = profile(value.from);
  const to = profile(value.to);
  const promotion = trigger === 'teacher-promotion' ? earlierPromotion(value.promotion) : undefined;
  if (promotion) {
    if (policy !== 'AUTO' || (state !== 'applied' && state !== 'undone') || !/^\d{1,2}$/.test(to.classLevel) ||
        Number(to.classLevel) - Number(from.classLevel.match(/\d+/)?.[0]) !== 1) throw invalid();
  } else if (value.promotion !== undefined) throw invalid();
  return { kind, id, from, to, policy, state, trigger: trigger === null ? null : text(trigger, 20),
    reason: text(value.reason, 200), evidence: earlierEvidence(value.evidence), notifiedAt, appliedAt, postponedAt, postponedUntil, undoneAt,
    eventId, boundaryReasons, laterWorkCount: laterWorkCount === null ? null : Number(laterWorkCount),
    ...(promotion && { promotion }) } as const;
}

export type StageTransferRecord = ReturnType<typeof stageTransferRecord>;
export type StagePromotionReference = { id: string; promotion: ReturnType<typeof earlierPromotion> };

export function stagePromotionReferences(records: readonly StageTransferRecord[]): StagePromotionReference[] {
  return records.flatMap(row => row.kind === 'transition' && row.promotion ? [{ id: row.id, promotion: row.promotion }] : []);
}

export function stageClassroomPreview(input: unknown) {
  const { version, workspaceId, records } = record(input, ['version', 'workspaceId', 'records']);
  if (version !== 1 || typeof workspaceId !== 'string' || !resumeWorkspaceId.test(workspaceId) ||
      !Array.isArray(records) || !records.length || records.length > 40) throw invalid();
  const references = records.map(value => {
    const { id, promotion } = record(value, ['id', 'promotion']);
    if (typeof id !== 'string' || !learningId.test(id)) throw invalid();
    return { id, promotion: earlierPromotion(promotion) };
  });
  if (new Set(references.map(row => row.id)).size !== references.length) throw invalid();
  return { workspaceId, references };
}

export function stageProfileQuery(input: unknown) {
  const { workspaceId, after } = record(input, ['workspaceId'], ['after']);
  if (typeof workspaceId !== 'string' || !resumeWorkspaceId.test(workspaceId) ||
      (after !== undefined && (typeof after !== 'string' || !learningId.test(after)))) throw invalid();
  return { workspaceId, after: after === undefined ? undefined : text(after, 36) };
}

export function stageDraftCommand(input: unknown) {
  const { version, workspaceId, commandId, expectedRevision, fields } = record(input,
    ['version', 'workspaceId', 'commandId', 'expectedRevision', 'fields']);
  if (version !== 1 || typeof workspaceId !== 'string' || !resumeWorkspaceId.test(workspaceId) ||
      typeof commandId !== 'string' || !learningId.test(commandId) || typeof expectedRevision !== 'number' ||
      !Number.isSafeInteger(expectedRevision) || expectedRevision < 1 || expectedRevision >= 2_147_483_647) throw invalid();
  return { workspaceId, commandId, expectedRevision, fields: stageDraftFields(fields) };
}
