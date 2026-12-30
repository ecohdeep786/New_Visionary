import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { benchmark, devClient, printReport } from './benchmark.mjs';
import { catalog } from './stage.mjs';
import { resultFor } from './contract.mjs';

const student = catalog('student'), teacher = catalog('teacher');
const input = { version: 1, role: 'student', model: 'frog' };
const unit = n => Array.from({ length: 384 }, (_, i) => Number(i === n));
const headers = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };

test('the development transport matches the paired bridge and sends only the role and catalog key', async () => {
  const source = await readFile(new URL('../../frontend/scripts/worktree-lesson-model.mjs', import.meta.url), 'utf8');
  const prepare = devClient('synthetic', async (url, options) => {
    assert.equal(url, source.match(/const modelOrigin = '([^']+)'/)[1] + '/v1/prepare');
    assert.equal(new URL(url).protocol, 'https:');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(options.headers, { 'content-type': 'application/json', 'x-serverless-authorization': 'Bearer synthetic' });
    assert.deepEqual(JSON.parse(options.body), input);
    return Response.json({ ok: true }, { headers });
  });
  assert.deepEqual(await prepare(input), { ok: true });
  for (const extra of [{ model: 'other' }, { role: 'org' }, { text: 'x' }, { url: 'https://example.invalid/' }]) {
    await assert.rejects(prepare({ ...input, ...extra }), /Unexpected case/);
  }
});

test('refuse redirects, provider errors, cacheable responses and oversized bodies', async () => {
  for (const response of [
    new Response(null, { status: 302, headers }),
    new Response('internal detail', { status: 503, headers }),
    Response.json({}), new Response('unexpected type', { headers: { 'cache-control': 'no-store' } }),
    new Response(' '.repeat(131073), { headers }),
  ]) {
    await assert.rejects(devClient('synthetic', async () => response)(input), /Invalid preparation|Oversized response/);
  }
});

// Orthogonal fixtures check scoring and role boundaries without loading
// native inference, invoking gcloud or sending any requests.
function fixture(change = () => {}, frogProbes = [2, 3, 100]) {
  const calls = [];
  let tick = 0;
  function embed(texts) {
    if (texts.length > 3) return texts.map((_, i) => unit(i));
    if (texts[0].includes('leg')) return frogProbes.map(unit);
    const expected = texts[0].includes('solid') ? [1, 2] : [3, 6];
    return [...expected.map(unit), unit(100)];
  }
  function prepare(request) {
    const { role, model } = request;
    const source = (role === 'teacher' ? teacher : student)[model];
    calls.push(request);
    tick += calls.length % 2 ? 120 : 25;
    const vectors = source.documents.map(text => unit(student[model].documents.indexOf(text)));
    const result = resultFor(role, model, source, vectors);
    change(result, calls.length);
    return result;
  }
  return { calls, run: () => benchmark(embed, prepare, () => tick) };
}

function checkReport(report, status, exitCode) {
  let printed;
  assert.equal(printReport(report, line => { printed = line; }), exitCode);
  assert.deepEqual(JSON.parse(printed), report);
  assert.equal(report.dataset, 'synthetic-english-development-v1');
  assert.equal(report.status, status);
}

test('first and repeat latencies count both roles without double counting semantic scores', async () => {
  const { calls, run } = fixture();
  const report = await run();
  checkReport(report, 'pass', 0);
  assert.equal(calls.length, 12);
  assert.equal(report.requests, 12);
  assert.equal(report.firstMeanMs, 120);
  assert.equal(report.repeatMeanMs, 25);
  assert.equal(report.top1Hits, 12);
  assert.equal(report.roleQuestions, 12);
  assert.equal(report.unrelatedAbstentions, 6);
  assert.equal(report.cases.length, 6);
  for (const [i, result] of report.cases.entries()) {
    assert.deepEqual(calls[i * 2], { version: 1, role: result.role, model: result.model });
    assert.deepEqual(calls[i * 2], calls[i * 2 + 1]);
    assert.equal(result.minReferenceCosine, 1);
    assert.equal(result.rows, result.role === 'teacher' ? 6 : 7);
  }
  assert.ok(!JSON.stringify(report).includes('vectors'));
});

test('a missed paraphrase fails the development set even when every unrelated query is declined', async () => {
  const report = await fixture(undefined, [100, 3, 100]).run();
  assert.equal(report.top1Hits, 10);
  assert.equal(report.unrelatedAbstentions, 6);
  checkReport(report, 'fail', 1);
});

test('answering an unrelated query fails the development set even with perfect top-ranked matches', async () => {
  const report = await fixture(undefined, [2, 3, 1]).run();
  assert.equal(report.top1Hits, 12);
  assert.equal(report.unrelatedAbstentions, 4);
  checkReport(report, 'fail', 1);
});

test('incorrect role, digest, adapter, dimension, unit length, or teacher answer on either pass fails closed', async () => {
  for (const change of [
    r => { r.role = 'student'; }, r => { r.model = 'current'; }, r => { r.digest = student.frog.digest; },
    r => { r.adapterVersion = 'other'; }, r => { r.vectors.pop(); },
    r => { r.vectors[0].pop(); }, r => { r.vectors[0][0] = Infinity; }, r => { r.vectors[0][0] = .7; },
    r => { r.vectors[0] = unit(5); },
  ]) {
    const { run } = fixture((result, n) => { if (n === 4) change(result); });
    await assert.rejects(run(), /Mismatched catalog|Invalid embeddings|Evidence alignment/);
  }
  const first = fixture((result, n) => { if (n === 1) result.vectors.reverse(); });
  await assert.rejects(first.run(), /Evidence alignment/);
});
