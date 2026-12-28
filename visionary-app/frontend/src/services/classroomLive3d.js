import { exampleContent, exampleModels } from '../lib/chapterExamples.js';
import { lessonFrames } from '../lib/visualLesson.js';
import { classroomId, classroomRole } from './classroomClient.js';

const protocol = 'visionary-classroom-3d-v1';
// The final live step opens a private class question after the regular frames.
const lastFrame = new Map(exampleModels.map(model => [
  model, lessonFrames(model, exampleContent(model, 'en'), 'en').length,
]));
const fields = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === keys;
const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const equalScene = (a, b) => a && b && a.model === b.model && a.frame === b.frame &&
  a.yaw === b.yaw && a.pitch === b.pitch && a.zoom === b.zoom;

// There is deliberately no free text on this channel. Only the authored
// model, its step and a camera pose are shared, including on reconnect.
function scene(value, outgoing = false) {
  if (!fields(value, 'frame,model,pitch,yaw,zoom')) return null;
  const { model, frame, pitch, zoom } = value;
  let { yaw } = value;
  if (outgoing && Number.isFinite(yaw) && Math.abs(yaw) > Math.PI) yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  if (!lastFrame.has(model) || !Number.isInteger(frame) || frame < 0 || frame > lastFrame.get(model) ||
      !inRange(yaw, -Math.PI, Math.PI) || !inRange(pitch, -1.42, 1.42) || !inRange(zoom, .69, 2.2)) return null;
  return { model, frame, yaw, pitch, zoom };
}

function readRoom(data, teacher) {
  if (typeof data !== 'string' || data.length > 1024) return null;
  let value;
  try { value = JSON.parse(data); } catch { return null; }
  if (!fields(value, 'controlling,revision,scene,sessionId,type') || value.type !== 'room') return null;
  const { sessionId, revision, controlling } = value;
  if (!Number.isSafeInteger(revision) || revision < 0 || typeof controlling !== 'boolean' ||
      (controlling && !teacher)) return null;
  if (sessionId === null) return !controlling && value.scene === null
    ? { sessionId, revision, controlling, scene: null } : null;
  const pose = scene(value.scene);
  return revision > 0 && classroomId(sessionId) && pose ? { sessionId, revision, controlling, scene: pose } : null;
}

const backoff = [300, 750, 1500, 3000, 6000, 10000];
const sendInterval = 50;
const controllerGrace = 12000;

// One store per account, workspace, role and class. Only subscribers can open a
// socket. An old connection can never deliver an event to its replacement.
export function classroomLive3d({ scope, classId, getProfile, storage,
  createSocket = (url, subprotocol) => new WebSocket(url, subprotocol),
  origin = globalThis.location?.origin, now = () => performance.now() }) {
  const { personId, workspaceId, role } = scope;
  const teacher = classroomRole(role) === 'teacher';
  const listeners = new Set();
  let state = { status: 'connecting', room: null };
  let socket, reconnect, timeout, expiry, throttle;
  let room, held, ending, latest, sent;
  let lastPublic = null;
  let retries = 0, resumedAt = -1, lastSent = -Infinity, starting = false;

  function publish(status, current = null) {
    if (state.status === status && state.room === current) return;
    state = { status, room: current };
    for (const notify of listeners) notify();
  }
  function authorized() {
    const profile = getProfile();
    return typeof personId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(personId) && !/^__.*__$/.test(personId) &&
      typeof workspaceId === 'string' && /^[A-Za-z0-9_:~-]{1,160}$/.test(workspaceId) && classroomId(classId) &&
      classroomRole(role) && profile?.id === personId && profile.identity === role;
  }
  function disconnect() {
    clearTimeout(reconnect);
    clearTimeout(timeout);
    clearTimeout(throttle);
    reconnect = timeout = throttle = null;
    const previous = socket;
    socket = room = sent = null;
    starting = false;
    lastSent = -Infinity;
    resumedAt = -1;
    previous?.close();
  }
  function release() {
    clearTimeout(expiry);
    held = latest = null;
  }
  function stop(status = 'unavailable') {
    disconnect();
    release();
    ending = null;
    lastPublic = null;
    publish(status);
  }
  function lost() {
    if (!authorized() || retries >= backoff.length) return stop();
    // Keep only our own presentation during a brief failure. A viewer must
    // receive fresh authorization and a new snapshot before seeing anything.
    if (room?.controlling && !held && !ending) {
      held = room;
      expiry = setTimeout(() => {
        release();
        if (room) publish('online', room);
        else publish('retrying');
      }, controllerGrace);
    }
    disconnect();
    publish('retrying', held);
    reconnect = setTimeout(connect, backoff[retries++]);
  }
  function watch(ms) {
    clearTimeout(timeout);
    timeout = setTimeout(lost, ms);
  }
  function send(value) {
    if (!authorized()) { stop(); return false; }
    try {
      if (socket?.readyState === 1 && socket.bufferedAmount < 16384) {
        socket.send(JSON.stringify(value));
        return true;
      }
    } catch { /* Rejoin with a fresh authoritative snapshot. */ }
    lost();
    return false;
  }
  function flush() {
    throttle = null;
    if (!room?.controlling || ending || !latest || equalScene(latest, sent)) return;
    const wait = sendInterval - (now() - lastSent);
    if (wait > 0) {
      throttle = setTimeout(flush, Math.ceil(wait));
      return;
    }
    if (send({ type: 'move', sessionId: room.sessionId, scene: latest })) {
      sent = latest;
      lastSent = now();
    }
  }
  function receive(data) {
    const next = readRoom(data, teacher);
    if (!next || !authorized()) return stop();
    // Reauthorization snapshots double as a heartbeat on a paused lesson.
    watch(32000);
    if (room && next.revision <= room.revision) return;
    const first = !room;
    room = next;
    if (!teacher && room.scene) {
      const { model, frame } = room.scene;
      // Keep the shared demonstration, even while the viewer is exploring
      // independently. The question screen has no public answer or controls.
      if (frame < lastFrame.get(model)) lastPublic = { id: room.sessionId, scene: room.scene };
      else if (room.sessionId !== lastPublic?.id) lastPublic = { id: room.sessionId, scene: { ...room.scene, frame: 0 } };
    }
    retries = 0;
    starting = false;
    if (ending && ending !== room.sessionId) ending = null;
    if (ending) {
      if (first) send({ type: 'end', sessionId: ending });
      return;
    }
    if (held && held.sessionId === room.sessionId && !room.controlling) {
      // A replacement may arrive before the old socket times out. The hub
      // announces a higher revision when the previous controller leaves.
      if (resumedAt < room.revision) {
        resumedAt = room.revision;
        send({ type: 'resume', sessionId: room.sessionId });
      }
      return;
    }
    if (held && held.sessionId === room.sessionId && room.controlling) {
      clearTimeout(expiry);
      held = null;
      sent = room.scene;
      flush();
      if (!room) return;
    } else if (!room.controlling) {
      release();
      clearTimeout(throttle);
      throttle = sent = null;
    } else if (!sent) sent = room.scene;
    publish('online', room);
  }
  function connect() {
    clearTimeout(reconnect);
    reconnect = null;
    if (!listeners.size) return;
    if (!authorized() || !/^https?:\/\//.test(origin)) return stop();
    const path = '/api/workspaces/' + encodeURIComponent(workspaceId) + '/classes/' + classId + '/live-3d';
    let channel;
    try { channel = createSocket(origin.replace(/^http/, 'ws') + path, protocol); }
    catch { return stop(); }
    socket = channel;
    watch(15000);
    channel.onopen = () => {
      if (socket !== channel) return;
      if (channel.protocol !== protocol) return stop();
      send({ type: 'hello', accountId: personId });
    };
    channel.onmessage = event => { if (socket === channel) receive(event.data); };
    channel.onclose = event => {
      if (socket !== channel) return;
      if ([1001, 1006, 1011, 1012, 1013].includes(event.code)) lost();
      else stop();
    };
  }
  function start(value) {
    const pose = scene(value, true);
    if (!teacher || !room || room.sessionId || starting || !pose) return false;
    starting = true;
    return send({ type: 'start', scene: pose });
  }
  function move(value) {
    const pose = scene(value, true);
    const owner = held || room;
    if (!teacher || !owner?.controlling || ending || !pose || pose.model !== owner.scene.model) return false;
    if (!authorized()) { stop(); return false; }
    latest = pose;
    if (!throttle && !held) flush();
    return true;
  }
  function end() {
    const sessionId = (held || room)?.sessionId;
    if (!teacher || !sessionId || ending) return false;
    if (!authorized()) { stop(); return false; }
    ending = sessionId;
    release();
    clearTimeout(throttle);
    throttle = null;
    if (!room) { publish('retrying'); return true; }
    return send({ type: 'end', sessionId });
  }
  function retry() {
    if (!listeners.size || socket) return;
    retries = 0;
    if (!held) publish('connecting');
    connect();
  }
  function leave() {
    if (room?.controlling) end();
    stop('connecting');
    retries = 0;
  }
  function subscribe(notify) {
    listeners.add(notify);
    if (listeners.size === 1) connect();
    return () => {
      if (listeners.delete(notify) && !listeners.size) leave();
    };
  }
  function reviewScene(id) {
    return authorized() && !teacher && state.status === 'online' && id && lastPublic?.id === id
      ? { ...lastPublic.scene } : null;
  }
  async function savedLesson(action = 'read', id) {
    const allowed = () => !teacher && state.status === 'online' && authorized();
    if (!allowed()) throw Error('Lesson unavailable');
    const scopeBytes = new TextEncoder().encode(JSON.stringify([personId, workspaceId, role, classId]));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', scopeBytes));
    const key = 'visionary.lesson.v1.' + Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
    if (!allowed()) throw Error('Lesson unavailable');
    const device = storage ?? globalThis.localStorage;
    if (action === 'remove') {
      device.removeItem(key);
      return null;
    }
    if (action === 'save') {
      const value = reviewScene(id);
      if (!value || room?.sessionId) throw Error('Lesson unavailable');
      device.setItem(key, JSON.stringify(value));
      return value;
    }
    const raw = device.getItem(key);
    if (!raw || raw.length > 512) return null;
    try {
      const pose = scene(JSON.parse(raw));
      return pose && pose.frame < lastFrame.get(pose.model) ? pose : null;
    } catch { return null; }
  }
  return { subscribe, snapshot: () => state, start, move, end, retry, leave, reviewScene, savedLesson };
}
