const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const root = resolve(__dirname, '../upstream/backend');
const req = createRequire(resolve(root, 'package.json'));
req('ts-node').register({ project: resolve(root, 'tsconfig.json'), transpileOnly: true });
const { Timestamp } = req('firebase-admin/firestore');
const { TutorWorker } = req('./src/learning/tutor-worker.ts');
const { IntelligenceGateway } = req('./src/guide/intelligence-gateway.ts');

function harness() {
  let data, revision = 0, time = Date.now();
  const doc = {
    async get() {
      const saved = data;
      return { data: () => saved, readTime: Timestamp.fromMillis(++time),
        updateTime: revision ? Timestamp.fromMillis(revision) : undefined };
    },
    set(value) { data = value; revision++; },
  };
  const queue = {
    where() { return this; }, orderBy() { return this; }, limit() { return this; },
    async get() { if (this.offline) throw Error('Dispatch query unavailable'); return { docs: [] }; },
  };
  const db = { doc: () => doc, collectionGroup: () => queue,
    runTransaction: run => run({ get: ref => ref.get(), set: (ref, value) => ref.set(value) }) };
  const gateway = new IntelligenceGateway({ get: () => 'true' }, {}, { getDatabase: () => db });
  return { queue, probe: (provider, signal) => new TutorWorker(db, { capability: provider }, async () => true).probe(signal),
    status: async () => (await gateway.tutorStatus()).adapterVersion, revisions: () => revision };
}

test('KAN-71 live teaching loses readiness after invalid model, provider failure or queue outage and recovers', async () => {
  const h = harness();
  for (const provider of [async () => 'bad version', async () => null, async () => { throw Error('outage'); }]) {
    await h.probe(async () => 'ready-v1');
    assert.equal(await h.status(), 'ready-v1');
    assert.equal(await h.probe(provider), null);
    assert.equal(await h.status(), null);
  }
  await h.probe(async () => 'ready-v2');
  h.queue.offline = true;
  await assert.rejects(h.probe(async () => 'ready-v2'), /Dispatch query unavailable/);
  assert.equal(await h.status(), null);
  h.queue.offline = false;
  await h.probe(async () => 'ready-v3');
  assert.equal(await h.status(), 'ready-v3');
});

test('KAN-71 late probes cannot override newer outages or recovery across tutor workers', async () => {
  const h = harness();
  for (const [early, late] of [['old', null], [null, 'restored'], ['old', 'new']]) {
    const started = Promise.withResolvers(), result = Promise.withResolvers();
    const inflight = h.probe(() => { started.resolve(); return result.promise; });
    await started.promise;
    await h.probe(async () => late);
    result.resolve(early);
    assert.equal(await inflight, null);
    assert.equal(await h.status(), late);
  }
});

test('KAN-71 stopping a probe never advertises a new model or erases a healthy peer', async () => {
  const h = harness();
  const stop = new AbortController();
  await h.probe(async () => 'active');
  await h.probe(async () => { stop.abort(); return null; }, stop.signal);
  await h.probe(async () => 'cancelled', stop.signal);
  assert.equal(h.revisions(), 1);
  assert.equal(await h.status(), 'active');
});
