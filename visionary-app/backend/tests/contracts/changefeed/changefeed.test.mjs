/**
 * SYNC-01 (KAN-139) — authorized durable change/run observation across
 * account, billing and every released workspace domain: owning-store
 * event/outbox records, opaque scoped cursors, ordered revisions,
 * replay/refetch and expiry semantics; bounded polling and SSE where
 * streaming is needed; reauthorized connect/reconnect/delivery; a feed event
 * never executes a command or proves commit.
 *
 * Proven here:
 *   1.  Owning-store records: per-surface strictly-increasing ordered
 *       revisions; ordered pages with reference ids only.
 *   2.  Raw private content refuses at the record boundary.
 *   3.  Opaque scoped cursors: nonce-padded (sequence never exposed raw);
 *       tampered/unknown tokens refuse; a cursor bound to another caller or
 *       surface refuses (a cursor alone grants nothing).
 *   4.  Ordered replay/refetch is deterministic from any retained cursor.
 *   5.  Expiry: a cursor fallen out of the retention window refuses honestly
 *       (cursor_expired) with a resync point.
 *   6.  Bounded polling: page limits enforced.
 *   7.  Run observation rides the same authorized cursor path.
 *   8.  Delivery modes: bounded polling default; SSE allowed; websocket
 *       refuses without a recorded explicit bidirectional need.
 *   9.  Reauthorized connect/reconnect/delivery: revoked delivery refuses
 *       everything; re-grant restores; the authenticated caller is the
 *       authority (not the token).
 *   10. Observation only: no command path exists; records are never commit
 *       proofs; one owner's events are invisible to another.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

req('ts-node').register({ project: resolve(backendRoot, 'tsconfig.json'), transpileOnly: true });
const { ChangefeedService } = req('./src/changefeed/changefeed-service.ts');
const { InMemoryChangefeedStore } = req('./src/changefeed/changefeed-lookups.ts');

const OWNER = { uid: 'uid_learner_1', workspaceId: 'ws_personal' };
const STRANGER = { uid: 'uid_stranger', workspaceId: 'ws_personal' };
const FOREIGN_WS = { uid: 'uid_learner_1', workspaceId: 'ws_other' };

async function makeService(limits) {
  const store = new InMemoryChangefeedStore();
  const service = new ChangefeedService(store, limits ?? { maxPageSize: 50, retentionWindow: 1000 });
  return { store, service };
}

async function seedBuildEvents(service, owner, count) {
  const events = [];
  for (let i = 1; i <= count; i++) {
    events.push(await service.recordEvent(owner, 'build', i === 2 ? 'run_status' : 'project_revised', { projectId: 'proj_1', runId: 'run_7' }));
  }
  return events;
}

// ---------------------------------------------------------------------------

test('owning-store records: per-surface strictly-increasing ordered revisions; pages return reference ids only, in order', async () => {
  const { service } = await makeService();
  const events = await seedBuildEvents(service, OWNER, 3);
  assert.deepEqual(events.map((e) => e.seq), [1, 2, 3]);
  const cursor = await service.issueCursor(OWNER, 'build');
  const page = await service.poll(OWNER, 'build', cursor.token, 50);
  assert.deepEqual(page.events.map((e) => e.seq), []);
  await service.recordEvent(OWNER, 'build', 'project_revised', { projectId: 'proj_1' });
  const page2 = await service.poll(OWNER, 'build', cursor.token, 50);
  assert.deepEqual(page2.events.map((e) => e.seq), [4]);
  assert.equal(page2.events[0].isCommitProof, false);
  assert.deepEqual(Object.keys(page2.events[0].refs), ['projectId']);
});

test('raw private content refuses at the record boundary', async () => {
  const { service } = await makeService();
  await assert.rejects(
    () => service.recordEvent(OWNER, 'teaching', 'turn_recorded', { learner_text: 'the full learner answer' }),
    (e) => e.code === 'private_content_refused',
  );
  await assert.rejects(
    () => service.recordEvent(OWNER, 'teaching', 'turn_recorded', { fullTranscript: 'raw' }),
    (e) => e.code === 'private_content_refused',
  );
  // Reference ids are fine.
  const ok = await service.recordEvent(OWNER, 'teaching', 'turn_recorded', { conversationId: 'conv_1', turnId: 't_9' });
  assert.equal(ok.refs.conversationId, 'conv_1');
});

test('OPAQUE scoped cursors: nonce-padded tokens; tampered/unknown tokens refuse; a cursor bound to another caller or surface refuses', async () => {
  const { service } = await makeService();
  await seedBuildEvents(service, OWNER, 2);
  const cursor = await service.issueCursor(OWNER, 'build');
  // Opaque: the token is not the raw sequence and not a guessable integer.
  assert.notEqual(cursor.token, String(cursor.seq));
  assert.ok(cursor.token.length > 10);
  // Unknown/tampered token refuses.
  await assert.rejects(
    () => service.poll(OWNER, 'build', 'cur_forged_999', 50),
    (e) => e.code === 'cursor_invalid',
  );
  // A valid token presented by ANOTHER caller refuses (authority is the
  // caller, never the token).
  await assert.rejects(
    () => service.poll(STRANGER, 'build', cursor.token, 50),
    (e) => e.code === 'cursor_invalid',
  );
  await assert.rejects(
    () => service.poll(FOREIGN_WS, 'build', cursor.token, 50),
    (e) => e.code === 'cursor_invalid',
  );
  // A build cursor used on a different surface refuses.
  await assert.rejects(
    () => service.poll(OWNER, 'billing', cursor.token, 50),
    (e) => e.code === 'cursor_invalid',
  );
});

test('ordered replay/refetch: polling from any retained cursor replays the same ordered suffix deterministically', async () => {
  const { service } = await makeService();
  const cursor = await service.issueCursor(OWNER, 'build'); // seq 0
  for (let i = 0; i < 2; i++) {
    await service.recordEvent(OWNER, 'build', 'project_revised', { projectId: 'proj_1' });
  }
  // Bounded first page leaves a retained cursor at seq 2.
  const firstPage = await service.poll(OWNER, 'build', cursor.token, 2);
  assert.deepEqual(firstPage.events.map((e) => e.seq), [1, 2]);
  for (let i = 0; i < 3; i++) {
    await service.recordEvent(OWNER, 'build', 'project_revised', { projectId: 'proj_1' });
  }
  // Refetch from the same retained cursor replays the same ordered suffix.
  const replayA = await service.poll(OWNER, 'build', firstPage.nextCursor.token, 50);
  const replayB = await service.poll(OWNER, 'build', firstPage.nextCursor.token, 50);
  assert.deepEqual(replayA.events.map((e) => e.seq), [3, 4, 5]);
  assert.deepEqual(replayB.events.map((e) => e.seq), [3, 4, 5]);
  assert.equal(JSON.stringify(replayA.events), JSON.stringify(replayB.events));
});

test('expiry: a cursor fallen out of the retention window refuses honestly with a resync point', async () => {
  const { store, service } = await makeService({ maxPageSize: 50, retentionWindow: 10 });
  await seedBuildEvents(service, OWNER, 5);
  const stale = await service.issueCursor(OWNER, 'build');
  // The surface advances far past the stale cursor's revision.
  for (let i = 0; i < 20; i++) {
    await service.recordEvent(OWNER, 'build', 'project_revised', { projectId: 'proj_' + i });
  }
  await assert.rejects(
    () => service.poll(OWNER, 'build', stale.token, 50),
    (e) => e.code === 'cursor_expired',
  );
  // Honest resync: a fresh cursor starts at the latest revision.
  const fresh = await service.issueCursor(OWNER, 'build');
  assert.equal(fresh.seq, 25);
  const page = await service.poll(OWNER, 'build', fresh.token, 50);
  assert.equal(page.events.length, 0);
});

test('an initial page never hands out an already expired continuation', async () => {
  const { service } = await makeService({ maxPageSize: 2, retentionWindow: 3 });
  await seedBuildEvents(service, OWNER, 3);
  const page = await service.poll(OWNER, 'build', null, 2);
  assert.deepEqual(page.events.map(e => e.seq), [1, 2]);
  assert.deepEqual((await service.poll(OWNER, 'build', page.nextCursor.token, 2)).events.map(e => e.seq), [3]);
  await seedBuildEvents(service, OWNER, 3);
  await assert.rejects(service.poll(OWNER, 'build', null, 2), { code: 'cursor_expired' });
  const current = await service.issueCursor(OWNER, 'build');
  assert.equal(current.seq, 6);
  await seedBuildEvents(service, OWNER, 1);
  const resumed = await service.poll(OWNER, 'build', current.token, 2);
  assert.deepEqual(resumed.events.map(e => e.seq), [7]);
});

test('bounded polling: page limits are enforced', async () => {
  const { service } = await makeService({ maxPageSize: 3, retentionWindow: 1000 });
  const cursor = await service.issueCursor(OWNER, 'build'); // seq 0
  await seedBuildEvents(service, OWNER, 5);
  await assert.rejects(
    () => service.poll(OWNER, 'build', cursor.token, 4),
    (e) => e.code === 'limit_exceeded',
  );
  const page = await service.poll(OWNER, 'build', cursor.token, 3);
  assert.deepEqual(page.events.map((e) => e.seq), [1, 2, 3]);
  assert.equal(page.hasMore, true);
  assert.ok(page.nextCursor);
  const page2 = await service.poll(OWNER, 'build', page.nextCursor.token, 3);
  assert.deepEqual(page2.events.map((e) => e.seq), [4, 5]);
  assert.equal(page2.hasMore, false);
});

test('full final pages have no continuation and only read one extra row', async () => {
  const { service, store } = await makeService({ maxPageSize: 2, retentionWindow: 1000 });
  await seedBuildEvents(service, OWNER, 4);
  await assert.rejects(service.poll(OWNER, 'build', '', 2), { code: 'cursor_invalid' });
  const read = store.eventsAfter.bind(store);
  const counts = [];
  store.eventsAfter = async (...args) => {
    const rows = await read(...args);
    counts.push(rows.length);
    return rows;
  };
  const first = await service.poll(OWNER, 'build', null, 2);
  const last = await service.poll(OWNER, 'build', first.nextCursor.token, 2);
  assert.equal(first.hasMore, true);
  assert.equal(last.hasMore, false);
  assert.deepEqual(counts, [3, 2]);
  assert.deepEqual(last.events.map(e => e.seq), [3, 4]);
  await seedBuildEvents(service, OWNER, 1);
  const next = await service.poll(OWNER, 'build', last.nextCursor.token, 2);
  assert.deepEqual(next.events.map(e => e.seq), [5]);
});

test('a page cannot leave after revocation while persisting its cursor', async () => {
  const { service, store } = await makeService();
  await seedBuildEvents(service, OWNER, 2);
  const save = store.saveCursor.bind(store);
  store.saveCursor = async cursor => {
    await save(cursor);
    await service.setDeliveryRevoked(OWNER, true);
  };
  await assert.rejects(service.poll(OWNER, 'build', null, 1), { code: 'delivery_revoked' });
});

test('scope keys and in-flight polls keep their original identity', async () => {
  const { service } = await makeService();
  const a = { uid: 'owner|x', workspaceId: 'team' };
  const b = { uid: 'owner', workspaceId: 'x|team' };
  await seedBuildEvents(service, a, 1);
  const reading = service.poll(b, 'build', null, 1);
  Object.assign(b, a);
  assert.equal((await reading).events.length, 0);
  await service.setDeliveryRevoked(a, true);
  assert.equal((await service.poll({ uid: 'owner', workspaceId: 'x|team' }, 'build', null, 1)).events.length, 0);
});

test('run observation rides the same authorized cursor path', async () => {
  const { service } = await makeService();
  const cursor = await service.issueCursor(OWNER, 'build');
  await service.recordEvent(OWNER, 'build', 'run_status', { runId: 'run_7', status: 'running' });
  await service.recordEvent(OWNER, 'build', 'run_status', { runId: 'run_7', status: 'succeeded' });
  const page = await service.poll(OWNER, 'build', cursor.token, 50);
  assert.deepEqual(page.events.map((e) => e.kind), ['run_status', 'run_status']);
  assert.deepEqual(page.events.map((e) => e.refs.status), ['running', 'succeeded']);
});

test('delivery modes: bounded polling default; SSE allowed; websocket refuses without a recorded explicit bidirectional need', async () => {
  const { service } = await makeService();
  assert.equal((await service.subscribe(OWNER, { mode: 'bounded_polling', surface: 'build', bidirectionalNeed: null })).mode, 'bounded_polling');
  assert.equal((await service.subscribe(OWNER, { mode: 'sse', surface: 'build', bidirectionalNeed: null })).mode, 'sse');
  await assert.rejects(
    () => service.subscribe(OWNER, { mode: 'websocket', surface: 'build', bidirectionalNeed: null }),
    (e) => e.code === 'websocket_requires_explicit_need',
  );
  const ws = await service.subscribe(OWNER, {
    mode: 'websocket',
    surface: 'build',
    bidirectionalNeed: 'approved two-way tutoring session control (recorded need)',
  });
  assert.equal(ws.mode, 'websocket');
});

test('reauthorized connect/reconnect/delivery: revoked delivery refuses everything; re-grant restores; the caller is the authority', async () => {
  const { service } = await makeService();
  const cursor = await service.issueCursor(OWNER, 'build'); // seq 0
  await seedBuildEvents(service, OWNER, 2);
  await service.setDeliveryRevoked(OWNER, true);
  // Even a VALID cursor delivers nothing while delivery is revoked.
  await assert.rejects(
    () => service.poll(OWNER, 'build', cursor.token, 50),
    (e) => e.code === 'delivery_revoked',
  );
  await assert.rejects(
    () => service.subscribe(OWNER, { mode: 'sse', surface: 'build', bidirectionalNeed: null }),
    (e) => e.code === 'delivery_revoked',
  );
  await assert.rejects(
    () => service.issueCursor(OWNER, 'build'),
    (e) => e.code === 'delivery_revoked',
  );
  // Re-grant restores delivery on the next authorized connect.
  await service.setDeliveryRevoked(OWNER, false);
  const page = await service.poll(OWNER, 'build', cursor.token, 50);
  assert.deepEqual(page.events.map((e) => e.seq), [1, 2]);
});

test('observation only: the feed never executes a command and never proves commit; one owner is invisible to another', async () => {
  const { service } = await makeService();
  await seedBuildEvents(service, OWNER, 2);
  await assert.rejects(
    () => service.executeThroughFeed(),
    (e) => e.code === 'observation_only',
  );
  // The other owner's surface is independent: stranger sees none of OWNER's events.
  const strangerCursor = await service.issueCursor(STRANGER, 'build');
  const strangerPage = await service.poll(STRANGER, 'build', strangerCursor.token, 50);
  assert.equal(strangerPage.events.length, 0);
  // And an unknown surface refuses without leaking existence.
  await assert.rejects(
    () => service.poll(OWNER, 'secret_surface', null, 50),
    (e) => e.code === 'unknown_surface',
  );
  await assert.rejects(
    () => service.recordEvent(OWNER, 'secret_surface', 'x', {}),
    (e) => e.code === 'unknown_surface',
  );
});

test('the sequence fence is ATOMIC inside the store: concurrent appends never collide on the same seq (strictly increasing)', async () => {
  const { store } = await makeService();
  // Interleave eight concurrent appends for the same (owner, surface) — the
  // fence lives in the store's single critical section, so every seq is
  // unique and strictly increasing no matter how the promises interleave.
  const committed = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      store.appendEvent(OWNER, 'build', { surface: 'build', kind: `k${i}`, refs: {}, at: new Date().toISOString(), isCommitProof: false }),
    ),
  );
  const seqs = committed.map((e) => e.seq).sort((a, b) => a - b);
  assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6, 7, 8], 'no duplicates, no gaps: strictly increasing 1..8');
  assert.equal(await store.latestSeq(OWNER, 'build'), 8);
  // The service's recorded events carry the store-assigned seq (1-based, ordered).
  const svc = await makeService();
  const first = await svc.service.recordEvent(OWNER, 'account', 'signed_in', {});
  const second = await svc.service.recordEvent(OWNER, 'account', 'profile_updated', {});
  assert.equal(first.seq, 1);
  assert.equal(second.seq, 2, 'the second append continues the store-assigned sequence');
});

test('KAN-139 only accepts bounded identifiers and run states before assigning a sequence', async () => {
  const { store, service } = await makeService();
  const invalid = [
    ['project_revised', { note: 'private learner remark' }],
    ['project_revised', { projectId: 'private learner remark' }],
    ['project_revised', { projectId: 'private@example.test' }],
    ['project_revised', { projectId: { body: 'private' } }],
    ['project_revised', { projectId: 'p'.repeat(300) }],
    ['project_revised', { learnerText: 'private' }],
    ['project_revised', { raw_query: 'private' }],
    ['project_revised', { status: 'running' }],
    ['run_status', { runId: 'run_7', status: 'private' }],
    ['run_status', { status: 'running' }],
    ['private learner remark', { projectId: 'proj_1' }],
  ];
  for (const [kind, refs] of invalid) {
    await assert.rejects(() => service.recordEvent(OWNER, 'build', kind, refs),
      (error) => error.code === 'private_content_refused' && !error.message.includes('private learner'));
  }
  assert.equal(await store.latestSeq(OWNER, 'build'), 0);
  const saved = await service.recordEvent(OWNER, 'build', 'run_status', { runId: 'run_7', status: 'running' });
  assert.equal(saved.seq, 1);
});

test('KAN-139 reconnect refuses previously stored private fields without advancing either client', async () => {
  const { store, service } = await makeService();
  const other = new ChangefeedService(store);
  const before = await service.issueCursor(OWNER, 'build');
  await service.recordEvent(OWNER, 'build', 'project_revised', { projectId: 'proj_1' });
  await store.appendEvent(OWNER, 'build', {
    surface: 'build', kind: 'project_revised', refs: { note: 'private learner remark' },
    at: new Date().toISOString(), isCommitProof: false,
  });
  const x = await other.poll(OWNER, 'build', before.token, 1);
  assert.deepEqual(x.events.map(e=>e.seq), [1]);
  assert.equal(x.hasMore, true);
  for (const client of [service, other]) {
    await assert.rejects(() => client.poll(OWNER, 'build', x.nextCursor.token, 2),
      (error) => error.code === 'private_content_refused' && !error.message.includes('private learner'));
  }
  assert.equal((await store.cursor(x.nextCursor.token)).seq, 1);
  assert.equal((await other.issueCursor(OWNER, 'build')).seq, 2);
});

test('KAN-139 reconnect delivers only the public event envelope and refuses a foreign surface', async () => {
  const { store, service } = await makeService();
  const reader = new ChangefeedService(store);
  const pos = await reader.issueCursor(OWNER, 'build');
  await service.recordEvent(OWNER, 'build', 'project_revised', { projectId: 'proj_1' });
  const original = store.eventsAfter.bind(store);
  store.eventsAfter = async (...args) => (await original(...args)).map(row => ({ ...row, privateNote: 'hidden' }));
  const result = await reader.poll(OWNER, 'build', pos.token, 10);
  assert.equal(result.events.length, 1);
  assert.deepEqual(result.events[0].refs, { projectId: 'proj_1' });
  assert.equal('privateNote' in result.events[0], false);
  store.eventsAfter = async (...args) => (await original(...args)).map(row => ({ ...row, surface: 'billing' }));
  await assert.rejects(() => reader.poll(OWNER, 'build', pos.token, 10),
    (error) => error.code === 'private_content_refused');
});

test('KAN-139 an incomplete, duplicate or reordered store read never skips revisions on reconnect', async () => {
  const { store, service } = await makeService();
  await seedBuildEvents(service, OWNER, 3);
  const first = await service.poll(OWNER, 'build', null, 1);
  const token = first.nextCursor.token;
  const read = store.eventsAfter.bind(store);
  const [one, two, three] = await read(OWNER, 'build', 0, 3);
  const save = store.saveCursor.bind(store);
  let advances = 0;
  store.saveCursor = async cursor => { advances++; return save(cursor); };
  for (const rows of [[three], [three, two], [two, two], [one], [], [two, three, three], [two, three, { ...three, seq: 4 }]]) {
    store.eventsAfter = async () => rows;
    await assert.rejects(service.poll(OWNER, 'build', token, 2), { code: 'cursor_expired' });
  }
  assert.equal(advances, 0);
  store.eventsAfter = async () => [two];
  const partial = await service.poll(OWNER, 'build', token, 2);
  assert.equal(partial.hasMore, true);
  assert.equal(partial.nextCursor.seq, 2);
  store.eventsAfter = read;
  const resumed = await service.poll(OWNER, 'build', partial.nextCursor.token, 2);
  assert.deepEqual(resumed.events.map(row => row.seq), [3]);
  assert.equal(resumed.hasMore, false);
});

test('KAN-139 rejects mismatched, malformed or ahead-of-store cursor positions', async () => {
  const { store, service } = await makeService();
  const position = await service.issueCursor(OWNER, 'build');
  for (const change of [{ seq: 1 }, { seq: -1 }, { seq: 0.5 }, { seq: '0' }, { token: 'other' }, { owner: null }]) {
    store.cursor = async () => ({ ...position, ...change });
    await assert.rejects(service.poll(OWNER, 'build', position.token, 5), { code: 'cursor_invalid' });
  }
});

test('KAN-139 an append between watermark and replay is delivered once', async () => {
  const { store, service } = await makeService();
  const position = await service.issueCursor(OWNER, 'build');
  const read = store.eventsAfter.bind(store);
  store.eventsAfter = async (...args) => {
    store.eventsAfter = read;
    await seedBuildEvents(service, OWNER, 1);
    return read(...args);
  };
  const page = await service.poll(OWNER, 'build', position.token, 10);
  assert.deepEqual(page.events.map(event => event.seq), [1]);
  const next = await service.poll(OWNER, 'build', page.nextCursor.token, 10);
  assert.deepEqual(next.events, []);
});

test('KAN-139 an unknown delivery or watermark decision does not authorize replay', async () => {
  const { store, service } = await makeService();
  store.latestSeq = async () => NaN;
  await assert.rejects(service.issueCursor(OWNER, 'build'), { code: 'cursor_invalid' });
  await assert.rejects(service.poll(OWNER, 'build', null, 1), { code: 'cursor_invalid' });
  store.isDeliveryRevoked = async () => undefined;
  await assert.rejects(service.poll(OWNER, 'build', null, 1), { code: 'delivery_revoked' });
});

test('KAN-139 a burst during replay cannot issue a cursor already outside retention', async () => {
  for (const existing of [0, 3]) {
    const { store, service } = await makeService({ maxPageSize: 2, retentionWindow: 3 });
    await seedBuildEvents(service, OWNER, existing);
    const read = store.eventsAfter.bind(store);
    store.eventsAfter = async (...args) => {
      await seedBuildEvents(service, OWNER, 6);
      return read(...args);
    };
    store.saveCursor = async () => assert.fail('expired cursor saved');
    await assert.rejects(service.poll(OWNER, 'build', null, 2), { code: 'cursor_expired' });
  }
});
