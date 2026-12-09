import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

const uid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const analyticsPeriods = [7,30,90] as const;
export const analyticsSources = ['all','cohorts','curriculum'] as const;
export const analyticsDetails = ['summary','activity'] as const;
const invalid = () => new BadRequestException('Choose a valid organization analytics view.');
export const analyticsUnavailable = () => new NotFoundException('Choose a snapshot in the approved organization workspace.');
export const analyticsConflict = () => new ConflictException({ code: 'analytics_view_changed', message: 'The saved analytics view changed.' });

export type AnalyticsFilter = {
  period: typeof analyticsPeriods[number]; cohortId: string | null; source: typeof analyticsSources[number];
};
export type AnalyticsPosition = {
  snapshotId: string | null; detail: typeof analyticsDetails[number]; historyAfter: string | null; activityAfter: string | null;
};
export type AnalyticsCommand = ({ action: 'capture'; filters: AnalyticsFilter } | { action: 'position'; position: AnalyticsPosition }) &
  { commandId: string; expectedRevision: number };
export const initialAnalyticsFilters: AnalyticsFilter = { period: 30, cohortId: null, source: 'all' };
export const initialAnalyticsPosition: AnalyticsPosition = { snapshotId: null, detail: 'summary', historyAfter: null, activityAfter: null };

function record(input: unknown, allowed: readonly string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(name => !allowed.includes(name))) throw invalid();
  return input as Record<string, unknown>;
}

function id(input: unknown) {
  if (typeof input !== 'string' || !uid.test(input)) throw invalid();
  return input;
}

const maybeId = (input: unknown) => input === null ? null : id(input);

export function analyticsDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

function filters(input: unknown, fromQuery = false): AnalyticsFilter {
  const value = record(input, ['period','cohortId','source']);
  const period = analyticsPeriods.find(day => (fromQuery ? String(day) : day) === value.period);
  const source = analyticsSources.find(item => item === value.source);
  if (!period || !source) throw invalid();
  return { period, cohortId: maybeId(value.cohortId), source };
}

function position(input: unknown): AnalyticsPosition {
  const value = record(input, ['snapshotId','detail','historyAfter','activityAfter']);
  const detail = analyticsDetails.find(item => item === value.detail);
  const snapshotId = maybeId(value.snapshotId), historyAfter = maybeId(value.historyAfter);
  const activityAfter = value.activityAfter;
  if (!detail || activityAfter !== null && (!snapshotId || detail !== 'activity' || !analyticsDay(activityAfter))) throw invalid();
  return { snapshotId, detail, historyAfter, activityAfter: activityAfter as string | null };
}

export function analyticsQuery(input: unknown) {
  const { period, cohortId, source, targetAfter, ...rawPosition } = record(input ?? {},
    ['period','cohortId','source','snapshotId','detail','historyAfter','activityAfter','targetAfter']);
  const view = Object.keys(rawPosition).length ? position({ ...initialAnalyticsPosition, ...rawPosition }) : null;
  const selection = period !== undefined || cohortId !== undefined || source !== undefined ? filters({ period,
    cohortId: cohortId ?? null, source }, true) : null;
  if (selection && !view?.snapshotId) throw invalid();
  return { position: view, filters: selection, targetAfter: targetAfter === undefined ? null : id(targetAfter) };
}

export function analyticsCommand(input: unknown): AnalyticsCommand {
  const common = ['version','commandId','expectedRevision','action'];
  const value = record(input, [...common,'filters','position']);
  const { expectedRevision, action } = value;
  if (value.version !== 1 || typeof expectedRevision !== 'number' || !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0 || expectedRevision >= 2147483647) throw invalid();
  const base = { commandId: id(value.commandId), expectedRevision };
  if (action === 'capture') {
    record(input, [...common,'filters']);
    return { ...base, action, filters: filters(value.filters) };
  }
  if (action === 'position') {
    record(input, [...common,'position']);
    return { ...base, action, position: position(value.position) };
  }
  throw invalid();
}
