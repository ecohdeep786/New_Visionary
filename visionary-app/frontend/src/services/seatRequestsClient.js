import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const workspace = /^[A-Za-z0-9_-]{1,128}$/;
const validId = value => typeof value === 'string' && uuid.test(value);
const date = value => typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value));
const revision = value => Number.isInteger(value) && value >= 0 && value <= 2147483647;
const seatCount = value => Number.isInteger(value) && value >= 1 && value <= 100000;
const failure = () => Object.assign(new Error('Your seat requests could not be confirmed.'), { status: 503 });

export function seatDraftValue(value) {
  return typeof value?.seats === 'string' && /^[0-9]{0,6}$/.test(value.seats) &&
    typeof value.purpose === 'string' && value.purpose.length <= 1000 &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value.purpose);
}

export const completeSeatDraft = value => seatDraftValue(value) && seatCount(Number(value.seats)) && Boolean(value.purpose.trim());
export const seatRequestsKey = (uid, id, after) => ['account', uid, 'organization', id, 'seat-requests', after];
export const seatHistoryCursor = params => {
  const cursor = params.get('seatAfter');
  return validId(cursor) ? cursor : null;
};

function requestRow(value, status) {
  return validId(value?.id) && value.status === status && seatCount(value.seats) &&
    typeof value.purpose === 'string' && value.purpose.trim() && value.purpose.length <= 1000 &&
    date(value.submittedAt) && (status === 'pending' ? value.withdrawnAt === null : date(value.withdrawnAt));
}

function historyRow(value) {
  if (value?.status !== 'earlier') return requestRow(value, 'withdrawn');
  return requestRow({ ...value, status: 'pending' }, 'pending') &&
    (value.earlierStatus === 'pending' ? value.earlierStatusAt === null :
      ['acknowledged', 'cancelled'].includes(value.earlierStatus) && date(value.earlierStatusAt) &&
      value.earlierStatusAt >= value.submittedAt);
}

export function seatRequestsClient(uid, workspaceId, currentAccount, request = transport) {
  const path = '/workspaces/' + encodeURIComponent(workspaceId) + '/organization/billing/seat-requests';
  const guard = () => {
    if (!uid || !workspace.test(workspaceId ?? '') || currentAccount() !== uid) {
      throw Object.assign(new Error('The signed-in account changed.'), { status: 409 });
    }
  };
  async function send(suffix, signal, command) {
    guard();
    const result = await request(path + suffix, { accountId: uid, beforeSend: guard, signal,
      ...(command && { method: 'POST', body: { version: 1, ...command } }) });
    guard();
    if (result?.version !== 1 || result.uid !== uid || result.workspaceId !== workspaceId) throw failure();
    return result;
  }
  return {
    async list(after, signal) {
      const value = await send(after ? '?after=' + encodeURIComponent(after) : '', signal);
      const { draft, pending, history, next } = value;
      if (typeof value.workspaceName !== 'string' || !value.workspaceName.trim() || value.workspaceName.length > 180 ||
          !revision(draft?.revision) || !seatDraftValue(draft.value) || draft.updatedAt !== null && !date(draft.updatedAt) ||
          pending !== null && !requestRow(pending, 'pending') ||
          !Array.isArray(history) || history.length > 15 || history.some(row => !historyRow(row)) ||
          next !== null && (!validId(next) || next === after)) throw failure();
      return value;
    },
    async command(command, signal) {
      const value = await send('', signal, command);
      if (value.action !== command.action || value.commandId !== command.commandId || typeof value.replayed !== 'boolean') throw failure();
      if (command.action === 'withdraw') {
        if (value.revision !== null || value.requestId !== command.requestId) throw failure();
      } else if (value.revision !== command.expectedRevision + 1 ||
          (command.action === 'draft' ? value.requestId !== null : !validId(value.requestId))) throw failure();
      return value;
    },
  };
}
