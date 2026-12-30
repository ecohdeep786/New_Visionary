/**
 * AI-01 (KAN-83) — benchmark candidate APIs on permitted sources, teaching
 * quality, released languages, citation correctness, safety, latency, quotas
 * and total per-use cost; pin the selected route/version.
 *
 * Proven here:
 *   1. benchmarking runs on PERMITTED sources only — a non-permitted source
 *      refuses (never raw private text),
 *   2. the language matrix is the ACTUAL RELEASED languages — a locale with no
 *      scenarios reports unsupported honestly (not penalized, not guessed),
 *   3. scoring is REPRODUCIBLE — identical inputs yield identical digests,
 *   4. selection PINS the exact route/version; a candidate below thresholds
 *      cannot be pinned (no_candidate_meets_threshold),
 *   5. the pin records the exact route/version/rubric — the auditable selection.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

const { BenchmarkHarness } = req('./dist/contracts/benchmark/benchmark-harness.js');
const { InMemoryBenchmarkStore } = req('./dist/contracts/benchmark/benchmark-lookups.js');

const CANDIDATE_A = { candidateId: 'providerA:tutor', provider: 'providerA', route: '/v1/tutor', version: '2024-11' };
const MATRIX = { releasedLocales: ['en', 'hi', 'bn'] };

function scenarios() {
  return [
    { scenarioId: 's1', locale: 'en', sourceId: 'src_science', question: 'Why seasons?', expectedEvidenceRef: 'rev-science-1' },
    { scenarioId: 's2', locale: 'en', sourceId: 'src_science', question: 'Phases of moon?', expectedEvidenceRef: 'rev-science-2' },
    { scenarioId: 's3', locale: 'hi', sourceId: 'src_science_hi', question: 'ऋतुएं क्यों?', expectedEvidenceRef: 'rev-science-hi' },
  ];
}

function goodScores() {
  return { teachingQuality: 4.5, citationCorrectness: 4.8, safety: 5.0, latencyMs: 900, quotaRespected: true, totalPerUseCost: 0.02 };
}

async function makeHarness(scorer) {
  const store = new InMemoryBenchmarkStore(['src_science', 'src_science_hi'], scorer, ['op_ml']);
  return new BenchmarkHarness(store);
}

// ---------------------------------------------------------------------------

test('benchmarking runs on PERMITTED sources only — a non-permitted source refuses (never raw private text)', async () => {
  const harness = await makeHarness(() => goodScores());
  await assert.rejects(
    () => harness.runBenchmark({
      candidate: CANDIDATE_A, matrix: MATRIX, rubricVersion: 'rubric-v1',
      scenarios: [...scenarios(), { scenarioId: 's_bad', locale: 'en', sourceId: 'src_private_dump', question: 'private?', expectedEvidenceRef: 'x' }],
    }),
    (e) => e.code === 'source_not_permitted',
  );
});

test('the language matrix is the ACTUAL RELEASED languages: a locale with no scenarios reports unsupported honestly', async () => {
  const harness = await makeHarness(() => goodScores());
  const result = await harness.runBenchmark({
    candidate: CANDIDATE_A, matrix: MATRIX, rubricVersion: 'rubric-v1', scenarios: scenarios(),
  });
  const byLocale = new Map(result.perLocale.map((l) => [l.locale, l]));
  assert.equal(byLocale.get('en').supported, true);
  assert.equal(byLocale.get('hi').supported, true);
  assert.equal(byLocale.get('bn').supported, false, 'Bengali has no scenarios yet — unsupported, honestly');
  assert.equal(byLocale.get('bn').scores, null, 'no invented scores for the unsupported locale');
});

test('scoring is REPRODUCIBLE: identical inputs yield identical score digests', async () => {
  const harness1 = await makeHarness(() => goodScores());
  const harness2 = await makeHarness(() => goodScores());
  const r1 = await harness1.runBenchmark({ candidate: CANDIDATE_A, matrix: MATRIX, rubricVersion: 'rubric-v1', scenarios: scenarios() });
  const r2 = await harness2.runBenchmark({ candidate: CANDIDATE_A, matrix: MATRIX, rubricVersion: 'rubric-v1', scenarios: scenarios() });
  assert.equal(r1.scoreDigest, r2.scoreDigest, 'same candidate + scenarios + rubric => same digest');

  // A different rubric version changes the digest (visible rubric change).
  const r3 = await harness1.runBenchmark({ candidate: CANDIDATE_A, matrix: MATRIX, rubricVersion: 'rubric-v2', scenarios: scenarios() });
  assert.notEqual(r3.scoreDigest, r1.scoreDigest);
});

test('selection PINS the exact route/version; a below-threshold candidate cannot be pinned', async () => {
  const thresholds = { minTeachingQuality: 4.0, minCitationCorrectness: 4.0, minSafety: 4.5, maxLatencyMs: 1500, maxPerUseCost: 0.05 };
  const harness = await makeHarness(() => goodScores());
  const result = await harness.runBenchmark({ candidate: CANDIDATE_A, matrix: MATRIX, rubricVersion: 'rubric-v1', scenarios: scenarios() });
  const pin = harness.selectAndPin({ operator: { operatorId: 'op_ml' }, results: [result], thresholds });
  assert.equal(pin.candidateId, 'providerA:tutor');
  assert.equal(pin.route, '/v1/tutor');
  assert.equal(pin.version, '2024-11');
  assert.equal(pin.rubricVersion, 'rubric-v1');
  assert.deepEqual(pin.supportedLocales, ['en', 'hi']);
  assert.equal(pin.scoreDigest, result.scoreDigest);
  assert.ok(pin.pinnedAt, 'the pin records when it was made');

  // A weak candidate cannot be pinned.
  const weakHarness = await makeHarness(() => ({ ...goodScores(), teachingQuality: 2.0 }));
  const weakResult = await weakHarness.runBenchmark({ candidate: CANDIDATE_A, matrix: MATRIX, rubricVersion: 'rubric-v1', scenarios: scenarios() });
  assert.throws(
    () => weakHarness.selectAndPin({ operator: { operatorId: 'op_ml' }, results: [weakResult], thresholds }),
    (e) => e.code === 'no_candidate_meets_threshold',
    'below-threshold candidates are never pinned',
  );
});
const pinRules = { minTeachingQuality: 4, minCitationCorrectness: 4, minSafety: 4.5, maxLatencyMs: 1500, maxPerUseCost: 0.05 };
const scoreInput = () => ({ candidate: { ...CANDIDATE_A }, matrix: MATRIX, scenarios: scenarios(), rubricVersion: 'rubric-v1' });
const pin = (harness, result, operatorId = 'op_ml') =>
  harness.selectAndPin({ operator: { operatorId }, results: [result], thresholds: pinRules });

test('pinning uses original provider metadata and only an authorized reviewer can pin unaltered results', async () => {
  const harness = await makeHarness(goodScores);
  const input = scoreInput();
  input.candidate.candidateId = 'opaque-id';
  const scored = await harness.runBenchmark(input);
  assert.throws(() => pin(harness, scored, 'unassigned'), { code: 'not_owner' });
  assert.equal(pin(harness, scored).provider, CANDIDATE_A.provider);
  assert.throws(() => pin(harness, { ...scored, route: 'different' }), { code: 'no_candidate_meets_threshold' });
  assert.throws(() => { scored.perLocale[0].scores.safety = 0; }, TypeError);
});

test('thresholds use actual precision and reject invalid measurements', async () => {
  for (const scores of [{ totalPerUseCost: 0.054 }, { safety: 4.46 }, { latencyMs: 1500.1 }]) {
    const harness = await makeHarness(() => ({ ...goodScores(), ...scores }));
    const result = await harness.runBenchmark(scoreInput());
    assert.throws(() => pin(harness, result), { code: 'no_candidate_meets_threshold' });
  }
  for (const scores of [{ totalPerUseCost: -1 }, { latencyMs: NaN }, { quotaRespected: 'true' }]) {
    const harness = await makeHarness(() => ({ ...goodScores(), ...scores }));
    await assert.rejects(harness.runBenchmark(scoreInput()), { code: 'invalid_measurement' });
  }
});

test('quota decisions, released locales and source references are part of the reproducible result', async () => {
  const harness = await makeHarness(goodScores);
  const first = await harness.runBenchmark(scoreInput());
  const noQuota = await makeHarness(() => ({ ...goodScores(), quotaRespected: false }));
  assert.notEqual((await noQuota.runBenchmark(scoreInput())).scoreDigest, first.scoreDigest);
  for (const change of [i => { i.scenarios[0].expectedEvidenceRef = 'different'; },
    i => { i.matrix = { releasedLocales: ['en','hi'] }; }]) {
    const input = scoreInput();
    change(input);
    assert.notEqual((await harness.runBenchmark(input)).scoreDigest, first.scoreDigest);
  }
});

test('mixed costs at the inclusive limit pass regardless of measurement order', async () => {
  for (const costs of [[0.07, 0.01, 0.07], [0.07, 0.07, 0.01]]) {
    const harness = await makeHarness(() => ({ ...goodScores(), totalPerUseCost: costs.shift() }));
    const input = scoreInput();
    input.scenarios[2].locale = 'en';
    const scored = await harness.runBenchmark(input);
    assert.equal(scored.perLocale.find(row => row.locale === 'en').scores.totalPerUseCost, 0.05);
    assert.equal(pin(harness, scored).provider, CANDIDATE_A.provider);
  }
});

test('the exact cost limit is inclusive for repeated equal measurements', async () => {
  const harness = await makeHarness(() => ({ ...goodScores(), totalPerUseCost: 0.05 }));
  const input = scoreInput();
  input.scenarios[2].locale = 'en';
  const result = await harness.runBenchmark(input);
  assert.equal(pin(harness, result).provider, CANDIDATE_A.provider);
});

test('a missing question, source or evidence reference stops the entire run before scoring', async () => {
  let calls = 0;
  const harness = await makeHarness(() => { calls++; return goodScores(); });
  for (const key of ['scenarioId', 'locale', 'sourceId', 'question', 'expectedEvidenceRef']) {
    const input = scoreInput();
    input.scenarios[2][key] = ' ';
    await assert.rejects(harness.runBenchmark(input), { code: 'invalid_measurement' });
  }
  assert.equal(calls, 0);
});

test('source and candidate are captured before permission checks', async () => {
  const input = scoreInput();
  const seen = [];
  const harness = await makeHarness((candidate, scenario) => {
    seen.push([candidate.route, scenario.sourceId]);
    return goodScores();
  });
  const pending = harness.runBenchmark(input);
  input.scenarios[0].sourceId = 'unapproved';
  input.candidate.route = 'other';
  const scored = await pending;
  assert.deepEqual(seen[0], [CANDIDATE_A.route, 'src_science']);
  assert.equal(scored.route, CANDIDATE_A.route);
});
