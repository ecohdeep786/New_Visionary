import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fixture from '../data-02/postgres-fixture.cjs';

const { req, backend, stagingDatabase } = fixture;
const { PrismaClient } = req('@prisma/client');
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { IngestionService, LocalDeterministicEmbedder, PostgresIngestionStore } = req('./dist/src/ingestion/index.js');

const owner = 'synthetic-curriculum-owner';
const bytes = Buffer.from('# Measurement\n\nA ruler can compare lengths.\n');
const digest = createHash('sha256').update(bytes).digest('hex');
const input = {
  requesterUid: owner,
  authorization: { ownerUid: owner, workspaceId: 'synthetic-school', rightsGrant: 'fixture', processingConsent: true },
  object: {
    ownerUid: owner, objectRef: 'gs://synthetic-private/original', generation: '101',
    digest, byteSize: bytes.length, contentType: 'text/markdown', manifestDigest: 'a'.repeat(64),
    manifestVerified: true, scanVerdict: 'clean', scannedAt: new Date().toISOString(),
  },
  provenance: { sourceId: 'test-source', language: 'English', provider: 'fixture', edition: 'First', version: '1', contentPublicId: null },
};

test('PostgreSQL makes checkpoints durable, retries safe, and stale output unobservable', async () => {
  const f = await stagingDatabase();
  const objects = new Map();
  let writes = 0;
  let blockWrite;
  let corrupted = false;
  const storage = {
    async put(name, data) {
      writes++;
      const generation = '9007199254740993';
      if (!objects.has(name)) objects.set(name, { generation, data: Buffer.from(data) });
      if (blockWrite) await blockWrite();
      return generation;
    },
    async read(name, generation, size) {
      const object = objects.get(name);
      assert.equal(object?.generation, generation);
      assert.equal(object.data.length, size);
      return corrupted ? Buffer.alloc(size) : Buffer.from(object.data);
    },
  };
  let active = true;
  const worker = store => new IngestionService(store, new LocalDeterministicEmbedder(16), {
    authority: async () => active ? { rightsRef: 'fixture', signatureRef: 'review', sealSignatureRef: 'seal' } : null,
    readOriginal: async () => bytes,
  });
  const newClient = () => new PrismaClient({ datasources: { db: { url: f.config.runtimeUrl } } });
  const afterRestart = newClient();

  try {
    await new MigrationRunner(f.store(), canonicalMigrations(backend)).applyAll();
    await f.grantRuntime();
    const firstStore = new PostgresIngestionStore(f.runtime, storage);
    const otherStore = new PostgresIngestionStore(afterRestart, storage);
    const initial = worker(firstStore);
    const second = worker(otherStore);
    const admissions = await Promise.all([initial.startFromOriginal(input), second.startFromOriginal(input)]);
    const id = admissions[0].job.jobId;
    assert.equal(admissions[1].job.jobId, id);
    assert.deepEqual(admissions.map(x => x.idempotentReplay).sort(), [false, true]);
    await initial.runStage(id, 'scan');
    await initial.runStage(id, 'parse');
    const parsedEvent = (await second.getStatus(id, owner)).stageReceipts.at(-1);
    assert.equal(parsedEvent.stage, 'parse');
    await f.runtime.$disconnect();

    corrupted = true;
    await assert.rejects(second.runStage(id, 'chunk'), { code: 'RUNNER_CONTEXT_LOST' });
    assert.deepEqual((await second.getStatus(id, owner)).completedStages, ['scan', 'parse']);
    corrupted = false;
    const resumed = await second.run(id);
    assert.equal(resumed.status, 'succeeded');
    assert.deepEqual(resumed.completedStages, ['scan', 'parse', 'chunk', 'embed', 'evaluate']);
    const result = await second.getResult(id, owner);
    assert.match(result.chunks[0].text, /compare lengths/);
    await assert.rejects(second.getResult(id, 'other-owner'), { code: 'AUTHORITY_DENIED' });
    const [record] = await afterRestart.$queryRaw`SELECT record,artifacts,result FROM curriculum_ingestion_jobs WHERE id=${id}`;
    assert.deepEqual(record.artifacts, {});
    assert.equal(record.result.generation, '9007199254740993');
    assert.equal(JSON.stringify(record).includes('compare lengths'), false);
    active = false;
    await assert.rejects(second.getResult(id, owner), { code: 'CONSENT_DENIED' });
    active = true;
    const page = await second.listEvents(id, owner, 0, 3);
    assert.equal(page.events.length, 3);
    assert.equal(page.events.filter(item => item.type === 'job.started').length, 1);
    const later = await second.listEvents(id, owner, page.nextCursor, 30);
    assert.ok(later.events.every(item => item.seq > page.nextCursor));
    assert.equal(later.events.at(-1).type, 'job.succeeded');

    const retryInput = { ...input, provenance: { ...input.provenance, sourceId: 'cancelled-fixture' } };
    const gettingCancelled = await second.startFromOriginal(retryInput);
    const cancelId = gettingCancelled.job.jobId;
    await second.runStage(cancelId, 'scan');
    let unblock;
    const gate = new Promise(resolve => { unblock = resolve; });
    let reachedWrite;
    const began = new Promise(resolve => { reachedWrite = resolve; });
    blockWrite = async () => { reachedWrite(); await gate; };
    const stage = second.runStage(cancelId, 'parse');
    try {
      await Promise.race([began, stage]);
      assert.equal((await initial.cancel(cancelId, owner)).status, 'cancelled');
    } finally {
      blockWrite = null;
      unblock();
    }
    await assert.rejects(stage, { code: 'JOB_CANCELLED' });
    const cancelled = await second.getStatus(cancelId, owner);
    assert.deepEqual(cancelled.completedStages, ['scan']);
    assert.deepEqual(await otherStore.artifacts(cancelId), {});
    assert.equal(await otherStore.getResult(cancelId), null);
    assert.equal((await second.listEvents(cancelId, owner)).events.at(-1).type, 'job.cancelled');
    assert.notEqual((await second.startFromOriginal(retryInput)).job.jobId, cancelId);
    const revokedInput = { ...input, provenance: { ...input.provenance, sourceId: 'revoked-fixture' } };
    const revokedId = (await second.startFromOriginal(revokedInput)).job.jobId;
    await second.runStage(revokedId, 'scan');
    blockWrite = async () => { active = false; };
    const revoked = await second.runStage(revokedId, 'parse');
    assert.equal(revoked.failure.code, 'CONSENT_DENIED');
    assert.deepEqual(revoked.completedStages, ['scan']);
    assert.deepEqual(await otherStore.artifacts(revokedId), {});
    assert.equal((await second.listEvents(revokedId, owner)).events.at(-1).type, 'stage.failed');
    assert.ok(writes >= 5);
  } finally {
    await afterRestart.$disconnect();
    await f.close();
  }
});

test('populated migration 21 upgrades without granting ingestion records to the application runtime', async () => {
  const f = await stagingDatabase();
  try {
    const migrations = canonicalMigrations(backend).filter(migration => migration.version <= 22);
    const previous = migrations.filter(migration => migration.version <= 21);
    const store = f.store();
    const old = new MigrationRunner(store, previous);
    await old.applyAll();
    const existing = await f.db.person.create({ data: { uid: 'existing-synthetic-learner' } });
    const runner = new MigrationRunner(store, migrations);

    await f.db.$executeRawUnsafe('ALTER DEFAULT PRIVILEGES IN SCHEMA "' + f.schema + '" GRANT SELECT ON TABLES TO "' + f.runtimeRole + '"');
    await assert.rejects(runner.applyAll(), /PRIVATE_CURRICULUM_INGESTION_GRANTS_DENIED/);
    assert.equal((await old.verify()).consistent, true);
    const [objects] = await f.db.$queryRaw`SELECT to_regclass('curriculum_ingestion_jobs')::text AS jobs,
      to_regclass('curriculum_ingestion_events')::text AS events`;
    assert.deepEqual(objects, { jobs: null, events: null });

    await f.db.$executeRawUnsafe('ALTER DEFAULT PRIVILEGES IN SCHEMA "' + f.schema + '" REVOKE SELECT ON TABLES FROM "' + f.runtimeRole + '"');
    const receipt = await runner.applyAll();
    assert.equal(receipt.applied, 1);
    assert.equal(receipt.receipts.at(-1).version, 22);
    assert.equal((await runner.verify()).consistent, true);
    assert.deepEqual(await f.db.person.findUnique({ where: { uid: existing.uid } }), existing);
    await assert.rejects(f.runtime.$queryRaw`SELECT id FROM curriculum_ingestion_jobs`, /permission denied/);
    await assert.rejects(f.runtime.$queryRaw`SELECT seq FROM curriculum_ingestion_events`, /permission denied/);
  } finally {
    await f.close();
  }
});
