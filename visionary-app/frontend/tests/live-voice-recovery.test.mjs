import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, Controls, fixture;
before(async () => {
  server = await screenServer({
    'api/firebase/authAdapter.js': "export const firebaseAuth = { currentProfile: () => ({ id: 'synthetic' }) };",
    'api/firebase/authTransport.js': 'export const fixture = {}; export const createAuthTransport = () => (...args) => fixture.request(...args);',
  });
  ({ fixture } = await server.ssrLoadModule('/src/api/firebase/authTransport.js'));
  ({ default: Controls } = await server.ssrLoadModule('/src/components/dashboard/LiveVoiceControls.jsx'));
});
after(() => server?.close());

const id = 'a1111111-1111-4111-8111-111111111111';
const question = 'Synthetic private question';

async function mount(t, mode, kind = 'guide', status = 'pending') {
  const root = screenRoot(t);
  const cache = new QueryClient();
  const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const permission = Object.assign(new EventTarget(), { state: 'granted' });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    permissions: { query: async () => permission },
    mediaDevices: { getUserMedia: () => assert.fail('Unexpected microphone access') },
  } });
  const originals = { AudioContext: globalThis.AudioContext, AudioWorkletNode: globalThis.AudioWorkletNode, WebSocket: globalThis.WebSocket };
  window.location = { origin: 'https://example.invalid' };
  window.setTimeout = setTimeout;
  window.clearTimeout = clearTimeout;
  window.AudioContext = globalThis.AudioContext = class {
    constructor() { requests.push('audio'); }
    audioWorklet = { addModule: async () => { requests.push('worklet'); await state.worklet; } };
    async resume() {}
    async close() { state.closed = true; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  };
  window.AudioWorkletNode = globalThis.AudioWorkletNode = class {
    port = { close() {} };
    connect() { requests.push('capture'); }
    disconnect() {}
  };
  globalThis.WebSocket = class extends EventTarget {
    static OPEN = 1;
    static CLOSING = 2;
    readyState = 1;
    constructor() { super(); state.socket = this; }
    send(data) { requests.push(JSON.parse(data)); }
    close() { this.readyState = 3; }
  };
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  t.after(() => {
    for (const [name, value] of Object.entries(originals)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
    cache.clear();
    delete globalThis.document;
    if (navigator) Object.defineProperty(globalThis, 'navigator', navigator);
    else delete globalThis.navigator;
  });
  const account = { version: 1, uid: 'synthetic', workspaceId: 'personal', sessionId: kind + '-' + id };
  const key = ['account', account.uid, 'live-voice', account.workspaceId, account.sessionId];
  const base = '/personal/voice/sessions/' + account.sessionId;
  const requests = [];
  const state = { runtime: 'degraded', input: question, enabled: true };
  fixture.request = async (url, options) => {
    options.beforeSend();
    requests.push([options.method || 'GET', url].join(' '));
    if (url === base + '/mode') {
      assert.equal(options.body.mode, state.nextMode ?? 'text');
      if (state.nextMode) assert.equal(options.body.consent, 'foreground-voice-v1');
      if (state.receipt) return state.receipt;
      throw Object.assign(Error('Interrupted change'), { status: state.modeError || 503 });
    }
    if (url === base + '/connect') {
      if (state.ticket) return state.ticket;
      throw Object.assign(Error('No live connection'), { status: 503 });
    }
    assert.equal(url, base);
    if (state.wait) await state.wait;
    if (state.denied) throw Object.assign(Error('Read failed'), { status: state.denied });
    return { ...account, runtime: state.runtime, policy: 'foreground-voice-v1',
      preference: { mode, consented: mode !== 'text', revision: 4, updatedAt: 1000 },
      turn: { id, status, segment: 0, createdAt: 1200, input: state.input } };
  };
  let tree;
  function Harness() {
    tree = Controls({ ...account, enabled: state.enabled, available: state.available, locale: 'en' });
    return null;
  }
  const render = () => act(async () => root.render(createElement(QueryClientProvider, { client: cache }, createElement(Harness))));
  const find = label => findElement(tree, child => child.props?.children === label)?.props;
  const click = async label => {
    const action = find(label);
    assert.ok(action?.onClick && !action.disabled && !action.busy, label);
    await act(async () => action.onClick());
    await render();
  };
  const refresh = async () => {
    await act(async () => cache.invalidateQueries({ queryKey: key, exact: true }));
    await render();
  };
  await render();
  await render();
  assert.ok(find(question));
  return { state, requests, find, click, refresh, render, account, base, permission, data: () => cache.getQueryData(key) };
}

test('a stale ready session cannot start during an Ask outage and saved voice can still be turned off', async t => {
  const { state, refresh, requests, click, find, data, account, base } = await mount(t, 'hands_free');
  state.available = false;
  state.runtime = 'ready';
  await refresh();
  assert.equal(find('Enable voice'), undefined);
  assert.equal(find('Push to talk'), undefined);
  assert.ok(find('Use text only'));
  state.receipt = { ...account, preference: { mode: 'text', consented: false, revision: 5, updatedAt: 1500 } };
  await click('Use text only');
  assert.equal(data().preference.mode, 'text');
  assert.deepEqual(requests, ['GET ' + base, 'GET ' + base, 'POST ' + base + '/mode']);
});

for (const mode of ['hands_free', 'push_to_talk', 'paused']) {
  test('retry with saved ' + mode + ' checks readiness without starting voice or changing settings', async t => {
    const { state, requests, find, click, render, data, base } = await mount(t, mode);
    assert.equal(find('Try voice again'), undefined);
    await click('Use text only');
    assert.deepEqual(requests, ['GET ' + base, 'POST ' + base + '/mode', 'GET ' + base]);
    state.enabled = false;
    await render();
    assert.equal(find('Try voice again'), undefined);
    state.enabled = true;
    state.runtime = 'awaiting_model_runtime';
    await render();
    await click('Try voice again');
    assert.deepEqual(requests.slice(3), ['GET ' + base]);
    assert.equal(find('Enable voice'), undefined);
    state.runtime = 'ready';
    await click('Try voice again');
    assert.deepEqual(requests.slice(3), ['GET ' + base, 'GET ' + base]);
    assert.equal(data().preference.mode, mode);
    assert.ok(find('Enable voice'));
    assert.ok(find(mode === 'paused' ? 'Muted' : 'Text mode'));
  });
}

async function visibility(hidden) {
  await act(async () => {
    document.hidden = hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function connect(t, mode) {
  const screen = await mount(t, 'text', mode === 'hands_free' ? 'lesson' : 'guide');
  const { state, refresh, account, requests, find, render, base } = screen;
  state.runtime = 'ready';
  await refresh();
  const consent = Promise.withResolvers(), ticket = Promise.withResolvers(), worklet = Promise.withResolvers();
  state.nextMode = mode;
  state.receipt = consent.promise;
  state.ticket = ticket.promise;
  state.worklet = worklet.promise;
  const mic = t.mock.fn();
  navigator.mediaDevices.getUserMedia = mic;
  let started;
  await act(async () => { started = find(mode === 'hands_free' ? 'Enable voice' : 'Push to talk').onClick(); });
  assert.deepEqual(requests, ['GET ' + base, 'GET ' + base, 'audio', 'POST ' + base + '/mode']);
  await act(async () => consent.resolve({ ...account, preference: { mode, consented: true, revision: 5, updatedAt: 1500 } }));
  assert.deepEqual(requests.slice(4), ['worklet', 'POST ' + base + '/connect']);
  await act(async () => {
    ticket.resolve({ ...account, ticket: 'a'.repeat(43), expiresAt: 2000 });
    await started;
  });
  await render();
  assert.ok(state.socket);
  assert.equal(mic.mock.callCount(), 0);
  const ready = () => act(async () => {
    state.socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ kind: 'ready', mode }) }));
  });
  return { ...screen, ready, worklet, mic };
}

function microphone(t) {
  const track = { stop: t.mock.fn(), addEventListener() {} };
  return { getAudioTracks: () => [track], getTracks: () => [track], stops: () => track.stop.mock.callCount() };
}

test('hands-free overlaps the consented worklet with connect and waits for ready before capture', async t => {
  const { requests, worklet, ready, mic } = await connect(t, 'hands_free');
  const stream = microphone(t);
  mic.mock.mockImplementation(async () => stream);
  await ready();
  assert.equal(mic.mock.callCount(), 1);
  assert.ok(!requests.includes('capture'));
  await act(async () => worklet.resolve());
  assert.equal(requests.at(-1), 'capture');
  assert.equal(requests.filter(step => step === 'worklet').length, 1);
  await visibility(true);
  assert.equal(stream.stops(), 1);
});

test('a late worklet cannot start capture after the tab hides', async t => {
  const { requests, worklet, ready, mic } = await connect(t, 'hands_free');
  const stream = microphone(t);
  mic.mock.mockImplementation(async () => stream);
  await ready();
  await visibility(true);
  await act(async () => worklet.resolve());
  assert.equal(stream.stops(), 1);
  assert.ok(!requests.includes('capture'));
});

test('worklet failure before ready closes the socket without asking for microphone access', async t => {
  const { worklet, state, ready, mic, find } = await connect(t, 'hands_free');
  await act(async () => worklet.reject(Error('unavailable')));
  assert.ok(find('Microphone unavailable'));
  assert.equal(state.socket.readyState, 3);
  await ready();
  assert.equal(mic.mock.callCount(), 0);
});

test('a denied microphone after preloading preserves the permission error', async t => {
  const { worklet, ready, mic, find, state } = await connect(t, 'hands_free');
  mic.mock.mockImplementation(async () => { throw new DOMException('Denied', 'NotAllowedError'); });
  await act(async () => worklet.resolve());
  await ready();
  assert.ok(find('Microphone permission needed'));
  assert.ok(state.closed);
});

test('push to talk preloads once, captures only on press and ignores the released request', async t => {
  const { requests, worklet, ready, mic, find } = await connect(t, 'push_to_talk');
  await act(async () => worklet.resolve());
  await ready();
  assert.equal(mic.mock.callCount(), 0);
  const first = Promise.withResolvers(), stream = microphone(t);
  mic.mock.mockImplementationOnce(() => first.promise);
  mic.mock.mockImplementation(async () => stream);
  const press = down => act(async () => {
    find('Hold to talk')[down ? 'onKeyDown' : 'onKeyUp']({ key: 'Enter', preventDefault() {} });
  });
  await press(true);
  await press(false);
  await press(true);
  await act(async () => first.reject(new DOMException('Released', 'AbortError')));
  assert.equal(find('Hold to talk')['aria-pressed'], true);
  await press(false);
  assert.equal(stream.stops(), 1);
  assert.equal(requests.filter(step => step === 'worklet').length, 1);
  assert.deepEqual(requests.filter(step => step.kind === 'talk').map(step => step.active), [false, true, false]);
});

for (const mode of ['hands_free', 'push_to_talk']) {
  for (const timing of ['during', 'after']) {
    test('returning to a tab ' + timing + ' a ' + mode + ' readiness retry requires explicit activation', async t => {
      const { state, requests, find, click, render, base } = await mount(t, mode);
      await click('Use text only');
      const ready = Promise.withResolvers();
      state.wait = ready.promise;
      state.runtime = 'ready';
      const before = requests.length;
      let retry;
      await act(async () => { retry = find('Try voice again').onClick(); });
      assert.deepEqual(requests.slice(before), ['GET ' + base]);
      if (timing === 'during') {
        await visibility(true);
        await visibility(false);
      }
      await act(async () => { ready.resolve(); await retry; });
      await render();
      if (timing === 'after') {
        await visibility(true);
        await visibility(false);
      }
      assert.deepEqual(requests.slice(before), ['GET ' + base]);
      assert.ok(find('Enable voice'));
      if (mode === 'hands_free') {
        await click('Enable voice');
        assert.deepEqual(requests.slice(before + 1), ['audio', 'worklet', 'POST ' + base + '/connect']);
      }
    });
  }
}

test('a normal foreground return still uses the saved mode with granted permission', async t => {
  const { state, refresh, requests, base } = await mount(t, 'hands_free');
  await visibility(true);
  state.runtime = 'ready';
  await refresh();
  assert.deepEqual(requests, ['GET ' + base, 'GET ' + base]);
  await visibility(false);
  assert.deepEqual(requests.slice(2), ['audio', 'worklet', 'POST ' + base + '/connect']);
});

test('a readiness retry preserves a microphone denial', async t => {
  const { state, permission, find, click, requests, base } = await mount(t, 'hands_free');
  await act(async () => {
    permission.state = 'denied';
    permission.dispatchEvent(new Event('change'));
  });
  state.runtime = 'ready';
  await click('Try voice again');
  await visibility(true);
  await visibility(false);
  assert.ok(find('Microphone permission needed'));
  assert.deepEqual(requests, ['GET ' + base, 'GET ' + base]);
});

for (const [kind, status, code] of [['guide', 'pending', 401], ['guide', 'failed', 403], ['lesson', 'pending', 404], ['lesson', 'failed', 409]]) {
  test(kind + ' drops the ' + status + ' question on ' + code + ' until an authorized read', async t => {
    const { state, find, refresh, data } = await mount(t, 'hands_free', kind, status);
    state.denied = 503;
    await refresh();
    assert.ok(find(question));
    state.denied = code;
    await refresh();
    assert.equal(find(question), undefined);
    assert.equal(find('Use text only'), undefined);
    state.denied = 503;
    await refresh();
    assert.equal(data(), null);
    state.denied = 0;
    state.input = 'Newly authorized question';
    await refresh();
    assert.ok(find(state.input));
    assert.equal(find(question), undefined);
  });
}

test('a late mode receipt cannot restore a question after access was withdrawn', async t => {
  const { account, state, find, render, refresh, data } = await mount(t, 'push_to_talk');
  const receipt = Promise.withResolvers();
  state.receipt = receipt.promise;
  let saving;
  await act(async () => { saving = find('Use text only').onClick(); });
  state.denied = 403;
  await refresh();
  receipt.resolve({ ...account, preference: { mode: 'text', consented: false, revision: 5, updatedAt: 1500 } });
  await act(async () => saving);
  await render();
  assert.equal(data(), null);
  assert.equal(find(question), undefined);
});

for (const code of [403, 409]) {
  test('text mode response ' + code + ' followed by an outage distinguishes access loss from a settings conflict', async t => {
    const { state, requests, find, click, data, base } = await mount(t, 'hands_free');
    state.modeError = code;
    state.denied = 503;
    await click('Use text only');
    assert.deepEqual(requests, ['GET ' + base, 'POST ' + base + '/mode', 'GET ' + base]);
    if (code === 409) assert.ok(find(question));
    else {
      assert.equal(data(), null);
      assert.equal(find(question), undefined);
    }
  });
}
