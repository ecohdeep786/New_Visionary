import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const uid = /^[A-Za-z0-9_-]{1,128}$/;
export const reportSections = ['learning', 'practice', 'updates'] as const;
export type ReportSection = typeof reportSections[number];
export type GuardianActor = { uid: string; workspaceId: string; role: 'guardian' | 'learner' | null; name: string };
export type Period = { from: string; to: string };
export const guardianDenied = () => new NotFoundException({ code: 'guardian_unavailable', message: 'This sharing record is unavailable.' });
export const guardianChanged = () => new ConflictException({ code: 'guardian_changed', message: 'Sharing changed. Open the latest version and try again.' });
export const guardianUnavailable = () => new ServiceUnavailableException({ code: 'guardian_store_unavailable', message: 'Sharing could not be checked. Try again.' });
const invalid = () => new BadRequestException({ code: 'guardian_input_invalid', message: 'Check the sharing reference, dates, or report selection.' });
export function guardianReviewers(config: ConfigService): ReadonlySet<string> {
  const raw = config.get<string>('DATA_GUARDIAN_REVIEWER_UIDS') || '';
  const parties = raw.split(',').filter(Boolean);
  if (!parties.length || parties.join(',') !== raw || parties.length > 100 ||
      parties.some(party => !uid.test(party) || /^__.*__$/.test(party)) || new Set(parties).size !== parties.length) throw guardianUnavailable();
  return new Set(parties);
}
export function guardianActor(profile: { id: string; identity?: string; full_name?: string }, workspaceId: string): GuardianActor {
  if (!uid.test(profile.id) || !/^[A-Za-z0-9_-]{1,128}$/.test(workspaceId)) throw guardianDenied();
  const role = profile.identity === 'parent' ? 'guardian'
    : ['student', 'professional'].includes(profile.identity ?? '') ? 'learner' : null;
  const name = [...String(profile.full_name || 'Guardian').replace(/[\x00-\x1f\x7f]/g, '').trim()].slice(0, 60).join('') || 'Guardian';
  return { uid: profile.id, workspaceId, role, name };
}
export function guardianId(value: unknown): string {
  if (typeof value !== 'string' || !uuid.test(value)) throw guardianDenied();
  return value;
}
const object = (input: unknown): Record<string, unknown> => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  return input as Record<string, unknown>;
};
const keys = (input: Record<string, unknown>, allowed: string) => {
  if (Object.keys(input).sort().join(',') !== allowed) throw invalid();
};
const revision = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value >= 2147483647) throw invalid();
  return value;
};
export function guardianDate(value: unknown): string {
  if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value) throw invalid();
  return value;
}
function period(input: Record<string, unknown>) {
  const from = guardianDate(input.from), to = guardianDate(input.to);
  if (Date.parse(to) < Date.parse(from) || Date.parse(to) - Date.parse(from) >= 90 * 86400_000) throw invalid();
  return { from, to };
}
function label(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || Buffer.byteLength(value.trim()) > 240 || /[\x00-\x1f\x7f]/.test(value)) throw invalid();
  return value.trim();
}
function section(value: unknown): ReportSection {
  if (!reportSections.includes(value as ReportSection)) throw invalid();
  return value as ReportSection;
}
export function guardianPage(input: unknown) {
  const query = object(input);
  if (Object.keys(query).some(key => !['after','filter'].includes(key)) ||
      (query.filter !== undefined && !['all','unread'].includes(query.filter as string))) throw invalid();
  return { after: query.after === undefined ? null : guardianId(query.after), filter: query.filter === 'unread' ? 'unread' : 'all' };
}
export function guardianReportQuery(input: unknown) {
  const query = object(input);
  if (Object.keys(query).some(key => !['period', 'questionAfter'].includes(key))) throw invalid();
  return {
    period: query.period === undefined ? null : guardianId(query.period),
    questionAfter: query.questionAfter === undefined ? null : guardianId(query.questionAfter),
  };
}
export function guardianLinkCommand(body: unknown) {
  const input = object(body);
  const commandId = guardianId(input.commandId);
  if (input.action === 'invite') {
    keys(input, 'action,commandId');
    return { action: input.action, commandId } as const;
  }
  if (input.action === 'claim') {
    keys(input, 'action,commandId,linkId');
    return { action: input.action, commandId, linkId: guardianId(input.linkId) } as const;
  }
  const linkId = guardianId(input.linkId), expectedRevision = revision(input.expectedRevision);
  if (input.action === 'review') {
    keys(input, 'action,commandId,expectedRevision,expires,linkId,proofRef');
    if (typeof input.proofRef !== 'string' || !/^proof_[A-Za-z0-9_-]{16,100}$/.test(input.proofRef)) throw invalid();
    return { action: input.action, commandId, linkId, expectedRevision, proofRef: input.proofRef, expires: guardianDate(input.expires) } as const;
  }
  if (input.action === 'consent') {
    keys(input, 'action,commandId,expectedRevision,expires,from,linkId,name,to');
    return { action: input.action, commandId, linkId, expectedRevision, ...period(input),
      expires: guardianDate(input.expires), name: label(input.name) } as const;
  }
  if (input.action === 'capture') {
    keys(input, 'action,commandId,expectedRevision,from,linkId,to');
    return { action: input.action, commandId, linkId, expectedRevision, ...period(input) } as const;
  }
  throw invalid();
}
export function guardianRevokeCommand(body: unknown) {
  const input = object(body);
  keys(input, 'commandId,expectedRevision');
  return { commandId: guardianId(input.commandId), expectedRevision: revision(input.expectedRevision) };
}
export function guardianPositionCommand(body: unknown) {
  const input = object(body);
  keys(input, 'commandId,expectedRevision,linkId,prompt,questionId,scrollTop,section,snapshotId');
  const scrollTop = revision(input.scrollTop);
  if (scrollTop > 12000) throw invalid();
  return { commandId: guardianId(input.commandId), expectedRevision: revision(input.expectedRevision),
    linkId: guardianId(input.linkId), snapshotId: guardianId(input.snapshotId), section: section(input.section), scrollTop,
    prompt: input.prompt === null ? null : section(input.prompt), questionId: input.questionId === null ? null : guardianId(input.questionId) };
}
export function guardianAskCommand(body: unknown) {
  const input = object(body);
  const checked = Object.hasOwn(input, 'expectedRevision');
  keys(input, checked ? 'commandId,expectedRevision,prompt,snapshotId' : 'commandId,prompt,snapshotId');
  return { commandId: guardianId(input.commandId), snapshotId: guardianId(input.snapshotId), prompt: section(input.prompt),
    ...(checked && { expectedRevision: revision(input.expectedRevision) }) };
}
export function guardianNoticeCommand(body: unknown) {
  const input = object(body);
  keys(input, 'commandId,id');
  return { commandId: guardianId(input.commandId), id: input.id === null ? null : guardianId(input.id) };
}
export function validateCapture(period: Period, now: Date) {
  if (period.to > now.toISOString().slice(0, 10)) throw invalid();
}
export function sharingExpiry(value: string, now: Date, max = new Date(+now + 90 * 86400_000)) {
  const expires = new Date(value + 'T00:00:00.000Z');
  if (expires <= now || expires > max) throw invalid();
  return expires;
}
