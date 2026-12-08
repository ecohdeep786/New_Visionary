const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createReadinessCheck, checkCloudStorage } =
  require('../upstream/backend/dist/src/platform/production-readiness.js');

const healthy = async () => {};

test('readiness is shared across concurrent requests and briefly reused', async () => {
  let reads = 0;
  const observations = [];
  const check = createReadinessCheck({
    cloudSql: healthy,
    firestore: healthy,
    async cloudStorage() { reads += 1; },
  }, state => observations.push(state));
  const initial = check();
  assert.equal(check(), initial);
  assert.equal(await initial, true);
  assert.equal(await check(), true);
  assert.equal(reads, 1);
  assert.deepEqual(observations, [[]]);
});

test('timeout returns unavailable without stacking slow calls and recovers', async () => {
  let finish;
  let reads = 0;
  let signal;
  const observations = [];
  const check = createReadinessCheck({
    cloudSql: healthy,
    firestore(abortSignal) {
      reads += 1;
      signal = abortSignal;
      if (reads > 1) return healthy();
      return new Promise(resolve => { finish = resolve; });
    },
    cloudStorage: healthy,
  }, state => observations.push(state), { timeoutMs: 10, reuseMs: 0 });
  assert.equal(await check(), false);
  assert.equal(signal.aborted, true);
  assert.equal(await check(), false);
  assert.equal(reads, 1);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await check(), true);
  assert.equal(reads, 2);
  assert.deepEqual(observations, [['firestore'], []]);
});

test('a rejected SQL probe is unavailable with only the dependency name in telemetry', async () => {
  const observations = [];
  const check = createReadinessCheck({
    async cloudSql() { throw Error('sensitive service diagnostics'); },
    firestore: healthy,
    cloudStorage: healthy,
  }, state => observations.push(state));
  assert.equal(await check(), false);
  assert.deepEqual(observations, [['cloudSql']]);
});

test('Cloud Storage checks object metadata within the allowed prefix without writes', async () => {
  const bucket = 'staging-file-quarantine';
  const { signal } = new AbortController();
  const accessToken = async () => 'test-identity';
  const provider = (status, body) => async (url, init) => {
    assert.equal(url.href, 'https://storage.googleapis.com/storage/v1/b/staging-file-quarantine/o/file-01%2Freadiness?fields=kind');
    assert.equal(init.method, undefined);
    assert.equal(init.headers.Authorization, 'Bearer test-identity');
    assert.equal(init.redirect, 'error');
    assert.equal(init.signal, signal);
    return Response.json(body, { status });
  };
  await checkCloudStorage(bucket, accessToken, signal, provider(200, { kind: 'storage#object' }));
  await checkCloudStorage(bucket, accessToken, signal, provider(404, {
    error: { code: 404, message: 'No such object: staging-file-quarantine/file-01/readiness' },
  }));
  for (const [status, body] of [
    [403, { error: { code: 403 } }],
    [404, { error: { code: 404, message: 'The specified bucket does not exist.' } }],
    [404, { error: { code: 404, message: 'No such object: other-bucket/file-01/readiness' } }],
    [200, {}],
  ]) {
    await assert.rejects(checkCloudStorage(bucket, accessToken, signal, provider(status, body)), /Cloud Storage is unavailable/);
  }
});
