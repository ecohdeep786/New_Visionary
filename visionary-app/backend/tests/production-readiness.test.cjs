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
  const provider = (status, body) => async (url, init) => {
    assert.equal(init.signal, signal);
    assert.equal(init.redirect, 'error');
    if (typeof url === 'string') {
      assert.equal(url, 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token');
      assert.equal(init.headers['Metadata-Flavor'], 'Google');
      return identityResponse();
    }
    assert.equal(url.href, 'https://storage.googleapis.com/storage/v1/b/staging-file-quarantine/o/file-01%2Freadiness?fields=kind');
    assert.equal(init.method, undefined);
    assert.equal(init.headers.Authorization, 'Bearer test-identity');
    return Response.json(body, { status });
  };
  await checkCloudStorage(bucket, signal, provider(200, { kind: 'storage#object' }));
  await checkCloudStorage(bucket, signal, provider(404, {
    error: { code: 404, message: 'No such object: staging-file-quarantine/file-01/readiness' },
  }));
  for (const [status, body] of [
    [403, { error: { code: 403 } }],
    [404, { error: { code: 404, message: 'The specified bucket does not exist.' } }],
    [404, { error: { code: 404, message: 'No such object: other-bucket/file-01/readiness' } }],
    [200, {}],
  ]) {
    await assert.rejects(checkCloudStorage(bucket, signal, provider(status, body)), /Cloud Storage is unavailable/);
  }
  await assert.rejects(checkCloudStorage(bucket, signal, async () => Response.json({ access_token: 'untrusted' })),
    /Cloud Storage identity is unavailable/);
});

function identityResponse() {
  return Response.json({ access_token: 'test-identity' }, { headers: { 'Metadata-Flavor': 'Google' } });
}

test('a stalled workload-token request aborts and a fresh probe recovers', async () => {
  let lookups = 0;
  let storageReads = 0;
  const check = createReadinessCheck({
    cloudSql: healthy,
    firestore: healthy,
    cloudStorage: signal => checkCloudStorage('staging-file-quarantine', signal, async (url, init) => {
      if (url instanceof URL) {
        storageReads += 1;
        return Response.json({ kind: 'storage#object' });
      }
      if (++lookups > 1) return identityResponse();
      return new Promise((_, reject) =>
        init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
    }),
  }, () => {}, { timeoutMs: 10, reuseMs: 0 });

  assert.equal(await check(), false);
  assert.equal(storageReads, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await check(), true);
  assert.equal(lookups, 2);
  assert.equal(storageReads, 1);
});
