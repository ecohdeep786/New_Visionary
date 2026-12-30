import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { Readable } from 'node:stream';
import { productHeaders, worktreeRendering } from '../scripts/worktree-rendering.mjs';
import { worktreeLessonModel } from '../scripts/worktree-lesson-model.mjs';

const student = 'student.localhost:5197';
const teacher = 'teacher.localhost:5198';
const revision = 'https://worktree-test---visionary-staging-x37rmldtdq-el.a.run.app';
const endpoint = 'https://visionary-dev-lesson-model-911732943361.asia-south1.run.app/v1/prepare';
const path = '/__visionary/lesson/prepare';
const session = '__Host-visionary-session=fixture; __Host-visionary-device=device';
const body = { version: 1, model: 'current', role: 'student' };
const vector = [1, ...Array(383).fill(0)];
const output = { ...body, adapterVersion: 'minilm-l6-q8-v1', digest: 'a'.repeat(64), vectors: [vector] };
const profile = { id: 'fixture', identity: 'student', onboarding_complete: true, age_band: 'adult', email: 'private' };
const json = (value, status = 200) => Response.json(value, { status });
const auth = { 'x-serverless-authorization': 'Bearer dev-fixture' };

function setup({ host = student, verify = () => json(profile), infer = () => json(output), ...overrides } = {}) {
  const calls = [];
  const handler = worktreeLessonModel({
    host, revision, productHeaders, invoker: async () => auth['x-serverless-authorization'],
    fetch: async (url, options) => {
      calls.push({ url: String(url), ...options });
      if (String(url) === revision + '/api/auth/me?passive=1') return verify(options);
      if (String(url) === endpoint) return infer(options);
      throw Error('Unexpected destination.');
    }, ...overrides,
  });
  async function send({ headers, url = path, method = 'POST', value = body,
    remoteAddress = '127.0.0.1', chunks, response = new EventEmitter() } = {}) {
    const req = Object.assign(Readable.from(chunks ?? [Buffer.from(JSON.stringify(value))]), {
      method, url, socket: { remoteAddress }, headers: {
        host, origin: 'http://' + host, 'content-type': 'application/json',
        cookie: session + '; other=private; __Host-visionary-csrf=private',
        'x-visionary-account': 'fixture', 'x-csrf-token': 'private', 'user-agent': 'fixture agent', ...headers,
      },
    });
    response.writeHead = (status, fields) => Object.assign(response, { status, fields });
    response.end = data => { response.data = JSON.parse(data); };
    await handler(req, response, () => { response.passed = true; });
    return response;
  }
  return { calls, send };
}

test('both roles verify a matching session then send only an authored key and role', async () => {
  for (const [host, role] of [[student, 'student'], [teacher, 'teacher']]) {
    const { calls, send } = setup({ host, verify: () => json({ ...profile, identity: role }), infer: () => json({ ...output, role }) });
    const value = { ...body, role };
    const res = await send({ value });
    assert.equal(res.status, 200);
    assert.match(res.fields['cache-control'], /no-store/);
    assert.deepEqual(res.data, { ...output, role });
    assert.equal(calls.length, 2);
    const [check, model] = calls;
    assert.equal(check.url, revision + '/api/auth/me?passive=1');
    assert.equal(check.method, 'GET');
    assert.equal(check.body, undefined);
    assert.equal(check.headers.cookie, session);
    assert.equal(check.headers['x-serverless-authorization'], auth['x-serverless-authorization']);
    assert.equal(model.url, endpoint);
    assert.equal(model.method, 'POST');
    assert.deepEqual(model.headers, { ...auth, 'content-type': 'application/json' });
    assert.deepEqual(JSON.parse(model.body), value);
    for (const call of calls) {
      assert.equal(call.redirect, 'error');
      assert.equal(call.cache, 'no-store');
      assert.equal(call.credentials, 'omit');
      assert.ok(call.signal instanceof AbortSignal);
    }
  }
});

test('only local development handles preparation and unrelated routes pass through', async () => {
  const plugin = worktreeRendering('', '', {
    VITE_FIREBASE_PROJECT_ID: 'visionary-product-dev-174851',
    VITE_FIREBASE_AUTH_DOMAIN: 'visionary-product-dev-174851.firebaseapp.com',
  });
  for (const [install, expected] of [[plugin.configureServer, true], [plugin.configurePreviewServer, false]]) {
    const handlers = [];
    const local = { port: 5197, host: '127.0.0.1', strictPort: true };
    install({ config: { root: '.', server: local, preview: local, build: { outDir: 'unused' } },
      middlewares: { use: handler => handlers.push(handler) } });
    assert.equal(handlers.some(fn => fn.name === 'prepareLesson'), expected);
  }
  const { send, calls } = setup();
  assert.equal((await send({ url: '/api/auth/me' })).passed, true);
  assert.deepEqual(calls, []);
});

test('cross-role, origin, method, cookie, type and payload failures make no upstream calls', async () => {
  const { send, calls } = setup();
  for (const input of [
    { headers: { host: teacher } }, { remoteAddress: '192.0.2.1' },
    { headers: { origin: undefined } }, { headers: { origin: 'http://' + teacher } },
    { headers: { 'sec-fetch-site': 'cross-site' } }, { method: 'GET' }, { url: path + '?q=private' },
    { headers: { cookie: '' } }, { headers: { cookie: '__Host-visionary-session=fake' } },
    { headers: { cookie: session + '; __Host-visionary-session=second' } },
    { headers: { 'content-type': 'text/plain' } }, { headers: { 'content-encoding': 'gzip' } },
    { value: { ...body, role: 'teacher' } }, { value: { ...body, version: '1' } },
    { value: { ...body, model: 'private question' } }, { value: { ...body, text: 'private question' } },
    { value: null }, { value: [body] }, { chunks: ['{'] }, { chunks: [' '.repeat(510), JSON.stringify(body)] },
  ]) {
    const result = await send(input);
    assert.ok(result.status >= 400 && result.status < 500, JSON.stringify(input));
    assert.doesNotMatch(JSON.stringify(result.data), /private/);
  }
  assert.deepEqual(calls, []);
  const rehearsal = setup({ host: teacher });
  assert.equal((await rehearsal.send()).status, 403);
  assert.deepEqual(rehearsal.calls, []);
});

test('stale login, incorrect role, unverified profile or identity failure prevent inference', async () => {
  for (const [verify, status] of [
    [() => json({}, 401), 401], [() => json({}, 403), 403],
    [() => json({ ...profile, identity: 'teacher' }), 403],
    [() => json({ ...profile, onboarding_complete: false }), 403],
    [() => json({ ...profile, id: '' }), 403], [() => json({}, 500), 503],
    [() => { throw Error('private'); }, 503],
  ]) {
    const { send, calls } = setup({ verify });
    const res = await send();
    assert.equal(res.status, status);
    assert.doesNotMatch(JSON.stringify(res.data), /private/);
    assert.equal(calls.length, 1);
  }
});

test('the relay rejects extra output, malformed or oversized data, invalid vectors and model failures', async () => {
  for (const infer of [
    ...[{ role: 'teacher' }, { model: 'frog' }, { version: 2 }, { adapterVersion: 'other' },
      { digest: 'A'.repeat(64) }, { note: 'private' }, { vectors: [] }, { vectors: Array(11).fill(vector) },
      { vectors: [vector.slice(1)] }, { vectors: [Array(384).fill(0)] }, { vectors: [['1', ...vector.slice(1)]] },
      { vectors: [Array(384).fill(0.1)] }].map(extra => () => json({ ...output, ...extra })),
    () => json(output, 503), () => new Response(JSON.stringify(output)),
    () => new Response(' '.repeat(150000) + JSON.stringify(output), { headers: { 'content-type': 'application/json' } }),
    () => { throw Error('private'); },
  ]) {
    const { send, calls } = setup({ infer });
    const res = await send();
    assert.equal(res.status, 503);
    assert.equal(calls.length, 2);
    assert.doesNotMatch(JSON.stringify(res.data), /private|digest|vector/);
  }
});

test('timeout or browser disconnect ends the request and prevents late inference', async () => {
  const delayed = Promise.withResolvers();
  const slow = setup({ invoker: () => delayed.promise, timeoutMs: 30 });
  assert.equal((await slow.send()).status, 503);
  delayed.resolve('Bearer fixture');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(slow.calls, []);
  const response = new EventEmitter();
  const waiting = Promise.withResolvers();
  const active = setup({ verify: () => { response.emit('checking'); return waiting.promise; } });
  const checking = once(response, 'checking');
  const pending = active.send({ response });
  await checking;
  response.emit('close');
  await pending;
  assert.equal(active.calls[0].signal.aborted, true);
  waiting.resolve(json(profile));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(active.calls.length, 1);
});

test('concurrent preparation has a shared cap and releases slots on completion', async () => {
  const waiting = Promise.withResolvers();
  const relay = setup({ verify: async () => { await waiting.promise; return json(profile); } });
  const active = Array.from({ length: 4 }, () => relay.send());
  const extra = setup();
  const result = await extra.send();
  waiting.resolve();
  assert.equal(result.status, 503);
  assert.equal(extra.calls.length, 0);
  for (const res of await Promise.all(active)) assert.equal(res.status, 200);
  assert.equal((await extra.send()).status, 200);
});
