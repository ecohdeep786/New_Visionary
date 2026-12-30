import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { productHeaders } from '../scripts/worktree-rendering.mjs';
import { worktreeLessonModel } from '../scripts/worktree-lesson-model.mjs';

const host = 'student.localhost:5197';
const revision = 'https://worktree-test---visionary-staging-x37rmldtdq-el.a.run.app';
const path = '/__visionary/live/turn';
const input = { version: 1, text: 'Explain why a trolley slows down.', locale: 'en', area: 'home', history: [] };
const output = { version: 1, plan: { reply: 'What is pushing against the wheels?', action: 'answer' } };
const profile = { id: 'fixture', identity: 'student', onboarding_complete: true, email: 'private-address' };
const session = '__Host-visionary-session=test; __Host-visionary-device=fixture';
const entitlement = { state: 'active', plan: 'personal', source: 'subscription', revision: 1, validUntil: '2099-01-01T00:00:00.000Z' };
const billing = { uid: profile.id, mode: 'live', plan: 'personal', entitlement };
const budget = { allowed: true, maxTokens: 1024, maxChars: 1600, remaining: 99 };
const key = 'synthetic-server-credential';

// Every external dependency is replaced in process, including metering.
function fixture({ portal = host, account = () => profile, subscription = billing, allowance = budget,
  credential = key, respond = () => output, timeoutMs, localPlan, providerFetch, serverEnv = {} } = {}) {
  const calls = [], reservations = [], plans = [], reads = [];
  const handler = worktreeLessonModel({
    host: portal, productHeaders, revision, timeoutMs, localPlan, serverEnv,
    invoker: async () => 'synthetic-invoker',
    fetch: async (url, options) => {
      reads.push({ url, ...options });
      if (url === revision + '/api/auth/me?passive=1') {
        const stage = calls.length ? 'after' : 'before';
        calls.push(stage);
        return Response.json(account(stage));
      }
      if (url !== revision + '/api/billing/account') throw Error('Unexpected endpoint');
      calls.push('billing');
      return Response.json(subscription);
    },
    keyForCoach: async () => { calls.push('key'); return credential; },
    reserve: async (...args) => { calls.push('reserve'); reservations.push(args); return allowance; },
    plan: () => { throw Error('Unrelated lesson route'); },
    ...(providerFetch ? { providerFetch } : {
      livePlan: async (...args) => { calls.push('turn'); plans.push(args); return respond(...args); },
    }),
  });
  async function send({ headers, method = 'POST', url = path, value = input, chunks, response = new EventEmitter() } = {}) {
    const request = Object.assign(Readable.from(chunks ?? [Buffer.from(JSON.stringify(value))]), {
      method, url, socket: { remoteAddress: '127.0.0.1' },
      headers: {
        host: portal, origin: 'http://' + portal, 'content-type': 'application/json',
        cookie: session + '; other=private; __Host-visionary-csrf=private', 'x-visionary-account': profile.id,
        ...headers,
      },
    });
    response.writeHead = (status, fields) => Object.assign(response, { status, fields });
    response.end = data => { response.data = JSON.parse(data); };
    await handler(request, response, () => assert.fail('Unexpected fallthrough'));
    return response;
  }
  return { send, calls, plans, reservations, reads };
}

test('authenticated Live uses the default Kimi planner and rejects a different response model without a local retry', async t => {
  // Exercise the real planner and its completion parser. Even a missing
  // providerFetch injection must fail closed instead of reaching the network.
  const network = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected network request'); });
  const expected = 'kimi-k3.2-flash';
  const localPlan = t.mock.fn(async () => ({ ...output, source: 'local' }));
  const requests = [];
  let model = expected;
  const relay = fixture({
    localPlan,
    providerFetch: async (url, options) => {
      requests.push({ url, options, calls: relay.calls.slice() });
      return Response.json({
        model,
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(output.plan) } }],
        usage: { prompt_tokens: 120, completion_tokens: 24, total_tokens: 144 },
      });
    },
  });
  const first = await relay.send();
  assert.equal(first.status, 200);
  assert.deepEqual(first.data, { ...output, source: 'kimi' });
  assert.deepEqual(requests[0].calls, ['before', 'key', 'billing', 'reserve']);
  assert.equal(relay.calls.at(-1), 'after');
  const { url, options } = requests[0];
  assert.equal(url, 'https://api.moonshot.ai/v1/chat/completions');
  assert.equal(options.method, 'POST');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers.authorization, 'Bearer ' + key);
  assert.equal(options.headers.cookie, undefined);
  const body = JSON.parse(options.body);
  assert.equal(body.model, expected);
  assert.equal(body.max_tokens, budget.maxTokens);
  assert.deepEqual(body.messages.at(-1), { role: 'user', content: input.text });
  assert.ok(!options.body.includes(key) && !options.body.includes(profile.email));

  model = 'other-model';
  const mismatch = await relay.send();
  assert.equal(mismatch.status, 503);
  assert.deepEqual(mismatch.data, { code: 'lesson_model_unavailable' });
  assert.equal(requests.length, 2);
  assert.equal(relay.reservations.length, 2);
  assert.equal(localPlan.mock.callCount(), 0);
  assert.equal(network.mock.callCount(), 0);
});

test('student Live binds the verified budget, checks both identities and separates model and account data', async () => {
  const relay = fixture();
  const result = await relay.send();
  assert.equal(result.status, 200);
  assert.equal(result.fields['cache-control'], 'private, no-store');
  assert.deepEqual(result.data, output);
  assert.deepEqual(relay.calls, ['before', 'key', 'billing', 'reserve', 'turn', 'after']);
  assert.equal(relay.reservations.length, 1);
  const [id, tier, receipt] = relay.reservations[0];
  assert.equal(id, profile.id);
  assert.equal(tier, 'paid');
  assert.match(receipt, /^[a-f0-9-]{36}$/);
  assert.deepEqual(relay.plans[0].slice(0, 3), [input, budget, key]);
  assert.ok(relay.plans[0][3] instanceof AbortSignal);
  assert.equal(relay.plans[0].length, 4);
  for (const read of relay.reads) {
    assert.equal(read.method, 'GET');
    assert.equal(read.headers.cookie, session);
    assert.equal(read.body, undefined);
    assert.ok(!JSON.stringify(read).includes(input.text));
  }
});

test('student Live rejects other portals, missing identity, wrong origin, invalid input and oversize data before spending', async () => {
  const teacher = fixture({ portal: 'teacher.localhost:5198' });
  assert.equal((await teacher.send()).status, 403);
  assert.deepEqual(teacher.calls, []);
  const relay = fixture();
  for (const [request, status] of [
    [{ method: 'GET' }, 405], [{ url: path + '?text=private' }, 400],
    [{ headers: { origin: 'http://teacher.localhost:5198' } }, 403],
    [{ headers: { cookie: '' } }, 401], [{ headers: { 'x-visionary-account': '' } }, 403],
    [{ headers: { 'content-type': 'text/plain' } }, 415],
    [{ headers: { 'content-encoding': 'gzip' } }, 415],
    [{ value: { ...input, text: '' } }, 400], [{ value: { ...input, version: 9 } }, 400],
    [{ headers: { 'content-length': String(24 * 1024 + 1) } }, 413],
    [{ chunks: [Buffer.alloc(24 * 1024), Buffer.from('x')] }, 413],
  ]) assert.equal((await relay.send(request)).status, status);
  assert.deepEqual(relay.calls, []);
  assert.equal((await relay.send({ headers: { 'x-visionary-account': 'old-account' } })).status, 403);
  assert.deepEqual(relay.calls, ['before']);
});

test('student Live withholds replies after role, onboarding or active account changes', async () => {
  for (const stage of ['before', 'after']) {
    for (const changed of [{ id: 'other' }, { identity: 'teacher' }, { onboarding_complete: false }]) {
      const relay = fixture({ account: check => check === stage ? { ...profile, ...changed } : profile });
      const result = await relay.send();
      assert.equal(result.status, 403);
      assert.deepEqual(result.data, { code: 'lesson_request_denied' });
      assert.equal(relay.plans.length, stage === 'after' ? 1 : 0);
    }
  }
});

test('Live uses the shared meter, denies exhausted budgets and never reserves without credentials or matching billing', async () => {
  const free = fixture({ subscription: { ...billing, mode: 'test' } });
  assert.equal((await free.send()).status, 200);
  assert.equal(free.reservations[0][1], 'free');
  for (const [period, remaining] of [['minute', 1], ['daily', 0]]) {
    const relay = fixture({ allowance: { allowed: false, remaining } });
    const result = await relay.send();
    assert.equal(result.status, 429);
    assert.deepEqual(result.data, { code: 'coach_limit', period });
    assert.equal(relay.plans.length, 0);
  }
  for (const [settings, status] of [[{ credential: null }, 503], [{ subscription: { uid: 'other' } }, 403]]) {
    const relay = fixture(settings);
    assert.equal((await relay.send()).status, status);
    assert.equal(relay.reservations.length, 0);
    assert.equal(relay.plans.length, 0);
  }
});

test('Live cancels discarded turns and returns safe errors for timeouts and provider faults', async () => {
  const response = new EventEmitter();
  const stopped = fixture({ respond() { response.emit('close'); return output; } });
  const result = await stopped.send({ response });
  assert.equal(result.status, 503);
  assert.equal(stopped.plans[0][3].aborted, true);
  assert.equal(stopped.calls.at(-1), 'turn');
  const delayed = fixture({ timeoutMs: 50, respond: () => new Promise(() => {}) });
  assert.equal((await delayed.send()).status, 503);
  assert.equal(delayed.plans[0][3].aborted, true);
  const fault = fixture({ respond() { throw Error(key + input.text); } });
  assert.deepEqual((await fault.send()).data, { code: 'lesson_model_unavailable' });
});

test('custom Live models use only their dedicated credential and incomplete setups never call the default reader', async () => {
  const endpoint = { VISIONARY_LIVE_ENDPOINT: 'https://model.example.test/turns' };
  const model = { VISIONARY_LIVE_MODEL: 'fixture-model' };
  const custom = { VISIONARY_LIVE_API_KEY: 'synthetic-custom-credential' };
  for (const serverEnv of [endpoint, model, { ...endpoint, ...model }, { ...endpoint, ...custom }, { ...model, ...custom }]) {
    const relay = fixture({ serverEnv });
    assert.equal((await relay.send()).status, 503);
    assert.deepEqual(relay.calls, ['before']);
  }
  const relay = fixture({ serverEnv: { ...endpoint, ...model, ...custom } });
  assert.equal((await relay.send()).status, 200);
  assert.equal(relay.plans[0][2], custom.VISIONARY_LIVE_API_KEY);
  assert.ok(!relay.calls.includes('key'));
  const standard = fixture({ serverEnv: custom });
  assert.equal((await standard.send()).status, 200);
  assert.equal(standard.plans[0][2], key);
});

test('Live accepts a reply beyond the short public lesson deadline but never serves one after 32 seconds', async t => {
  let now = Date.UTC(2026, 0, 1);
  t.mock.method(Date, 'now', () => now);
  for (const [duration, status] of [[15000, 200], [32001, 503]]) {
    const relay = fixture({ respond() { now += duration; return output; } });
    assert.equal((await relay.send()).status, status);
  }
});

test('local provider is limited to unavailable default credentials and an unchanged student session',async()=>{
  let count=0;
  async function localPlan(request,signal) {
    count++;
    assert.deepEqual(request,input);
    assert.ok(!signal.aborted);
    return {...output,source:'local'};
  }
  const local=fixture({credential:null,localPlan});
  assert.deepEqual((await local.send()).data,{...output,source:'local'});
  assert.deepEqual(local.calls,['before','key','after']);
  const stale=fixture({credential:null,localPlan,account:stage=>stage==='before'?profile:{...profile,id:'other'}});
  assert.equal((await stale.send()).status,403);
  const quota=fixture({localPlan,allowance:{allowed:false,remaining:0}});
  assert.equal((await quota.send()).status,429);
  assert.equal(count,2);
});
