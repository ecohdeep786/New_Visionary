const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');

const root = resolve(__dirname, '../upstream/backend');
const req = createRequire(resolve(root, 'package.json'));
req('ts-node').register({ project: resolve(root, 'tsconfig.json'), transpileOnly: true });
const { LiveVoice } = req('./src/voice/live-voice.ts');

// In-process event emitters only. Use the actual controller, serializers,
// control parser and playback queue without audio devices or network traffic.
class Endpoint extends EventEmitter {
  readyState = 1;
  bufferedAmount = 0;
  messages = [];
  send(data) { this.messages.push(JSON.parse(data)); }
  deliver(data) { this.emit('message', Buffer.from(JSON.stringify(data)), false); }
  close() { this.readyState = 3; }
  terminate() { this.close(); }
  ping() {}
}

async function pendingReply(t, answer) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const browser = new Endpoint(), model = new Endpoint();
  let turn = { id: randomUUID(), status: 'pending', input: 'Explain this step', segment: 0, createdAt: 1 };
  let allowed = true, checks = 0, heartbeats = 0, sends = 0;
  const state = {
    update: async (_, change) => (turn = change(turn)),
    watch: () => () => {}, leave: async () => {}, heartbeat: async () => { heartbeats++; },
  };
  const topics = {
    send: async () => { sends++; },
    answer: async () => answer(++checks),
  };
  const context = { requestId: randomUUID(), sourceRevision: 'example' };
  const open = async () => ({ ws: model, adapterVersion: 'test' });
  const voice = new LiveVoice(browser, { mode: 'hands_free' }, context, { socket: open }, state, topics,
    async () => { if (!allowed) throw Error('Access changed'); });
  const close = () => { browser.close(); voice.close(); };
  t.after(close);
  await voice.run();
  model.deliver({ kind: 'ready', version: 1, ...context, adapterVersion: 'test' });
  await voice.queue;
  assert.equal(turn.status, 'thinking');
  const advance = async ms => { t.mock.timers.tick(ms); await voice.queue; };
  return { advance, close, revoke() { allowed = false; }, browser, model,
    stats: () => ({ sends, checks, heartbeats }), status: () => turn.status };
}

test('KAN-155 a quick answer can speak before the idle heartbeat without a duplicate send', async t => {
  const c = await pendingReply(t, () => ({ status: 'ready', segments: ['First'] }));
  await c.advance(300);
  assert.equal(c.status(), 'speaking');
  assert.deepEqual(c.stats(), { sends: 1, checks: 1, heartbeats: 0 });
  await c.advance(2000);
  assert.deepEqual(c.stats(), { sends: 1, checks: 1, heartbeats: 1 });
  assert.equal(c.model.messages.length, 1);
});

test('KAN-155 early answer checks back off, preserve the heartbeat and cease on close', async t => {
  const c = await pendingReply(t, () => ({ status: 'waiting' }));
  for (const ms of [300, 550, 850, 599]) await c.advance(ms);
  assert.deepEqual(c.stats(), { sends: 1, checks: 3, heartbeats: 0 });
  await c.advance(1);
  await c.advance(2300);
  assert.deepEqual(c.stats(), { sends: 1, checks: 5, heartbeats: 1 });
  c.close();
  await c.advance(5000);
  assert.equal(c.stats().checks, 5);
});

test('KAN-155 closing during a pending answer cancels the first check', async t => {
  const c = await pendingReply(t, () => assert.fail('closed session checked for output'));
  c.close();
  await c.advance(2500);
  assert.equal(c.stats().checks, 0);
});

test('KAN-155 a ready answer is not played if authorization changes before delivery', async t => {
  const c = await pendingReply(t, () => ({ status: 'ready', segments: ['First'] }));
  c.revoke();
  await c.advance(300);
  assert.equal(c.browser.readyState, 3);
  assert.equal(c.model.messages.length, 0);
  assert.equal(c.status(), 'thinking');
});

async function conversation(t) {
  const browser = new Endpoint(), model = new Endpoint();
  const id = randomUUID();
  let turn = { id, status: 'speaking', segment: 0, createdAt: 1, input: null };
  const state = {
    update: async (_, change) => (turn = change(turn)),
    watch: () => () => {}, leave: async () => {}, heartbeat: async () => {},
  };
  const waiting = Promise.withResolvers(), resume = Promise.withResolvers();
  const topics = { async answer(_, key, segment) {
    if (segment === 1) { waiting.resolve(); await resume.promise; }
    return { status: 'ready', segments: ['First', 'Second'] };
  } };
  const context = { requestId: randomUUID(), sourceRevision: 'example' };
  const open = async () => ({ ws: model, adapterVersion: 'test' });
  const voice = new LiveVoice(browser, { mode: 'push_to_talk' }, context, { socket: open }, state, topics, async () => {});
  t.after(() => { resume.resolve(); voice.close(); });
  await voice.run();
  model.deliver({ kind: 'ready', version: 1, ...context, adapterVersion: 'test' });
  await voice.queue;
  function audio(segment) {
    model.deliver({ kind: 'audio', id, segment, pcm: 'AAAAAA==' });
    model.deliver({ kind: 'audio_end', id, segment });
  }
  const ack = segment => browser.deliver({ kind: 'ack', id, segment });
  const speak = () => model.messages.filter(x => x.kind === 'speak').map(x => x.segment);
  assert.deepEqual(speak(), [0]);
  audio(0);
  ack(0);
  await waiting.promise;
  assert.equal(browser.messages.at(-1).turn.segment, 1);
  return { browser, model, id, audio, ack, speak, turn: () => turn, resume: resume.resolve,
    drain: () => voice.queue, replace: value => { turn = value; } };
}

test('KAN-155 interrupt during answer lookup allows one explicit same-segment replay and no stale ack', { timeout: 5000 }, async t => {
  const c = await conversation(t);
  c.browser.deliver({ kind: 'interrupt' });
  c.browser.deliver({ kind: 'interrupt' });
  c.resume();
  await c.drain();
  assert.equal(c.turn().status, 'interrupted');
  assert.deepEqual(c.speak(), [0]);
  assert.equal(c.browser.messages.filter(x => x.kind === 'stop_audio').length, 1);
  c.audio(1);
  c.ack(1);
  await c.drain();
  assert.equal(c.turn().segment, 1);
  assert.equal(c.turn().status, 'interrupted');
  c.browser.deliver({ kind: 'retry' });
  await c.drain();
  assert.deepEqual(c.speak(), [0, 1]);
  c.ack(0);
  c.ack(1);
  await c.drain();
  assert.equal(c.turn().segment, 1);
  c.audio(1);
  c.ack(1);
  await c.drain();
  assert.equal(c.turn().status, 'finished');
  assert.equal(c.turn().segment, 2);
});

test('KAN-155 a delayed lookup cannot play over a replacement turn', { timeout: 5000 }, async t => {
  const c = await conversation(t);
  const next = { ...c.turn(), id: randomUUID(), segment: 0, status: 'pending', input: 'Another question' };
  c.replace(next);
  c.resume();
  await c.drain();
  assert.deepEqual(c.speak(), [0]);
  assert.deepEqual(c.turn(), next);
});

test('KAN-155 a push-to-talk interruption cannot change a replacement turn', { timeout: 5000 }, async t => {
  const c = await conversation(t);
  c.browser.deliver({ kind: 'talk', active: true });
  const next = { ...c.turn(), id: randomUUID(), segment: 0, status: 'pending', input: 'New question' };
  c.replace(next);
  c.resume();
  await c.drain();
  assert.deepEqual(c.speak(), [0]);
  assert.deepEqual(c.turn(), next);
});

test('KAN-155 interrupt while speaking stops the actual track and rejects its late completion', { timeout: 5000 }, async t => {
  const c = await conversation(t);
  c.resume();
  await c.drain();
  assert.deepEqual(c.speak(), [0, 1]);
  c.browser.deliver({ kind: 'interrupt' });
  c.audio(1);
  c.ack(1);
  await c.drain();
  assert.deepEqual(c.model.messages.at(-1), { kind: 'interrupt', id: c.id, segment: 1 });
  assert.equal(c.turn().status, 'interrupted');
  assert.equal(c.turn().segment, 1);
  assert.equal(c.browser.messages.filter(x => x.kind === 'audio' && x.segment === 1).length, 0);
});

test('KAN-155 an older lookup cannot rewind an advanced segment of the same reply', { timeout: 5000 }, async t => {
  const c = await conversation(t);
  const later = { ...c.turn(), segment: 2 };
  c.replace(later);
  c.resume();
  await c.drain();
  assert.deepEqual(c.speak(), [0]);
  assert.deepEqual(c.turn(), later);
});
