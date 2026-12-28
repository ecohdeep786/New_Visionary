import { computerWorkspace } from '../lib/workspaceProvider.js';
import { createAuthTransport } from '../api/firebase/authTransport.js';

// Meetings-only client for additive lifecycle, host-control and signaling
// endpoints. The shared workspaceAppsClient keeps the original room endpoints.
const transport = createAuthTransport({ basePath: '/api' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const checkedId = value => {
  if (typeof value !== 'string' || !uuid.test(value)) throw Error('Invalid app response.');
  return value;
};
const command = fields => ({ version: 1, commandId: crypto.randomUUID(), ...fields });

export function createMeetingsClient({ getAccountId, workspaceId, request = transport }) {
  const guard = () => {
    if (!workspaceId || !getAccountId()) throw Object.assign(new Error('The workspace changed.'), { status: 409 });
  };
  const call = async (path, options = {}) => {
    guard();
    const result = await request(path, { ...options, accountId: getAccountId(), beforeSend: guard });
    guard();
    return result;
  };
  const root = '/workspaces/' + encodeURIComponent(workspaceId) + '/apps/meetings';
  const meetingPath = id => root + '/' + checkedId(id);
  return {
    updateMeeting(id, fields, signal) {
      const body = {};
      if (Object.prototype.hasOwnProperty.call(fields || {}, 'title')) body.title = fields.title;
      if (Object.prototype.hasOwnProperty.call(fields || {}, 'scheduledAt')) body.scheduledAt = fields.scheduledAt;
      if (Object.prototype.hasOwnProperty.call(fields || {}, 'waitingRoom')) body.waitingRoom = Boolean(fields.waitingRoom);
      return call(meetingPath(id), { method: 'PATCH', body: command(body), signal });
    },
    deleteMeeting(id, signal) {
      return call(meetingPath(id), { method: 'DELETE', body: command({}), signal });
    },
    lookupMeeting(code, signal) {
      return call(root + '/lookup', { method: 'POST', body: command({ code }), signal });
    },
    addParticipants(id, inviteeEmails, signal) {
      return call(meetingPath(id) + '/participants', {
        method: 'POST', body: command({ inviteeEmails: Array.isArray(inviteeEmails) ? inviteeEmails : [] }), signal,
      });
    },
    denyParticipant(id, uid, signal) {
      return call(meetingPath(id) + '/deny/' + encodeURIComponent(uid), { method: 'POST', body: command({}), signal });
    },
    removeParticipant(id, uid, signal) {
      return call(meetingPath(id) + '/remove/' + encodeURIComponent(uid), { method: 'POST', body: command({}), signal });
    },
    lowerHand(id, uid, signal) {
      return call(meetingPath(id) + '/hands/' + encodeURIComponent(uid) + '/lower', { method: 'POST', body: command({}), signal });
    },
  };
}

export function createMeetingSignalTransport({ getAccountId, workspaceId, meetingId, clientId, request = transport }) {
  const guard = () => {
    if (!workspaceId || !getAccountId()) throw Object.assign(new Error('The workspace changed.'), { status: 409 });
  };
  const path = '/workspaces/' + encodeURIComponent(workspaceId) + '/apps/meetings/' + checkedId(meetingId) + '/signal';
  const client = typeof clientId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(clientId) ? clientId : '';
  if (!client) throw Error('Invalid signal client.');
  return {
    computer: computerWorkspace(),
    async poll(since, signal) {
      guard();
      const query = new URLSearchParams({ client: client });
      if (Number.isSafeInteger(since) && since >= 0) query.set('since', String(since));
      const result = await request(path + '?' + query.toString(), { accountId: getAccountId(), beforeSend: guard, signal });
      guard();
      if (!result || typeof result !== 'object' || !Number.isSafeInteger(result.cursor) || !Array.isArray(result.events)) {
        throw Error('Invalid meeting signal response.');
      }
      return result;
    },
    async post(type, payload = {}, signal) {
      guard();
      if (typeof type !== 'string' || !type) throw Error('Invalid signal event.');
      const result = await request(path, {
        method: 'POST',
        body: { client: client, type, ...(payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}) },
        accountId: getAccountId(), beforeSend: guard, signal,
      });
      guard();
      return result;
    },
  };
}
