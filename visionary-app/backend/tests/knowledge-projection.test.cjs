const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { createRequire } = require('node:module'), { randomUUID, createHash } = require('node:crypto');
const req = createRequire(path.resolve(__dirname, '../upstream/backend/package.json'));
req('reflect-metadata');
const { Module, UnauthorizedException, NotFoundException } = req('@nestjs/common'), { ConfigService } = req('@nestjs/config'), { NestFactory } = req('@nestjs/core');
const { FirebaseProductService } = req('./dist/src/auth/firebase-product/firebase-product.service.js');
const { LearningService } = req('./dist/src/learning/learning.service.js');
const { KnowledgeProjectionService } = req('./dist/src/learning/knowledge-projection.service.js');
const { KnowledgeProjectionController } = req('./dist/src/learning/knowledge-projection.controller.js');
const { LearningWorkspaceAccess } = req('./dist/src/learning/learning-workspace-access.js');
const { PublishedLessonSource, PublishedSourceChanged } = req('./dist/src/learning/published-lesson.source.js');
const { knowledgeProjectionCommand } = req('./dist/src/learning/knowledge-command.js');
const { selectCalibratedModel, requireModelVersion } = req('./dist/src/learning/knowledge-calibration.js');
const { billingMemory } = require('./fixtures/billing-memory.cjs');

const uuid = () => randomUUID();
const command = (overrides = {}) => ({ version: 1, commandId: uuid(), sessionId: uuid(), receiptId: uuid(), ...overrides });
const account = uid => `visionary_accounts/${uid}`;
const assessmentPath = (uid, sessionId, receiptId) => `${account(uid)}/learningSessions/${sessionId}/assessments/${receiptId}`;
const knowledgeKeys = (m, part) => [...m.rows.keys()].filter(key => key.includes(part));
const personal = { withOwner: (uid, workspace, operation) => operation() };
const reviewed = { confirm: async () => ({ study: {} }) };
const projector = m => new KnowledgeProjectionService({ getDatabase: () => m.db }, personal, reviewed);

// Seed the durable store exactly as the LEARN-10 teaching loop writes it: one
// owner session with one immutable server assessment. The projection service
// consumes this record; a browser verdict is never an input.
const seed = (m, uid, { passed = true, status = 'active', at = '2026-10-18T06:00:00.000Z', fields = {}, receiptId = uuid() } = {}) => {
  const sessionId = uuid(), checkId = uuid();
  const sourceVersion = fields.sourceVersion ?? 'a'.repeat(64);
  const values = { workspaceId: 'demo-adult:student', conceptId: 'published-topic:' + sourceVersion,
    sourceVersion, criteriaVersion: 'published-study-v1', ...fields };
  const publishedTopic = { topicId: 'squares', releaseId: 'doc03-squares', title: 'Squares', digest: sourceVersion };
  const digest = createHash('sha256').update([uid, sessionId, receiptId, JSON.stringify(values)].join('|')).digest('hex');
  m.rows.set(`${account(uid)}/learningSessions/${sessionId}`, { schemaVersion: 1, uid, sessionId, workspaceId: values.workspaceId, status,
    concept: { conceptId: values.conceptId, provider: 'visionary-authored', sourceId: 'doc03-squares', sourceVersion: values.sourceVersion, criteriaVersion: values.criteriaVersion },
    publishedTopic, createdAt: at, updatedAt: at, check: null,
    loop: { ...values, uid, sessionId, revision: 2, phase: passed ? 'check_passed' : 'explain', failedChecks: passed ? 0 : 1, maxFailedChecks: 3,
      previousStrategy: 'practice', checkId, lastReceiptId: receiptId, lastReceiptDigest: digest } });
  m.rows.set(assessmentPath(uid, sessionId, receiptId), { uid, sessionId, checkId, strategy: 'practice', receiptId, digest, passed, at });
  return { sessionId, receiptId, digest, values };
};

test('projection commands reference one server-assessed receipt and reject injected identity, verdict or verdict-adjacent fields', () => {
  const body = command(), good = knowledgeProjectionCommand(body);
  assert.deepEqual(good, body);
  for (const field of ['uid', 'workspaceId', 'correct', 'passed', 'assessedAt', 'digest', 'origin', 'sequence'])
    assert.equal(good[field], undefined, `commands must not carry ${field}`);
  const invalid = [
    null, [], { ...body, uid: 'shadow' }, { ...body, correct: true }, { ...body, passed: true }, { ...body, assessedAt: 1700000000000 },
    { ...body, workspaceId: 'personal' }, { ...body, digest: 'x' }, { ...body, origin: 'server_assessment' }, { ...body, schemaVersion: 2 },
    { ...body, version: 2 }, { ...body, commandId: '../escape' }, { ...body, sessionId: 'not-a-uuid' }, { ...body, receiptId: 'nope' },
  ];
  for (const input of invalid) assert.throws(() => knowledgeProjectionCommand(input), e => e.getStatus() === 400);
});

test('calibrated parameters are selected by source/criteria scope and a model change requires replay', () => {
  const selected = selectCalibratedModel({ sourceVersion: 'a2', criteriaVersion: 'rubric-a2' });
  assert.equal(selected.version, 'a2-calib-v1'); assert.equal(selected.license, 'reference'); assert.equal(selected.initial, 0.35);
  const reference = selectCalibratedModel({ sourceVersion: 'ncb-v1', criteriaVersion: 'rubric-any' });
  assert.equal(reference.version, 'doc03-reference-calib-v1');
  assert.equal(reference.mastered, undefined); assert.equal(reference.pKnown, undefined);
  assert.throws(() => selectCalibratedModel({ sourceVersion: '', criteriaVersion: 'rubric-a2' }), e => e.code === 'invalid');
  assert.equal(requireModelVersion({ sourceVersion: 'a2', criteriaVersion: 'rubric-a2' }, 'a2-calib-v1').version, 'a2-calib-v1');
  assert.throws(() => requireModelVersion({ sourceVersion: 'a2', criteriaVersion: 'rubric-a2' }, 'a2-calib-v0'), e => e.code === 'rebuild_required');
});

test('a server-assessed pass projects a calibrated estimate from the stored verdict, digest and timestamp', async () => {
  const m = billingMemory(), service = projector(m);
  const s = seed(m, 'owner'), body = command({ sessionId: s.sessionId, receiptId: s.receiptId });
  const first = await service.project('owner', body);
  assert.equal(first.replay, false); assert.equal(first.uid, 'owner'); assert.equal(first.workspaceId, 'demo-adult:student');
  assert.equal(first.modelVersion, 'doc03-reference-calib-v1'); assert.equal(first.revision, 1); assert.equal(first.lastSequence, 1);
  assert.equal(first.assessedCount, 1); assert.equal(first.lastReceiptId, s.receiptId); assert.equal(first.lastReceiptDigest, s.digest);
  assert.equal(Math.abs(first.pKnown - 0.775) < 1e-9, true, 'hand-computed BKT posterior plus transit');
  const receipt = m.rows.get(`${account('owner')}/knowledgeReceipts/${s.receiptId}`);
  assert.equal(receipt.correct, true); assert.equal(receipt.origin, 'server_assessment'); assert.equal(receipt.sequence, 1);
  assert.equal(receipt.assessedAt, Date.parse('2026-10-18T06:00:00.000Z')); assert.equal(receipt.digest, s.digest);
  assert.equal(receipt.selection, undefined); assert.equal(receipt.answerIndex, undefined);
  assert.equal(m.rows.get(`${account('owner')}/knowledgeCommands/${body.commandId}`).kind, 'knowledge-projected');
  const [outboxKey] = knowledgeKeys(m, '/knowledgeOutbox/');
  assert.equal(m.rows.get(outboxKey).event, 'knowledge_projected'); assert.equal(m.rows.get(outboxKey).receiptId, s.receiptId);
  assert.equal(m.rows.get(outboxKey).sequence, 1);
});

test('the first estimate refuses a result that disagrees with its saved check without making a knowledge write', async () => {
  for (const change of [
    (_, row) => { row.passed = true; },
    (_, row) => { row.digest = 'f'.repeat(64); },
    (_, row) => { row.checkId = uuid(); },
    loop => { loop.phase = 'check_passed'; },
    loop => { loop.lastReceiptId = null; },
    loop => { loop.lastReceiptId = uuid(); },
  ]) {
    const m = billingMemory(), service = projector(m);
    const { sessionId, receiptId } = seed(m, 'owner', { passed: false });
    change(m.rows.get(`${account('owner')}/learningSessions/${sessionId}`).loop,
      m.rows.get(assessmentPath('owner', sessionId, receiptId)));
    const before = structuredClone([...m.rows]);
    await assert.rejects(service.project('owner', command({ sessionId, receiptId })), error =>
      error.getStatus() === 503 && !error.message.includes(receiptId) && !error.message.includes(sessionId));
    assert.deepEqual([...m.rows], before);
  }
});

test('a pending retry can still project the previous failure even though it has a different check', async () => {
  const m = billingMemory(), service = projector(m);
  const { sessionId, receiptId } = seed(m, 'owner', { passed: false });
  const session = m.rows.get(`${account('owner')}/learningSessions/${sessionId}`);
  Object.assign(session.loop, { revision: 3, checkId: uuid(), phase: 'check', previousStrategy: 'analogy' });
  const saved = await service.project('owner', command({ sessionId, receiptId }));
  assert.equal(saved.assessedCount, 1);
  assert.equal(m.rows.get(`${account('owner')}/knowledgeReceipts/${receiptId}`).correct, false);
});

test('foreign, missing and tampered evidence is refused without inventing projection records', async () => {
  const m = billingMemory(), service = projector(m);
  const foreign = seed(m, 'other');
  await assert.rejects(service.project('owner', command({ sessionId: foreign.sessionId, receiptId: foreign.receiptId })), e => e instanceof NotFoundException);
  const own = seed(m, 'owner');
  await assert.rejects(service.project('owner', command({ sessionId: own.sessionId, receiptId: uuid() })), e => e instanceof NotFoundException);
  const tampered = seed(m, 'owner');
  m.rows.set(assessmentPath('owner', tampered.sessionId, tampered.receiptId), { ...m.rows.get(assessmentPath('owner', tampered.sessionId, tampered.receiptId)), passed: 'yes' });
  await assert.rejects(service.project('owner', command({ sessionId: tampered.sessionId, receiptId: tampered.receiptId })), e => e.getStatus() === 503 && !e.message.includes('yes'));
  const copied = seed(m, 'owner');
  m.rows.set(`${account('owner')}/learningSessions/${copied.sessionId}`, { ...m.rows.get(`${account('owner')}/learningSessions/${copied.sessionId}`), uid: 'other' });
  await assert.rejects(service.project('owner', command({ sessionId: copied.sessionId, receiptId: copied.receiptId })), e => e.getStatus() === 503);
  assert.equal(knowledgeKeys(m, '/knowledge').length, 0);
});

test('identical commands and already-projected evidence replay; altered commands conflict; concurrent retries commit exactly once', async () => {
  const m = billingMemory(), a = projector(m), b = projector(m);
  const one = seed(m, 'owner'), body = command({ sessionId: one.sessionId, receiptId: one.receiptId });
  const results = await Promise.allSettled(Array.from({ length: 12 }, (_, n) => (n % 2 ? a : b).project('owner', body)));
  for (const row of results) assert.equal(row.status, 'fulfilled');
  const winner = results.find(row => row.value.replay === false);
  assert.ok(winner, 'exactly one concurrent submission is the original commit');
  for (const row of results) assert.deepEqual({ ...row.value, replay: false }, { ...winner.value, replay: false });
  assert.equal(results.filter(row => row.value.replay).length, results.length - 1);
  assert.equal(knowledgeKeys(m, '/knowledge').length, 4); // one command, receipt, projection and outbox event
  await assert.rejects(a.project('owner', { ...body, receiptId: uuid() }), e => e.getStatus() === 409);
  const before = await a.projection('owner', one.values);
  const again = await b.project('owner', command({ sessionId: one.sessionId, receiptId: one.receiptId }));
  assert.equal(again.replay, true); assert.equal(again.lastSequence, before.lastSequence);
  assert.equal(again.pKnown, before.pKnown); assert.equal(again.assessedCount, 1);
  assert.equal(knowledgeKeys(m, '/knowledgeOutbox/').length, 1);
  // Evidence from a session that was later cancelled still counts once: cancel voids the open check, not assessed evidence.
  const two = seed(m, 'owner', { passed: false, status: 'cancelled' });
  const failed = await a.project('owner', command({ sessionId: two.sessionId, receiptId: two.receiptId }));
  assert.equal(failed.lastSequence, 2); assert.equal(failed.assessedCount, 2); assert.equal(failed.pKnown < before.pKnown, true);
  const replayedOne = await b.project('owner', command({ sessionId: one.sessionId, receiptId: one.receiptId }));
  assert.equal(replayedOne.replay, true); assert.equal(replayedOne.lastSequence, 2); assert.equal(replayedOne.assessedCount, 2);
});

const orderedFixture = (tied = false) => {
  const m = billingMemory(), service = projector(m);
  const attempts = [false, true, false].map((passed, n) => seed(m, 'owner', {
    passed, at: new Date(Date.UTC(2026, 9, 18, 6, 0, tied ? 0 : n)).toISOString(),
    receiptId: '10000000-0000-4000-8000-00000000000' + (tied ? n + 1 : 3 - n),
  }));
  const requests = attempts.map(({ sessionId, receiptId }) => command({ sessionId, receiptId }));
  const apply = n => service.project('owner', requests[n]);
  const read = () => service.projection('owner', attempts[0].values);
  const ledger = n => m.rows.get(account('owner') + '/knowledgeReceipts/' + attempts[n].receiptId);
  const projection = () => m.rows.get(knowledgeKeys(m, '/knowledgeProjections/')[0]);
  return { m, attempts, requests, apply, read, ledger, projection };
};

test('assessment time then ordinal receipt ID determine the estimate across delivery permutations', async () => {
  const reference = orderedFixture();
  await reference.apply(0);
  const pair = await reference.apply(1);
  const expected = await reference.apply(2);
  for (const tied of [false, true]) {
    for (const order of [[1, 0, 2], [2, 0, 1], [2, 1, 0], [0, 2, 1], [1, 2, 0], [0, 1, 2]]) {
      const { m, attempts, apply, read, ledger } = orderedFixture(tied);
      await apply(order[0]);
      const old = structuredClone(ledger(order[0]));
      const second = await apply(order[1]);
      if (order[0] === 1 && order[1] === 0) assert.equal(second.pKnown, pair.pKnown);
      const result = await apply(order[2]);
      assert.equal(result.pKnown, expected.pKnown);
      assert.deepEqual(ledger(order[0]), old);
      assert.deepEqual(order.map(i => ledger(i).sequence), [1, 2, 3]);
      assert.equal(result.lastReceiptId, attempts[order[2]].receiptId);
      assert.equal(result.assessedCount, 3);
      assert.equal(result.lastSequence, 3);
      assert.equal(result.revision, 3);
      assert.deepEqual(await read(), result);
      assert.deepEqual(await apply(order[0]), { ...result, replay: true });
      assert.equal(knowledgeKeys(m, '/knowledgeOutbox/').length, 3);
    }
  }
});

test('older estimates rebuild on read and retry without writing history, then advance on the next receipt', async () => {
  const control = orderedFixture(), fixture = orderedFixture();
  await control.apply(0);
  const pair = await control.apply(1);
  await fixture.apply(1);
  await fixture.apply(0);
  delete fixture.projection().assessmentOrder;
  fixture.projection().pKnown = 0.1;
  const previous = structuredClone([...fixture.m.rows]);
  assert.equal((await fixture.read()).pKnown, pair.pKnown);
  assert.equal((await fixture.apply(1)).pKnown, pair.pKnown);
  assert.deepEqual([...fixture.m.rows], previous);
  assert.equal((await fixture.apply(2)).pKnown, (await control.apply(2)).pKnown);
  assert.equal(fixture.ledger(0).sequence, 2);
});

test('rebuilding refuses missing or changed history atomically and isolates unrelated study scopes', async () => {
  for (const damage of [
    f => { f.ledger(1).sequence = 2; },
    f => { f.ledger(1).correct = false; },
    f => { f.ledger(1).assessedAt++; },
    f => { f.ledger(1).workspaceId = 'other'; },
    f => { f.m.rows.delete(assessmentPath('owner', f.attempts[1].sessionId, f.attempts[1].receiptId)); },
  ]) {
    const f = orderedFixture();
    await f.apply(1);
    await f.apply(2);
    damage(f);
    const before = structuredClone([...f.m.rows]);
    await assert.rejects(f.apply(0));
    assert.deepEqual([...f.m.rows], before);
  }
  const f = orderedFixture();
  await f.apply(1);
  const other = seed(f.m, 'owner', { fields: { workspaceId: 'other' } });
  const different = projector(f.m);
  await different.project('owner', command({ sessionId: other.sessionId, receiptId: other.receiptId }));
  assert.equal((await f.apply(0)).assessedCount, 2);
});

test('the chronological marker stays internal and a missing projection cannot start a second sequence', async () => {
  const f = orderedFixture();
  await f.apply(2);
  const result = await f.apply(0);
  assert.equal(result.assessmentOrder, undefined);
  assert.equal(f.projection().assessmentOrder.throughId, f.attempts[2].receiptId);
  assert.equal(f.projection().replay, undefined);
  const scope = knowledgeKeys(f.m, '/knowledgeProjections/')[0];
  f.m.rows.delete(scope);
  const before = structuredClone([...f.m.rows]);
  await assert.rejects(f.apply(1));
  assert.deepEqual([...f.m.rows], before);
});

test('in-order writes reuse the estimate without persisting response metadata', async () => {
  const f = orderedFixture();
  await f.apply(0);
  await f.apply(1);
  assert.equal(f.projection().replay, undefined);
  assert.equal(f.projection().version, undefined);
  const before = structuredClone([...f.m.rows]);
  f.projection().assessmentOrder.version = 2;
  await assert.rejects(f.apply(2));
  f.projection().assessmentOrder.version = 1;
  assert.deepEqual([...f.m.rows], before);
});

test('a lost commit response maps to a redacted outage and the same command replays the committed evidence', async () => {
  const m = billingMemory(), service = projector(m);
  const s = seed(m, 'owner'), body = command({ sessionId: s.sessionId, receiptId: s.receiptId });
  const runTransaction = m.db.runTransaction.bind(m.db); let lost = false;
  m.db.runTransaction = async action => { const result = await runTransaction(action); if (!lost) { lost = true; throw Error('Internal credentials must not escape'); } return result; };
  await assert.rejects(service.project('owner', body), e => e.getStatus() === 503 && !e.message.includes('credentials'));
  const retried = await service.project('owner', body);
  assert.equal(retried.replay, true); assert.equal(retried.lastSequence, 1); assert.equal(retried.lastReceiptId, s.receiptId);
  assert.equal(knowledgeKeys(m, '/knowledgeReceipts/').length, 1);
});

test('cross-device reads share one owner projection; a stored model change refuses silent inheritance until replay', async () => {
  const m = billingMemory(), a = projector(m);
  const s = seed(m, 'owner');
  const original = command({ sessionId: s.sessionId, receiptId: s.receiptId });
  await a.project('owner', original);
  const b = projector(m);
  const seen = await b.projection('owner', s.values);
  assert.equal(seen.uid, 'owner'); assert.equal(seen.modelVersion, 'doc03-reference-calib-v1'); assert.equal(seen.lastReceiptId, s.receiptId);
  assert.equal(seen.lastReceiptDigest, s.digest); assert.equal(seen.assessedCount, 1);
  await assert.rejects(b.projection('owner', { ...s.values, criteriaVersion: 'rubric-missing' }), e => e instanceof NotFoundException);
  await assert.rejects(b.projection('other', s.values), e => e instanceof NotFoundException);
  const [projectionRow] = knowledgeKeys(m, '/knowledgeProjections/');
  m.rows.set(projectionRow, { ...m.rows.get(projectionRow), modelVersion: 'a2-calib-v0' });
  const before = structuredClone(m.rows);
  const changed = error => error.getStatus() === 409 && /model/i.test(error.message);
  await assert.rejects(b.projection('owner', s.values), changed);
  await assert.rejects(b.project('owner', original), changed);
  await assert.rejects(b.project('owner', { ...original, commandId: uuid() }), changed);
  assert.deepEqual(m.rows, before, 'refusing replay never consumes a fresh command or rewrites evidence');
  const next = seed(m, 'owner');
  await assert.rejects(a.project('owner', command({ sessionId: next.sessionId, receiptId: next.receiptId })), e => e.getStatus() === 409 && /model/i.test(e.message));
  assert.equal(knowledgeKeys(m, '/knowledgeReceipts/').length, 1);
});

test('workspace removal and edition withdrawal block first projection, reads and replay without deleting evidence', async () => {
  const m = billingMemory(), entry = seed(m, 'owner');
  let active = false, current = true, revokeOnRead = false;
  const access = new LearningWorkspaceAccess({ async withWorkspace(uid, workspace, operation) {
    assert.equal(uid, 'owner');
    assert.equal(workspace, entry.values.workspaceId);
    const allowed = active;
    if (revokeOnRead) active = false;
    return operation({ workspace: { findFirst: async () => ({ id: workspace }) } }, allowed ? 'OWNER' : 'GUEST');
  } });
  const source = { async confirm(uid, workspace, pin) {
    assert.equal(pin.digest, entry.values.sourceVersion);
    if (!current) throw new PublishedSourceChanged();
    return { study: {} };
  } };
  const service = new KnowledgeProjectionService({ getDatabase: () => m.db }, access, source);
  const body = command({ sessionId: entry.sessionId, receiptId: entry.receiptId });
  const project = () => service.project('owner', body);
  const read = () => service.projection('owner', entry.values);
  await assert.rejects(project(), { status: 404 });
  active = true;
  current = false;
  await assert.rejects(project(), { status: 409 });
  assert.equal(knowledgeKeys(m, '/knowledge').length, 0);
  current = true;
  assert.equal((await project()).assessedCount, 1);
  revokeOnRead = true;
  await assert.rejects(read(), { status: 404 });
  await assert.rejects(project(), { status: 404 });
  revokeOnRead = false;
  active = true;
  current = false;
  await assert.rejects(read(), { status: 409 });
  await assert.rejects(project(), { status: 409 });
  current = true;
  assert.equal((await read()).assessedCount, 1);
  assert.equal((await project()).replay, true);
  assert.equal(knowledgeKeys(m, '/knowledgeReceipts/').length, 1);
});

test('knowledge HTTP enforces session, CSRF, expected UID and owner-scoped reads without exposing security or verdict fields', async () => {
  const m = billingMemory(), owner = seed(m, 'owner'), other = seed(m, 'other');
  const auth = { getDatabase: () => m.db, authenticate: async cookie => { if (!['owner', 'other'].includes(cookie)) throw new UnauthorizedException(); return { uid: cookie }; } };
  class FixtureModule {}
  Module({ controllers: [KnowledgeProjectionController], providers: [KnowledgeProjectionService,
    { provide: LearningWorkspaceAccess, useValue: personal }, { provide: PublishedLessonSource, useValue: reviewed },
    { provide: FirebaseProductService, useValue: auth }, { provide: ConfigService, useValue: new ConfigService({ AUTH_PUBLIC_ORIGIN: 'http://localhost:5173', NODE_ENV: 'development' }) }] })(FixtureModule);
  const app = await NestFactory.create(FixtureModule, { logger: false }); app.use(req('cookie-parser')()); app.setGlobalPrefix('api'); await app.listen(0, '127.0.0.1');
  try {
    const base = (await app.getUrl()) + '/api/account/learning/knowledge', token = 'a'.repeat(64);
    const headers = { Cookie: `visionary-session=owner; visionary-device=device; visionary-csrf=${token}`, Origin: 'http://localhost:5173', 'X-CSRF-Token': token, 'X-Visionary-Account': 'owner', 'Content-Type': 'application/json' };
    const body = command({ sessionId: owner.sessionId, receiptId: owner.receiptId });
    const post = (payload, extra = {}) => fetch(`${base}/project`, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(payload) });
    assert.equal((await fetch(`${base}/project`, { method: 'POST', body: JSON.stringify(body) })).status, 403); // CSRF before authority
    assert.equal((await post(body, { 'X-Visionary-Account': 'other' })).status, 409); // signed-in account changed
    assert.equal((await post({ ...body, passed: true })).status, 400); // a client verdict is never a command field
    assert.equal((await post({ ...body, receiptId: other.receiptId })).status, 404); // another account's receipt is not visible
    assert.equal((await post(body)).status, 200);
    assert.equal((await post(body)).status, 200); // identical command replays
    const read = await fetch(`${base}/projections?${new URLSearchParams(owner.values)}`, { headers });
    assert.equal(read.status, 200);
    assert.equal(read.headers.get('cache-control'), 'no-store');
    const projection = await read.json();
    assert.equal(projection.uid, 'owner'); assert.equal(projection.replay, false);
    assert.equal(JSON.stringify(projection).includes('visionary'), false);
    assert.equal((await fetch(`${base}/projections?${new URLSearchParams({ ...owner.values, criteriaVersion: 'rubric-missing' })}`, { headers })).status, 404);
    const models = await (await fetch(`${base}/models?sourceVersion=a2&criteriaVersion=rubric-a2`, { headers })).json();
    assert.equal(models.model.version, 'a2-calib-v1'); assert.equal(models.model.mastered, undefined); assert.equal(models.model.pKnown, undefined);
  } finally { await app.close(); }
});


test('installed Firestore SDK accepts every constructed knowledge reference and the fixture rejects invalid path parity', async () => {
  const { Firestore } = req('firebase-admin/firestore');
  const sdk = new Firestore({ projectId: 'demo-knowledge-path-validation' });
  const m = billingMemory(), original = m.db.collection;
  assert.throws(() => original('visionary_accounts/owner/knowledge/commands'), /collection path/);
  assert.throws(() => original('visionary_accounts').doc('owner/odd'), /document path/);
  const collections = new Set();
  m.db.collection = name => { sdk.collection(name); collections.add(name); return original(name); };
  const service = projector(m);
  const one = seed(m, 'owner'), body = command({ sessionId: one.sessionId, receiptId: one.receiptId });
  const result = await service.project('owner', body);
  assert.equal(result.assessedCount, 1);
  await service.project('owner', body);
  const read = await service.projection('owner', one.values);
  assert.equal(read.lastReceiptId, one.receiptId);
  for (const row of m.rows.keys()) sdk.doc(row);
  for (const name of ['knowledgeCommands', 'knowledgeReceipts', 'knowledgeProjections', 'knowledgeOutbox'])
    assert.ok(collections.has(`visionary_accounts/owner/${name}`));
  await sdk.terminate(); // No SDK read/write, credential or network operation was made.
});

test('opaque delimiter-containing scope tuples have independent projections and every read/replay rejects corrupted scope', async () => {
  const m = billingMemory(), service = projector(m);
  const a = seed(m, 'owner', { fields: { workspaceId: 'workspace|concept' } });
  const b = seed(m, 'owner', { passed: false, fields: { workspaceId: 'workspace' } });
  const ac = command({ sessionId: a.sessionId, receiptId: a.receiptId });
  const ar = await service.project('owner', ac);
  const alias = { ...a.values, workspaceId: 'workspace', conceptId: 'concept|' + a.values.conceptId };
  await assert.rejects(service.projection('owner', alias), e => e.getStatus() === 404);
  await assert.rejects(service.projection('owner', b.values), e => e.getStatus() === 404);
  const br = await service.project('owner', command({ sessionId: b.sessionId, receiptId: b.receiptId }));
  assert.notEqual(ar.pKnown, br.pKnown);
  assert.equal(knowledgeKeys(m, '/knowledgeProjections/').length, 2);
  for (const x of [a, b]) {
    const current = await service.projection('owner', x.values);
    assert.equal(current.workspaceId, x.values.workspaceId); assert.equal(current.conceptId, x.values.conceptId);
    assert.equal(current.assessedCount, 1); assert.equal(current.lastReceiptId, x.receiptId);
  }
  const row = knowledgeKeys(m, '/knowledgeProjections/').find(key => m.rows.get(key).workspaceId === a.values.workspaceId);
  m.rows.set(row, { ...m.rows.get(row), workspaceId: b.values.workspaceId, conceptId: b.values.conceptId });
  const before = JSON.stringify([...m.rows]);
  await assert.rejects(service.projection('owner', a.values), e => e.getStatus() === 409);
  await assert.rejects(service.project('owner', ac), e => e.getStatus() === 409);
  await assert.rejects(service.project('owner', command({ sessionId: a.sessionId, receiptId: a.receiptId })), e => e.getStatus() === 409);
  assert.equal(JSON.stringify([...m.rows]), before);
});

test('already-projected evidence cannot replay under a different own session', async () => {
  const m = billingMemory(), service = projector(m);
  const a = seed(m, 'owner'), b = seed(m, 'owner');
  await service.project('owner', command({ sessionId: a.sessionId, receiptId: a.receiptId }));
  const before = JSON.stringify([...m.rows]);
  await assert.rejects(service.project('owner', command({ sessionId: b.sessionId, receiptId: a.receiptId })), e => e.getStatus() === 409);
  assert.equal(JSON.stringify([...m.rows]), before);
});

test('older failures after three attempts remain bound to the exact assessed revision on replay', async () => {
  for (const passed of [true, false]) {
    const m = billingMemory(), service = projector(m);
    const { sessionId, receiptId, values } = seed(m, 'owner', { passed: false });
    const session = m.rows.get(`${account('owner')}/learningSessions/${sessionId}`);
    const attempt = m.rows.get(assessmentPath('owner', sessionId, receiptId));
    attempt.grading = { sourceVersion: values.sourceVersion, criteriaVersion: values.criteriaVersion, teachingRevision: 1 };
    const path = `${account('owner')}/learningCommands/${receiptId}`;
    const receipt = { uid: 'owner', sessionId, workspaceId: values.workspaceId, concept: session.concept, revision: 2,
      receipt: { id: receiptId, checkId: attempt.checkId, passed: false } };
    const saved = { uid: 'owner', sessionId, commandId: receiptId, kind: 'assess', receipt };
    m.rows.set(path, saved);
    const body = command({ sessionId, receiptId });
    const projected = { ...await service.project('owner', body), replay: true };
    Object.assign(session.loop, { revision: 6, failedChecks: passed ? 2 : 3,
      phase: passed ? 'check_passed' : 'review_suggested', lastReceiptId: uuid(), lastReceiptDigest: 'a'.repeat(64) });
    assert.deepEqual(await service.project('owner', body), projected);
    const denied = async () => {
      const before = structuredClone([...m.rows]);
      await assert.rejects(service.project('owner', body), { status: 503 });
      await assert.rejects(service.project('owner', { ...body, commandId: uuid() }), { status: 503 });
      await assert.rejects(service.projection('owner', values), { status: 503 });
      assert.deepEqual([...m.rows], before);
    };
    attempt.grading.teachingRevision = 3;
    await denied();
    attempt.grading.teachingRevision = 1;
    for (const changed of [{ uid: 'another' }, { commandId: uuid() }, { kind: 'open' }, { sessionId: uuid() },
      { receipt: { ...receipt, workspaceId: 'foreign' } }, { receipt: { ...receipt, concept: {} } },
      { receipt: { ...receipt, receipt: { ...receipt.receipt, checkId: uuid() } } }]) {
      m.rows.set(path, { ...saved, ...changed });
      await denied();
    }
    m.rows.delete(path);
    await denied();
    delete attempt.grading;
    assert.deepEqual(await service.project('owner', body), projected);
  }
});

test('replay, reads and new estimates require the original reviewed session and matching assessment', async () => {
  for (const mutate of [
    (session) => { delete session.publishedTopic; },
    (session) => { session.loop.workspaceId = 'elsewhere'; },
    (session) => { session.publishedTopic.digest = 'b'.repeat(64); },
    (session) => { session.concept.sourceId = 'another-release'; },
    (_, assessment) => { assessment.passed = false; },
    (_, assessment) => { assessment.digest = 'b'.repeat(64); },
    (_, assessment) => { assessment.grading = null; },
    (session, assessment) => { assessment.grading = { sourceVersion: session.concept.sourceVersion,
      criteriaVersion: 'another-rubric', teachingRevision: 1 }; },
    (session, assessment) => { assessment.grading = { sourceVersion: 'wrong-edition',
      criteriaVersion: session.concept.criteriaVersion, teachingRevision: 1 }; },
    (session, assessment) => { assessment.grading = { sourceVersion: session.concept.sourceVersion,
      criteriaVersion: session.concept.criteriaVersion, teachingRevision: session.loop.revision }; },
  ]) {
    const m = billingMemory(), service = projector(m);
    const first = seed(m, 'owner'), next = seed(m, 'owner');
    const body = command({ sessionId: first.sessionId, receiptId: first.receiptId });
    await service.project('owner', body);
    mutate(m.rows.get(`${account('owner')}/learningSessions/${first.sessionId}`),
      m.rows.get(assessmentPath('owner', first.sessionId, first.receiptId)));
    const before = structuredClone([...m.rows]);
    const denied = error => [404, 503].includes(error.getStatus());
    await assert.rejects(service.project('owner', body), denied);
    await assert.rejects(service.project('owner', { ...body, commandId: uuid() }), denied);
    await assert.rejects(service.projection('owner', first.values), denied);
    await assert.rejects(service.project('owner', command({ sessionId: next.sessionId, receiptId: next.receiptId })), denied);
    assert.deepEqual([...m.rows], before);
  }
});

test('guardian counts include only matching reviewed lessons across pages, without private practice or answer content', async () => {
  const m = billingMemory(), learning = new LearningService({ getDatabase: () => m.db });
  for (let n = 0; n < 110; n++) seed(m, 'owner', { passed: n % 2 === 0 });
  const session = entry => m.rows.get(`${account('owner')}/learningSessions/${entry.sessionId}`);
  const privatePractice = session(seed(m, 'owner'));
  delete privatePractice.publishedTopic;
  privatePractice.concept.criteriaVersion = 'private';
  privatePractice.check = { prompt: 'Private', answerIndex: 0 };
  seed(m, 'other');
  seed(m, 'owner', { status: 'cancelled' });
  seed(m, 'owner', { fields: { workspaceId: 'elsewhere' } });
  seed(m, 'owner', { at: '2026-10-19T00:00:00.000Z' });
  session(seed(m, 'owner')).publishedTopic.releaseId = 'changed';
  session(seed(m, 'owner')).loop.uid = 'other';
  const before = structuredClone([...m.rows]);
  assert.deepEqual(await learning.captureGuardianCounts('owner', 'demo-adult:student',
    { from: '2026-10-18', to: '2026-10-18' }, new Date('2026-10-21T00:00:00.000Z')), { lessons: 110, passed: 55 });
  assert.deepEqual([...m.rows], before);
});
