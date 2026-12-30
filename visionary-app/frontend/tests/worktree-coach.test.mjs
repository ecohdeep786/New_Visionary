import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kimiPlan, lessonPrompt, publicLesson } from '../scripts/worktree-coach.mjs';
import { prepareCoach } from '../src/lib/lessonPreparation.js';

const budget = { allowed: true, maxTokens: 512, maxChars: 600 };
const opaque = 'synthetic-server-value';
const model = 'kimi-k3.2-flash';
const turns = { student: [1,2,0,4,1,2,null], teacher: [4,0,4,1,0,null] };
const signal = new AbortController().signal;
function completion(role, changes = {}) {
  return { model, usage: { completion_tokens: 145, prompt_tokens: 188 },
    choices: [{ finish_reason: 'stop', message: { role: 'assistant',
      content: JSON.stringify(turns[role]), reasoning_content: 'omitted' } }], ...changes };
}
for (const role of ['student', 'teacher']) test(role + ' public-only request and provider-independent response', async () => {
  const input = { version: 1, role, model: 'current', question: 'private text', uid: 'unique identifier' };
  const result = await kimiPlan(input, budget, opaque, signal, async (url, options) => {
    assert.equal(url, 'https://api.moonshot.ai/v1/chat/completions');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.deepEqual(options.headers, { 'content-type': 'application/json', authorization: 'Bearer ' + opaque });
    assert.doesNotMatch(options.body, /private text|unique identifier|synthetic-server-value/);
    const body = JSON.parse(options.body);
    assert.deepEqual(body, { model, messages: lessonPrompt({ role, model: 'current' }),
      reasoning_effort: 'low', max_tokens: 512, stream: false });
    const passages = JSON.parse(body.messages[1].content).passages;
    assert.equal(passages.some(row => row.kind === 'reason'), role === 'student');
    return Response.json(completion(role));
  });
  const { digest, title, rows } = publicLesson(input);
  assert.deepEqual(result, { version: 1, role, model: 'current', selections: turns[role], digest });
  const env = { location: { origin: 'http://' + role + '.localhost:' + (role === 'teacher' ? 5198 : 5197) },
    async fetch(url, options) {
      assert.equal(url, '/__visionary/lesson/coach');
      assert.deepEqual(JSON.parse(options.body), { version: 1, model: 'current', role });
      return Response.json(result);
    } };
  assert.deepEqual(await prepareCoach('current', role === 'teacher', { title, rows }, signal, env), { selections: turns[role] });
  for (const change of [{ role: 'other' }, { digest: 'wrong' }, { selections: [4] },
    { selections: turns[role].map(() => 0) }, { extra: 'no' }]) {
    const environment = { ...env, fetch: async () => Response.json({ ...result, ...change }) };
    assert.equal(await prepareCoach('current', role === 'teacher', { title, rows }, signal, environment), null);
  }
  for (const period of ['daily', 'minute']) {
    const limited = { ...env, fetch: async () => Response.json({ code: 'coach_limit', period }, { status: 429 }) };
    assert.deepEqual(await prepareCoach('current', role === 'teacher', { title, rows }, signal, limited), { limit: period });
  }
  for (const status of [401,403,409]) {
    const denied = { ...env, fetch: async () => new Response('', { status }) };
    assert.deepEqual(await prepareCoach('current', role === 'teacher', { title, rows }, signal, denied), { denied: true });
  }
});

test('rejects missing admission, malformed replies, outside actions and provider errors without disclosure', async () => {
  const input = { role: 'student', model: 'current' };
  let called = 0;
  const forbidden = () => { called++; };
  for (const [source, allowance, key] of [
    [input, budget, null], [input, { ...budget, allowed: false }, opaque],
    [{ ...input, model: 'unlisted' }, budget, opaque], [input, { ...budget, maxTokens: 9999 }, opaque],
  ]) await assert.rejects(kimiPlan(source, allowance, key, signal, forbidden), /^Error: Lesson coach unavailable$/);
  assert.equal(called, 0);
  const message = content => [{ finish_reason: 'stop', message: { role: 'assistant', content } }];
  for (const bad of [
    { usage: { completion_tokens: 513 } }, { model: 'other' }, { choices: message('private text') },
    { choices: message('[1,2,5,4,1,2,null]') }, { choices: message('[1,2,2,4,1,2,null]') },
    { choices: message('[null,null,null,null,null,null,null]') },
    { choices: [{ finish_reason: 'length', message: { role: 'assistant', content: JSON.stringify(turns.student) } }] },
    { choices: [{ finish_reason: 'stop', message: { ...completion('student').choices[0].message, tool_calls: [{}] } }] },
  ]) await assert.rejects(kimiPlan(input, budget, opaque, signal,
    async () => Response.json(completion('student', bad))), /^Error: Lesson coach unavailable$/);
  for (const transport of [async () => { throw Error(opaque); }, async () => new Response(opaque, { status: 401 }),
    async () => Response.json({ ...completion('student'), padding: 'x'.repeat(32769) })]) {
    await assert.rejects(kimiPlan(input, budget, opaque, signal, transport), /^Error: Lesson coach unavailable$/);
  }
});
