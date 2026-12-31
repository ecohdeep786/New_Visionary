const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { backend, req, stagingDatabase } = require('./contracts/data-02/postgres-fixture.cjs');
const { createReadinessCheck, checkCloudStorage, checkPublishedCurriculum, productionReadiness } =
  req('./dist/src/platform/production-readiness.js');
const { BuildAppRuntime } = req('./dist/src/projects/project-app-runtime.js');
const { buildRunWorkerReady } = req('./dist/src/projects/project-runs.js');

const healthy = async () => {};

test('export readiness verifies the workload identity before opening Firestore', async () => {
  let identityChecks = 0;
  let databaseReads = 0;
  const accounts = {
    async confirmDatabaseIdentity() {
      identityChecks++;
      throw Error('synthetic workload credential unavailable');
    },
    getDatabase() { databaseReads++; throw Error('unexpected Firestore connection'); },
  };
  const config = { get: key => key === 'DATA_PRIVACY_EXPORTS_ENABLED' ? 'true' : undefined };
  const workspace = { connect() { throw Error('synthetic workspace binding unavailable'); } };
  assert.equal(await productionReadiness(config, workspace, accounts, {})(), false);
  assert.equal(identityChecks, 2);
  assert.equal(databaseReads, 0);
});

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

test('full release requires a published Professional catalogue and fresh Build worker profiles', {
  skip: !process.env.DATA_TEST_DATABASE_URL, timeout: 180_000,
}, async t => {
  const f = await stagingDatabase();
  t.after(() => f.close());
  const migration = spawnSync(process.execPath, [req.resolve('prisma/build/index.js'), 'migrate', 'deploy',
    '--schema', join(backend, 'prisma', 'schema.prisma')], {
    cwd: backend, env: { ...process.env, DATABASE_URL: f.config.migrationUrl, DIRECT_URL: f.config.migrationUrl },
    encoding: 'utf8', timeout: 150_000,
  });
  assert.equal(migration.status, 0, 'The disposable Prisma history must apply.');
  await f.grantRuntime();
  const { importCurriculumBundle } = req('./dist/prisma/curriculum-import.js');
  const school = JSON.parse(await readFile(join(backend, 'prisma', 'curriculum', 'cbse-secondary-2026-27.json'), 'utf8'));
  await importCurriculumBundle(f.db, school);
  const core = () => f.runtime.$transaction(tx => checkPublishedCurriculum(tx, false));
  const full = () => f.runtime.$transaction(tx => checkPublishedCurriculum(tx, true));
  await core();
  await assert.rejects(full(), /Published Professional curriculum is unavailable/);
  const { professionalTracksFixture } = await import('../../frontend/scripts/professional-track-fixture.mjs');
  await importCurriculumBundle(f.db, professionalTracksFixture({ status: 'candidate' }));
  await assert.rejects(full(), /Published Professional curriculum is unavailable/);
  await importCurriculumBundle(f.db, professionalTracksFixture({ revision: 2 }));
  await full();
  await f.admin.$executeRawUnsafe('REVOKE SELECT ON "' + f.schema + '".published_topic_studies FROM "' + f.runtimeRole + '"');
  await assert.rejects(full(), /Published study access could not be confirmed/);

  await f.db.$executeRaw`INSERT INTO build_runner_health (profile,seen_at) VALUES
    ('isolated-v1',clock_timestamp()),('interactive-v1',clock_timestamp() - INTERVAL '2 minutes')`;
  assert.deepEqual(await f.runtime.$transaction(async tx => [
    await buildRunWorkerReady(tx), await buildRunWorkerReady(tx, 'interactive-v1'),
  ]), [true, false]);
  await f.db.$executeRaw`UPDATE build_runner_health SET seen_at=clock_timestamp() WHERE profile='interactive-v1'`;
  assert.equal(await f.runtime.$transaction(tx => buildRunWorkerReady(tx, 'interactive-v1')), true);
});

test('interactive Build readiness requires the authenticated runtime and its reviewed profile', async () => {
  const origin = 'https://fixture-build-runtime.run.app';
  const { signal } = new AbortController();
  const headers = async audience => {
    assert.equal(audience, origin);
    return { Authorization: 'Bearer test.header.signature' };
  };
  const provider = (status, reply) => async (url, init) => {
    assert.equal(url, origin + '/build/health');
    assert.equal(init.signal, signal);
    assert.equal(init.headers.get('Authorization'), 'Bearer test.header.signature');
    assert.equal(init.redirect, 'error');
    assert.equal(init.method, undefined);
    return Response.json(reply, { status });
  };
  await new BuildAppRuntime(origin, headers, provider(200, { version: 1, profile: 'interactive-v1' })).verifyReady(signal);
  for (const [status, reply] of [[403, {}], [503, {}], [200, { version: 1, profile: 'isolated-v1' }],
    [200, { version: 2, profile: 'interactive-v1' }]]) {
    await assert.rejects(new BuildAppRuntime(origin, headers, provider(status, reply)).verifyReady(signal),
      error => error.getResponse().code === 'app_runner_unavailable');
  }
  await assert.rejects(new BuildAppRuntime(origin, async () => ({}), () => assert.fail('An anonymous probe is not accepted.'))
    .verifyReady(signal), error => error.getResponse().code === 'app_runner_unavailable');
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
