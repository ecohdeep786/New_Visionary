import { createAuthTransport } from '../api/firebase/authTransport.js';
import { confirmedScene } from './lessonTutorClient.js';

const request = createAuthTransport({ basePath: '/api/workspaces' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const node = /^[A-Za-z0-9_:.~-]{1,600}$/;
const workspace = /^[A-Za-z0-9:._-]{1,128}$/;
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const counter = value => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
const unconfirmed = () => Object.assign(new Error('Your saved conversation could not be confirmed.'), { status: 503 });
const reference = value => typeof value === 'string' && uuid.test(value);
const runStates = ['pending', 'running', 'completed', 'failed', 'cancelled'];
const clipStates = ['queued', 'running', 'ready', 'failed', 'discarded', 'applied'];
export const guideClipSeconds = 15;
export const guideClipPacketBytes = 640;
export const guideClipMinimumBytes = 6400;
export const guideClipConsent = 'guide-clip-v1';
export const guideHistoryFilters = ['all', 'general', 'lesson', 'curriculum', 'classwork', 'career'];
const historyCursor = value => typeof value === 'string' && value.length === 61 && value[24] === '~' &&
  timestamp(value.slice(0, 24)) && reference(value.slice(25));
const positive = value => counter(value) && value > 0;
const positionNumber = value => counter(value) && value <= 1000000;
const boundedText = (value, maximum) => typeof value === 'string' && value.trim() && value.length <= maximum;

function citation(source) {
  if (!source || typeof source.id !== 'string' || !node.test(source.id) || !boundedText(source.title, 300) ||
      !boundedText(source.url, 2048)) return false;
  try {
    const url = new URL(source.url);
    return url.protocol === 'https:' && !url.username && !url.password && url.href === source.url;
  } catch {
    return false;
  }
}

function turnCards(turn) {
  return turn.cards === undefined || turn.role === 'guide' && turn.origin === 'server' && reference(turn.runId) &&
    Array.isArray(turn.cards) && turn.cards.length > 0 && turn.cards.length <= 6 &&
    turn.cards.every(card => boundedText(card?.title, 240) && boundedText(card?.text, 2200) && confirmedAttachment(card.attachment)) &&
    Array.isArray(turn.sources) && turn.sources.length <= 4 && turn.sources.every(citation);
}

function confirmedAttachment(attachment) {
  if (attachment === undefined) return true;
  if (attachment?.kind === 'equation') return boundedText(attachment.text, 1200);
  if (attachment?.kind === 'code') return boundedText(attachment.text, 2400) &&
    typeof attachment.language === 'string' && /^[a-zA-Z0-9+#.-]{1,30}$/.test(attachment.language);
  if (attachment?.kind !== 'scene') return false;
  try { return Boolean(confirmedScene(attachment.scene)); } catch { return false; }
}

export const guideHistoryKey = (uid, workspaceId, { archived, after, filter, resume, search }) =>
  ['account', uid, 'guide-history', workspaceId, archived, after, filter, resume, search];
export const guideConversationKey = (uid, workspaceId, id, before = null) =>
  ['account', uid, 'guide-conversation', workspaceId, id, ...(before === null ? [] : [before])];
export const guideAccessLost = error => [401, 403, 404].includes(error?.status);

export function guideSearch(value) {
  return value.normalize('NFC').replace(/[\p{Cc}\p{Surrogate}]/gu, '').trim().slice(0, 120).replace(/\p{Surrogate}/gu, '').trimEnd();
}

export function guideSelection(search) {
  const id = search.get('conversation');
  const cursor = search.get('before');
  const before = id && cursor && /^[1-9][0-9]{0,9}$/.test(cursor) && counter(Number(cursor)) ? Number(cursor) : null;
  const filter = search.get('filter');
  const after = search.get('after');
  return { id, archived: search.get('archived') === '1', after: historyCursor(after) ? after : null,
    q: '', search: search.get('search') === '1', filter: guideHistoryFilters.includes(filter) ? filter : 'all',
    learning: search.get('learning'), before,
    resume: !['conversation','archived','after','search','filter','learning','curriculum','rehearsal','before','history'].some(key => search.has(key)) };
}

export function resolvedGuideSelection(scope, list) {
  if (!scope.resume) return scope.search ? { ...scope, q: list?.view?.position.q ?? '' } : scope;
  const position = list?.view?.revision ? list.view.position : null;
  if (!position) return { ...scope, id: list?.items[0]?.id ?? null };
  const { q, filter, archived, after, before, conversationId } = position;
  return { ...scope, q, search: Boolean(q), filter, archived, after, before, id: conversationId };
}

export function guidePath({ id, archived, after, search, filter, learning, before } = {}) {
  const params = new URLSearchParams({ ...(id && { conversation: id }), ...(archived && { archived: '1' }),
    ...(after && { after }), ...(search && { search: '1' }), ...(filter && filter !== 'all' && { filter }),
    ...(learning && { learning }), ...(before && { before: String(before) }) });
  if (!params.size) params.set('history', '1');
  return '/dashboard/ask?' + params;
}

function modelView(value) {
  const { runId, cardIndex, mode, camera, hotspot } = value ?? {};
  const inRange = (input, min, max) => Number.isSafeInteger(input) && input >= min && input <= max;
  if (!reference(runId) || !inRange(cardIndex, 0, 5) || !['text', 'model'].includes(mode) ||
      camera !== null && (!inRange(camera?.yaw, 0, 360) || !inRange(camera?.pitch, -75, 75) || !inRange(camera?.zoom, 60, 180)) ||
      hotspot !== null && (typeof hotspot !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(hotspot))) throw unconfirmed();
  return { runId, cardIndex, mode, camera: camera && { yaw: camera.yaw, pitch: camera.pitch, zoom: camera.zoom }, hotspot };
}

function viewed(value) {
  if (!counter(value?.revision) || !value.position || typeof value.position !== 'object') throw unconfirmed();
  const { q, filter, archived, after, conversationId, before, anchor, offset, listScroll, modelView: model } = value.position;
  if (typeof q !== 'string' || guideSearch(q) !== q || !guideHistoryFilters.includes(filter) ||
      typeof archived !== 'boolean' || after !== null && !historyCursor(after) ||
      conversationId !== null && !reference(conversationId) || before !== null && !positive(before) ||
      anchor !== null && !positive(anchor) || !positionNumber(offset) || !positionNumber(listScroll) ||
      !conversationId && (before !== null || anchor !== null || model !== undefined) || anchor === null && offset !== 0 ||
      before !== null && anchor !== null && anchor >= before) throw unconfirmed();
  return { revision: value.revision, position: { q, filter, archived, after, conversationId, before, anchor, offset, listScroll,
    ...(model !== undefined && { modelView: modelView(model) }) } };
}

function historyItem(item) {
  if (!reference(item?.id) || typeof item.hasContext !== 'boolean' || !timestamp(item.createdAt) ||
      !timestamp(item.updatedAt) || (item.archivedAt !== null && !timestamp(item.archivedAt)) ||
      (item.titleRevision !== undefined && !counter(item.titleRevision)) ||
      (item.contextKind !== undefined && item.contextKind !== null && !guideHistoryFilters.slice(2).includes(item.contextKind)) ||
      (item.title !== undefined && (typeof item.title !== 'string' || !item.title.trim() || item.title.length > 180))) throw unconfirmed();
  return item;
}

function draftRecord(draft) {
  if (!draft || typeof draft.text !== 'string' || draft.text.length > 4000 || !counter(draft.revision) ||
      draft.revision < 1 || !timestamp(draft.updatedAt) || !counter(draft.selectionStart) || !counter(draft.selectionEnd) ||
      draft.selectionStart > draft.selectionEnd || draft.selectionEnd > draft.text.length ||
      !counter(draft.scrollTop) || draft.scrollTop > 1000000) throw unconfirmed();
  return draft;
}

function clipRecord(clip) {
  if (!reference(clip?.id) || !clipStates.includes(clip.status) || !timestamp(clip.createdAt) || !timestamp(clip.updatedAt) ||
      (clip.status === 'ready' ? !boundedText(clip.transcript, 2000) : clip.transcript !== null)) throw unconfirmed();
  return clip;
}

function clipState(voiceClips) {
  if (!['ready', 'degraded', 'awaiting_model_runtime'].includes(voiceClips?.state) ||
      (voiceClips.state === 'ready' ? !boundedText(voiceClips.adapterVersion, 80) : voiceClips.adapterVersion !== null)) throw unconfirmed();
  return { state: voiceClips.state, clip: voiceClips.clip === null ? null : clipRecord(voiceClips.clip) };
}

function conversationContext(value) {
  if (value?.kind === 'career') {
    if (!reference(value.id) || value.state !== 'unavailable' && (value.state !== 'ready' ||
        !boundedText(value.title, 180) || typeof value.sourceRevision !== 'string' ||
        !/^[a-f0-9]{64}$/.test(value.sourceRevision))) throw unconfirmed();
    return value;
  }
  if (value === null || value?.state === 'unavailable') return value;
  if (value?.kind === 'classwork') {
    if (value.state !== 'ready' || !reference(value.id) || !reference(value.classId) || !reference(value.assignmentId) ||
        !counter(value.assignmentVersion) || value.assignmentVersion < 1 || String(value.assignmentVersion) !== value.sourceRevision ||
        typeof value.title !== 'string' || !value.title || value.title.length > 180 || typeof value.historical !== 'boolean' ||
        (value.curriculum !== null && (value.curriculum?.status !== 'unavailable' && (value.curriculum?.status !== 'ready' ||
          typeof value.curriculum.title !== 'string' || !value.curriculum.title || value.curriculum.title.length > 600)))) throw unconfirmed();
    return value;
  }
  if (value?.state !== 'ready' || !['lesson', 'curriculum'].includes(value.kind) ||
      typeof value.id !== 'string' || !(value.kind === 'lesson' ? reference(value.id) : node.test(value.id)) ||
      typeof value.title !== 'string' || !value.title || value.title.length > 600 ||
      typeof value.sourceRevision !== 'string' || !value.sourceRevision) throw unconfirmed();
  return value;
}

export function guideClient(uid, workspaceId, currentAccount, transport = request) {
  const guide = '/' + encodeURIComponent(workspaceId) + '/guide';
  const base = guide + '/conversations';
  const guard = () => {
    if (!uid || currentAccount() !== uid) throw Object.assign(new Error('The signed-in account changed.'), { status: 401 });
    if (typeof workspaceId !== 'string' || !workspace.test(workspaceId)) throw unconfirmed();
  };
  const conversationPath = id => {
    if (!reference(id)) throw Object.assign(new Error('Invalid conversation reference.'), { status: 404 });
    return base + '/' + id;
  };
  async function send(path, signal, body) {
    guard();
    const reply = await transport(path, { accountId: uid, signal, beforeSend: guard, ...(body !== undefined && { method: 'POST', body }) });
    signal?.throwIfAborted();
    guard();
    if (reply?.version !== 1 || reply.uid !== uid || reply.workspaceId !== workspaceId) throw unconfirmed();
    return reply;
  }
  async function write(path, id, command, kind, revision, signal) {
    const reply = await send(path, signal, { version: 1, ...command });
    if (reply.conversationId !== id || reply.commandId !== command.commandId || reply.kind !== kind ||
        reply.revision !== revision || typeof reply.replayed !== 'boolean') throw unconfirmed();
    return reply;
  }
  return {
    async list({ after, archived, search, filter, resume } = {}, signal) {
      const params = new URLSearchParams(resume ? { resume: '1' } : {
        ...(after && { after }), ...(archived && { archived: '1' }), ...(search && { search: '1' }), ...(filter && filter !== 'all' && { filter }),
      });
      const reply = await send(base + (params.size ? '?' + params : ''), signal);
      const capabilities = reply.intelligence?.capabilities;
      if (!Array.isArray(reply.items) || reply.items.length > 20 ||
          (reply.nextCursor !== null && (typeof reply.nextCursor !== 'string' || reply.nextCursor.length !== 61)) ||
          reply.intelligence?.version !== 1 || !Array.isArray(capabilities) || capabilities.length !== 5 ||
          capabilities.some(item => !['ask', 'tutor', 'voice', 'practice', 'build'].includes(item?.capability) ||
            !['ready', 'awaiting_model_runtime', 'degraded'].includes(item.state) ||
            (item.state === 'ready' ? typeof item.adapterVersion !== 'string' : item.adapterVersion !== null)) ||
          new Set(capabilities.map(item => item.capability)).size !== 5) throw unconfirmed();
      return { items: reply.items.map(historyItem), nextCursor: reply.nextCursor, capabilities,
        view: reply.view === undefined ? null : viewed(reply.view) };
    },
    async detail(id, signal, before = null) {
      const reply = await send(conversationPath(id) + (before ? '?before=' + before : ''), signal);
      const conversation = historyItem(reply.conversation);
      if (conversation.id !== id || !Array.isArray(reply.turns) || reply.turns.length > 20 ||
          reply.turns.some((turn, index) => !counter(turn?.sequence) || turn.sequence < 1 ||
            (index > 0 && turn.sequence <= reply.turns[index - 1].sequence) || !['user', 'guide'].includes(turn.role) ||
            typeof turn.text !== 'string' || turn.text.length > 12000 ||
            !turnCards(turn) ||
            (turn.origin !== undefined && !['server', 'device'].includes(turn.origin)) ||
            (turn.origin === 'device' && (turn.runId !== null || !Array.isArray(turn.sources) || turn.sources.length ||
              !timestamp(turn.createdAt)))) ||
          (reply.before !== null && (!counter(reply.before) || reply.before !== reply.turns[0]?.sequence)) ||
          (reply.run !== null && (!reference(reply.run?.id) || !runStates.includes(reply.run.status) ||
            typeof reply.run.adapterVersion !== 'string' || !timestamp(reply.run.updatedAt) ||
            (reply.run.draftRevision != null && !positive(reply.run.draftRevision)) ||
            (reply.run.cancelling !== undefined && (reply.run.cancelling !== true || !['pending','running'].includes(reply.run.status)))))) throw unconfirmed();
      return { conversation, draft: reply.draft === null ? null : draftRecord(reply.draft), context: conversationContext(reply.context),
        turns: reply.turns, before: reply.before, run: reply.run,
        ...(reply.voiceClips !== undefined && { voiceClips: clipState(reply.voiceClips) }) };
    },
    create(command, signal) { return write(base, command.conversationId, command, 'guide.conversation.created', 1, signal); },
    save(id, command, signal) {
      return write(conversationPath(id) + '/draft', id, command, 'guide.draft.saved', command.expectedRevision + 1, signal);
    },
    archive(id, command, signal) {
      return write(conversationPath(id) + '/archive', id, command, 'guide.conversation.archived', Math.max(1, command.expectedRevision), signal);
    },
    rename(id, command, signal) {
      return write(conversationPath(id) + '/title', id, command, 'guide.conversation.renamed', command.expectedRevision + 1, signal);
    },
    async uploadClip(conversationId, clipId, audio, signal) {
      guard();
      if (!reference(conversationId) || !reference(clipId) || audio.size < guideClipMinimumBytes ||
          audio.size > guideClipSeconds * 32000 || audio.size % guideClipPacketBytes) throw unconfirmed();
      const query = new URLSearchParams({ conversationId, clipId, bytes: String(audio.size), consent: guideClipConsent });
      const reply = await transport(guide + '/transcriptions?' + query, {
        accountId: uid, signal, beforeSend: guard, method: 'POST', bytes: audio,
      });
      signal?.throwIfAborted();
      guard();
      if (reply?.version !== 1 || reply.uid !== uid || reply.workspaceId !== workspaceId ||
          reply.conversationId !== conversationId || reply.clip?.id !== clipId || typeof reply.replayed !== 'boolean') throw unconfirmed();
      return clipRecord(reply.clip);
    },
    async reviewClip(conversationId, clipId, command, signal) {
      if (!reference(conversationId) || !reference(clipId)) throw unconfirmed();
      const revision = command.decision === 'apply' ? command.expectedRevision + 1 : 1;
      const reply = await write(guide + '/transcriptions/' + clipId + '/review', conversationId,
        { ...command, conversationId }, 'guide.clip.' + command.decision, revision, signal);
      if (reply.clipId !== clipId) throw unconfirmed();
      return reply;
    },
    async submit(id, command, signal) {
      const reply = await write(conversationPath(id) + '/turns', id, command, 'guide.turn.submitted', command.expectedRevision, signal);
      if (!reference(reply.runId) || reply.runId !== (command.retryRunId ?? command.commandId)) throw unconfirmed();
      return reply;
    },
    async cancelRun(conversationId, runId, command, signal) {
      if (!reference(runId)) throw unconfirmed();
      const reply = await write(guide + '/runs/' + runId + '/cancel', conversationId, command, 'guide.run.cancelled', 1, signal);
      if (reply.runId !== runId) throw unconfirmed();
      return reply;
    },
    async readView(signal) { return viewed((await send(guide + '/view', signal)).view); },
    saveView(command, signal) {
      return write(guide + '/view', null, command, 'guide.view.saved', command.expectedRevision + 1, signal);
    },
  };
}
