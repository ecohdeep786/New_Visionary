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
const dialoguePath = '/__visionary/lesson/dialogue';
const dialogueEndpoint = 'https://visionary-dev-lesson-model-911732943361.asia-south1.run.app/v1/dialogue';
const plan = { digest: 'a'.repeat(64), adapterVersion: 'smollm2-135m-q8-dialogue-v1', order: [0, 4, 2] };
const session = '__Host-visionary-session=fixture; __Host-visionary-device=device';
const body = { version: 1, model: 'current', role: 'student' };
const vector = [1, ...Array(383).fill(0)];
const output = { ...body, adapterVersion: 'minilm-l6-q8-v1', digest: 'a'.repeat(64), vectors: [vector] };
const profile = { id: 'fixture', identity: 'student', onboarding_complete: true, age_band: 'adult', email: 'private' };
const json = (value, status = 200) => Response.json(value, { status });
const auth = { 'x-serverless-authorization': 'Bearer dev-fixture' };

function setup({ host = student, verify = () => json(profile), infer = () => json(output), billing, ...overrides } = {}) {
  const calls = [];
  const handler = worktreeLessonModel({
    host, revision, productHeaders, invoker: async () => auth['x-serverless-authorization'],
    fetch: async (url, options) => {
      calls.push({ url: String(url), ...options });
      if (String(url) === revision + '/api/auth/me?passive=1') return verify(options);
      if (String(url) === revision + '/api/billing/account' && billing) return billing(options);
      if (String(url) === endpoint || String(url) === dialogueEndpoint) return infer(options);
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

const coachPath = '/__visionary/lesson/coach';
const syntheticCredential = 'server-only-fixture';
const coachOutput = { digest: 'a'.repeat(64), selections: [1, null, 0, 1] };
const subscription = { uid: profile.id, mode: 'live', plan: 'personal', entitlement: {
  state: 'active', plan: 'personal', source: 'subscription', revision: 3, validUntil: '2099-01-01T00:00:00.000Z',
} };
const allowance = tier => ({ allowed: true, remaining: tier === 'paid' ? 99 : 9, retryAfter: 0,
  maxTokens: tier === 'paid' ? 1024 : 512, maxChars: tier === 'paid' ? 1600 : 600 });

// Only synthetic account reads and server dependencies. The real key reader,
// durable budget and model transports are never called in these tests.
function coach({ host = student, check, bill = () => json(subscription), key = syntheticCredential,
  admit = allowance, at = () => {} } = {}) {
  const trace = [], reservations = [], plans = [];
  const role = host === teacher ? 'teacher' : 'student';
  const step = async name => { trace.push(name); await at(name); };
  const { calls, send } = setup({
    host,
    async verify() {
      const phase = trace.length ? 'after' : 'before';
      await step(phase);
      return check ? check(phase) : json({ ...profile, identity: role });
    },
    async keyForCoach() { await step('key'); return key; },
    async billing() { await step('billing'); return bill(); },
    async reserve(...args) {
      reservations.push(args);
      await step('reserve');
      return admit(args[1]);
    },
    async plan(...args) {
      plans.push(args);
      await step('plan');
      return { ...args[0], ...coachOutput };
    },
  });
  return { trace, calls, reservations, plans, send: input => send({ url: coachPath, value: { ...body, role }, ...input }) };
}

test('coach binds a server-verified paid plan between matching account checks for both portals', async () => {
  for (const [host, role] of [[student, 'student'], [teacher, 'teacher']]) {
    const relay = coach({ host });
    const res = await relay.send({ headers: { 'x-visionary-account': 'browser-claim', authorization: 'untrusted' } });
    assert.equal(res.status, 200);
    assert.match(res.fields['cache-control'], /no-store/);
    assert.deepEqual(res.data, { ...body, role, ...coachOutput });
    assert.deepEqual(relay.trace, ['before', 'key', 'billing', 'reserve', 'plan', 'after']);
    assert.deepEqual(relay.calls.map(c => c.url), [revision + '/api/auth/me?passive=1',
      revision + '/api/billing/account', revision + '/api/auth/me?passive=1']);
    for (const call of relay.calls) {
      assert.equal(call.method, 'GET');
      assert.equal(call.headers.cookie, session);
      assert.equal(call.headers['x-serverless-authorization'], auth['x-serverless-authorization']);
      assert.equal(call.credentials, 'omit');
      assert.equal(call.redirect, 'error');
      assert.equal(call.cache, 'no-store');
      assert.equal(call.body, undefined);
    }
    assert.equal(relay.calls[1].headers['x-visionary-account'], profile.id);
    const [[owner, tier, runId]] = relay.reservations;
    assert.equal(owner, profile.id);
    assert.equal(tier, 'paid');
    assert.match(runId, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    assert.deepEqual(relay.plans, [[{ ...body, role }, allowance('paid'), syntheticCredential, relay.calls[1].signal]]);
    assert.doesNotMatch(JSON.stringify([relay.calls, relay.reservations, res.data, res.fields]),
      /server-only-fixture|browser-claim|untrusted/);
  }
});

test('coach requires a same-origin role and refuses free text, client keys, plans or limits before any read', async () => {
  const relay = coach();
  for (const input of [
    { method: 'GET' }, { url: coachPath + '?key=private' }, { headers: { cookie: '' } },
    { headers: { origin: 'http://' + teacher } }, { headers: { host: teacher } },
    ...[{ role: 'teacher' }, { question: 'private' }, { transcript: 'private' }, { model: 'private' },
      { accountId: 'other' }, { tier: 'paid' }, { key: 'private' }, { maxTokens: 8192 }]
      .map(fields => ({ value: { ...body, ...fields } })),
  ]) {
    const result = await relay.send(input);
    assert.ok(result.status >= 400 && result.status < 500);
  }
  assert.deepEqual(relay.trace, []);
  assert.deepEqual(relay.calls, []);
  const rehearsal = coach({ host: teacher });
  assert.equal((await rehearsal.send({ value: body })).status, 403);
  assert.deepEqual(rehearsal.trace, []);
});

test('coach without a configured key never reads billing, charges a slot or calls inference', async () => {
  const relay = coach({ key: null });
  const res = await relay.send({ headers: { 'x-api-key': 'client-key', authorization: 'client-key' } });
  assert.equal(res.status, 503);
  assert.deepEqual(relay.trace, ['before', 'key']);
  assert.doesNotMatch(JSON.stringify([relay.calls, res.data]), /client-key/);
});

test('coach never upgrades free, pending, expired, test or unavailable account plans', async () => {
  for (const bill of [
    () => json({ uid: profile.id, plan: 'start', entitlement: { state: 'free', plan: 'start' } }),
    () => json({ ...subscription, mode: 'test' }), () => json({}, 503),
    () => json({ ...subscription, entitlement: { ...subscription.entitlement, state: 'pending' } }),
    () => json({ ...subscription, entitlement: { ...subscription.entitlement, validUntil: '2001-01-01T00:00:00.000Z' } }),
  ]) {
    const relay = coach({ bill });
    assert.equal((await relay.send()).status, 200);
    assert.equal(relay.reservations[0][1], 'free');
    assert.deepEqual(relay.plans[0][1], allowance('free'));
  }
});

test('coach denies mismatched, revoked and conflicted billing identities before reserving a reply', async () => {
  for (const [bill, status] of [[() => json({ ...subscription, uid: 'other' }), 403],
    [() => json({}, 401), 401], [() => json({}, 403), 403], [() => json({}, 409), 409]]) {
    const relay = coach({ bill });
    const result = await relay.send();
    assert.equal(result.status, status);
    assert.deepEqual(relay.trace, ['before', 'key', 'billing']);
  }
});

test('coach rechecks account, onboarding and role after generation and withholds results on change', async () => {
  for (const [failure, status] of [[() => json({}, 401), 401], [() => json({}, 403), 403],
    [() => json({ ...profile, identity: 'teacher' }), 403], [() => json({ ...profile, onboarding_complete: false }), 403],
    [() => json({}, 503), 503]]) {
    for (const phase of ['before', 'after']) {
      const relay = coach({ check: when => when === phase ? failure() : json(profile) });
      const res = await relay.send();
      assert.equal(res.status, status);
      assert.doesNotMatch(JSON.stringify(res.data), /selections|digest|server-only-fixture/);
      assert.equal(relay.plans.length, phase === 'after' ? 1 : 0);
      assert.equal(relay.trace.at(-1), phase);
    }
  }
  const relay = coach({ check: phase => json(phase === 'before' ? profile : { ...profile, id: 'second-account' }) });
  assert.equal((await relay.send()).status, 403);
  assert.equal(relay.plans.length, 1);
});

test('coach minute and daily denials return a limited 429 without spending on the provider', async () => {
  for (const [remaining, period] of [[0, 'daily'], [3, 'minute']]) {
    const relay = coach({ admit: () => ({ allowed: false, remaining, maxTokens: 0, maxChars: 0, retryAfter: 60 }) });
    const res = await relay.send();
    assert.equal(res.status, 429);
    assert.deepEqual(res.data, { code: 'coach_limit', period });
    assert.deepEqual(relay.trace, ['before', 'key', 'billing', 'reserve']);
    assert.deepEqual(relay.plans, []);
  }
});

test('coach disconnect during each boundary stops later work and suppresses all late results', async () => {
  for (const stopAt of ['before', 'key', 'billing', 'reserve', 'plan', 'after']) {
    const response = new EventEmitter();
    const reached = Promise.withResolvers(), resume = Promise.withResolvers();
    const relay = coach({ at: phase => {
      if (phase === stopAt) { reached.resolve(); return resume.promise; }
    } });
    const pending = relay.send({ response });
    await Promise.race([reached.promise, pending.then(() => assert.fail('Did not reach ' + stopAt))]);
    response.emit('close');
    const result = await pending;
    assert.equal(relay.calls[0].signal.aborted, true);
    resume.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(relay.trace.at(-1), stopAt);
    assert.doesNotMatch(JSON.stringify(result.data), /selections|digest|server-only-fixture/);
  }
});

test('coach observes the full deadline before spending and before returning a delayed result', async t => {
  let now = Date.UTC(2026, 0, 1);
  t.mock.method(Date, 'now', () => now);
  for (const expiredAt of ['key', 'billing', 'reserve', 'after']) {
    const relay = coach({ at: phase => { if (phase === expiredAt) now += 12001; } });
    const result = await relay.send();
    assert.equal(result.status, 503);
    assert.equal(relay.trace.at(-1), expiredAt);
    assert.equal(relay.plans.length, expiredAt === 'after' ? 1 : 0);
    assert.deepEqual(result.data, { code: 'lesson_model_unavailable' });
  }
});

test('coach provider errors never reflect the provider key, account information or raw diagnostics', async () => {
  const relay = coach({ at: phase => { if (phase === 'plan') throw Error(syntheticCredential + ' private'); } });
  const result = await relay.send();
  assert.equal(result.status, 503);
  assert.deepEqual(result.data, { code: 'lesson_model_unavailable' });
  assert.equal(relay.plans.length, 1);
});

function dialogue(overrides = {}) {
  const { calls, send } = setup({ infer: options => json({ ...JSON.parse(options.body), ...plan }), ...overrides });
  return { calls, send: input => send({ url: dialoguePath, ...input }) };
}

test('dialogue binds a fresh server run between two passive account checks and returns only the teaching order', async () => {
  const runs = new Set();
  for (const [host, role] of [[student, 'student'], [teacher, 'teacher']]) {
    const { calls, send } = dialogue({ host, verify: () => json({ ...profile, identity: role }) });
    const value = { ...body, role };
    const start = Date.now();
    const result = await send({ value });
    assert.equal(result.status, 200);
    assert.match(result.fields['cache-control'], /no-store/);
    assert.deepEqual(result.data, { ...value, ...plan });
    assert.deepEqual(calls.map(c => c.url), [revision + '/api/auth/me?passive=1', dialogueEndpoint, revision + '/api/auth/me?passive=1']);
    const [before, model, after] = calls;
    for (const read of [before, after]) {
      assert.equal(read.method, 'GET');
      assert.equal(read.headers.cookie, session);
      assert.equal(read.headers['x-serverless-authorization'], auth['x-serverless-authorization']);
    }
    assert.equal(model.method, 'POST');
    assert.deepEqual(model.headers, { ...auth, 'content-type': 'application/json' });
    assert.equal(model.redirect, 'error');
    assert.equal(model.credentials, 'omit');
    assert.equal(model.cache, 'no-store');
    const sent = JSON.parse(model.body);
    const { runId, issuedAt } = sent;
    assert.match(runId, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    assert.ok(Number.isSafeInteger(issuedAt) && issuedAt >= start && issuedAt <= Date.now());
    assert.deepEqual(sent, { ...value, runId, issuedAt, audience: 'visionary-dev-tutor' });
    runs.add(runId);
  }
  assert.equal(runs.size, 2);
});

test('dialogue rejects untrusted browser input before any upstream read', async () => {
  const { calls, send } = dialogue();
  for (const input of [
    { method: 'GET' }, { url: dialoguePath + '?q=private' }, { headers: { origin: undefined } },
    { headers: { host: teacher } }, { headers: { cookie: '' } }, { headers: { 'content-type': 'text/plain' } },
    ...[{ runId: 'browser' }, { issuedAt: 1 }, { audience: 'visionary-dev-tutor' }, { question: 'private' },
      { model: 'unlisted' }, { role: 'teacher' }, { version: 2 }].map(extra => ({ value: { ...body, ...extra } })),
  ]) {
    const result = await send(input);
    assert.ok(result.status >= 400 && result.status < 500);
  }
  assert.deepEqual(calls, []);
});

test('dialogue denies a revoked, changed, incomplete or unavailable account on either check', async () => {
  for (const [failure, status] of [
    [() => json({}, 401), 401], [() => json({}, 403), 403], [() => json({}, 503), 503],
    [() => json({ ...profile, identity: 'teacher' }), 403], [() => json({ ...profile, onboarding_complete: false }), 403],
  ]) {
    for (const failAt of [1, 2]) {
      let checks = 0;
      const { calls, send } = dialogue({ verify: () => ++checks === failAt ? failure() : json(profile) });
      const result = await send();
      assert.equal(result.status, status);
      assert.equal(calls.length, failAt === 1 ? 1 : 3);
      assert.doesNotMatch(JSON.stringify(result.data), /private|order|digest|runId/);
    }
  }
  let checks = 0;
  const changed = dialogue({ verify: () => json({ ...profile, id: ++checks === 1 ? 'first' : 'second' }) });
  assert.equal((await changed.send()).status, 403);
  assert.equal(changed.calls.length, 3);
});

test('dialogue rejects stale or mismatched source, run, version, order, size or unrelated fields', async () => {
  const invalid = [
    { version: 2 }, { model: 'frog' }, { role: 'teacher' }, { audience: 'other' }, { runId: 'old' },
    { issuedAt: 0 }, { issuedAt: Date.now() + 60000 }, { adapterVersion: 'wrong' }, { digest: 'Z'.repeat(64) },
    { digest: ['a'.repeat(64)] }, { transcript: 'private' }, { order: undefined }, { order: [1] }, { order: [0, 0] },
    { order: [-1, 1] }, { order: [1, 10] }, { order: ['0', 1] }, { order: [0, 1.2] }, { order: Array(11).fill(0) },
    { order: '0,1' }, { order: [null, 1] },
  ];
  for (const extra of invalid) {
    const { calls, send } = dialogue({ infer: opts => json({ ...JSON.parse(opts.body), ...plan, ...extra }) });
    const res = await send();
    assert.equal(res.status, 503, JSON.stringify(extra));
    assert.equal(calls.length, 2);
    assert.doesNotMatch(JSON.stringify(res.data), /private|order|digest|runId/);
  }
  const large = dialogue({ infer: opts => new Response(' '.repeat(8192) + JSON.stringify({ ...JSON.parse(opts.body), ...plan }),
    { headers: { 'content-type': 'application/json' } }) });
  assert.equal((await large.send()).status, 503);
  let saved;
  const replay = dialogue({ infer: opts => json(saved ??= { ...JSON.parse(opts.body), ...plan }) });
  assert.equal((await replay.send()).status, 200);
  assert.equal((await replay.send()).status, 503);
});

test('dialogue checks actual age both after inference and after final account verification', async t => {
  let now = 100000;
  t.mock.method(Date, 'now', () => now);
  for (const elapsed of [-1, 12001]) {
    for (const onFinalCheck of [false, true]) {
      let checks = 0;
      const { send, calls } = dialogue({
        verify: () => {
          if (++checks === 2 && onFinalCheck) now += elapsed;
          return json(profile);
        },
        infer: opts => {
          if (!onFinalCheck) now += elapsed;
          return json({ ...JSON.parse(opts.body), ...plan });
        },
      });
      assert.equal((await send()).status, 503);
      assert.equal(calls.length, onFinalCheck ? 3 : 2);
    }
  }
});

test('disconnect during dialogue aborts inference and cannot trigger a late account check', async () => {
  const response = new EventEmitter();
  const waiting = Promise.withResolvers();
  const running = once(response, 'running');
  const { send, calls } = dialogue({ infer: opts => {
    response.emit('running');
    return waiting.promise.then(() => json({ ...JSON.parse(opts.body), ...plan }));
  } });
  const pending = send({ response });
  await Promise.race([running, pending.then(() => assert.fail('Missing dialogue inference.'))]);
  response.emit('close');
  const result = await pending;
  assert.equal(calls[1].signal.aborted, true);
  waiting.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 2);
  assert.doesNotMatch(JSON.stringify(result.data), /order|digest|runId/);
});

test('both roles verify the same session before and after preparing only an authored key and role', async () => {
  for (const [host, role] of [[student, 'student'], [teacher, 'teacher']]) {
    const { calls, send } = setup({ host, verify: () => json({ ...profile, identity: role }), infer: () => json({ ...output, role }) });
    const value = { ...body, role };
    const res = await send({ value });
    assert.equal(res.status, 200);
    assert.match(res.fields['cache-control'], /no-store/);
    assert.deepEqual(res.data, { ...output, role });
    assert.equal(calls.length, 3);
    const [before, model, after] = calls;
    for (const check of [before, after]) {
      assert.equal(check.url, revision + '/api/auth/me?passive=1');
      assert.equal(check.method, 'GET');
      assert.equal(check.body, undefined);
      assert.equal(check.headers.cookie, session);
      assert.equal(check.headers['x-serverless-authorization'], auth['x-serverless-authorization']);
    }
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

test('preparation denies a revoked, changed, incomplete or unavailable account on either check', async () => {
  for (const [failure, status] of [
    [() => json({}, 401), 401], [() => json({}, 403), 403],
    [() => json({ ...profile, identity: 'teacher' }), 403],
    [() => json({ ...profile, onboarding_complete: false }), 403],
    [() => json({ ...profile, id: '' }), 403], [() => json({}, 500), 503],
    [() => { throw Error('private'); }, 503],
  ]) {
    for (const failAt of [1, 2]) {
      let checks = 0;
      const { send, calls } = setup({ verify: () => ++checks === failAt ? failure() : json(profile) });
      const res = await send();
      assert.equal(res.status, status);
      assert.doesNotMatch(JSON.stringify(res.data), /private|digest|vectors/);
      assert.equal(calls.length, failAt === 1 ? 1 : 3);
    }
  }
  let checks = 0;
  const changed = setup({ verify: () => json(++checks === 1 ? profile : { ...profile, id: 'second-account' }) });
  const result = await changed.send();
  assert.equal(result.status, 403);
  assert.deepEqual(result.data, { code: 'lesson_request_denied' });
  assert.equal(changed.calls.length, 3);
});

test('preparation checks the full lifetime before inference, before rechecking and before returning vectors', async t => {
  let now = 100000;
  t.mock.method(Date, 'now', () => now);
  for (const elapsed of [-1, 12000]) {
    for (const expireAt of [1, 2, 3]) {
      let step = 0;
      function reply(value) {
        if (++step === expireAt) now += elapsed;
        return json(value);
      }
      const { send, calls } = setup({ verify: () => reply(profile), infer: () => reply(output) });
      const result = await send();
      assert.equal(result.status, 503);
      assert.deepEqual(result.data, { code: 'lesson_model_unavailable' });
      assert.equal(calls.length, expireAt);
    }
  }
});

test('a stalled final account check times out even if preparation allows a longer timeout', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const reached = Promise.withResolvers(), resume = Promise.withResolvers();
  let checks = 0;
  const { send, calls } = setup({ timeoutMs: 30000, verify: () => {
    if (++checks === 1) return json(profile);
    reached.resolve();
    return resume.promise;
  } });
  const pending = send();
  await Promise.race([reached.promise, pending.then(() => assert.fail('Missing final account check.'))]);
  t.mock.timers.tick(12000);
  assert.equal(calls[2].signal.aborted, true);
  const result = await pending;
  resume.resolve(json(profile));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(result.status, 503);
  assert.deepEqual(result.data, { code: 'lesson_model_unavailable' });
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
