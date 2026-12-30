const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { test } = require('node:test');

const root = resolve(__dirname, '../upstream/backend');
const req = createRequire(resolve(root, 'package.json'));
req('ts-node').register({ project: resolve(root, 'tsconfig.json'), transpileOnly: true });
const { IntelligenceGateway } = req('./src/guide/intelligence-gateway.ts');
const { VoiceIntelligence } = req('./src/voice/voice-intelligence.ts');
const { VoiceController } = req('./src/voice/voice.controller.ts');
const { VoiceSocket } = req('./src/voice/voice-socket.ts');
const { VoiceTopics } = req('./src/voice/voice-topics.ts');

// Exercise the actual readiness cache and both admission paths. No listener,
// microphone, provider request, account store or transport is opened.
function session(t, kind) {
  const id = kind + '-' + randomUUID();
  const events = [];
  const state = { voice: 'ready', worker: 'ready', access: true };
  const config = { get: key => key === state.disabled ? 'false' : 'true' };
  const accounts = {
    async rateLimit(name) { events.push(name); },
    async me() { events.push('profile'); return { identity: 'student' }; },
  };
  const voice = Object.create(VoiceIntelligence.prototype);
  voice.enabled = true;
  voice.client = { async exchange() {
    events.push('voice');
    if (state.voice === 'degraded') throw Error('offline');
    return { version: 1, capabilities: [{ capability: 'voice', state: state.voice,
      adapterVersion: state.voice === 'ready' ? 'fixture-v1' : null }] };
  } };
  function source() {
    events.push('source');
    if (!state.access) throw Error('not authorized');
    return 'fixture-lesson';
  }
  function status(capability) {
    events.push(capability);
    if (state.worker === 'offline') throw Error('worker unavailable');
    return { capability, state: state.worker, adapterVersion: state.worker === 'ready' ? 'fixture-v1' : null };
  }
  const topics = new VoiceTopics(config, accounts, { voiceContext: source }, null, {
    readResume: async () => ({ session: { status: 'active', concept: { sourceVersion: source() } }, publishedLesson: {} }),
  }, { withOwner: (uid, workspace, run) => run() }, {
    askStatus: () => status('ask'), tutorStatus: () => status('tutor'),
    unavailable: IntelligenceGateway.prototype.unavailable,
  });
  const store = {
    async read() { events.push('read'); return { preference: { mode: 'text' }, turn: null }; },
    async issue() { events.push('issue'); return {}; },
    async join() { events.push('join'); return {}; },
    async leave() { events.push('leave'); },
  };
  const account = async () => { events.push('account'); return { uid: 'fixture', sessionId: 'device' }; };
  const controller = new VoiceController(accounts, config, store, topics, voice);
  controller.csrf = () => events.push('csrf');
  controller.commandAccount = account;
  const socket = new VoiceSocket(accounts, config, store, topics, voice);
  socket.current = account;
  // End at the upgrade boundary, before a live connection can be created.
  socket.sockets.handleUpgrade = () => events.push('upgrade');
  t.after(() => socket.onModuleDestroy());
  return {
    state, events,
    read: () => controller.read({}, 'personal', id),
    issue: () => controller.connect({}, 'personal', id, { version: 1 }),
    admit: (transport = { destroyed: false }) => socket.accept({ headers: {} }, transport, Buffer.alloc(0),
      [null, 'personal', id], 'synthetic'),
  };
}

function unavailable(code) {
  return error => error.status === 503 && error.response.code === code;
}

for (const kind of ['guide', 'lesson']) {
  const dependency = kind === 'guide' ? 'ask' : 'tutor';
  test('KAN-155 ' + kind + ' reads saved state but refuses admission until both dependencies are ready', async t => {
    const s = session(t, kind);
    for (const [voice, worker, expected] of [
      ['ready', 'awaiting_model_runtime', 'awaiting_model_runtime'],
      ['ready', 'degraded', 'degraded'],
      ['ready', 'offline', 'degraded'],
      ['ready', 'ready', 'ready'],
    ]) {
      Object.assign(s.state, { voice, worker });
      const view = await s.read();
      assert.equal(view.runtime, expected);
      assert.equal(view.preference.mode, 'text');
      if (expected === 'ready') {
        await s.issue();
        await s.admit();
        assert.equal(s.events.filter(event => event === 'issue').length, 1);
        assert.equal(s.events.filter(event => event === 'join').length, 1);
        assert.ok(s.events.includes('upgrade'));
      } else {
        await assert.rejects(s.issue(), unavailable(expected));
        await assert.rejects(s.admit(), unavailable(expected));
        assert.ok(!s.events.some(event => ['issue', 'join', 'upgrade'].includes(event)));
      }
    }
    assert.ok(s.events.includes(dependency));
    assert.ok(!s.events.includes(kind === 'guide' ? 'tutor' : 'ask'));
  });

  test('KAN-155 ' + kind + ' cached voice status never approves an outage after read or issue', async t => {
    const s = session(t, kind);
    assert.equal((await s.read()).runtime, 'ready');
    assert.equal((await s.read()).runtime, 'ready');
    assert.equal(s.events.filter(event => event === 'voice').length, 1);
    s.state.voice = 'degraded';
    await assert.rejects(s.issue(), unavailable('degraded'));
    assert.equal((await s.read()).runtime, 'degraded');
    assert.ok(!s.events.includes('issue'));
    s.state.voice = 'ready';
    await s.issue();
    s.state.voice = 'awaiting_model_runtime';
    await assert.rejects(s.admit(), unavailable('awaiting_model_runtime'));
    assert.ok(!s.events.includes('join'));
    assert.ok(!s.events.includes('upgrade'));
  });

  test('KAN-155 ' + kind + ' worker loss after issue cannot displace another device lease', async t => {
    const s = session(t, kind);
    await s.issue();
    s.state.worker = 'degraded';
    await assert.rejects(s.admit(), unavailable('degraded'));
    assert.ok(!s.events.includes('join'));
    assert.ok(!s.events.includes('upgrade'));
  });

  test('KAN-155 ' + kind + ' disabled model runtime keeps saved state readable and blocks new voice', async t => {
    const s = session(t, kind);
    s.state.disabled = kind === 'guide' ? 'DATA_GUIDE_RUNS_ENABLED' : 'DATA_LESSON_TUTOR_ENABLED';
    assert.equal((await s.read()).runtime, 'awaiting_model_runtime');
    await assert.rejects(s.issue(), unavailable('awaiting_model_runtime'));
    await assert.rejects(s.admit(), unavailable('awaiting_model_runtime'));
    assert.ok(!s.events.some(event => [dependency, 'issue', 'join', 'upgrade'].includes(event)));
  });

  test('KAN-155 ' + kind + ' a closed transport cannot take a lease after the readiness check', async t => {
    const s = session(t, kind);
    await s.issue();
    const transport = { destroyed: false, destroy() { this.destroyed = true; } };
    const admission = s.admit(transport);
    transport.destroy();
    await admission;
    assert.ok(!s.events.includes('join'));
    assert.ok(!s.events.includes('upgrade'));
  });

  test('KAN-155 ' + kind + ' scope denial precedes provider checks and admission', async t => {
    const s = session(t, kind);
    s.state.access = false;
    await assert.rejects(s.read(), /not authorized/);
    await assert.rejects(s.issue(), /not authorized/);
    await assert.rejects(s.admit(), /not authorized/);
    assert.deepEqual(s.events, ['account', 'voice-read', 'source', 'csrf', 'account', 'voice-connect',
      'source', 'account', 'voice-open', 'source']);
  });
}
