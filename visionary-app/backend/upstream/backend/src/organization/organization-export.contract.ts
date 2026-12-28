import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { analyticsDay, analyticsPeriods, analyticsSources } from './organization-analytics.contract';

const snapshotId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const reportExportId = /^[0-9a-f]{64}$/;
export const reportExportFilename = 'visionary-organization-report.json';
export const exportUnavailable = () => new NotFoundException('This report export is unavailable.');
export const exportConflict = () => new ConflictException('The report export request could not be confirmed.');
export const exportQueueFull = () => new ConflictException({ code: 'organization_export_queue_full', message: 'Wait for a report export to finish before requesting another.' });
const invalid = () => new BadRequestException('Choose a saved analytics snapshot to export.');
const requiredFlags = ['DATA_ORGANIZATION_ENABLED','DATA_ORGANIZATION_COHORTS_ENABLED','DATA_ORGANIZATION_CURRICULUM_ENABLED',
  'DATA_ORGANIZATION_ANALYTICS_ENABLED','DATA_ORGANIZATION_EXPORTS_ENABLED'];
export const organizationExportsEnabled = (config: Pick<ConfigService,'get'>) => requiredFlags.every(flag => config.get(flag) === 'true');

function fields(input: unknown, allowed: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}

export function reportExportQuery(query: unknown) {
  const { snapshotId: value } = fields(query, ['snapshotId']);
  if (typeof value !== 'string' || !snapshotId.test(value)) throw invalid();
  return value;
}

export function reportExportCommand(input: unknown) {
  const { version, commandId, snapshotId: value } = fields(input, ['version','commandId','snapshotId']);
  if (version !== 1 || typeof commandId !== 'string' || !snapshotId.test(commandId)) throw invalid();
  return { commandId, snapshotId: reportExportQuery({ snapshotId: value }) };
}

export type PinnedReport = {
  id: string; cohortId: string | null; cohortName: string | null; period: typeof analyticsPeriods[number]; source: typeof analyticsSources[number];
  periodStart: Date; capturedAt: Date; sourceRevision: string; metrics: unknown; activity: unknown;
};
const metricCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const counters = ['cohortChanges','assigned','withdrawn'] as const;
function checkedCounts(record: unknown, keys: readonly string[]) {
  const values = record as Record<string, unknown> | null;
  if (!values || keys.some(key => !metricCount(values[key]))) throw Error('Invalid report counters.');
  return Object.fromEntries(keys.map(key => [key, values[key] as number]));
}

export function reportBytes(exportId: string, workspaceId: string, row: PinnedReport) {
  const days = row.activity as Array<{ day: unknown }> | null;
  const memberCount = (row.metrics as { cohortMembers?: unknown } | null)?.cohortMembers;
  if (!snapshotId.test(row.id) || !reportExportId.test(row.sourceRevision) || !analyticsPeriods.includes(row.period) ||
      !analyticsSources.includes(row.source) || !Array.isArray(days) || days.length !== row.period ||
      memberCount !== null && (!metricCount(memberCount) || memberCount < 5) ||
      row.cohortName !== null && (typeof row.cohortName !== 'string' || row.cohortName.length > 240)) throw Error('Invalid saved report.');
  const metrics = { ...checkedCounts(row.metrics, ['activeCohorts','activeAssignments',...counters]), cohortMembers: memberCount };
  const activity = days.map((entry, index) => {
    const date = new Date(row.periodStart.getTime() + (row.period - 1 - index) * 86400000).toISOString().slice(0,10);
    if (!analyticsDay(entry?.day) || entry.day !== date) throw Error('Invalid saved report day.');
    return { day: entry.day, ...checkedCounts(entry, counters) };
  });
  return Buffer.from(JSON.stringify({ version: 1, kind: 'organization-analytics', exportId, workspaceId, snapshotId: row.id,
    sourceRevision: row.sourceRevision, cohort: row.cohortName, periodDays: row.period, source: row.source,
    periodStart: row.periodStart.toISOString(), capturedAt: row.capturedAt.toISOString(), metrics, activity }, null, 2) + '\n');
}
