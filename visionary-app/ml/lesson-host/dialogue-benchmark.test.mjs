import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import test from 'node:test';
import { dialogueBenchmark } from './dialogue-benchmark.mjs';
import { adapterVersion, audience, runOnce, validRun } from './dialogue.mjs';
import { catalog } from './stage.mjs';
import { handle } from './serve.mjs';
import { continuity } from './continuity.mjs';
import { resultFor } from './contract.mjs';

const lessons = { student: catalog('student'), teacher: catalog('teacher') };
const headers = { 'cache-control': 'private, no-store' };
const synthetic = 'synthetic.test.only';

// Real in-process replay gate. Only the model's choice of letters and the
// HTTP transport are simulated. No identity lookup or listeners are needed.
function fixture(change = () => {}) {
  const sent = [], dispatched = [];
  const dispatch = runOnce(async input => {
    dispatched.push(input);
    const { digest } = lessons[input.role][input.model];
    const order = input.role === 'teacher' ? [4, 3, 1, 2, 0] : [2, 0, 1, 3, 4];
    return { ...input, digest, order, adapterVersion };
  });
  async function transport(url, options) {
    const input = JSON.parse(options.body);
    sent.push({ input, url, options });
    const req = Object.assign(Readable.from([Buffer.from(options.body)]), {
      method: options.method, url: new URL(url).pathname, headers: options.headers,
    });
    const response = {
      writeHead(status, fields) { this.status = status; this.headers = fields; },
      end(body) { this.data = JSON.parse(body); this.writableEnded = true; },
    };
    await handle(req, response, null, dispatch);
    change(response, sent.length);
    return Response.json(response.data, { status: response.status, headers: response.headers });
  }
  return { sent, dispatched, run: () => dialogueBenchmark(synthetic, transport) };
}

test('continuity records misses, binds each role and never sends the expected answers', async () => {
  const { cases } = await fixture().run();
  const calls = [];
  const prepare = async input => {
    calls.push(input);
    const source = lessons[input.role][input.model];
    return resultFor(input.role, input.model, source, source.rows.map((_, i) =>
      Array.from({ length: 384 }, (_, j) => Number(i === j))));
  };
  const report = await continuity(cases, prepare);
  assert.equal(report.total, 8);
  assert.equal(report.matched, 0);
  assert.equal(calls.length, 6);
  for (const item of calls) assert.deepEqual(Object.keys(item).sort(), ['model', 'role', 'version']);
  for (const change of [{ role: 'other' }, { digest: '0'.repeat(64) }, { vectors: [] }]) {
    await assert.rejects(continuity(cases, async input => ({ ...await prepare(input), ...change })), /mismatch/);
  }
});

test('the six role-specific cases and two exact refusals use only the fixed development relay', async () => {
  const source = await readFile(new URL('../../frontend/scripts/worktree-lesson-model.mjs', import.meta.url), 'utf8');
  const origin = source.match(/const modelOrigin = '([^']+)'/)[1];
  const { sent, dispatched, run } = fixture();
  const report = await run();
  assert.equal(sent.length, 8);
  assert.equal(report.requests, 8);
  assert.equal(dispatched.length, 6);
  assert.equal(new Set(sent.map(x => x.input.runId)).size, 7);
  assert.deepEqual(sent[2].input, sent[1].input);
  assert.equal(sent[2].options.body, sent[1].options.body);
  assert.equal(validRun(sent[7].input), false);
  assert.equal(validRun(sent[7].input, sent[7].input.issuedAt), true);
  for (const { input, url, options } of sent) {
    assert.equal(url, origin + '/v1/dialogue');
    assert.equal(input.audience, audience);
    assert.ok(validRun(input, input.issuedAt));
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(options.headers, { 'content-type': 'application/json', 'x-serverless-authorization': 'Bearer ' + synthetic });
  }
  assert.deepEqual(report.cases.map(c => c.role + '/' + c.model),
    ['student/current', 'teacher/current', 'student/plates', 'teacher/plates', 'student/frog', 'teacher/frog']);
  assert.deepEqual(report.refusals.map(c => [c.name, c.status]), [['duplicate', 409], ['expired', 400]]);
  assert.ok(Number.isFinite(report.meanSuccessMs) && report.meanSuccessMs >= 0);
  for (const result of report.cases) {
    assert.equal(result.digest, lessons[result.role][result.model].digest);
    assert.equal(result.moves[0].kind, result.role === 'teacher' ? 'hint' : 'explain');
    assert.ok(result.moves.every(move => ['idea', 'hint', 'explain'].includes(move.kind)));
  }
  const json = JSON.stringify(report);
  assert.ok(!json.includes(synthetic));
  assert.ok(sent.every(({ input }) => !json.includes(input.runId)));
  assert.doesNotMatch(json, /issuedAt|authorization|Bearer|question|prompt/i);
});

test('reject an unbound reply or any ineligible, incomplete or reordered plan', async () => {
  for (const [at, patch] of [
    [1, { role: 'teacher' }], [1, { audience: 'other' }], [1, { model: 'plates' }],
    [1, { runId: 'stale' }], [1, { issuedAt: 0 }], [1, { adapterVersion: 'unverified' }],
    [1, { digest: lessons.teacher.current.digest }], [1, { unexpected: true }],
    [1, { order: [0, 1, 2, 3, 4] }], [1, { order: [1, 5, 2, 3, 0, 4] }],
    [1, { order: [1, 1, 2, 3, 0, 4] }], [1, { order: [1, 2] }], [1, { order: [1, 2, 0, 3, 4] }],
    [2, { order: [1, 0, 2, 3, 4] }], [2, { order: [0, 4, 1, 2, 3] }],
  ]) {
    const { run } = fixture(({ data }, n) => { if (n === at) Object.assign(data, patch); });
    await assert.rejects(run(), /Unbound dialogue|Invalid lesson move/);
  }
});

test('a generic service failure, accepted replay, or nonempty denial never counts as a refusal', async () => {
  for (const at of [3, 8]) {
    for (const patch of [{ status: 503 }, { status: 200 }, { status: 401 }, { data: [] }, { data: { error: 'unknown' } }]) {
      const { run } = fixture((response, n) => { if (n === at) Object.assign(response, patch); });
      await assert.rejects(run(), /Unexpected dialogue|Unconfirmed refusal/);
    }
  }
});

test('reject redirects, missing cache controls, wrong content types and oversized data', async () => {
  for (const response of [
    new Response(null, { status: 302, headers }),
    Response.json({}), new Response('other', { headers }),
    Response.json({ text: 'x'.repeat(2049) }, { headers }),
  ]) {
    await assert.rejects(dialogueBenchmark(synthetic, async () => response), /Unexpected dialogue|Oversized dialogue/);
  }
});
