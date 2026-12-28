import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const optional = (value, test) => value === null || test(value);
const revision = value => Number.isInteger(value) && value >= 0 && value <= 2147483647;
const date = value => typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value));
const text = (value, limit) => typeof value === 'string' && value.length <= limit &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
const singleLine = (value, limit) => text(value, limit) && !/[\r\n\t]/u.test(value);
export const cohortStatuses = ['active', 'archived', 'all'];
export const emptyCohortDraft = { name: '', purpose: '', cohortId: null, baseRevision: null };

export function validCohortDraft(value) {
  return singleLine(value?.name, 120) && text(value.purpose, 1000) &&
    (value.cohortId === null ? value.baseRevision === null : uuid(value.cohortId) && revision(value.baseRevision) && value.baseRevision > 0);
}

export function cohortSelection(params) {
  const after = params.get('after'), cohortId = params.get('cohortId'), status = params.get('status');
  const membersAfter = params.get('membersAfter'), search = params.get('search') ?? '';
  const view = ['status','search','after','cohortId'].some(key => params.has(key)) ? {
    status: cohortStatuses.includes(status) ? status : 'active',
    search: singleLine(search, 80) ? search.trim() : '',
    after: uuid(after) ? after : null,
    cohortId: uuid(cohortId) ? cohortId : null,
  } : null;
  return { view, membersAfter: view?.cohortId && id(membersAfter) ? membersAfter : null };
}

export function cohortSearch({ view, membersAfter }) {
  if (!view) return '';
  const params = new URLSearchParams();
  params.set('status', view.status);
  if (view.search) params.set('search', view.search);
  if (view.after) params.set('after', view.after);
  if (view.cohortId) params.set('cohortId', view.cohortId);
  if (membersAfter) params.set('membersAfter', membersAfter);
  return '?' + params.toString();
}

export const cohortsPage = selection => '/dashboard/cohorts' + cohortSearch(selection);
export const cohortsKey = (uid, workspaceId, selection) => ['account', uid, 'organization', workspaceId, 'cohorts', cohortSearch(selection)];
const unconfirmed = () => Object.assign(Error('Cohort records could not be confirmed.'), { status: 503 });

function card(row) {
  return uuid(row?.id) && singleLine(row.name, 120) && row.name.trim() &&
    text(row.purpose, 1000) && revision(row.revision) && row.revision > 0 &&
    Number.isSafeInteger(row.size) && row.size >= 0 && date(row.createdAt) && optional(row.archivedAt, date);
}

function member(row) {
  return id(row?.id) && optional(row.name, value => text(value, 120)) && ['OWNER', 'ADMIN', 'MEMBER'].includes(row.role);
}

export function cohortsClient(uid, workspaceId, currentAccount, request = transport) {
  const path = '/workspaces/' + encodeURIComponent(workspaceId) + '/organization/cohorts';
  const guard = () => {
    if (!uid || !id(workspaceId) || currentAccount() !== uid) {
      throw Object.assign(Error('The signed-in account changed.'), { status: 409 });
    }
  };
  async function send(suffix, signal, command) {
    guard();
    const result = await request(path + suffix, { accountId: uid, beforeSend: guard, signal,
      ...(command && { method: 'POST', body: { version: 1, ...command } }) });
    guard();
    if (result?.version !== 1 || result.uid !== uid || result.workspaceId !== workspaceId) throw unconfirmed();
    return result;
  }

  return {
    async list(selection, signal) {
      const value = await send(cohortSearch(selection), signal);
      const { draft, position, selected } = value;
      if (!text(value.workspaceName, 180) || !value.workspaceName.trim() || !revision(draft?.revision) ||
          !validCohortDraft(draft.value) || !revision(value.viewRevision) || !cohortStatuses.includes(position?.status) ||
          !singleLine(position.search, 80) || !optional(position.after, uuid) || !optional(position.cohortId, uuid) ||
          !Array.isArray(value.items) || value.items.length > 15 || value.items.some(item => !card(item)) ||
          !optional(value.next, uuid) || typeof value.pageReset !== 'boolean' || (selected?.id ?? null) !== position.cohortId ||
          selected !== null && (!card(selected) || !Array.isArray(selected.members) || selected.members.length > 20 ||
            selected.members.some(row => !member(row)) || !optional(selected.membersAfter, id) || !optional(selected.nextMember, id))) {
        throw unconfirmed();
      }
      return value;
    },
    async command(command, signal) {
      const result = await send('', signal, command);
      const target = command.cohortId ?? command.value?.cohortId ?? null;
      if (result.commandId !== command.commandId || result.action !== command.action || result.revision !== command.expectedRevision + 1 ||
          typeof result.replayed !== 'boolean' || (command.action === 'save' ? !uuid(result.cohortId) : result.cohortId !== target)) {
        throw unconfirmed();
      }
      return result;
    },
  };
}
