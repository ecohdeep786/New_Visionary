import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const ymd = /^20\d{2}-\d{2}-\d{2}$/;
export const guardianSections = ['learning', 'practice', 'updates'];
const states = ['awaiting_guardian','pending_review','awaiting_consent','active','closed'];
const known = value => typeof value === 'string' && uuid.test(value);
const optionalId = value => value === null || known(value);
const number = value => Number.isSafeInteger(value) && value >= 0;
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const optionalDate = value => value === null || date(value);
const day = value => typeof value === 'string' && ymd.test(value);
const period = value => day(value?.from) && day(value?.to) && value.from <= value.to;
const text = value => typeof value === 'string' && value.length > 0 && value.length <= 240;
const optionalName = value => value === null || text(value);
const unavailable = () => Object.assign(Error('This sharing record is unavailable.'), { status: 404 });
const unconfirmed = () => Object.assign(Error('Sharing could not be checked.'), { status: 503 });
const id = value => { if (!known(value)) throw unavailable(); return value; };
const link = value => known(value?.id) && number(value.revision) && states.includes(value.state) &&
  value.purpose === 'progress_summary' && optionalName(value.learnerName) && optionalName(value.guardianName) &&
  optionalDate(value.expiresAt) && optionalDate(value.reviewExpiresAt) && date(value.createdAt) &&
  (value.period === null || period(value.period));
const position = value => known(value?.linkId) && known(value.snapshotId) && guardianSections.includes(value.section) &&
  number(value.scrollTop) && value.scrollTop <= 12000 && number(value.revision) && optionalId(value.questionId) &&
  (value.prompt === null || guardianSections.includes(value.prompt));
const thread = value => known(value?.id) && guardianSections.includes(value.prompt) && date(value.askedAt);
const snapshot = value => known(value?.id) && period(value) && date(value.capturedAt) &&
  number(value.lessons) && number(value.passed) && value.passed <= value.lessons && number(value.reviews);
const notice = value => known(value?.id) && ['shared','ended'].includes(value.event) &&
  (value.event === 'shared' ? known(value.snapshotId) : value.snapshotId === null) &&
  known(value.linkId) && date(value.createdAt) && optionalDate(value.readAt);
const uid = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const page = (value, item) => Array.isArray(value.items) && value.items.every(item) && optionalId(value.next);
const writeURL = (path, values) => {
  const params = new URLSearchParams(Object.entries(values).filter(([,value]) => value));
  return path + (params.size ? '?' + params : '');
};

export function guardianMode(account, workspace, pathname) {
  if (!account?.account_features?.guardian || !workspace?.isPersonal || workspace.role !== 'OWNER') return null;
  const parent = account.identity === 'parent';
  const learner = ['student','professional'].includes(account.identity);
  if (pathname === '/dashboard/connections' && (parent || learner || account.account_features.guardian_review)) return 'links';
  if (!parent) return null;
  if (pathname === '/dashboard/child') return 'children';
  if (pathname === '/dashboard/reports') return 'reports';
  if (pathname === '/dashboard/notifications') return 'notifications';
  return null;
}
export const guardianAccessLost = error => [401, 403, 404, 410].includes(error?.status);

export const guardianSelection = query => ({
  after: query.get('after'), review: query.get('review'), child: query.get('child'),
  period: query.get('period'), question: query.get('question'), filter: query.get('filter') === 'unread' ? 'unread' : 'all',
});
export const guardianRoute = (mode, selection = {}) => writeURL('/dashboard/' +
  ({ links: 'connections', children: 'child', reports: 'reports', notifications: 'notifications' }[mode]), selection);
export const guardianKey = (accountId, workspaceId, mode, selection) => [
  'account', accountId, 'guardian', workspaceId, mode, selection.after, selection.review,
  selection.child, selection.period, selection.question, selection.filter,
];

export const guardianSummaryKey = (accountId, workspaceId) => ['account', accountId, 'guardian', workspaceId, 'unread-count'];

export function guardianClient(accountId, workspaceId, currentAccount, request = transport) {
  const guard = () => { if (currentAccount() !== accountId) throw unavailable(); };
  const base = '/workspaces/' + encodeURIComponent(workspaceId) + '/guardian';
  async function send(path, check, signal, body) {
    guard();
    const result = await request(base + path, { accountId, signal, beforeSend: guard, ...(body && { method: 'POST', body }) });
    signal?.throwIfAborted();
    guard();
    if (result?.version !== 1 || result.uid !== accountId || result.workspaceId !== workspaceId || !check(result)) throw unconfirmed();
    return result;
  }
  const command = (path, body) => send(path, value => value.commandId === body.commandId &&
    optionalId(value.id) && (value.revision === undefined || number(value.revision)), undefined, body);
  const paged = (path, after, signal) => send(writeURL(path, { after: after ? id(after) : null }), value =>
    page(value, link) && (value.position === null || position(value.position)), signal);
  const notifications = ({ after, filter }, signal) => send(writeURL('/notifications', { after: after ? id(after) : null, filter }),
    value => page(value, notice), signal);
  async function summary(signal) {
    // The family inbox authorizes each page against the current sharing links.
    // Only the count enters the bell cache. The badge stops at 99+.
    const seen = new Set();
    let after = null;
    do {
      const page = await notifications({ after, filter: 'unread' }, signal);
      for (const item of page.items) {
        if (item.readAt || seen.has(item.id)) throw unconfirmed();
        seen.add(item.id);
      }
      if (page.next && page.items.at(-1)?.id !== page.next) throw unconfirmed();
      after = page.next;
    } while (after && seen.size < 100);
    return { unread: seen.size };
  }
  return {
    links: (after, signal) => paged('/links', after, signal),
    children: (after, signal) => paged('/children', after, signal),
    review: (reference, signal) => send('/links/' + id(reference) + '/review', value =>
      value.id === reference && number(value.revision) && uid(value.learnerUid) && uid(value.guardianUid), signal),
    linkCommand: body => command('/links', body),
    revoke: (linkId, body) => command('/links/' + id(linkId) + '/revoke', body),
    reports: (child, reportId, signal, questionAfter) => send(writeURL('/children/' + id(child) + '/reports', {
      period: reportId ? id(reportId) : null, questionAfter: questionAfter ? id(questionAfter) : null,
    }), value =>
      link(value.link) && value.link.id === child && number(value.positionRevision) &&
      Array.isArray(value.periods) && value.periods.every(item => period(item) && known(item.id)) &&
      Array.isArray(value.questions) && value.questions.length <= 20 &&
      value.questions.every(item => thread(item) && (item.count === undefined || number(item.count))) &&
      (value.nextQuestion === undefined || optionalId(value.nextQuestion)) &&
      (value.currentView === undefined || typeof value.currentView === 'boolean') &&
      (value.position === null || position(value.position) && value.position.linkId === child &&
        value.position.snapshotId === value.report?.id && value.position.revision === value.positionRevision) &&
      (value.link.state === 'active' ? value.report === null || snapshot(value.report) && (!reportId || value.report.id === reportId)
        : value.report === null && value.questions.length === 0 && value.periods.length === 0 && value.position === null), signal),
    position: body => command('/reports/position', body),
    async ask(child, body) {
      const result = await command('/children/' + id(child) + '/questions', body);
      if (!known(result.id) || body.expectedRevision !== undefined && result.revision !== body.expectedRevision + 1) throw unconfirmed();
      return result;
    },
    question: (questionId, signal) => send('/questions/' + id(questionId), value => value.id === questionId && thread(value) &&
      known(value.linkId) && known(value.snapshotId) && number(value.count) && period(value) && date(value.capturedAt), signal),
    notifications, summary,
    markRead: body => command('/notifications', body),
  };
}

export async function loadGuardianPage(client, mode, selection, account, signal) {
  if (mode === 'notifications') return { list: await client.notifications(selection, signal) };
  if (mode === 'links') {
    if (selection.review) return { review: await client.review(selection.review, signal) };
    return { list: ['parent','student','professional'].includes(account.identity) ? await client.links(selection.after, signal) : null };
  }
  const list = await client.children(mode === 'children' ? selection.after : null, signal);
  if (mode === 'children') return { list };
  const child = selection.child ?? list.position?.linkId ?? list.items.find(item => item.state === 'active')?.id ?? list.items[0]?.id;
  if (!child) return { list, report: null, question: null };
  const report = await client.reports(child, selection.period, signal);
  if (report.link.state === 'closed') {
    return {
      list: { ...list, items: list.items.map(item => item.id === child ? report.link : item),
        position: list.position?.linkId === child ? null : list.position },
      report,
      question: null,
    };
  }
  const threadId = selection.question ?? report.position?.questionId;
  let question = null;
  if (threadId && report.report) {
    const listed = report.questions.find(item => item.id === threadId && number(item.count));
    const { id: snapshotId, from, to, capturedAt } = report.report;
    question = listed ? { ...listed, snapshotId, linkId: child, from, to, capturedAt } : await client.question(threadId, signal);
    if (question.linkId !== child || question.snapshotId !== snapshotId) throw unavailable();
  }
  return { list, report, question };
}
