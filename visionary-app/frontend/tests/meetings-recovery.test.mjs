import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createServer } from 'vite';
import { meetingParticipationAllowed, meetingPollInterval, meetingExitTarget, meetingRetryAt } from '../src/lib/meetingFormat.js';
import { MeetingMediaSession, MeetingSignalChannel } from '../src/lib/meetingMedia.js';

class FakeStream {
  constructor(tracks = []) { this.tracks = tracks; }
  getTracks() { return [...this.tracks]; }
  getAudioTracks() { return this.tracks.filter(track => track.kind === 'audio'); }
  getVideoTracks() { return this.tracks.filter(track => track.kind === 'video'); }
  addTrack(track) { this.tracks.push(track); }
  removeTrack(track) { this.tracks = this.tracks.filter(item => item !== track); }
}
const fakeTrack = kind => ({ kind, readyState: 'live', addEventListener() {}, stop() { this.readyState = 'ended'; } });
function mockGlobal(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  });
}
function session(t, mediaDevices, settings = {}) {
  mockGlobal(t, 'navigator', { mediaDevices });
  mockGlobal(t, 'MediaStream', FakeStream);
  mockGlobal(t, 'RTCPeerConnection', class {});
  const room = new MeetingMediaSession({
    meeting: { id: 'room' }, uid: 'guest',
    settings: { microphoneOn: true, cameraOn: true, captionsOn: true },
    createSignalTransport: () => ({ poll: async () => new Promise(() => {}), post: async () => {} }),
    ...settings,
  });
  t.after(() => room.stop());
  return room;
}

test('admitted personal guests can interact without switching into the host workspace', () => {
  const workspace = { id: 'mine', isPersonal: true, role: 'OWNER' };
  const guest = { uid: 'guest', state: 'joined', role: 'participant' };
  const room = { workspaceId: 'theirs', hostUid: 'teacher', host: false, status: 'active', participants: [guest] };
  const allowed = (values = {}, scope = workspace) => meetingParticipationAllowed({ ...room, ...values }, 'guest', scope);
  assert.equal(allowed(), true);
  assert.equal(allowed({}, { ...workspace, isPersonal: false }), false);
  assert.equal(allowed({}, { ...workspace, role: 'MEMBER' }), false);
  assert.equal(allowed({ host: true }), false);
  assert.equal(allowed({ status: 'ended' }), false);
  assert.equal(allowed({ participants: [] }), false);
  assert.equal(allowed({ workspaceId: 'mine', host: true, hostUid: 'guest' }), true);
  for (const state of ['invited', 'waiting', 'removed', 'denied', 'left']) {
    assert.equal(allowed({ participants: [{ ...guest, state }] }), false);
  }
});

test('saved settings and selecting an inactive input do not request capture on arrival or reconnect', async t => {
  let calls = 0;
  const room = session(t, { getUserMedia: () => { calls++; throw Error('unexpected'); } });
  await room.start();
  await room.switchDevice('audioinput', 'mic');
  await room.switchDevice('videoinput', 'camera');
  await room.setResolution('720p');
  assert.equal(room.snapshot.micOn, false);
  assert.equal(room.snapshot.cameraOn, false);
  assert.equal(room.snapshot.captionsOn, false);
  assert.equal(calls, 0);
  const source = readFileSync(new URL('../src/pages/dashboard/WorkspaceMeetings.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /requestInitial\(|settings(?:Ref\.current)?\.(?:cameraOn|microphoneOn)/);
  assert.match(source, /initialMediaPrefsRef\.current\?\.meetingId === meeting\.id/);
  assert.match(source, /pendingInvite \|\| detailQuery\.isError \? null : detailQuery\.data/);
});

function captionFixture(t) {
  const recognizers = [], outbound = [], visible = [];
  mockGlobal(t, 'SpeechRecognition', class {
    constructor() { this.starts = []; recognizers.push(this); }
    start(track) { this.starts.push(track); }
    abort() { this.aborted = true; }
  });
  const room = session(t, { getUserMedia: async () => {
    const audio = Object.assign(new EventTarget(), fakeTrack('audio'));
    delete audio.addEventListener;
    return new FakeStream([audio]);
  } }, { onCaption: event => visible.push(event.text) });
  room.channel = { async send(kind, body) { if (kind === 'caption') outbound.push(body.text); }, close() {} };
  const speech = text => ({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
  return { room, recognizers, outbound, visible, speech };
}

test('reading captions on muted entry never captures audio, and host or self mute discards pending speech', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { room, recognizers, outbound, visible, speech } = captionFixture(t);
  assert.equal(room.setCaptions(true, 'en-US'), true);
  assert.equal(recognizers.length, 0);
  room.handleSignal({ type: 'caption', from: 'peer', uid: 'host', text: 'From host', final: true });
  assert.deepEqual(visible, ['From host']);
  for (const action of ['mute', 'mute-all', 'self']) {
    await room.setMicEnabled(true);
    const rec = recognizers.at(-1);
    const late = rec.onresult;
    assert.deepEqual(rec.starts, [room.currentAudioTrack()]);
    late(speech(action));
    rec.onend();
    if (action === 'self') await room.setMicEnabled(false);
    else room.handleSignal({ type: 'control', targetUid: 'guest', uid: 'host', action });
    assert.equal(rec.aborted, true);
    assert.equal(room.snapshot.captionsOn, true);
    t.mock.timers.tick(500);
    assert.equal(rec.starts.length, 1);
    late(speech('private'));
  }
  assert.deepEqual(outbound, ['mute', 'mute-all', 'self']);
  assert.deepEqual(visible, ['From host', ...outbound]);
});

test('captions follow live input through device mute, replacement, input loss and language changes', async t => {
  const { room, recognizers, outbound, visible, speech } = captionFixture(t);
  await room.setMicEnabled(true);
  room.setCaptions(true);
  const mic = room.currentAudioTrack();
  const late = recognizers[0].onresult;
  mic.muted = true;
  mic.dispatchEvent(new Event('mute'));
  assert.equal(recognizers[0].aborted, true);
  mic.muted = false;
  mic.dispatchEvent(new Event('unmute'));
  assert.equal(recognizers[1].starts[0], mic);
  late(speech('stale'));
  await room.switchDevice('audioinput', 'new-microphone');
  assert.equal(recognizers[1].aborted, true);
  const next = room.currentAudioTrack();
  assert.notEqual(next, mic);
  assert.equal(recognizers[2].starts[0], next);
  room.setCaptions(true, 'hi-IN');
  const current = recognizers[3];
  assert.equal(recognizers[2].aborted, true);
  assert.equal(current.lang, 'hi-IN');
  assert.equal(current.starts[0], next);
  const result = current.onresult;
  result(speech('confirmed'));
  next.stop();
  result(speech('lost'));
  next.dispatchEvent(new Event('ended'));
  assert.equal(current.aborted, true);
  await room.setMicEnabled(true);
  assert.equal(recognizers.length, 5);
  result(speech('delayed'));
  room.setCaptions(false);
  assert.equal(recognizers[4].aborted, true);
  room.stop();
  assert.equal(room.setCaptions(true), false);
  assert.deepEqual(outbound, ['confirmed']);
  assert.deepEqual(visible, outbound);
});

test('permission denial leaves both inputs off while signaling remains available', async t => {
  let prompts = 0;
  const room = session(t, { getUserMedia: async () => {
    prompts++;
    throw Object.assign(Error('denied'), { name: 'NotAllowedError' });
  } }, { initialMicOn: true, initialCameraOn: true });
  await room.start();
  assert.equal(prompts, 1);
  assert.equal(room.snapshot.status, 'blocked');
  assert.equal(room.snapshot.micOn, false);
  assert.equal(room.snapshot.cameraOn, false);
  assert.equal(room.channel.started, true);
});

test('a late device grant after leaving closes the stream instead of keeping it active', async t => {
  const capture = Promise.withResolvers();
  const track = fakeTrack('audio');
  const camera = fakeTrack('video');
  const room = session(t, { getUserMedia: () => capture.promise }, { initialMicOn: true, initialCameraOn: true });
  const starting = room.start();
  room.stop();
  capture.resolve(new FakeStream([track, camera]));
  await starting;
  assert.equal(track.readyState, 'ended');
  assert.equal(camera.readyState, 'ended');
  assert.equal(room.localStream.getTracks().length, 0);
  assert.equal(room.channel, null);
});

test('releasing push-to-talk before permission resolves and leaving during a share both release late tracks', async t => {
  const mic = Promise.withResolvers(), display = Promise.withResolvers();
  const audio = fakeTrack('audio'), video = fakeTrack('video');
  const room = session(t, { getUserMedia: () => mic.promise, getDisplayMedia: () => display.promise });
  const talking = room.setMicEnabled(true);
  await room.setMicEnabled(false);
  mic.resolve(new FakeStream([audio]));
  await talking;
  assert.equal(audio.readyState, 'ended');
  assert.equal(room.snapshot.micOn, false);
  const sharing = room.startScreenShare();
  room.stop();
  display.resolve(new FakeStream([video]));
  assert.equal(await sharing, false);
  assert.equal(video.readyState, 'ended');
  assert.equal(room.screenStream, null);
});

test('camera changes, loss and reactivation cannot replace a presentation or reopen a muted camera', async t => {
  const display = fakeTrack('video');
  const room = session(t, {
    getUserMedia: async () => new FakeStream([fakeTrack('video')]),
    getDisplayMedia: async () => new FakeStream([display]),
  });
  const sent = [];
  let offers = 0;
  room.renegotiate = () => { offers++; };
  room.peers.set('peer', {
    client: 'peer', presence: {}, hadRemoteDescription: true,
    pc: { signalingState: 'stable', close() {} },
    videoSender: { async replaceTrack(track) { sent.push(track); } },
  });
  await room.setCameraEnabled(true);
  const first = room.currentVideoTrack();
  assert.equal(sent.at(-1), first);
  assert.equal(await room.startScreenShare(), true);
  assert.equal(first.enabled, false);
  await room.switchDevice('videoinput', 'replacement');
  assert.equal(first.readyState, 'ended');
  await room.setResolution('720p');
  const changed = room.currentVideoTrack();
  assert.equal(changed.enabled, false);
  room.handleTrackEnded('video', first); // A stale event cannot cancel its replacement.
  assert.equal(room.snapshot.cameraOn, true);
  changed.stop();
  room.handleTrackEnded('video', changed);
  assert.equal(room.snapshot.cameraOn, false);
  assert.equal(room.currentVideoTrack(), null);
  await room.setCameraEnabled(true);
  const recovered = room.currentVideoTrack();
  assert.equal(recovered.enabled, false);
  assert.ok(sent.slice(1).length && sent.slice(1).every(track => track === display));
  await room.setCameraEnabled(false);
  await room.stopScreenShare();
  assert.equal(display.readyState, 'ended');
  assert.equal(room.snapshot.cameraOn, false);
  assert.equal(sent.at(-1), recovered);
  assert.equal(recovered.enabled, false);
  await room.setCameraEnabled(true);
  assert.equal(recovered.enabled, true);
  assert.equal(offers, 0, 'Media replacements reuse negotiated senders');
});

test('a rejected presentation replacement cannot leave the previous camera transmitting', async t => {
  const camera = fakeTrack('video');
  const display = fakeTrack('video');
  const messages = [];
  const room = session(t, {
    getUserMedia: async () => new FakeStream([camera]),
    getDisplayMedia: async () => new FakeStream([display]),
  }, { onNotice: message => messages.push(message) });
  await room.setCameraEnabled(true);
  room.peers.set('peer', {
    client: 'peer', presence: {}, pc: { close() {} },
    videoSender: { async replaceTrack(track) { if (track === display) throw Error('Incompatible source'); } },
  });
  await room.startScreenShare();
  assert.equal(camera.enabled, false);
  assert.equal(messages.length, 1);
  await room.stopScreenShare();
  assert.equal(camera.enabled, true);
});

test('a late camera decision cannot reset a newer capture or reactivate a muted one', async t => {
  const pending = [], selected = fakeTrack('video'), stale = fakeTrack('video');
  const room = session(t, { getUserMedia: () => {
    const request = Promise.withResolvers();
    pending.push(request);
    return request.promise;
  } });
  const first = room.setCameraEnabled(true);
  const second = room.setCameraEnabled(true);
  pending[1].resolve(new FakeStream([selected]));
  await second;
  pending[0].reject(new DOMException('Stale denial', 'NotAllowedError'));
  await first;
  assert.equal(room.snapshot.cameraOn, true);
  assert.equal(room.currentVideoTrack(), selected);
  const switching = room.switchDevice('videoinput', 'other');
  await room.setCameraEnabled(false);
  pending[2].resolve(new FakeStream([stale]));
  await switching;
  assert.equal(stale.readyState, 'ended');
  assert.equal(selected.enabled, false);
  assert.equal(room.snapshot.cameraOn, false);
});

test('an old combined denial cannot hide a newly active camera behind a disabled indicator', async t => {
  const first = Promise.withResolvers();
  const camera = fakeTrack('video');
  const room = session(t, { getUserMedia: async ({ audio }) => audio ? first.promise : new FakeStream([camera]) });
  const initial = room.acquireMedia({ audio: true, video: true });
  await room.setCameraEnabled(true);
  first.reject(new DOMException('Stale denial', 'NotAllowedError'));
  await initial;
  assert.equal(room.snapshot.status, 'active');
  assert.equal(room.snapshot.cameraOn, true);
  assert.equal(room.snapshot.micOn, false);
  assert.equal(room.snapshot.videoError, '');
  assert.equal(camera.enabled, true);
});

test('a failed room check never falls back to a browser broadcast, even on a 404', async t => {
  let broadcasts = 0;
  mockGlobal(t, 'BroadcastChannel', class { constructor() { broadcasts++; } });
  for (const status of [401, 403, 404, 409, 410]) {
    const channel = new MeetingSignalChannel({ meetingId: 'room', clientId: 'guest', uid: 'guest',
      transport: { poll: async () => { throw Object.assign(Error('denied'), { status }); } } });
    await channel.start();
    assert.equal(channel.mode, 'closed');
    channel.close();
  }
  assert.equal(broadcasts, 0);
});

test('signaling retries transient failures from the last cursor and aborts the poll on leave', async () => {
  const cursors = [], modes = [];
  let lastSignal;
  const channel = new MeetingSignalChannel({
    meetingId: 'room', clientId: 'guest', uid: 'guest', onStatus: mode => modes.push(mode),
    transport: {
      post: async () => {},
      poll: async (cursor, signal) => {
        cursors.push(cursor);
        if (cursors.length === 1) throw new TypeError('offline');
        if (cursors.length === 2) return { cursor: 4, events: [] };
        lastSignal = signal;
        return new Promise(() => {});
      },
    },
  });
  channel.retry = 1;
  try {
    await channel.start();
    assert.deepEqual(cursors, [null, null, 4]);
    assert.deepEqual(modes, ['room']);
  } finally { channel.close(); }
  assert.equal(lastSignal.aborted, true);
});

test('revocation stops active media and reports an interrupted connection exactly once', async t => {
  const track = fakeTrack('video');
  const closed = Promise.withResolvers();
  let stops = 0;
  const room = session(t, { getUserMedia: async () => new FakeStream([track]) }, {
    initialCameraOn: true,
    createSignalTransport: () => ({
      poll: async cursor => {
        if (cursor === null) return { cursor: 1, events: [] };
        throw Object.assign(Error('access revoked'), { status: 403 });
      },
      post: async () => {},
    }),
    onDisconnected: () => { stops++; closed.resolve(); },
  });
  await room.start();
  await closed.promise;
  assert.equal(track.readyState, 'ended');
  assert.equal(room.stopped, true);
  assert.equal(stops, 1);
});

test('idle calls leave room for actions within the computer verification budget', () => {
  const live = { state: { data: { status: 'active' } } };
  const local = { computer: true, active: true };
  const detail = meetingPollInterval(live, local);
  assert.equal(meetingPollInterval(live, { ...local, list: true }), false);
  assert.equal(meetingPollInterval(live, { list: true }), 15000);
  assert.equal(meetingPollInterval(live), 2500);
  assert.equal(Math.ceil(60000 / detail) + Math.ceil(60000 / 9000), 15);
  assert.equal(meetingPollInterval({ state: { data: { status: 'ended' } } }, local), false);
  for (const list of [false, true]) {
    assert.equal(meetingPollInterval({ state: { error: { status: 429 } } }, { list }), false);
  }
  assert.equal(meetingRetryAt({ status: 429, code: 'computer_files_429' }, 70000), 121500);
  assert.equal(meetingRetryAt({ status: 429, retryAt: 80000 }, 70000), 80000);
  assert.equal(meetingRetryAt({ status: 429 }, 70000), 130000);
  assert.equal(meetingRetryAt({ status: 403 }, 70000), 0);
});

test('failed detail and list reads can preserve only safe exit actions for the current room', () => {
  const host = { uid: 'teacher', role: 'host', state: 'joined' };
  const room = { id: 'room', host: true, hostUid: 'teacher', status: 'active',
    participants: [host, { uid: 'guest', state: 'waiting' }], messages: [{ body: 'private' }] };
  const limited = { status: 429 };
  assert.deepEqual(meetingExitTarget(room, 'room', 'teacher', limited), { id: 'room', host: true });
  assert.deepEqual(meetingExitTarget(room, 'room', 'guest', new TypeError('offline')), { id: 'room', host: false });
  assert.deepEqual(meetingExitTarget({ ...room, host: false }, 'room', 'teacher', limited), { id: 'room', host: false });
  assert.equal(meetingExitTarget(room, 'other', 'teacher', limited), null);
  assert.equal(meetingExitTarget(room, 'room', 'stranger', limited), null);
  assert.equal(meetingExitTarget({ ...room, status: 'ended' }, 'room', 'teacher', limited), null);
  for (const state of ['left', 'removed', 'denied', 'invited']) {
    assert.equal(meetingExitTarget({ ...room, participants: [{ ...host, state }] }, 'room', 'teacher', limited), null);
  }
  for (const status of [400, 401, 403, 404, 409, 410]) {
    assert.equal(meetingExitTarget(room, 'room', 'teacher', { status }), null);
  }
});

test('immediate computer replies cannot spin and local disconnect sends no extra request', async () => {
  let reads = 0, writes = 0;
  const channel = new MeetingSignalChannel({
    meetingId: 'room', clientId: 'client', uid: 'user',
    transport: {
      computer: true, post: async () => { writes++; },
      poll: async () => {
        if (++reads > 2) throw Object.assign(Error('too many'), { status: 429 });
        return { cursor: reads, events: [] };
      },
    },
  });
  try {
    await channel.start();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(reads, 2);
    assert.equal(channel.mode, 'room');
  } finally { channel.close({ notify: false }); }
  assert.equal(writes, 0);
  assert.equal(channel.controllers.size, 0);
});

test('throttling either a signal poll or a write stops immediately and reports the same error', async () => {
  for (const duringRead of [true, false]) {
    let reads = 0, writes = 0;
    const closed = [];
    const limited = Object.assign(Error('limited'), { status: 429 });
    const channel = new MeetingSignalChannel({
      meetingId: 'room', clientId: 'client', uid: 'user',
      onStatus: (state, error) => { if (state === 'closed') closed.push(error); },
      transport: {
        computer: true, post: async () => { writes++; throw limited; },
        poll: async () => {
          reads++;
          if (duringRead) throw limited;
          if (reads === 1) return { cursor: 1, events: [] };
          return new Promise(() => {});
        },
      },
    });
    try {
      await channel.start();
      if (!duringRead) await assert.rejects(channel.send('presence'), error => error === limited);
      assert.equal(channel.mode, 'closed');
      assert.deepEqual(closed, [limited]);
    } finally { channel.close(); }
    assert.equal(reads, duringRead ? 1 : 2);
    assert.equal(writes, duringRead ? 0 : 1);
  }
});

test('computer presence transmits actual media changes without sending each speech transition', async t => {
  const events = [];
  const room = session(t, {}, {
    createSignalTransport: () => ({
      computer: true,
      poll: async cursor => cursor === null ? { cursor: 1, events: [] } : new Promise(() => {}),
      post: async (type, data) => { events.push({ type, data }); },
    }),
  });
  await room.start();
  for (let i = 0; i < 20; i++) {
    room.snapshot.selfSpeaking = i % 2 === 0;
    room.sendPresence();
  }
  room.snapshot.micOn = true;
  room.sendPresence();
  room.stop({ notify: false });
  assert.deepEqual(events.map(event => event.type), ['presence', 'presence']);
  assert.deepEqual(events.map(event => event.data.presence.muted), [true, false]);
});

test('recovery renders host actions during a cooldown, without leaking room data or guest privileges', async t => {
  const server = await createServer({
    configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    esbuild: { jsx: 'automatic' },
    ssr: { external: ['lucide-react'], resolve: { externalConditions: ['node', 'module-sync'] } },
    plugins: [{
      name: 'synthetic-meeting-workspace', enforce: 'pre',
      load(id) {
        if (id.endsWith('/hooks/useWorkspace.js')) {
          return "export const useWorkspace = () => ({ ctx: { workspaceId: 'test' }, workspace: { id: 'test' } })";
        }
      },
    }],
  });
  t.after(() => server.close());
  const { default: Meetings } = await server.ssrLoadModule('/src/pages/dashboard/WorkspaceMeetings.jsx');
  const { AuthContext } = await server.ssrLoadModule('/src/lib/auth-context.js');
  async function draw(uid, status) {
    // Seed both failed reads after a successful join. Render the settled result
    // without issuing additional mount requests or connecting to a live service.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false, gcTime: Infinity } } });
    const scope = ['apps-meetings', uid, 'test'];
    const detail = [...scope, 'detail', 'room'];
    const room = {
      id: 'room', status: 'active', host: uid === 'teacher', hostUid: 'teacher', title: 'Private room',
      participants: [{ uid: 'teacher', role: 'host', state: 'joined' }, { uid: 'guest', role: 'participant', state: 'joined' }],
      messages: [{ body: 'Private text' }],
    };
    client.setQueryData(detail, room);
    client.setQueryData([...scope, 'list'], { meetings: [room] });
    const failure = Object.assign(Error('Private error'), { status });
    for (const queryKey of [detail, [...scope, 'list']]) {
      await assert.rejects(client.fetchQuery({ queryKey, queryFn: async () => { throw failure; } }), error => error === failure);
    }
    const output = renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(AuthContext.Provider, { value: { account: { id: uid }, user: {} } },
        createElement(StaticRouter, { location: '/dashboard/meetings?meeting=room' }, createElement(Meetings)))));
    client.clear();
    assert.match(output, /data-meet-view="error"/);
    assert.doesNotMatch(output, /Private|<video|<audio/);
    assert.match(output, /v-product-action-quiet">Back to home<\/button>/);
    return output;
  }
  const limited = await draw('teacher', 429);
  assert.match(limited, /meeting may still be open for others/);
  assert.match(limited, /role="timer"/);
  assert.match(limited, /disabled="">End meeting for all/);
  assert.match(await draw('teacher', 503), /meet-end-all-btn">End meeting for all/);
  const guest = await draw('guest', 503);
  assert.match(guest, /">Leave meeting/);
  assert.doesNotMatch(guest, /End meeting for all/);
  assert.doesNotMatch(await draw('teacher', 403), /End meeting for all|Leave meeting/);
});
