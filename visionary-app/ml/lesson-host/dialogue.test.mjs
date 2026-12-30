import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { audience, adapterVersion, validRun, validReply, runOnce, dispatchDialogue } from './dialogue.mjs';
import { handle } from './serve.mjs';
import { catalog } from './stage.mjs';
import { exchange } from './tutor.mjs';

const input = () => ({ version: 1, model: 'current', role: 'student', runId: randomUUID(), issuedAt: Date.now(), audience });
const output = x => ({ ...x, digest: 'c'.repeat(64), order: [2, 0, 1], adapterVersion });

test('dialogue permits only authored requests and matching bounded results', () => {
  const request = input();
  for (const change of [{ role: 'admin' }, { audience: 'elsewhere' }, { text: 'private' }, { audio: [] },
    { runId: 'x' }, { model: '../current' }, { issuedAt: request.issuedAt + 1 }, { issuedAt: request.issuedAt - 12000 }]) {
    assert.ok(!validRun({ ...request, ...change }, request.issuedAt));
  }
  for (const change of [{ role: 'teacher' }, { runId: randomUUID() }, { digest: '' }, { answer: 'text' },
    { order: [1] }, { order: [0,0] }, { order: [2,-1] }, { order: ['0', 1] }, { model: 'plates' },
    { issuedAt: request.issuedAt + 1 }, { adapterVersion: 'other' }]) {
    assert.ok(!validReply({ ...output(request), ...change }, request));
  }
});

test('expiry during dispatch, replay and excess parallel tasks are blocked', async () => {
  const requests = Array.from({length:5}, input);
  let now = Date.now();
  const gate = Promise.withResolvers();
  const run = runOnce(async x => { await gate.promise; return output(x); }, () => now);
  const pending = requests.slice(0,4).map(x => run(x));
  await assert.rejects(run(requests[0]), { code: 'duplicate' });
  await assert.rejects(run(requests[4]), /unavailable/);
  now += 12001;
  gate.resolve();
  for (const result of pending) await assert.rejects(result, /Invalid dialogue/);
});

test('every catalog path uses reviewed cues and scenes, teacher sees no solution', async () => {
  for (const role of ['student','teacher']) {
    const sources = catalog(role);
    for (const lesson of Object.values(sources)) {
      const choices = [];
      const order = await exchange(role, lesson, (prompt, size) => { choices.push(prompt); return size - 1; });
      assert.equal(order.length, new Set(order).size);
      const kinds = order.map(id => lesson.rows[id].kind);
      assert.ok(kinds.every(k => ['explain','hint','idea'].includes(k)));
      assert.ok(choices.length >= 1);
      if (role === 'teacher') {
        assert.ok(!lesson.rows.some(row => row.kind === 'reason'));
        assert.ok(['hint','idea'].includes(kinds[0]));
        assert.equal(kinds[1], 'explain');
      } else assert.equal(kinds[0], 'explain');
    }
    await assert.rejects(exchange(role, sources.current, () => 99), /No grounded/);
  }
});

test('HTTP worker enforces run scope and cannot be used for general embedding', async () => {
  const run = runOnce(output);
  async function send(data, url = '/v1/dialogue') {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(data))]), {
      method: 'POST', url, headers: { 'content-type': 'application/json' },
    });
    const res = { writeHead(status) { this.status = status; }, end(body) { this.body = JSON.parse(body); } };
    await handle(req, res, null, run);
    return res;
  }
  const request = input();
  assert.equal((await send(request)).status, 200);
  assert.equal((await send(request)).status, 409);
  assert.equal((await send({ ...input(), text: 'private' })).status, 400);
  assert.equal((await send(input(), '/v1/prepare')).status, 404);
});

test('fixed worker audience and transport always fail closed outside the model service', async t => {
  const prior = {...process.env};
  t.after(() => { for (const key of ['K_SERVICE','VISIONARY_DEV_PROJECT']) {
    if (prior[key] === undefined) delete process.env[key]; else process.env[key] = prior[key];
  } });
  delete process.env.K_SERVICE;
  await assert.rejects(dispatchDialogue(input(), assert.fail), /Invalid caller/);
  process.env.K_SERVICE = 'visionary-dev-lesson-model';
  process.env.VISIONARY_DEV_PROJECT = 'visionary-product-dev-174851';
  const request = input();
  const service = 'https://visionary-dev-tutor-911732943361.asia-south1.run.app';
  const result = await dispatchDialogue(request, async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    if (options.method !== 'POST') {
      assert.equal(new URL(url).searchParams.get('audience'), service);
      assert.equal(options.headers['Metadata-Flavor'], 'Google');
      return new Response('synthetic.identity.fixture', {headers: { 'metadata-flavor':'Google' }});
    }
    assert.equal(url, service + '/v1/dialogue');
    assert.equal(options.headers.authorization, 'Bearer synthetic.identity.fixture');
    assert.deepEqual(JSON.parse(options.body), request);
    return Response.json(output(request));
  });
  assert.equal(result.runId, request.runId);
});
