import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const uid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const timestamp = value => typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;
const nonNegative = value => Number.isSafeInteger(value) && value >= 0;
const text = (value, maximum) => typeof value === 'string' && value.trim() && value.length <= maximum;
const opt = (value, test) => value === null || test(value);
const version = value => nonNegative(value) && value <= 2147483647;
export const analyticsPeriods = [7,30,90];
export const analyticsSources = ['all','cohorts','curriculum'];
export const defaultAnalyticsPosition = { snapshotId: null, detail: 'summary', historyAfter: null, activityAfter: null };
const failure = () => Object.assign(Error('Analytics records could not be confirmed.'), { status: 503 });

function validFilter(value) {
  return analyticsPeriods.includes(value?.period) && analyticsSources.includes(value.source) && opt(value.cohortId, uuid);
}

function validPosition(value) {
  return opt(value?.snapshotId, uuid) && ['summary','activity'].includes(value.detail) && opt(value.historyAfter, uuid) &&
    (value.activityAfter === null || uuid(value.snapshotId) && value.detail === 'activity' && day(value.activityAfter));
}

export function organizationAnalyticsSelection(params) {
  const selected = params.get('snapshotId'), found = params.get('historyAfter'), after = params.get('activityAfter');
  const period = Number(params.get('period')), source = params.get('source'), cohort = params.get('cohortId'), target = params.get('targetAfter');
  const snapshotId = uuid(selected) ? selected : null;
  const detail = params.get('detail') === 'activity' ? 'activity' : 'summary';
  const position = ['snapshotId','historyAfter','activityAfter','detail'].some(key => params.has(key)) ? {
    snapshotId, detail, historyAfter: uuid(found) ? found : null,
    activityAfter: snapshotId && detail === 'activity' && day(after) ? after : null,
  } : null;
  const filters = snapshotId && analyticsPeriods.includes(period) && analyticsSources.includes(source) ?
    { period, source, cohortId: uuid(cohort) ? cohort : null } : null;
  return { position, filters, targetAfter: uuid(target) ? target : null };
}

export function organizationAnalyticsParams({ position, filters, targetAfter }) {
  const params = new URLSearchParams();
  if (position) {
    params.set('detail', position.detail);
    for (const [name, value] of Object.entries(position)) if (value) params.set(name, value);
  }
  if (filters && position?.snapshotId) {
    params.set('period', String(filters.period));
    params.set('source', filters.source);
    if (filters.cohortId) params.set('cohortId', filters.cohortId);
  }
  if (targetAfter) params.set('targetAfter', targetAfter);
  return params;
}

export function organizationAnalyticsLink(mode, selection) {
  const search = organizationAnalyticsParams(selection);
  return '/dashboard/' + mode + (search.size ? '?' + search : '');
}

export const organizationAnalyticsKey = (uid, workspace, mode, selection) =>
  ['account', uid, 'organization', workspace, mode, organizationAnalyticsParams(selection).toString()];

const validHead = value => uuid(value?.id) && validFilter(value) &&
  (value.cohortId === null ? value.cohortName === null : text(value.cohortName, 120)) &&
  timestamp(value.periodStart) && timestamp(value.capturedAt) && value.periodStart <= value.capturedAt &&
  /^[a-f0-9]{64}$/.test(value.sourceRevision ?? '');
const validDay = value => day(value?.day) && ['cohortChanges','assigned','withdrawn'].every(name => nonNegative(value[name]));
const validMetrics = value => !!value && ['activeCohorts','activeAssignments','cohortChanges','assigned','withdrawn'].every(name => nonNegative(value[name])) &&
  opt(value.cohortMembers, count => nonNegative(count) && count >= 5);
const validActivity = value => Array.isArray(value?.items) && value.items.length <= 7 && value.items.every(validDay) &&
  opt(value.older, day) && opt(value.newer, day) && typeof value.hasNewer === 'boolean';

function validAnalytics(value, mode) {
  const { history, report, position, filters, insights, targets } = value;
  return value.mode === mode && text(value.workspaceName, 180) && version(value.revision) && validPosition(position) && validFilter(filters) &&
    Array.isArray(history?.items) && history.items.length <= 10 && history.items.every(validHead) && opt(history.next, uuid) &&
    Array.isArray(targets?.items) && targets.items.length <= 15 && targets.items.every(item => uuid(item?.id) &&
      text(item.name, 120) && typeof item.archived === 'boolean') && opt(targets.next, uuid) &&
    (report?.id ?? null) === position.snapshotId &&
    opt(report, item => validHead(item) && item.period === filters.period && item.cohortId === filters.cohortId &&
      item.source === filters.source && validMetrics(item.metrics) && (position.detail === 'activity' ? validActivity(item.activity) : item.activity === null)) &&
    (mode === 'analytics' || report === null ? insights === null : insights?.sourceRevision === report.sourceRevision &&
      nonNegative(insights.activityDays) && insights.activityDays <= report.period && opt(insights.busiest, validDay));
}

export function organizationAnalyticsClient(account, workspace, currentAccount, request = transport) {
  const prefix = '/workspaces/' + encodeURIComponent(workspace) + '/organization/';
  const guard = () => {
    if (!account || !uid(workspace) || currentAccount() !== account) throw Object.assign(Error('The signed-in account changed.'), { status: 409 });
  };
  async function send(path, signal, command) {
    guard();
    const data = await request(prefix + path, { accountId: account, beforeSend: guard, signal,
      ...(command && { method: 'POST', body: { version: 1, ...command } }) });
    guard();
    if (data?.version !== 1 || data.uid !== account || data.workspaceId !== workspace) throw failure();
    return data;
  }
  return {
    async list(mode, selection, signal) {
      const query = organizationAnalyticsParams(selection);
      const data = await send(mode + (query.size ? '?' + query.toString() : ''), signal);
      if (!validAnalytics(data, mode)) throw failure();
      return data;
    },
    async command(command, signal) {
      const data = await send('analytics/position', signal, command);
      if (data.action !== command.action || data.commandId !== command.commandId || data.revision !== command.expectedRevision + 1 ||
          typeof data.replayed !== 'boolean' || (command.action === 'capture' ? !uuid(data.snapshotId) : data.snapshotId !== command.position.snapshotId)) {
        throw failure();
      }
      return data;
    },
  };
}
