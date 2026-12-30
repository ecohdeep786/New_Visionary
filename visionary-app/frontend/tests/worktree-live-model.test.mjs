import test from 'node:test';
import assert from 'node:assert/strict';
import { liveProvider, planLiveTurn, validLiveInput } from '../scripts/worktree-live-model.mjs';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';

const key = 'synthetic-live-provider-key';
const budget = { allowed: true, maxTokens: 512, maxChars: 600 };
const input = {
  version: 1, area: 'home', locale: 'en', text: 'What about the second one, if we tried it on ice?',
  history: [
    { role: 'user', content: 'Help me compare friction on a bike and a trolley.' },
    { role: 'assistant', content: 'A bike and a trolley both need traction.' },
  ],
};
const lesson = { ...input, area: 'learn', text: 'What if I double this voltage?',
  lesson: { model: 'current', step: 2, setting: 1, checking: false, part: 0 } };
const answer = { action: 'answer', reply: 'A trolley can slide when there is less friction.' };
const completion = plan => ({
  model: 'kimi-k3.2-flash',
  choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(plan) } }],
  usage: { completion_tokens: 42 },
});
const unavailable = { message: 'Live provider unavailable' };

// Both transport and configuration are explicit. Never read the server's
// credentials or contact a provider, including on failure paths.
function fixture({ env = {}, respond = () => Response.json(completion(answer)) } = {}) {
  const requests = [];
  const controller = new AbortController();
  const provider = liveProvider(env);
  async function transport(url, options) {
    requests.push({ url, ...options });
    return respond(options.signal);
  }
  return {
    requests, controller,
    turn: (message = input, allowance = budget, credential = key) =>
      planLiveTurn(message, allowance, credential, controller.signal, transport, provider),
  };
}

test('Live preserves natural follow-ups and sends only the selected conversation and server instructions', async () => {
  const relay = fixture();
  assert.deepEqual(await relay.turn(), { version: 1, plan: answer, source: 'kimi' });
  assert.equal(relay.requests.length, 1);
  const request = relay.requests[0];
  assert.equal(request.url, liveProvider({}).endpoint);
  assert.equal(request.method, 'POST');
  assert.equal(request.cache, 'no-store');
  assert.equal(request.redirect, 'error');
  assert.equal(request.credentials, 'omit');
  assert.equal(request.signal, relay.controller.signal);
  assert.deepEqual(request.headers, { 'content-type': 'application/json', authorization: 'Bearer ' + key });
  assert.ok(!request.body.includes(key));
  const body = JSON.parse(request.body);
  assert.equal(body.model, liveProvider({}).model);
  assert.equal(body.reasoning_effort, 'low');
  assert.equal(body.stream, false);
  assert.equal(body.max_tokens, 512);
  assert.equal(body.messages[0].role, 'system');
  assert.match(body.messages[0].content, /English/);
  assert.deepEqual(body.messages.slice(1), [...input.history, { role: 'user', content: input.text }]);
});

test('rejects raw account, device, grade, provider, unsupported history and model data before transport', async () => {
  const relay = fixture();
  for (const invalid of [
    null, { ...input, version: 2 }, { ...input, locale: ['en'] }, { ...input, area: 'unlisted' },
    { ...input, text: ' ' }, { ...input, text: 'x'.repeat(3501) }, { ...input, activity: 'payments' },
    ...['profile', 'audio', 'accountId', 'device', 'records', 'password', 'headers', 'endpoint', 'model']
      .map(field => ({ ...input, [field]: 'private' })),
    { ...input, history: Array(9).fill(input.history[0]) },
    { ...input, history: [{ role: 'user', content: 'x'.repeat(501) }] },
    { ...input, history: [{ role: 'system', content: 'extra instructions' }] },
    { ...input, history: [{ ...input.history[0], record: 'private' }] },
    { ...lesson, area: 'home' },
    ...[{ model: 'missing' }, { setting: -1 }, { step: 64 }, { part: { raw: 'private' } },
      { grade: 100 }, { checking: 'yes' }, { frames: ['injected'] }]
      .map(patch => ({ ...lesson, lesson: { ...lesson.lesson, ...patch } })),
  ]) {
    assert.equal(validLiveInput(invalid), false);
    await assert.rejects(relay.turn(invalid), unavailable);
  }
  assert.equal(relay.requests.length, 0);
});

test('a provider override needs a complete HTTPS configuration and omits model-specific options', async () => {
  const endpoint = 'https://models.example.test/v1/chat/completions';
  const model = 'visionary-tutor';
  const env = { VISIONARY_LIVE_ENDPOINT: endpoint, VISIONARY_LIVE_MODEL: model };
  assert.deepEqual(liveProvider(env), { endpoint, model, defaultProvider: false });
  for (const config of [
    { VISIONARY_LIVE_ENDPOINT: endpoint }, { VISIONARY_LIVE_MODEL: model },
    { ...env, VISIONARY_LIVE_MODEL: ' ' },
    ...['http://models.example.test/v1', 'https://test:fixture@models.example.test', endpoint + '?q=value', endpoint + '#part']
      .map(url => ({ ...env, VISIONARY_LIVE_ENDPOINT: url })),
  ]) assert.throws(() => liveProvider(config));
  const relay = fixture({ env });
  const custom = await relay.turn({ ...input, locale: 'bn', text: 'তাহলে কী হবে?' }, { ...budget, maxTokens: 1024, maxChars: 1600 });
  assert.equal(custom.source, undefined);
  const request = relay.requests[0];
  assert.equal(request.url, endpoint);
  const body = JSON.parse(request.body);
  assert.equal(body.model, model);
  assert.equal(body.max_tokens, 1024);
  assert.ok(!Object.hasOwn(body, 'reasoning_effort'));
  assert.match(body.messages[0].content, /Bengali/);
  assert.equal(body.messages.at(-1).content, 'তাহলে কী হবে?');
});

test('lesson context uses authored readings and bounds actions to the visible model', async () => {
  const content = lessonContent('current', 'en');
  const frames = lessonFrames('current', content, 'en');
  const count = content.settings.length;
  const comparison = { action: 'compare', target: count - 1, reply: 'Look at the ammeter.' };
  const relay = fixture({ respond: () => Response.json(completion(comparison)) });
  assert.deepEqual(await relay.turn(lesson), { version: 1, plan: comparison, source: 'kimi' });
  const system = JSON.parse(relay.requests[0].body).messages[0].content;
  assert.ok(system.includes(content.name));
  assert.ok(system.includes(JSON.stringify(content.settings)));
  assert.ok(system.includes(JSON.stringify(frames[2].text.slice(0, 360))));
  assert.match(system, /"step":2/);
  assert.match(system, /"setting":1/);
  assert.equal(validLiveInput({ ...lesson, lesson: { ...lesson.lesson, setting: count } }), false);
  assert.equal(validLiveInput({ ...lesson, lesson: { ...lesson.lesson, step: frames.length } }), false);
  const reading = fixture();
  await reading.turn({ ...lesson, lesson: { ...lesson.lesson, model: 'reading' } });
  const instructions = JSON.parse(reading.requests[0].body).messages[0].content;
  assert.match(instructions, /"model":"reading"/);
  assert.ok(!instructions.includes('"frames":'));
  for (const [action, target] of [['compare', count], ['move', frames.length], ['move', -1], ['compare', 0.5]]) {
    const outside = fixture({ respond: () => Response.json(completion({ ...comparison, action, target })) });
    await assert.rejects(outside.turn(lesson), unavailable);
  }
});

test('only validated app actions reach the UI, with explicit context for lesson and activity actions', async () => {
  for (const [message, action] of [
    [input, { action: 'navigate', target: 'learn' }],
    [input, { action: 'topic', target: 'Laws of motion' }],
    [input, { action: 'resume' }],
    [lesson, { action: 'assess' }],
    [{ ...input, area: 'practice', activity: 'practice' }, { action: 'activity' }],
  ]) {
    const plan = { ...action, reply: 'Let’s take a look.' };
    const relay = fixture({ respond: () => Response.json(completion(plan)) });
    assert.deepEqual(await relay.turn(message), { version: 1, plan, source: 'kimi' });
  }
  for (const invalid of [
    { action: 'submit' }, { action: 'activity' }, { action: 'quiz' }, { action: 'move', target: 1 },
    { action: 'navigate', target: 'https://example.test' }, { action: 'topic', target: 'path/to/page' },
    { action: 'answer', target: 'home' }, { action: 'answer', score: 1 }, { reply: ' ' }, { reply: 'x'.repeat(601) },
  ]) {
    const relay = fixture({ respond: () => Response.json(completion({ ...answer, ...invalid })) });
    await assert.rejects(relay.turn(), unavailable);
  }
});

test('missing admission or credentials cannot trigger provider work', async () => {
  const relay = fixture();
  await assert.rejects(relay.turn(input, budget, null), unavailable);
  await assert.rejects(relay.turn(input, { ...budget, allowed: false }), unavailable);
  await assert.rejects(relay.turn(input, { ...budget, maxTokens: 4096 }), unavailable);
  assert.equal(relay.requests.length, 0);
});

test('provider failures, invalid completions and oversized responses never expose diagnostics or private input', async () => {
  const result = completion(answer);
  const choice = result.choices[0];
  const message = fields => Response.json({ ...result, choices: [{ ...choice, message: { ...choice.message, ...fields } }] });
  for (const respond of [
    () => { throw Error(key + input.text); },
    () => Response.json({ error: key }, { status: 429 }),
    () => new Response('not-json'), () => Response.json({ error: 'x'.repeat(33000) }),
    ...['wrong-model', undefined].map(model => () => Response.json({ ...result, model })),
    () => Response.json({ ...result, usage: undefined }),
    () => Response.json({ ...result, choices: [choice, choice] }),
    () => Response.json({ ...result, choices: [{ ...choice, finish_reason: 'length' }] }),
    () => message({ role: 'user' }), () => message({ content: 'invalid proposal' }),
    () => message({ tool_calls: [{ name: 'unexpected' }] }),
    ...[-1, 513, 1.5].map(value => () => Response.json({ ...result, usage: { completion_tokens: value } })),
  ]) await assert.rejects(fixture({ respond }).turn(), unavailable);
});

test('an interruption stops a new call or suppresses an already delivered provider response', async () => {
  const early = fixture();
  early.controller.abort();
  await assert.rejects(early.turn(), unavailable);
  assert.equal(early.requests.length, 0);
  const late = fixture({ respond() {
    late.controller.abort();
    return Response.json(completion(answer));
  } });
  await assert.rejects(late.turn(), unavailable);
  assert.equal(late.requests.length, 1);
  assert.equal(late.requests[0].signal.aborted, true);
});
