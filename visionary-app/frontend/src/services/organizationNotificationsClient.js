import { createAuthTransport } from '../api/firebase/authTransport.js';
import { auditActions } from './organizationClient.js';

const transport = createAuthTransport({ basePath: '/api' });
const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const id = value => typeof value === 'string' && idPattern.test(value);
const optional = (value, validate) => value === null || validate(value);
const serial = value => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
const date = value => typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value));
const firstView = { filter: 'all', after: null, selectedId: null };
const sections = ['people', 'cohorts', 'curriculum', 'analytics', 'billing'];
const unavailable = () => Object.assign(new Error('Organization notifications could not be confirmed.'), { status: 503 });
const validFilter = choice => choice === 'all' || choice === 'unread';
const validPosition = position => validFilter(position?.filter) && optional(position.after, id) &&
  optional(position.selectedId, id) && serial(position.scrollTop) && position.scrollTop <= 1000000;
const validNotice = row => id(row?.id) && id(row.targetId) && Object.hasOwn(auditActions, row.operation) &&
  sections.includes(row.section) && optional(row.subject, value => typeof value === 'string' && value.length <= 4000) &&
  date(row.createdAt) && optional(row.readAt, date);
const validSummary = result => serial(result.unread) && optional(result.through, id);

export const organizationNotificationsPath = '/dashboard/notifications';
export const organizationNotificationMode = account => account?.identity === 'organization' &&
  account.account_features?.organization_notifications === true;
export const organizationInboxAccess = workspace => Boolean(workspace && !workspace.isPersonal && ['OWNER','ADMIN'].includes(workspace.role));
export const organizationNotificationUnavailable = error => [401, 403, 404].includes(error?.status);
export const organizationNotificationScope = (uid, workspaceId) => ['account', uid, 'organization', workspaceId, 'notifications'];
export const organizationNoticeSummaryKey = (uid, workspaceId) => [...organizationNotificationScope(uid, workspaceId), 'summary'];
export const organizationNoticeKey = (uid, workspaceId, position) =>
  [...organizationNotificationScope(uid, workspaceId), 'inbox', noticeSearch(position)];

export function organizationNoticeSelection(params) {
  if (!Object.keys(firstView).some(key => params.has(key))) return null;
  const filter = params.get('filter'), after = params.get('after'), selectedId = params.get('selectedId');
  return { filter: validFilter(filter) ? filter : 'all', after: id(after) ? after : null, selectedId: id(selectedId) ? selectedId : null };
}

function noticeSearch(position) {
  if (!position) return '';
  const params = new URLSearchParams({ filter: position.filter });
  if (position.after) params.set('after', position.after);
  if (position.selectedId) params.set('selectedId', position.selectedId);
  return '?' + params.toString();
}

export const organizationNoticeLink = position => organizationNotificationsPath + noticeSearch(position);

export function noticeTarget(row) {
  const reference = encodeURIComponent(row.targetId);
  if (row.section === 'people') return { href: '/dashboard/people', label: 'Open People' };
  if (!uuidPattern.test(row.targetId)) return null;
  if (row.section === 'cohorts') return { href: '/dashboard/cohorts?status=all&cohortId=' + reference, label: 'Open cohort' };
  if (row.section === 'curriculum') return { href: '/dashboard/curriculum?status=all&assignmentId=' + reference, label: 'Open curriculum assignment' };
  if (row.section === 'analytics') return { href: '/dashboard/analytics?snapshotId=' + reference, label: 'Open analytics snapshot' };
  return { href: '/dashboard/subscription?section=seats#plan-seats', label: 'Open seat requests' };
}

export function organizationNotificationsClient(uid, workspaceId, currentAccount, request = transport) {
  const resource = '/workspaces/' + encodeURIComponent(workspaceId) + '/organization/notifications';
  const guard = () => {
    if (!id(uid) || !id(workspaceId) || currentAccount() !== uid) {
      throw Object.assign(new Error('The signed-in account changed.'), { status: 409 });
    }
  };
  async function send(path, signal, command) {
    guard();
    const result = await request(resource + path, { accountId: uid, beforeSend: guard, signal,
      ...(command && { method: 'POST', body: { version: 1, ...command } }) });
    signal?.throwIfAborted();
    guard();
    if (result?.version !== 1 || result.uid !== uid || result.workspaceId !== workspaceId) throw unavailable();
    return result;
  }
  return {
    async summary(signal) {
      const result = await send('/summary', signal);
      if (!validSummary(result)) throw unavailable();
      return result;
    },
    async list(position, signal) {
      const result = await send(noticeSearch(position), signal);
      const { page, saved, selected, items } = result;
      if (!validSummary(result) || !validPosition(page) || !serial(saved?.revision) || !validPosition(saved.position) ||
          typeof result.workspaceName !== 'string' || !result.workspaceName.trim() || result.workspaceName.length > 180 ||
          typeof result.recovered !== 'boolean' || !optional(result.next, id) || !optional(selected, validNotice) ||
          (selected?.id ?? null) !== page.selectedId || !Array.isArray(items) || items.length > 20 || !items.every(validNotice) ||
          position && (position.filter !== page.filter || position.after !== page.after || position.selectedId !== page.selectedId)) throw unavailable();
      return result;
    },
    async command(command, signal) {
      const result = await send('', signal, command);
      const revision = command.expectedRevision === undefined ? null : command.expectedRevision + 1;
      if (result.commandId !== command.commandId || result.action !== command.action || result.revision !== revision ||
        typeof result.replayed !== 'boolean') throw unavailable();
      return result;
    },
  };
}
