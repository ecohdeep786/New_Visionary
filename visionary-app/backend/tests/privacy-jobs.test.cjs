const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { GcsPrivacyExports, maxPrivacyExportBytes } = require('../upstream/backend/dist/src/privacycore/privacy-export.gcs.js');
const { privacyJobView } = require('../upstream/backend/dist/src/privacycore/privacy-jobs.store.js');
const { recordExportPoll, runExportQueues, verifyExportWorkerHealth } = require('../upstream/backend/dist/src/privacycore/export-worker.js');

const id = 'a'.repeat(64);
const bucket = 'disposable-privacy-exports';
const name = 'account-exports/v1/' + id + '.json';
const bytes = Buffer.from('{"example":"synthetic artifact"}');
const digest = createHash('sha256').update(bytes).digest('hex');
const metadata = { name, bucket, generation: '572', size: String(bytes.length), contentType: 'application/json', metadata: { sha256: digest } };

test('an export uses create-only storage and a replay reads the pinned generation', async () => {
  let uploads = 0;
  const adapter = new GcsPrivacyExports(bucket, async () => 'fixture-only', async (url, init) => {
    assert.equal(url.origin, 'https://storage.googleapis.com');
    assert.equal(init.headers.Authorization, 'Bearer fixture-only');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    if (init.method === 'POST') {
      assert.equal(url.searchParams.get('ifGenerationMatch'), '0');
      assert.equal(url.searchParams.get('uploadType'), 'multipart');
      assert.match(init.headers['Content-Type'], /^multipart\/related; boundary=/);
      assert.ok(init.body.includes(bytes));
      assert.ok(init.body.includes('"cacheControl":"private, no-store"'));
      return ++uploads === 1 ? Response.json(metadata) : new Response(null, { status: 412 });
    }
    assert.ok(url.pathname.endsWith(encodeURIComponent(name)));
    if (url.searchParams.get('alt') !== 'media') return Response.json(metadata);
    assert.equal(url.searchParams.get('generation'), '572');
    assert.equal(url.searchParams.get('ifGenerationMatch'), '572');
    return new Response(bytes);
  });
  const pinned = await adapter.put(id, bytes);
  assert.deepEqual(pinned, { generation: '572', size: bytes.length, digest });
  assert.deepEqual(await adapter.put(id, bytes), pinned);
  assert.deepEqual(await adapter.read(id, pinned), bytes);
});

test('the attachment rejects tampering, oversized bytes and unknown generation metadata', async () => {
  let delivered = Buffer.alloc(bytes.length);
  const adapter = new GcsPrivacyExports(bucket, async () => 'fixture-only', async url =>
    url.searchParams.get('alt') === 'media' ? new Response(delivered) : Response.json({ ...metadata, generation: '0' }));
  const artifact = { generation: '572', size: bytes.length, digest };
  await assert.rejects(adapter.read(id, artifact), /integrity/);
  delivered = Buffer.alloc(bytes.length + 1);
  await assert.rejects(adapter.read(id, artifact), /size changed/);
  await assert.rejects(adapter.find(id), /Invalid export metadata/);
  await assert.rejects(adapter.put(id, Buffer.alloc(maxPrivacyExportBytes + 1)), /Invalid export size/);
  await assert.rejects(adapter.find('../other'), /Invalid export ID/);
});

test('the client view expires exactly at the server deadline and omits internal authority', () => {
  const job = { id, uid: 'fixture-session-owner', kind: 'export', state: 'ready',
    requestedAt: 100, updatedAt: 200, downloadUntil: 300, artifact: { generation: '572' }, workspaceId: 'private' };
  assert.equal(privacyJobView(job, 299).state, 'ready');
  const expired = privacyJobView(job, 300);
  assert.equal(expired.state, 'expired');
  assert.equal(expired.downloadUntil, null);
  assert.deepEqual(Object.keys(expired).sort(), ['downloadUntil', 'id', 'kind', 'requestedAt', 'state', 'updatedAt']);
});


// Exercise the real claim, worker, settlement and authorization with synthetic records.
// The object may outlive an interrupted worker or win a concurrent create-only upload.
async function replayExport(t, { stamp, collision = false, work = false, priorDeadline, fresh = false }) {
  const { PrivacyJobsService } = require('../upstream/backend/dist/src/privacycore/privacy-jobs.service.js');
  const now = Date.parse('2026-12-27T12:00:00.000Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const uid = 'owner', workspaceId = 'personal', field = work ? 'workDueAt' : 'dueAt';
  const job = { id, uid, workspaceId, kind: 'export', state: 'queued', [field]: now - 1,
    requestedAt: now - 2 * 86400000, updatedAt: now - 1, policyDigest: 'test', policyVersion: '1',
    ...(work && { archiveVersion: 2 }), ...(priorDeadline && { downloadUntil: priorDeadline }) };
  const events = [];
  const doc = { collection: () => ({ doc: () => ({}) }) };
  const db = {
    collection: () => ({
      doc: () => doc,
      where: name => ({ orderBy: () => ({ limit: () => ({ get: async () => ({
        docs: name === field ? [{ ref: doc, get: key => job[key] }] : [],
      }) }) }) }),
    }),
    runTransaction: operation => operation({
      get: async ref => { assert.equal(ref, doc); return { data: () => ({ ...job }) }; },
      update: (ref, patch) => { assert.equal(ref, doc); Object.assign(job, patch); },
      create: (_, event) => events.push(event.event),
    }),
  };
  const service = new PrivacyJobsService(
    { confirmDatabaseIdentity: async () => {}, getDatabase: () => db },
    { get: key => key === 'DATA_PRIVACY_EXPORTS_ENABLED' ? 'true' : undefined },
    { view: () => ({ policyDigest: 'test', policyVersion: '1' }) }, { personalExport: async () => [] },
    { withOwner: async (account, workspace, read) => {
      assert.equal(account, uid);
      assert.equal(workspace, workspaceId);
      return read();
    } }, {});
  let archive = Buffer.from(JSON.stringify({
    version: work ? 2 : 1, exportId: id, uid, workspaceId, savedLessons: [], exportedAt: stamp,
    ...(work && {
      savedBuild: { projects: [], versions: [], drafts: [], sourceDrafts: [], versionSources: [], sourceSnapshots: [], attachmentNames: [] },
      savedAsk: { conversations: [], drafts: [], messages: [], importedMessages: [] },
    }),
  }));
  const pinned = () => ({ generation: '572', size: archive.length, digest: createHash('sha256').update(archive).digest('hex') });
  let puts = 0;
  service.exportStorage = () => ({
    find: async () => collision || fresh ? null : pinned(),
    put: async (_, bytes) => { puts++; if (fresh) archive = bytes; return pinned(); },
    read: async (key, artifact) => { assert.equal(key, id); assert.deepEqual(artifact, pinned()); return archive; },
  });
  assert.equal(await service.processOne(), true);
  assert.equal(puts, collision || fresh ? 1 : 0);
  return { job, events, service, uid, now };
}

test('recovering saved work keeps only the remaining time on the original file', async t => {
  const { job, service, uid, events } = await replayExport(t, { stamp: '2026-12-26T13:00:00.000Z', work: true });
  assert.equal(privacyJobView(job).downloadUntil, '2026-12-27T13:00:00.000Z');
  assert.equal((await service.download(uid, id, async () => {})).archiveVersion, 2);
  t.mock.timers.tick(3600000);
  await assert.rejects(service.download(uid, id, async () => {}), error => error.getStatus() === 404);
  assert.equal(privacyJobView(job).state, 'expired');
  assert.equal(events.filter(e => e === 'download_authorized').length, 1);
});

for (const [name, options] of [
  ['exact deadline', { stamp: '2026-12-26T12:00:00.000Z' }],
  ['older object wins a create-only upload', { stamp: '2026-12-26T05:00:00.000Z', collision: true }],
  ['recorded deadline is earlier', { stamp: '2026-12-27T10:00:00.000Z', priorDeadline: Date.parse('2026-12-27T11:00:00Z') }],
]) test('recovery cannot renew an expired download when ' + name, async t => {
  const { service, uid, job, events } = await replayExport(t, options);
  assert.equal(privacyJobView(job).state, 'expired');
  await assert.rejects(service.download(uid, id, async () => {}), error => error.getStatus() === 404);
  assert.ok(!events.includes('download_authorized'));
});

for (const stamp of [undefined, '12/26/2026', '2026-12-28T01:00:00.000Z', '2026-12-01T01:00:00.000Z']) {
  test('no ready window for an unconfirmed preparation time ' + String(stamp), async t => {
    const { service, uid, job, events } = await replayExport(t, { stamp });
    assert.ok(['queued', 'failed'].includes(job.state));
    assert.equal(job.downloadUntil, undefined);
    await assert.rejects(service.download(uid, id, async () => {}), error => error.getStatus() === 404);
    assert.ok(!events.includes('download_authorized'));
  });
}

test('a newly prepared export keeps its full day and still checks the owner and current session', async t => {
  const { job, service, uid, events } = await replayExport(t, { fresh: true });
  assert.equal(privacyJobView(job).downloadUntil, '2026-12-28T12:00:00.000Z');
  await assert.rejects(service.download('other', id, async () => {}), error => error.getStatus() === 404);
  await assert.rejects(service.download(uid, id, async () => { throw Error('signed out'); }));
  assert.ok(!events.includes('download_authorized'));
  assert.equal((await service.download(uid, id, async () => {})).archiveVersion, 1);
});

test('a download must still match the original authorized workspace, policy, version and deadline at delivery', async t => {
  for (const [name, patch] of Object.entries({
    workspace: { workspaceId: 'other-workspace' }, policy: { policyDigest: 'other-policy' },
    revision: { policyVersion: 'next' }, format: { archiveVersion: 2 },
    deadline: { downloadUntil: Number.NaN }, extended: { downloadUntil: Date.parse('2030-01-01T00:00:00Z') },
  })) await t.test(name, async sub => {
    const { job, service, uid, events } = await replayExport(sub, { fresh: true });
    await assert.rejects(service.download(uid, id, async () => { Object.assign(job, patch); }), e => e.getStatus() === 404);
    assert.equal(events.includes('download_authorized'), false);
  });
});

test('the current policy must still authorize a prepared export when the session is checked again', async t => {
  const { service, uid, events } = await replayExport(t, { fresh: true });
  await assert.rejects(service.download(uid, id, async () => {
    service.policy.view = () => ({ policyDigest: 'changed', policyVersion: '2' });
  }), e => e.getStatus() === 404);
  assert.equal(events.includes('download_authorized'), false);
});

test('an outdated export is unavailable before storage is read', async t => {
  const { service, uid, events } = await replayExport(t, { fresh: true });
  service.policy.view = () => ({ policyVersion: '2', policyDigest: 'changed' });
  let storageRead = false;
  service.exportStorage = () => { storageRead = true; throw Error('unexpected storage read'); };
  await assert.rejects(service.detail(uid, id), error => error.getStatus() === 404);
  await assert.rejects(service.download(uid, id, async () => {}), error => error.getStatus() === 404);
  assert.equal(storageRead, false);
  assert.equal(events.includes('download_authorized'), false);
});

function syntheticRequestStore() {
  const { PrivacyJobsStore } = require('../upstream/backend/dist/src/privacycore/privacy-jobs.store.js');
  const records = new Map();
  const ref = path => ({ path, collection: name => ref(path + '/' + name), doc: key => ref(path + '/' + (key ?? records.size)) });
  const store = new PrivacyJobsStore({
    collection: ref,
    runTransaction: async run => run({
      get: async key => ({ exists: records.has(key.path), data: () => records.get(key.path) }),
      create: (key, value) => { assert.ok(!records.has(key.path)); records.set(key.path, value); },
      set: (key, value) => records.set(key.path, { ...records.get(key.path), ...value }),
    }),
  }, () => 100);
  return { records, store };
}

test('a new policy never aliases an earlier queued export, including during retries', async () => {
  const { store } = syntheticRequestStore();
  const request = (command, version) => store.request('owner', 'export', command,
    { policyVersion: version, policyDigest: 'digest-' + version }, 'personal');
  const first = await request('first', '1');
  const second = await request('alias', '1');
  assert.equal(second.job.id, first.job.id);
  for (const key of ['first', 'alias']) await assert.rejects(request(key, '2'), e => e.getStatus() === 409);
  const newer = await request('replacement', '2');
  assert.equal(newer.created, true);
  assert.notEqual(newer.job.id, first.job.id);
  assert.equal((await request('replay', '2')).job.id, newer.job.id);
});

test('a new command replaces an invalid deadline while a prior command remains idempotent', async () => {
  for (const deadline of ['500', 500.5, 8640000000000001, 100, 500]) {
    const { records, store } = syntheticRequestStore();
    const request = key => store.request('owner', 'export', key, { policyVersion: '1', policyDigest: 'digest' }, 'personal');
    const first = await request('first');
    const stored = records.get('visionary_privacy_jobs/' + first.job.id);
    Object.assign(stored, { state: 'ready', downloadUntil: deadline });
    assert.equal(privacyJobView(stored, 100).state, deadline === 500 ? 'ready' : 'expired');
    const next = await request('next');
    assert.equal(next.created, deadline !== 500);
    assert.equal((await request('first')).job.id, first.job.id);
  }
});

const emulator = process.env.VISIONARY_PRIVACY_QA_FIRESTORE_HOST;
test('an expired worker lease is fenced and concurrent account commands converge', { skip: !emulator }, async () => {
  assert.match(emulator, /^127\.0\.0\.1:\d{2,5}$/);
  assert.ok(Number(emulator.split(':')[1]) <= 65535);
  // This contract uses a separate disposable project and a fresh fixture UID.
  process.env.FIRESTORE_EMULATOR_HOST = emulator;
  const backendRequire = require('node:module').createRequire(require('node:path').resolve(__dirname, '../upstream/backend/package.json'));
  const { initializeApp, deleteApp } = backendRequire('firebase-admin/app');
  const { getFirestore } = backendRequire('firebase-admin/firestore');
  const { randomUUID } = require('node:crypto');
  const { PrivacyJobsStore } = require('../upstream/backend/dist/src/privacycore/privacy-jobs.store.js');
  const app = initializeApp({ projectId: 'demo-visionary-privacy-tests' }, randomUUID());
  const db = getFirestore(app);
  let now = Date.now();
  const store = new PrivacyJobsStore(db, () => now);
  const uid = 'privacy-disposable-' + randomUUID();
  const policy = { policyVersion: 'fixture', policyDigest: 'a'.repeat(64) };
  try {
    const one = randomUUID(), two = randomUUID();
    const [first, second] = await Promise.all([
      store.request(uid, 'export', one, policy, 'personal-fixture'),
      store.request(uid, 'export', two, policy, 'personal-fixture'),
    ]);
    assert.equal(first.job.id, second.job.id);
    assert.notEqual(first.created, second.created);
    assert.equal((await store.export('other-' + uid, first.job.id)), null);
    const lease = await store.claim();
    assert.equal(lease?.id, first.job.id);
    assert.equal(await store.claim(), null);
    now = lease.dueAt + 1;
    const restarted = new PrivacyJobsStore(db, () => now);
    const next = await restarted.claim();
    assert.equal(next?.id, lease.id);
    assert.notEqual(next?.lease, lease.lease);
    const artifact = { generation: '572', size: bytes.length, digest };
    const prepared = { artifact, preparedAt: now };
    assert.equal(await store.settle(lease, prepared), false);
    assert.equal(await restarted.settle(next, prepared), true);
    const ready = await store.export(uid, next.id);
    assert.equal(await store.confirmDownload('other-' + uid, next.id, ready), false);
    assert.equal(await store.confirmDownload(uid, next.id, ready), true);
    assert.equal((await store.status(uid)).exportJob.state, 'ready');
    now += 86400001;
    const renewed = await store.request(uid, 'export', randomUUID(), policy, 'personal-fixture');
    assert.notEqual(renewed.job.id, next.id);
    for (const original of [one, two]) {
      const replay = await store.request(uid, 'export', original, policy, 'personal-fixture');
      assert.equal(replay.job.id, next.id);
      assert.equal(replay.created, false);
    }
    // Leave the isolated queue terminal so repeated rehearsals can reuse it.
    const last = await store.claim();
    assert.equal(last.id, renewed.job.id);
    await store.settle(last, null, false);
    const records = await db.collection('visionary_privacy_jobs').doc(next.id).collection('events').get();
    assert.ok(records.docs.some(event => event.get('event') === 'download_authorized'));

    const workCommand = randomUUID();
    const [work, repeat] = await Promise.all([
      store.request(uid, 'export', workCommand, policy, 'personal-fixture', 2),
      store.request(uid, 'export', randomUUID(), policy, 'personal-fixture', 2),
    ]);
    assert.equal(work.job.id, repeat.job.id);
    assert.equal(work.job.archiveVersion, 2);
    assert.equal(work.job.dueAt, undefined);
    assert.equal(work.job.workDueAt, now);
    assert.equal(privacyJobView(work.job, now).archiveVersion, 2);
    assert.equal((await store.status(uid)).exportJob.id, renewed.job.id);
    assert.equal((await store.status(uid, 2)).exportJob.id, work.job.id);
    await assert.rejects(store.request(uid, 'export', workCommand, policy, 'personal-fixture'), error => error.getStatus() === 409);
    assert.ok((await db.collection('visionary_privacy_jobs').where('dueAt', '<=', now).get()).empty);
    const workLease = await store.claim();
    assert.equal(workLease.id, work.job.id);
    now = workLease.dueAt + 1;
    const recovered = await restarted.claim();
    assert.equal(recovered.id, work.job.id);
    assert.notEqual(recovered.lease, workLease.lease);
    assert.equal(await store.settle(workLease, prepared), false);
    assert.equal(await restarted.settle(recovered, null, false, 'size_limit'), true);
    const failed = privacyJobView((await store.status(uid, 2)).exportJob, now);
    assert.equal(failed.state, 'failed');
    assert.equal(failed.failureReason, 'size_limit');
    assert.equal(await restarted.confirmDownload(uid, workLease.id, { ...workLease, artifact }), false);
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
});

test('a slow account export leaves the organization queue free to poll and report health', { timeout: 3000 }, async () => {
  let finishAccount, organizationObserved;
  const accountWork = new Promise(resolve => { finishAccount = resolve; });
  const organizationPolled = new Promise(resolve => { organizationObserved = resolve; });
  const observed = [];
  const batch = runExportQueues([
    { queue: 'account', processOne: () => accountWork },
    { queue: 'organization', processOne: async () => false },
  ], async queue => {
    observed.push(queue);
    if (queue === 'organization') organizationObserved();
  });
  try {
    await organizationPolled;
    assert.deepEqual(observed, ['organization']);
  } finally {
    finishAccount(false);
  }
  assert.deepEqual(await batch, [
    { queue: 'account', processed: 0, failed: false },
    { queue: 'organization', processed: 0, failed: false },
  ]);
  assert.deepEqual(observed, ['organization', 'account']);
});

test('the worker retains its shared budget and a failed queue does not record a poll', async () => {
  const checks = [];
  const observed = [];
  const outcomes = await runExportQueues(['account', 'organization'].map(queue => ({
    queue,
    check: async () => { checks.push(queue); },
    processOne: async () => true,
  })), async queue => { observed.push(queue); });
  assert.equal(outcomes.reduce((sum, lane) => sum + lane.processed, 0), 8);
  assert.ok(outcomes.every(lane => lane.processed > 0 && !lane.failed));
  assert.deepEqual(checks.sort(), ['account', 'organization']);
  assert.deepEqual(observed.sort(), ['account', 'organization']);

  observed.length = 0;
  const partial = await runExportQueues([
    { queue: 'account', processOne: async () => { throw Error('synthetic account queue outage'); } },
    { queue: 'organization', processOne: async () => false },
  ], async queue => { observed.push(queue); });
  assert.deepEqual(partial, [
    { queue: 'account', processed: 0, failed: true },
    { queue: 'organization', processed: 0, failed: false },
  ]);
  assert.deepEqual(observed, ['organization']);
});

test('release readiness requires a fresh Firestore poll from each enabled queue', { skip: !emulator }, async () => {
  assert.match(emulator, /^127\.0\.0\.1:\d{2,5}$/);
  assert.ok(Number(emulator.split(':')[1]) <= 65535);
  process.env.FIRESTORE_EMULATOR_HOST = emulator;
  const backendRequire = require('node:module').createRequire(require('node:path').resolve(__dirname, '../upstream/backend/package.json'));
  const { initializeApp, deleteApp } = backendRequire('firebase-admin/app');
  const { getFirestore, Timestamp } = backendRequire('firebase-admin/firestore');
  const { randomUUID } = require('node:crypto');
  const app = initializeApp({ projectId: 'demo-visionary-export-worker-tests' }, randomUUID());
  const db = getFirestore(app);
  const both = ['account', 'organization'];
  const organization = db.collection('visionary_operational_checks').doc('export-worker-v1-organization');
  try {
    await assert.rejects(verifyExportWorkerHealth(db, both), /polling is unavailable/);
    await recordExportPoll(db, 'account');
    await verifyExportWorkerHealth(db, ['account']);
    await assert.rejects(verifyExportWorkerHealth(db, both), /polling is unavailable/);

    await recordExportPoll(db, 'organization');
    await verifyExportWorkerHealth(db, both);
    const recorded = await organization.get();
    const serverNow = recorded.readTime.toMillis();
    assert.deepEqual(Object.keys(recorded.data()).sort(), ['checkedAt', 'version']);

    for (const badPoll of [
      { version: 0, checkedAt: recorded.get('checkedAt') },
      { version: 1, checkedAt: Timestamp.fromMillis(serverNow - 181_000) },
      { version: 1, checkedAt: Timestamp.fromMillis(serverNow + 60_000) },
    ]) {
      await organization.set(badPoll);
      await assert.rejects(verifyExportWorkerHealth(db, both), /polling is unavailable/);
    }
    await recordExportPoll(db, 'organization');
    await verifyExportWorkerHealth(db, both);
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
});
