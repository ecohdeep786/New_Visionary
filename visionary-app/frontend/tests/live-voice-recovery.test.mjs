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
    'services/liveVoiceAudio.js': `
      import { fixture } from '@/api/firebase/authTransport';
      export class LiveVoiceAudio {
        constructor() { fixture.onAudio(); }
        close() {}
      }`,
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
  window.AudioWorkletNode = class {};
  window.AudioContext = class {};
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  t.after(() => {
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
  fixture.onAudio = () => requests.push('audio');
  fixture.request = async (url, options) => {
    options.beforeSend();
    requests.push([options.method || 'GET', url].join(' '));
    if (url === base + '/mode') {
      assert.equal(options.body.mode, 'text');
      if (state.receipt) return state.receipt;
      throw Object.assign(Error('Interrupted change'), { status: state.modeError || 503 });
    }
    if (url === base + '/connect') throw Object.assign(Error('No live connection'), { status: 503 });
    assert.equal(url, base);
    if (state.wait) await state.wait;
    if (state.denied) throw Object.assign(Error('Read failed'), { status: state.denied });
    return { ...account, runtime: state.runtime, policy: 'foreground-voice-v1',
      preference: { mode, consented: true, revision: 4, updatedAt: 1000 },
      turn: { id, status, segment: 0, createdAt: 1200, input: state.input } };
  };
  let tree;
  function Harness() {
    tree = Controls({ ...account, enabled: state.enabled, locale: 'en' });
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
        assert.deepEqual(requests.slice(before + 1), ['audio', 'POST ' + base + '/connect']);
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
  assert.deepEqual(requests.slice(2), ['audio', 'POST ' + base + '/connect']);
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
