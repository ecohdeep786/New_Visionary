import { createAuthTransport } from '@/api/firebase/authTransport';

const request = createAuthTransport({ basePath: '/api/workspaces' });
const session = /^(?:guide|lesson)-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const workspace = /^[A-Za-z0-9:._-]{1,128}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const voiceProtocol = 'visionary.voice.v1';
export const voiceConsentPolicy = 'foreground-voice-v1';
export const voiceScopeKey = (uid, workspaceId, sessionId) => ['account', uid, 'live-voice', workspaceId, sessionId];
const modes = ['text', 'hands_free', 'push_to_talk', 'paused'];
const statuses = ['pending', 'thinking', 'speaking', 'interrupted', 'finished', 'failed'];
const invalid = () => Object.assign(Error('Live voice state could not be confirmed.'), { status: 503 });
const validTime = time => Number.isSafeInteger(time) && time >= 0;

function preference(value) {
  if (!value || !modes.includes(value.mode) || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      typeof value.consented !== 'boolean' || (value.mode !== 'text') !== value.consented ||
      (value.revision === 0 ? value.updatedAt !== null : !validTime(value.updatedAt))) throw invalid();
  return value;
}

export function confirmedVoiceTurn(value) {
  if (value === null) return null;
  if (!value || !uuid.test(value.id) || !statuses.includes(value.status) || !Number.isInteger(value.segment) ||
      value.segment < 0 || value.segment > 21 || !validTime(value.createdAt) ||
      value.input !== null && (typeof value.input !== 'string' || !value.input.trim() || new TextEncoder().encode(value.input).length > 2000) ||
      value.status === 'pending' && !value.input) throw invalid();
  return { id: value.id, status: value.status, segment: value.segment, createdAt: value.createdAt, input: value.input };
}

export function liveVoiceClient(uid, workspaceId, sessionId, currentAccount, transport = request) {
  function guard() {
    if (!uid || currentAccount() !== uid) throw Object.assign(Error('The signed-in account changed.'), { status: 401 });
    if (!workspace.test(workspaceId) || !session.test(sessionId)) throw invalid();
  }
  const path = '/' + encodeURIComponent(workspaceId) + '/voice/sessions/' + encodeURIComponent(sessionId);
  async function send(suffix, options) {
    guard();
    const reply = await transport(path + suffix, { ...options, accountId: uid, beforeSend: guard });
    guard();
    if (reply?.version !== 1 || reply.uid !== uid || reply.workspaceId !== workspaceId || reply.sessionId !== sessionId) throw invalid();
    return reply;
  }
  return {
    async read(signal) {
      const reply = await send('', { signal });
      if (reply.policy !== voiceConsentPolicy || !['ready', 'degraded', 'awaiting_model_runtime'].includes(reply.runtime)) throw invalid();
      return { runtime: reply.runtime, preference: preference(reply.preference), turn: confirmedVoiceTurn(reply.turn) };
    },
    async saveMode(command, signal) {
      const reply = await send('/mode', { method: 'POST', body: command, signal });
      const saved = preference(reply.preference);
      if (saved.revision !== command.expectedRevision + 1 || saved.mode !== command.mode) throw invalid();
      return saved;
    },
    async ticket(signal) {
      const reply = await send('/connect', { method: 'POST', body: { version: 1 }, signal });
      if (typeof reply.ticket !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(reply.ticket) || !validTime(reply.expiresAt)) throw invalid();
      return reply.ticket;
    },
    socket(ticket) {
      guard();
      return new WebSocket(window.location.origin.replace(/^http/, 'ws') + '/api/workspaces' + path, [voiceProtocol, 'ticket.' + ticket]);
    },
  };
}
