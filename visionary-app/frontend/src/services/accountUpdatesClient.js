import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const classTarget = /^\/dashboard\/class\/[a-f0-9-]{36}\?assignment=[a-f0-9-]{36}&submission=[a-f0-9-]{36}&(?:tab=(?:review|gradebook)|step=(?:revise|review))$/;
const workspaces = /^[a-zA-Z0-9:._-]{1,128}$/;
const id = value => typeof value === 'string' && uuid.test(value);
const optionalId = value => value === null || id(value);
const count = (value, min = 0) => Number.isInteger(value) && value >= min && value <= 2147483647;
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const optionalDate = value => value === null || date(value);
const text = (value, max) => typeof value === 'string' && value.length <= max;
const pageSize = 20;
const listed = (value, check) => Array.isArray(value) && value.length <= pageSize && value.every(check);
const filter = value => value === 'all' || value === 'unread';
const cursor = value => value === null || count(value, 1);
const offset = value => count(value) && value <= 1000000;
export const supportCategories = ['account', 'workspace', 'learning', 'billing', 'other'];
const supportText = (value, max) => text(value, max) && new TextEncoder().encode(value).length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u.test(value);
export const notificationKinds = {
  classwork_submitted: 'Assignment submitted',
  classwork_returned: 'Assignment returned',
  classwork_graded: 'Grade released',
};
const workspace = value => typeof value === 'string' && workspaces.test(value);
const notificationItem = row => id(row?.id) && Object.hasOwn(notificationKinds, row.kind) && workspace(row.workspaceId) &&
  typeof row.href === 'string' && classTarget.test(row.href) && text(row.assignmentTitle, 320) && text(row.className, 220) &&
  date(row.createdAt) && optionalDate(row.readAt);
const supportCase = row => id(row?.id) && id(row.requestId) && (row.workspaceId === null || workspace(row.workspaceId)) &&
  supportCategories.includes(row.category) && text(row.subject, 180) && date(row.createdAt) && date(row.updatedAt) && optionalDate(row.closedAt);
const message = row => count(row?.sequence, 1) && text(row.body, 6000) && date(row.sentAt);
const supportAnchor = ({ caseId, before, anchor }) => anchor === undefined || id(caseId) &&
  count(anchor?.through, 1) && count(anchor.sequence, Math.max(1, anchor.through - pageSize + 1)) &&
  anchor.sequence <= anchor.through && (before === null || anchor.through < before) &&
  Number.isFinite(anchor.offsetRatio) && anchor.offsetRatio >= 0 && anchor.offsetRatio <= 1;
const savedPosition = (saved, check) => count(saved?.revision) && offset(saved.position?.scrollTop) && check(saved.position);
const summary = value => count(value?.unread) && optionalId(value.through);
const safeDraft = draft => count(draft?.revision) && text(draft.value?.text, 6000) &&
  count(draft.value.selectionStart) && count(draft.value.selectionEnd, draft.value.selectionStart) &&
  draft.value.selectionEnd <= draft.value.text.length && offset(draft.value.scrollTop);

export function validSupportIntake(value) {
  if (!supportCategories.includes(value?.category) || !supportText(value.subject, 180) || !supportText(value.body, 6000)) return false;
  const { field, start, end, direction, scrollTop } = value.editor ?? {};
  const length = field === 'subject' ? value.subject.length : field === 'body' ? value.body.length : 0;
  return (field === null || field === 'subject' || field === 'body') && ['none','forward','backward'].includes(direction) &&
    (field !== null || direction === 'none') && count(start) && count(end, start) && end <= length && offset(scrollTop);
}

export const hasSupportIntake = intake => Boolean(intake && (intake.value.subject || intake.value.body || intake.value.category !== 'account'));
const intakeRecord = draft => count(draft?.revision) && validSupportIntake(draft.value);
const malformed = () => Object.assign(Error('Unconfirmed account response.'), { status: 503 });
const unavailable = () => Object.assign(Error('Account record unavailable.'), { status: 404 });
function segment(value) {
  if (!id(value)) throw unavailable();
  return value;
}
export const updatesAccessLost = failure => [400, 401, 403, 404, 409].includes(failure?.status);
export const updatesURL = (path, parameters) => {
  const query = new URLSearchParams(Object.entries(parameters).filter(([, value]) => value !== null && value !== undefined));
  return path + (query.size ? '?' + query : '');
};
export const inboxSelection = search => ({ filter: search.get('filter'), after: search.get('after') });
export const casesSelection = search => ({ caseId: search.get('case'), after: search.get('after'), before: search.get('before'),
  creating: search.get('new') === '1' });
export const noticeSummaryKey = uid => ['account', uid, 'notifications', 'summary'];
export const inboxKey = (uid, selection) => ['account', uid, 'notifications', selection.filter, selection.after];
export const supportKey = (uid, workspaceId, selection) =>
  ['account', uid, 'support', workspaceId, selection.caseId, selection.after, selection.before, selection.creating];

export function accountUpdatesClient(uid, currentAccount, request = transport) {
  const guard = () => { if (!uid || currentAccount() !== uid) throw unavailable(); };
  async function send(path, signal, body) {
    guard();
    const result = await request('/account/' + path, { accountId: uid, signal, beforeSend: guard,
      ...(body !== undefined && { method: 'POST', body: { version: 1, ...body } }) });
    signal?.throwIfAborted();
    guard();
    if (result?.version !== 1) throw malformed();
    if (result.uid !== uid) throw unavailable();
    return result;
  }
  async function write(path, body, expectedId, requiresId = true) {
    const result = await send(path, undefined, body);
    if (result.commandId !== body.commandId || requiresId && !id(result.id) ||
        expectedId !== undefined && result.id !== expectedId ||
        body.expectedRevision !== undefined && result.revision !== body.expectedRevision + 1) throw malformed();
    return result;
  }
  const casePath = value => 'support/cases/' + segment(value);
  return {
    async summary(signal) {
      const result = await send('notifications/summary', signal);
      if (!summary(result)) throw malformed();
      return result;
    },
    async inbox(selection, signal) {
      const requested = selection.filter;
      const result = await send(updatesURL('notifications', selection), signal);
      const mode = result.page?.filter;
      if (!summary(result) || !listed(result.items, notificationItem) || !optionalId(result.next) ||
          !filter(mode) || !optionalId(result.page.after) ||
          !savedPosition(result.saved, view => filter(view.filter) && optionalId(view.after))) throw malformed();
      // A stale response must not present an All page under the Unread filter.
      if (requested && requested !== mode || mode === 'unread' && result.items.some(item => item.readAt)) throw unavailable();
      return result;
    },
    mark: (value, commandId) => write('notifications/' + segment(value) + '/read', { commandId }, value),
    markAll: (through, commandId) => write('notifications/read-all', { commandId, through }, through),
    savePosition: (surface, body) => write(surface + '/position', body, undefined, false),
    async cases(workspaceId, { caseId, after }, signal) {
      if (!workspace(workspaceId)) throw unavailable();
      const result = await send(updatesURL('support/cases', { case: caseId, after, workspaceId }), signal);
      if (!listed(result.items, supportCase) || !optionalId(result.next) || !optionalId(result.after) || !optionalId(result.selected) ||
          result.workspaceId !== workspaceId || !intakeRecord(result.intake) || caseId && result.selected !== caseId || !savedPosition(result.saved, view =>
            optionalId(view.caseId) && optionalId(view.after) && cursor(view.before) && supportAnchor(view))) throw malformed();
      return result;
    },
    async intake(workspaceId) {
      if (!workspace(workspaceId)) throw unavailable();
      const result = await send(updatesURL('support/intake', { workspaceId }));
      if (result.workspaceId !== workspaceId || !intakeRecord(result.intake)) throw malformed();
      return result.intake;
    },
    saveIntake: body => write('support/intake', body, undefined, false),
    async thread(caseId, before, signal) {
      const result = await send(updatesURL(casePath(caseId), { before }), signal);
      if (!supportCase(result.case) || result.case.id !== caseId || result.before !== before || !cursor(result.next) ||
          !listed(result.items, message) || !result.items.every((item, index, rows) => !index || rows[index - 1].sequence < item.sequence) ||
          !safeDraft(result.draft)) throw malformed();
      return result;
    },
    async draft(caseId) {
      const result = await send(casePath(caseId) + '/draft');
      if (result.id !== caseId || !safeDraft(result.draft)) throw malformed();
      return result.draft;
    },
    open: body => write('support/cases', body),
    saveDraft: (value, body) => write(casePath(value) + '/draft', body, value),
    async sendReply(value, body) {
      const result = await write(casePath(value) + '/messages', body, value);
      if (!count(result.sequence, 2)) throw malformed();
      return result;
    },
    close: (value, commandId) => write(casePath(value) + '/close', { commandId }, value),
  };
}

export async function loadSupportPage(client, workspaceId, selection, signal) {
  const cases = await client.cases(workspaceId, selection, signal);
  const resumeIntake = !selection.caseId && !selection.after && !selection.before && hasSupportIntake(cases.intake);
  if (selection.creating || resumeIntake || !cases.selected) return { cases, thread: null };
  let before = null;
  if (selection.before === null && !selection.caseId && cases.selected === cases.saved.position.caseId) {
    before = cases.saved.position.before;
  }
  if (selection.before !== null && selection.before !== 'latest') {
    before = Number(selection.before);
    if (!/^[1-9]\d{0,9}$/.test(selection.before) || !count(before, 1)) throw unavailable();
  }
  const saved = cases.saved.position;
  const savedPage = saved.before === before || saved.before === null && saved.anchor && before === saved.anchor.through + 1;
  const anchor = selection.before !== 'latest' && saved.caseId === cases.selected && saved.after === cases.after &&
    savedPage ? saved.anchor : undefined;
  let thread = await client.thread(cases.selected, before, signal);
  if (anchor && before === null && thread.items[0]?.sequence > anchor.sequence) {
    // A new reply can move the saved message out of the latest page.
    thread = await client.thread(cases.selected, anchor.through + 1, signal);
  }
  return { cases, thread, ...(anchor && thread.items.some(item => item.sequence === anchor.sequence) && { anchor }) };
}
