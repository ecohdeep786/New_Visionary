import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issue, postWebhook, runArrivals } from '../../backend/tests/contracts/release-02/driver.cjs';
import { summarise } from '../../backend/tests/contracts/release-02/metrics.cjs';
import { baselineProfiles, scaledProfiles } from '../../backend/tests/contracts/release-02/profiles.cjs';

const profile = { id: 'core', durationSeconds: 1, arrivalPerSecond: 2 };
const ok = { status: 200, latencyMs: 40 };
const report = (rows, elapsedMs = 1000) => summarise(profile, rows, { elapsedMs });

test('KAN-125 the release plan includes both core and learning bursts, separate from the class start', () => {
  for (const [kind, sustained, burst] of [['core', 150, 300], ['ai', 16.7, 33.4]]) {
    const target = baselineProfiles().filter(item => item.id.startsWith(kind + '-'));
    assert.deepEqual(target.map(p => [p.arrivalPerSecond, p.durationSeconds]), [[sustained, 3600], [burst, 300]]);
    const worker = scaledProfiles().filter(item => item.id.startsWith(kind + '-'));
    assert.deepEqual(worker.map(p => p.baseline), [sustained, burst]);
    assert.equal(worker[1].arrivalPerSecond, worker[0].arrivalPerSecond * 2);
  }
  assert.equal(baselineProfiles().find(item => item.id === 'class-start').arrivalPerSecond, 1000);
});

test('KAN-125 an in-process arrival reports actual completions and a monotonic elapsed time', async () => {
  const single = { ...profile, arrivalPerSecond: 1 };
  const run = await runArrivals({ stack: { ingressRequest: async () => ({ status: 200 }) },
    accounts: [{ uid: 'synthetic' }], mix: [{ id: 'me', weight: 1 }], profile: single });
  assert.ok(run.elapsedMs > 0);
  const result = summarise(single, run.results, { elapsedMs: run.elapsedMs });
  assert.equal(result.issued, 1);
  assert.equal(result.verdict, 'ok');
});

test('KAN-125 empty, incomplete and failed samples cannot certify a profile', () => {
  for (const rows of [[], [ok], [ok, ok, ok]]) assert.equal(report(rows).verdict, 'failed');
  for (const status of [0, 302, 400, 401, 403, 404, 409, 413, 422, 429, 500, 502, 503, 504, '200']) {
    assert.equal(report([ok, { status, latencyMs: 1 }]).verdict, 'failed', String(status));
  }
  for (const latencyMs of [-1, undefined, NaN, Infinity]) {
    assert.equal(report([ok, { status: 200, latencyMs }]).verdict, 'failed');
  }
  assert.equal(report([ok, { ...ok, error: 'offline' }]).verdict, 'failed');
  assert.equal(report([ok, ok]).verdict, 'ok');
});

test('KAN-125 actual throughput includes queue drain and separates successful completions', () => {
  const delayed = report([ok, { status: 201, latencyMs: 680 }], 4000);
  assert.equal(delayed.achievedPerSecond, 0.5);
  assert.equal(delayed.successfulPerSecond, 0.5);
  assert.equal(delayed.latency.p95, 680);
  assert.equal(delayed.latencyWithinTarget, 50);
  assert.equal(report([ok, ok], 750).achievedPerSecond, 2);
  for (const elapsedMs of [0, -1, NaN, Infinity]) {
    const invalid = report([ok, ok], elapsedMs);
    assert.equal(invalid.verdict, 'failed');
    assert.equal(invalid.achievedPerSecond, null);
  }
});

test('KAN-125 HTTP and webhook drivers require explicit retry timing and a typed overload response', async () => {
  const spec = { id: 'me', method: 'GET', pathname: '/api/auth/me' };
  const account = { uid: 'synthetic' };
  const send = [
    stack => issue(stack, account, spec, {}),
    stack => postWebhook(stack, { eventId: 'sample', event: {}, secret: 'synthetic' }),
  ];
  for (const [index, request] of send.entries()) {
    for (const status of [429, 503]) {
      const body = status === 429
        ? { statusCode: 429, message: 'Too many authentication requests. Wait a minute and retry.' }
        : index === 1
          ? { statusCode: 503, message: 'Payment adjustment processing is busy. Retry this notification.' }
          : { code: 'run_queue_busy', message: 'internal detail' };
      const response = { status, body, headers: { 'retry-after': '15' } };
      const read = async overrides => request({ ingressRequest: async () => ({ ...response, ...overrides }) });
      const row = await read({});
      assert.doesNotMatch(JSON.stringify(row), /internal detail/);
      const mixed = report([ok, row], 2000);
      assert.equal(mixed.verdict, 'degraded');
      assert.equal(mixed.achievedPerSecond, 1);
      assert.equal(mixed.successfulPerSecond, 0.5);
      assert.deepEqual(mixed.overloadCodes, [{ status, count: 1 }]);
      for (const change of [{ body: null }, { body: {} }, { body: 'proxy error' }, { headers: {} },
        { headers: { 'retry-after': 'never' } }, { headers: { 'retry-after': '0' } }]) {
        assert.equal(report([ok, await read(change)]).verdict, 'failed');
      }
    }
  }
});

test('KAN-125 automatic retry headers never turn configuration or dependency failures into admission control', async () => {
  const send = [
    stack => issue(stack, { uid: 'synthetic' }, { id: 'me', method: 'GET', pathname: '/api/auth/me' }, {}),
    stack => postWebhook(stack, { eventId: 'sample', event: {}, secret: 'synthetic' }),
  ];
  for (const request of send) {
    const read = async body => request({ ingressRequest: async () => ({ status: 503, body, headers: { 'retry-after': '15' } }) });
    for (const body of [{ statusCode: 503, message: 'Configuration unavailable' }, { code: 'busy' },
      { code: 'files_unavailable' }, { statusCode: 500, code: 'run_queue_busy' }]) {
      const row = await read(body);
      assert.equal(row.retryable, false);
      assert.equal(report([ok, row]).verdict, 'failed');
    }
    const queue = await read({ statusCode: 503, message: 'Payment adjustment processing is busy. Retry this notification.' });
    assert.equal(queue.retryable, queue.spec === 'webhook');
  }
});

test('KAN-125 invalid arrival settings stop before issuing traffic', async () => {
  for (const bad of [{ arrivalPerSecond: 0 }, { durationSeconds: -1 }, { durationSeconds: NaN }]) {
    let calls = 0;
    await assert.rejects(runArrivals({ stack: { ingressRequest: async () => { calls++; return { status: 200 }; } },
      accounts: [{}], mix: [{ id: 'me', weight: 1 }], profile: { ...profile, ...bad } }), /arrival profile/);
    assert.equal(calls, 0);
  }
});
