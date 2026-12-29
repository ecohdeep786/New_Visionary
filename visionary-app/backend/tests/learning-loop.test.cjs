const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { createRequire } = require('node:module'), { randomUUID } = require('node:crypto');
const req = createRequire(path.resolve(__dirname, '../upstream/backend/package.json'));
req('reflect-metadata');
const { Module, UnauthorizedException } = req('@nestjs/common'), { ConfigService } = req('@nestjs/config'), { NestFactory } = req('@nestjs/core');
const { FirebaseProductService } = req('./dist/src/auth/firebase-product/firebase-product.service.js');
const { LearningController } = req('./dist/src/learning/learning.controller.js');
const { LearningService } = req('./dist/src/learning/learning.service.js');
const { KnowledgeProjectionService } = req('./dist/src/learning/knowledge-projection.service.js');
const { openPublishedLesson, readPublishedLesson, PublishedLessonSource } = req('./dist/src/learning/published-lesson.source.js');
const { startLearningSessionCommand, presentTeachingCheckCommand, assessTeachingCheckCommand, cancelLearningSessionCommand } = req('./dist/src/learning/learning.contract.js');
const { billingMemory } = require('./fixtures/billing-memory.cjs');

const scope = { workspaceId: 'demo-adult:student', conceptId: 'fractions-equivalent', sourceVersion: 'content-v1', criteriaVersion: 'rubric-v1', provider: 'Curriculum provider', sourceId: 'curriculum:fractions' };
const startCommand = (overrides = {}) => ({ version: 1, commandId: randomUUID(), ...scope, ...overrides });
const presented = (session, overrides = {}) => ({ version: 1, commandId: randomUUID(), expectedRevision: session.revision,
  workspaceId: session.workspaceId, sourceVersion: session.concept.sourceVersion, criteriaVersion: session.concept.criteriaVersion,
  strategy: 'worked_example', validation: 'passed', checkId: 'fractions-check-1', prompt: 'Which fraction equals one half?',
  options: ['2/4', '2/3', '3/4'], answerIndex: 0, ...overrides });
const answered = (session, overrides = {}) => ({ version: 1, commandId: randomUUID(), expectedRevision: session.revision,
  workspaceId: session.workspaceId, sourceVersion: session.concept.sourceVersion, criteriaVersion: session.concept.criteriaVersion,
  checkId: 'fractions-check-1', selection: 0, ...overrides });
const cancelled = (session, overrides = {}) => ({ version: 1, commandId: randomUUID(), expectedRevision: session.revision,
  workspaceId: session.workspaceId, sourceVersion: session.concept.sourceVersion, criteriaVersion: session.concept.criteriaVersion, ...overrides });
const memory = () => { const f = billingMemory(); return { f, service: new LearningService({ getDatabase: () => f.db }) }; };

test('a private key stays in self-study even if it agrees with the learner’s selection', async () => {
  const { f, service } = memory();
  const session = await service.start('owner', startCommand({ provider: 'visionary-authored' }));
  const check = await service.present('owner', session.sessionId, presented(session, { answerIndex: 1 }));
  const attempt = answered(check, { selection: 1 });
  const saved = await service.assess('owner', session.sessionId, attempt);
  assert.equal(saved.receipt.passed, true);
  const before = structuredClone([...f.rows]);
  const knowledge = new KnowledgeProjectionService({ getDatabase: () => f.db });
  await assert.rejects(knowledge.project('owner', { version: 1, commandId: randomUUID(),
    sessionId: session.sessionId, receiptId: attempt.commandId }), { status: 404 });
  assert.deepEqual([...f.rows], before);
  assert.deepEqual(await service.assess('owner', session.sessionId, attempt), saved);
  assert.equal([...f.rows.keys()].some(key => key.includes('/knowledge')), false);
});

test('published study reuses one active topic, binds the edition, and keeps earlier saved work on a source change', async () => {
  const { db, rows } = billingMemory();
  const topicId = 'reviewed-division';
  const original = {
    node: { id: topicId, kind: 'topic', title: 'Division' },
    trail: ['Mathematics', 'School textbook', 'Arithmetic', 'Division'].map((title, index) => ({ id: 'node-' + index, title })),
    children: [{ id: 'equal-groups', title: 'Equal groups' }],
    release: { id: 'school-maths-v1', manifestDigest: 'a'.repeat(64), revision: 1 },
    source: { provider: 'School curriculum', officialUrl: 'https://school.example.test/maths', medium: 'en',
      sha256: 'b'.repeat(64), version: '2026', verifiedOn: '2026-12-01' },
  };
  let current = original;
  const config = { get: key => ({ NODE_ENV: 'production', DATA_PERSONAL_CURRICULUM_ENABLED: 'true' })[key] };
  const catalogue = new PublishedLessonSource({ async lesson(uid, workspace, topic) {
    assert.equal(uid, 'owner');
    assert.equal(workspace, scope.workspaceId);
    assert.equal(topic, topicId);
    if (current instanceof Error) throw current;
    return { view: current };
  } }, config);
  const service = new LearningService({ getDatabase: () => db }, config, catalogue);
  const request = { version: 1, commandId: randomUUID(), workspaceId: scope.workspaceId, topicId,
    edition: original.release.manifestDigest };
  const command = openPublishedLesson(request);
  const topic = readPublishedLesson({ workspaceId: request.workspaceId, topicId, edition: request.edition });
  assert.throws(() => readPublishedLesson(request), { status: 400 });
  assert.equal((await service.publishedPosition('owner', topic)).saved, null);
  assert.equal(rows.size, 0);
  const fallback = await service.start('owner', startCommand());
  const fallbackPath = [...rows.keys()].find(key => key.endsWith('/learningSessions/' + fallback.sessionId));
  rows.set(fallbackPath, { ...rows.get(fallbackPath), updatedAt: '2026-01-01T00:00:00.000Z' });
  assert.throws(() => openPublishedLesson({ ...request, sourceUrl: 'https://private.example.test' }), { status: 400 });
  const [a, b] = await Promise.all([service.openPublished('owner', command),
    service.openPublished('owner', { ...command, commandId: randomUUID() })]);
  assert.equal(a.sessionId, b.sessionId);
  assert.deepEqual(await service.openPublished('owner', command), a);
  assert.equal(a.title, original.node.title);
  assert.equal(a.authoredExample, undefined);
  const initial = await service.readResume('owner', scope.workspaceId, a.sessionId);
  assert.equal(initial.publishedLesson.source.officialUrl, original.source.officialUrl);
  assert.deepEqual(initial.publishedLesson.concepts, ['Equal groups']);
  await assert.rejects(service.present('owner', a.sessionId, presented(a)), { status: 400 });

  const save = { version: 1, commandId: randomUUID(), workspaceId: scope.workspaceId, expectedRevision: 1,
    expectedTeachingRevision: 0, step: 'review', position: { anchor: 'lesson-view', offset: 48 },
    sourceVersion: a.concept.sourceVersion, criteriaVersion: a.concept.criteriaVersion };
  const saved = await service.checkpointResume('owner', a.sessionId, save);
  assert.equal(saved.resume.step, 'review');
  assert.equal(saved.resume.position.offset, 48);
  const beforeRead = [...rows];
  assert.deepEqual(await service.publishedPosition('owner', topic), {
    version: 1, uid: 'owner', ...topic, saved: { sessionId: a.sessionId, step: 'review', practice: null },
  });
  assert.deepEqual([...rows], beforeRead);
  assert.equal((await service.latestResume('owner', scope.workspaceId)).active.session.sessionId, a.sessionId);
  const resumes = () => [...rows].filter(([path]) => path.endsWith('/resume/current'));
  assert.equal(resumes().length, 1);
  current = { ...original, release: { ...original.release, manifestDigest: 'c'.repeat(64), revision: 2 } };
  const expired = { status: 409 };
  await assert.rejects(service.publishedPosition('owner', topic), expired);
  assert.equal((await service.publishedPosition('owner', { ...topic, edition: current.release.manifestDigest })).saved, null);
  await assert.rejects(service.readResume('owner', scope.workspaceId, a.sessionId), expired);
  await assert.rejects(service.checkpointResume('owner', a.sessionId, { ...save, commandId: randomUUID(), expectedRevision: 2 }), expired);
  await assert.rejects(service.openPublished('owner', command), expired);
  assert.equal(resumes()[0][1].revision, 2);
  const available = await service.latestResume('owner', scope.workspaceId);
  assert.equal(available.active.session.sessionId, fallback.sessionId);
  assert.equal(available.incomplete, false);
  const history = await service.recentHistory('owner', scope.workspaceId);
  assert.ok(history.items.some(item => item.sessionId === a.sessionId));
  const later = await service.openPublished('owner', { ...command, commandId: randomUUID(), edition: current.release.manifestDigest });
  assert.notEqual(later.sessionId, a.sessionId);
  assert.equal(resumes().length, 2);
  assert.equal((await service.latestResume('owner', scope.workspaceId)).active.session.sessionId, later.sessionId);
  current = new Error('Catalogue connection unavailable');
  await assert.rejects(service.latestResume('owner', scope.workspaceId), { status: 503 });
});

test('authored fixtures stay in the emulator test runtime and earlier records remain in live history', async () => {
  const { f } = memory();
  const accounts = { getDatabase: () => f.db };
  const runtime = (environment, kind) => new LearningService(accounts, {
    get: key => ({ NODE_ENV: environment, FIREBASE_PROJECT_KIND: kind })[key],
  });
  const command = { commandId: randomUUID(), workspaceId: scope.workspaceId, example: 'cube', practice: true };
  const unavailable = error => error.getStatus() === 404;
  for (const service of [runtime('production', 'production'), runtime('test', 'staging'), runtime('production', 'emulator')]) {
    assert.throws(() => service.startExample('owner', command), unavailable);
  }
  assert.equal(f.rows.size, 0);
  const emulator = runtime('test', 'emulator');
  const started = await emulator.startExample('owner', command);
  const fixture = await emulator.readResume('owner', scope.workspaceId, started.sessionId);
  assert.equal(fixture.session.authoredExample, 'cube');
  assert.ok(fixture.practice.question);
  assert.deepEqual((await emulator.practice('owner', scope.workspaceId)).currentPractice,
    { sessionId: started.sessionId, example: 'cube', round: 0, total: fixture.practice.total });
  const live = runtime('production', 'production');
  const legacyCommand = startCommand({ provider: 'authored-sample', sourceId: 'sample:fractions' });
  await assert.rejects(live.start('owner', legacyCommand), unavailable);
  await assert.rejects(live.start('owner', startCommand({ conceptId: 'sample:fractions:concept' })), unavailable);
  const spaced = startCommand({ sourceId: '  SAMPLE:fractions' });
  await assert.rejects(live.start('owner', spaced), unavailable);
  const earlier = await emulator.start('owner', spaced);
  assert.equal((await live.get('owner', earlier.sessionId)).archivedExample, true);
  const legacy = await emulator.start('owner', legacyCommand);
  const checkCommand = presented(legacy);
  const legacyCheck = await emulator.present('owner', legacy.sessionId, checkCommand);
  await assert.rejects(live.start('owner', legacyCommand), unavailable);
  await assert.rejects(live.present('owner', legacy.sessionId, checkCommand), unavailable);
  await assert.rejects(live.assess('owner', legacy.sessionId, answered(legacyCheck)), unavailable);
  assert.equal((await live.get('owner', legacy.sessionId)).archivedExample, true);
  await assert.rejects(live.readResume('owner', scope.workspaceId, legacy.sessionId), unavailable);
  const close = cancelled(legacyCheck);
  const closed = await emulator.cancel('owner', legacy.sessionId, close);
  assert.equal(closed.archivedExample, undefined);
  assert.equal((await live.cancel('owner', legacy.sessionId, close)).archivedExample, true);
  const archived = await live.get('owner', started.sessionId);
  assert.equal(archived.archivedExample, true);
  assert.equal(archived.authoredExample, undefined);
  await assert.rejects(live.readResume('owner', scope.workspaceId, started.sessionId), unavailable);
  assert.equal((await live.practice('owner', scope.workspaceId)).currentPractice, undefined);
  assert.equal((await emulator.readResume('owner', scope.workspaceId, started.sessionId)).resume.revision, 1);
});

test('live resume and practice advance past pages of earlier sample records', async () => {
  const { f, service: live } = memory();
  const emulator = new LearningService({ getDatabase: () => f.db }, {
    get: key => ({ NODE_ENV: 'test', FIREBASE_PROJECT_KIND: 'emulator' })[key],
  });
  const saveDue = async (session, updatedAt) => {
    let row = await emulator.present('owner', session.sessionId, presented(session));
    row = await emulator.assess('owner', row.sessionId, answered(row));
    const key = [...f.rows.keys()].find(path => path.endsWith('/learningSessions/' + row.sessionId));
    f.rows.set(key, { ...f.rows.get(key), updatedAt });
    return row;
  };
  const lesson = await saveDue(await live.start('owner', startCommand()), '2026-01-01T00:00:00.000Z');
  for (let index = 1; index <= 31; index++) {
    const sample = await emulator.start('owner', startCommand({ sourceId: 'sample:fractions' }));
    await saveDue(sample, new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString());
  }
  const recent = await live.latestResume('owner', scope.workspaceId);
  assert.equal(recent.active, null);
  assert.equal(recent.due.session.sessionId, lesson.sessionId);
  assert.equal(recent.incomplete, false);
  const first = await live.practice('owner', scope.workspaceId);
  assert.deepEqual(first.items, []);
  assert.equal(first.archivedScanned, 20);
  const [updatedAt, id] = first.nextCursor.split('~');
  const second = await live.practice('owner', scope.workspaceId, { updatedAt, id });
  assert.deepEqual(second.items.map(item => item.sessionId), [lesson.sessionId]);
  assert.equal(second.nextCursor, null);
});

test('learning commands accept bounded explicit fields and reject injected identity, answers, mastery and invalid schemas', () => {
  const start = startCommand();
  assert.equal(startLearningSessionCommand(start).maxFailedChecks, 3);
  assert.equal(startLearningSessionCommand({ ...start, maxFailedChecks: 2 }).maxFailedChecks, 2);
  for (const input of [null, [], { ...start, uid: 'other' }, { ...start, mastery: true }, { ...start, result: 'passed' }, { ...start, version: 2 },
    { ...start, commandId: '../escape' }, { ...start, maxFailedChecks: 4 }, { ...start, maxFailedChecks: 0 }, { ...start, maxFailedChecks: 2.5 },
    { ...start, workspaceId: 'a'.repeat(257) }, { ...start, sourceId: 'bad\u0000id' }, { ...start, provider: '' }])
    assert.throws(() => startLearningSessionCommand(input), error => error.getStatus() === 400);
  const present = presented({ revision: 0, workspaceId: scope.workspaceId, concept: { sourceVersion: scope.sourceVersion, criteriaVersion: scope.criteriaVersion } });
  assert.equal(presentTeachingCheckCommand(present).options.length, 3);
  assert.deepEqual(presentTeachingCheckCommand({ ...present, prompt: '  Space  ' }).prompt, 'Space');
  for (const input of [null, { ...present, passed: true }, { ...present, answer: 0 }, { ...present, correct: true }, { ...present, strategy: 'lecture' },
    { ...present, validation: 'skipped' }, { ...present, options: ['only'] }, { ...present, options: ['same', 'same'] },
    { ...present, options: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] }, { ...present, options: ['a', null] },
    { ...present, answerIndex: 3 }, { ...present, answerIndex: -1 }, { ...present, prompt: '' }, { ...present, prompt: 'p'.repeat(513) },
    { ...present, expectedRevision: -1 }, { ...present, expectedRevision: 1.5 }, { ...present, checkId: '' }])
    assert.throws(() => presentTeachingCheckCommand(input), error => error.getStatus() === 400);
  const assess = answered({ revision: 1, workspaceId: scope.workspaceId, concept: { sourceVersion: scope.sourceVersion, criteriaVersion: scope.criteriaVersion } });
  assert.equal(assessTeachingCheckCommand(assess).selection, 0);
  for (const input of [null, { ...assess, passed: true }, { ...assess, correct: true }, { ...assess, mastered: true }, { ...assess, selection: 8 },
    { ...assess, selection: 1.5 }, { ...assess, checkId: '' }, { ...assess, uid: 'other' }, { ...assess, expectedRevision: -3 }])
    assert.throws(() => assessTeachingCheckCommand(input), error => error.getStatus() === 400);
  const cancel = cancelled({ revision: 0, workspaceId: scope.workspaceId, concept: { sourceVersion: scope.sourceVersion, criteriaVersion: scope.criteriaVersion } });
  assert.equal(cancelLearningSessionCommand(cancel).expectedRevision, 0);
  for (const input of [null, { ...cancel, status: 'cancelled' }, { ...cancel, commandId: 'not-a-uuid' }, { ...cancel, criteriaVersion: 'x'.repeat(257) }])
    assert.throws(() => cancelLearningSessionCommand(input), error => error.getStatus() === 400);
});

test('starting a durable session is idempotent, bounded and stores no answer, mastery or identity context', async () => {
  const { f, service } = memory(), input = startCommand();
  const receipts = await Promise.all(Array.from({ length: 12 }, () => service.start('owner', input)));
  for (const receipt of receipts) assert.deepEqual(receipt, receipts[0]);
  assert.equal(f.rows.size, 2);
  const session = receipts[0];
  assert.equal(session.phase, 'explain'); assert.equal(session.revision, 0); assert.equal(session.maxFailedChecks, 3);
  assert.equal(session.check, null); assert.equal(session.checkPassed, false); assert.equal(session.reviewSuggested, false);
  assert.equal(session.concept.sourceVersion, 'content-v1'); assert.equal(session.concept.criteriaVersion, 'rubric-v1');
  assert.doesNotMatch(JSON.stringify(session), /answerIndex|master|taught|teacher|email|cookie|device|fingerprint/);
  await assert.rejects(service.start('owner', { ...input, conceptId: 'another-concept' }), error => error.getStatus() === 409);
  const read = await service.get('owner', session.sessionId);
  assert.deepEqual(read, session);
  assert.deepEqual(await service.list('owner', { workspaceId: scope.workspaceId }), { version: 1, uid: 'owner', items: [session], nextCursor: null });
  await assert.rejects(service.list('owner', {}), error => error.getStatus() === 400);
});

test('a validated check is pinned to its session scope; the key stays server-side and stale, foreign or repeated presentations are refused', async () => {
  const { f, service } = memory();
  const session = await service.start('owner', startCommand());
  const receipt = await service.present('owner', session.sessionId, presented(session));
  assert.equal(receipt.phase, 'check'); assert.equal(receipt.revision, 1); assert.equal(receipt.previousStrategy, 'worked_example');
  assert.deepEqual(receipt.check, { checkId: 'fractions-check-1', strategy: 'worked_example', optionCount: 3 });
  assert.doesNotMatch(JSON.stringify(receipt), /answerIndex|Which fraction|prompt|master|teacher/);
  const read = await service.get('owner', session.sessionId);
  assert.equal(read.check.checkId, 'fractions-check-1');
  assert.doesNotMatch(JSON.stringify(read), /answerIndex|Which fraction|prompt/);
  assert.match(JSON.stringify(f.rows.get(`visionary_accounts/owner/learningSessions/${session.sessionId}`)), /answerIndex/);
  for (const input of [presented(session, { workspaceId: 'demo-adult:teacher' }), presented(session, { sourceVersion: 'content-v2' }),
    presented(session, { criteriaVersion: 'rubric-v2' }), presented(session, { strategy: 'lecture' }), presented(session, { validation: 'skipped' }),
    presented(session, { checkId: '' })])
    await assert.rejects(service.present('owner', session.sessionId, input), error => error.getStatus() === 400 || error.getStatus() === 409);
  await assert.rejects(service.present('owner', session.sessionId, presented(session)), error => error.getStatus() === 409);
  assert.equal(f.rows.size, 3);
});

test('every answer is assessed by the server; replay is idempotent and client-selected failures cannot fabricate success', async () => {
  const { f, service } = memory();
  const session = await service.start('owner', startCommand());
  await service.present('owner', session.sessionId, presented(session));
  const wrong = answered({ ...session, revision: 1 }, { selection: 1 });
  const failed = await service.assess('owner', session.sessionId, wrong);
  assert.equal(failed.receipt.passed, false); assert.equal(failed.phase, 'explain'); assert.equal(failed.failedChecks, 1);
  assert.equal(failed.reviewSuggested, false); assert.equal(failed.checkPassed, false); assert.equal(failed.revision, 2);
  assert.deepEqual(await service.assess('owner', session.sessionId, wrong), failed);
  await assert.rejects(service.assess('owner', session.sessionId, { ...wrong, selection: 0 }), error => error.getStatus() === 409);
  await assert.rejects(service.assess('owner', session.sessionId, { ...wrong, commandId: randomUUID(), checkId: 'fractions-check-2' }), error => error.getStatus() === 409);
  await assert.rejects(service.present('owner', session.sessionId, presented({ ...session, revision: 2 })), error => error.getStatus() === 409);
  await service.present('owner', session.sessionId, presented({ ...session, revision: 2 }, { strategy: 'analogy' }));
  await assert.rejects(service.assess('owner', session.sessionId, { ...wrong, commandId: randomUUID(), expectedRevision: 3, selection: 5 }), error => error.getStatus() === 400);
  const done = await service.assess('owner', session.sessionId, answered({ ...session, revision: 3 }));
  assert.equal(done.receipt.passed, true); assert.equal(done.phase, 'check_passed'); assert.equal(done.checkPassed, true);
  assert.equal(done.failedChecks, 1); assert.equal(done.reviewSuggested, false);
  assert.equal([...f.rows.keys()].filter(key => key.includes('/assessments/')).length, 2);
  for (const key of [...f.rows.keys()].filter(key => key.includes('/assessments/')))
    assert.doesNotMatch(JSON.stringify(f.rows.get(key)), /answerIndex|Which fraction|prompt|master|teacher/);
  assert.doesNotMatch(JSON.stringify(done), /answerIndex|master|taught|teacher|email|cookie/);
  await assert.rejects(service.assess('owner', session.sessionId, answered({ ...session, revision: 4 })), error => error.getStatus() === 409);
  await assert.rejects(service.present('owner', session.sessionId, presented({ ...session, revision: 4 }, { strategy: 'visual' })), error => error.getStatus() === 409);
});

test('a submitted choice stays in its owner’s private assessment and retries never backfill an earlier attempt', async () => {
  const { f, service } = memory();
  const session = await service.start('owner', startCommand());
  const check = await service.present('owner', session.sessionId, presented(session));
  const command = answered(check, { selection: 2 });
  const result = await service.assess('owner', session.sessionId, command);
  const path = `visionary_accounts/owner/learningSessions/${session.sessionId}/assessments/${command.commandId}`;
  const record = f.rows.get(path);
  assert.equal(record.selection, 2);
  assert.equal(record.passed, false);
  assert.doesNotMatch(JSON.stringify([result, await service.get('owner', session.sessionId),
    ...[...f.rows].filter(([key]) => key !== path).map(([, value]) => value)]), /"selection":/);
  await assert.rejects(service.readResume('other', scope.workspaceId, session.sessionId), { status: 404 });
  await assert.rejects(service.assess('owner', session.sessionId, { ...command, selection: 1 }), { status: 409 });
  assert.equal(f.rows.get(path).selection, 2);

  // Model an assessment saved before private choices were retained.
  delete record.selection;
  const before = structuredClone([...f.rows]);
  assert.deepEqual(await service.assess('owner', session.sessionId, command), result);
  assert.equal((await service.readResume('owner', scope.workspaceId, session.sessionId)).lastAssessment.id, command.commandId);
  assert.deepEqual([...f.rows], before);
});

test('assessment replay refuses inconsistent or private saved results without rewriting the attempt', async t => {
  const { f, service } = memory();
  const session = await service.start('owner', startCommand());
  const check = await service.present('owner', session.sessionId, presented(session));
  const command = answered(check, { selection: 2 });
  const replay = () => service.assess('owner', session.sessionId, command);
  const failure = await replay();
  const key = `visionary_accounts/owner/learningCommands/${command.commandId}`;
  const original = f.rows.get(key);
  for (const [name, alter] of [
    ['command ID', row => { row.commandId = randomUUID(); }],
    ['workspace', row => { row.receipt.workspaceId = 'another-workspace'; }],
    ['source', row => { row.receipt.concept.sourceVersion = 'another-edition'; }],
    ['criteria', row => { row.receipt.concept.criteriaVersion = 'another-rubric'; }],
    ['revision', row => { row.receipt.revision++; }],
    ['check', row => { row.receipt.check.checkId = 'another-check'; }],
    ['verdict ID', row => { row.receipt.receipt.id = randomUUID(); }],
    ['verdict check', row => { row.receipt.receipt.checkId = 'another-check'; }],
    ['verdict', row => { row.receipt.receipt.passed = true; }],
    ['phase', row => { row.receipt.phase = 'check_passed'; }],
    ['pass at the failure limit', row => {
      row.receipt.receipt.passed = true;
      Object.assign(row.receipt, { failedChecks: row.receipt.maxFailedChecks, phase: 'review_suggested',
        reviewSuggested: true, checkPassed: true });
    }],
    ['private selection', row => { row.receipt.receipt.selection = 2; }],
    ['private answer', row => { row.receipt.check.answerIndex = 0; }],
    ['private draft', row => { row.receipt.answerDraft = { selection: 2 }; }],
    ['private metadata', row => { row.receipt.concept.evidence = 'private'; }],
    ['nested private data', row => { row.receipt.concept.provider = { selection: 2 }; }],
  ]) await t.test(name, async () => {
    const altered = structuredClone(original);
    alter(altered);
    f.rows.set(key, altered);
    const before = structuredClone([...f.rows]);
    await assert.rejects(replay(), { status: 503 });
    assert.deepEqual([...f.rows], before);
  });

  f.rows.set(key, original);
  const retry = await service.present('owner', session.sessionId, presented(failure, { strategy: 'analogy' }));
  assert.equal((await service.assess('owner', session.sessionId, answered(retry))).receipt.passed, true);
  const earlier = f.rows.get(`visionary_accounts/owner/learningSessions/${session.sessionId}/assessments/${command.commandId}`);
  delete earlier.grading;
  delete earlier.selection;
  const before = structuredClone([...f.rows]);
  assert.deepEqual(await replay(), failure);
  assert.deepEqual([...f.rows], before);
});

test('remediation rotates strategies and stops with a permitted review suggestion after three failed checks — never mastery or escalation', async () => {
  const { f, service } = memory();
  const session = await service.start('owner', startCommand());
  const attempts = [['worked_example', false], ['analogy', false], ['practice', true]];
  let revision = 0, failures = 0;
  for (const [strategy, stop] of attempts) {
    await service.present('owner', session.sessionId, presented({ ...session, revision }, { strategy }));
    revision += 1;
    const result = await service.assess('owner', session.sessionId, answered({ ...session, revision }, { selection: 1 }));
    failures += 1; revision = result.revision;
    assert.equal(result.failedChecks, failures);
    assert.equal(result.receipt.passed, false);
    if (stop) { assert.equal(result.phase, 'review_suggested'); assert.equal(result.reviewSuggested, true); assert.equal(result.checkPassed, false); }
    else assert.equal(result.phase, 'explain');
    if (!stop) await assert.rejects(service.present('owner', session.sessionId, presented({ ...session, revision }, { strategy })),
      error => error.getStatus() === 409);
  }
  assert.equal(revision, 6);
  await assert.rejects(service.present('owner', session.sessionId, presented({ ...session, revision }, { strategy: 'visual' })), error => error.getStatus() === 409);
  await assert.rejects(service.assess('owner', session.sessionId, answered({ ...session, revision }, { selection: 0 })), error => error.getStatus() === 409);
  const read = await service.get('owner', session.sessionId);
  assert.equal(read.phase, 'review_suggested'); assert.equal(read.failedChecks, 3); assert.equal(read.checkPassed, false);
  assert.doesNotMatch(JSON.stringify(read), /master|taught|teacher|escalat|notif/i);
  assert.equal([...f.rows.keys()].filter(key => /escalat|teacher|notif/i.test(key)).length, 0);
});

test('two devices resume one bounded session while stale commands and other accounts are denied without a row', async () => {
  const f = billingMemory();
  const a = new LearningService({ getDatabase: () => f.db }), b = new LearningService({ getDatabase: () => f.db });
  const session = await a.start('owner', startCommand());
  const view = await b.get('owner', session.sessionId);
  assert.equal(view.revision, 0);
  const first = await b.present('owner', session.sessionId, presented(view, { strategy: 'analogy' }));
  assert.equal(first.revision, 1);
  await assert.rejects(a.present('owner', session.sessionId, presented(view)), error => error.getStatus() === 409);
  const fresh = await a.get('owner', session.sessionId);
  assert.equal(fresh.revision, 1); assert.equal(fresh.check.checkId, 'fractions-check-1');
  const assessed = await a.assess('owner', session.sessionId, answered({ ...session, revision: 1 }));
  assert.equal(assessed.phase, 'check_passed');
  await assert.rejects(b.assess('owner', session.sessionId, answered({ ...session, revision: 1 })), error => error.getStatus() === 409);
  assert.equal((await b.get('owner', session.sessionId)).phase, 'check_passed');
  await assert.rejects(b.get('other', session.sessionId), error => error.getStatus() === 404);
  await assert.rejects(b.present('other', session.sessionId, presented(fresh)), error => error.getStatus() === 404);
  await assert.rejects(b.assess('other', session.sessionId, answered({ ...session, revision: 1 })), error => error.getStatus() === 404);
  assert.equal([...f.rows.keys()].filter(key => key.startsWith('visionary_accounts/other/')).length, 0);
});

test('lost commit responses recover with the same server assessment and outages stay private', async () => {
  const { f, service } = memory();
  const session = await service.start('owner', startCommand());
  await service.present('owner', session.sessionId, presented(session));
  const wrong = answered({ ...session, revision: 1 }, { selection: 1 });
  const original = f.db.runTransaction.bind(f.db); let lost = false;
  f.db.runTransaction = async action => { const result = await original(action); if (!lost) { lost = true; throw Error('Internal credentials must not escape'); } return result; };
  await assert.rejects(service.assess('owner', session.sessionId, wrong), error => error.getStatus() === 503 && !error.message.includes('credentials'));
  const recovered = await service.assess('owner', session.sessionId, wrong);
  assert.equal(recovered.receipt.passed, false); assert.equal(recovered.phase, 'explain');
  assert.equal([...f.rows.keys()].filter(key => key.includes('/assessments/')).length, 1);
  const broken = new LearningService({ getDatabase: () => ({ collection: () => ({ orderBy: () => ({ get: async () => { throw Error('Private database detail'); } }),
    doc: () => ({ get: async () => { throw Error('Private database detail'); }, collection: () => ({ doc: () => ({}) }) }) }) }) });
  await assert.rejects(broken.get('owner', session.sessionId), error => error.getStatus() === 503 && !error.message.includes('Private database detail'));
});

test('cancellation is revision-checked, preserves recorded evidence and refuses further commands', async () => {
  const { f, service } = memory();
  const session = await service.start('owner', startCommand());
  await service.present('owner', session.sessionId, presented(session));
  await service.assess('owner', session.sessionId, answered({ ...session, revision: 1 }, { selection: 1 }));
  const input = cancelled({ ...session, revision: 2 });
  const closed = await service.cancel('owner', session.sessionId, input);
  assert.equal(closed.status, 'cancelled'); assert.ok(closed.cancelledAt); assert.equal(closed.failedChecks, 1);
  assert.deepEqual(await service.cancel('owner', session.sessionId, input), closed);
  await assert.rejects(service.present('owner', session.sessionId, presented({ ...session, revision: 2 }, { strategy: 'analogy' })), error => error.getStatus() === 409);
  await assert.rejects(service.assess('owner', session.sessionId, answered({ ...session, revision: 2 }, { selection: 0 })), error => error.getStatus() === 409);
  await assert.rejects(service.cancel('owner', session.sessionId, cancelled({ ...session, revision: 0 })), error => error.getStatus() === 409);
  const read = await service.get('owner', session.sessionId);
  assert.equal(read.status, 'cancelled'); assert.equal(read.failedChecks, 1);
  assert.equal([...f.rows.keys()].filter(key => key.includes('/assessments/')).length, 1);
});

test('owner listing is bounded, filterable and isolated per account with no key or context exposure', async () => {
  const { f, service } = memory();
  const one = await service.start('owner', startCommand());
  const two = await service.start('owner', startCommand({ workspaceId: 'demo-adult:classroom' }));
  const three = await service.start('owner', startCommand());
  await service.start('other', startCommand());
  const all = await service.list('owner', { workspaceId: scope.workspaceId });
  assert.equal(all.items.length, 2); assert.equal(all.nextCursor, null);
  assert.deepEqual(all.items.map(item => item.sessionId).sort(), [one.sessionId, three.sessionId].sort());
  const first = await service.list('owner', { workspaceId: scope.workspaceId, limit: 1 });
  assert.equal(first.items.length, 1); assert.ok(first.nextCursor);
  const second = await service.list('owner', { workspaceId: scope.workspaceId, limit: 1, after: first.nextCursor });
  assert.equal(second.items.length, 1); assert.equal(second.nextCursor, null);
  const filtered = await service.list('owner', { workspaceId: 'demo-adult:classroom' });
  assert.equal(filtered.items.length, 1); assert.equal(filtered.items[0].sessionId, two.sessionId);
  const otherList = await service.list('other', { workspaceId: scope.workspaceId });
  assert.equal(otherList.items.length, 1); assert.equal(otherList.items[0].uid, 'other');
  assert.doesNotMatch(JSON.stringify(all), /answerIndex|"master|taught|teacherContact|escalat|"email|"cookie|"device|fingerprint/);
});

test('learning HTTP enforces session, CSRF, expected account and bounds, and never exposes the key', async () => {
  const f = billingMemory();
  const auth = { getDatabase: () => f.db, authenticate: async cookie => { if (!['owner', 'other'].includes(cookie)) throw new UnauthorizedException(); return { uid: cookie }; } };
  class FixtureModule {}
  Module({ controllers: [LearningController], providers: [LearningService, { provide: FirebaseProductService, useValue: auth }, { provide: ConfigService, useValue: new ConfigService({ AUTH_PUBLIC_ORIGIN: 'http://localhost:5173' }) }] })(FixtureModule);
  const app = await NestFactory.create(FixtureModule, { logger: false }); app.use(req('cookie-parser')()); app.setGlobalPrefix('api'); await app.listen(0, '127.0.0.1');
  try {
    const url = (await app.getUrl()) + '/api/account/learning/sessions', token = 'a'.repeat(64);
    const headers = { Cookie: `visionary-session=owner; visionary-device=device; visionary-csrf=${token}`, Origin: 'http://localhost:5173', 'X-CSRF-Token': token, 'X-Visionary-Account': 'owner', 'Content-Type': 'application/json' };
    const post = (suffix, body, custom = headers) => fetch(url + suffix, { method: 'POST', headers: custom, body: JSON.stringify(body) });
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await post('', startCommand(), { ...headers, Origin: 'https://attacker.test' })).status, 403);
    assert.equal((await post('', startCommand(), { ...headers, 'X-CSRF-Token': '' })).status, 403);
    assert.equal((await post('', startCommand(), { ...headers, Cookie: headers.Cookie.replace('session=owner', 'session=revoked') })).status, 401);
    assert.equal((await post('', startCommand(), { ...headers, 'X-Visionary-Account': 'other' })).status, 409);
    assert.equal((await post('', startCommand({ uid: 'other' }))).status, 400);
    assert.equal(f.rows.size, 0);
    const created = await post('', startCommand()); assert.equal(created.status, 201);
    const session = await created.json(); assert.equal(session.uid, 'owner'); assert.equal(session.status, 'active');
    assert.doesNotMatch(JSON.stringify(session), /answerIndex|master|teacher|email|cookie|device|fingerprint/);
    const sessionPath = '/' + session.sessionId;
    const view = await (await fetch(url + sessionPath, { headers })).json();
    assert.equal(view.sessionId, session.sessionId); assert.equal(view.revision, 0);
    const checkFields = { version: 1, commandId: randomUUID(), expectedRevision: view.revision, workspaceId: view.workspaceId,
      sourceVersion: view.concept.sourceVersion, criteriaVersion: view.concept.criteriaVersion, strategy: 'worked_example', validation: 'passed',
      checkId: 'fractions-check-1', prompt: 'Which fraction equals one half?', options: ['2/4', '2/3', '3/4'], answerIndex: 0 };
    assert.equal((await post(sessionPath + '/checks', checkFields, { ...headers, 'X-CSRF-Token': '' })).status, 403);
    const presentedResponse = await post(sessionPath + '/checks', checkFields); assert.equal(presentedResponse.status, 201);
    const presentedReceipt = await presentedResponse.json(); assert.equal(presentedReceipt.phase, 'check'); assert.equal(presentedReceipt.revision, 1);
    assert.doesNotMatch(JSON.stringify(presentedReceipt), /answerIndex|Which fraction|prompt/);
    const answerFields = { version: 1, commandId: randomUUID(), expectedRevision: presentedReceipt.revision, workspaceId: view.workspaceId,
      sourceVersion: view.concept.sourceVersion, criteriaVersion: view.concept.criteriaVersion, checkId: 'fractions-check-1', selection: 1 };
    const failedResponse = await post(sessionPath + '/assessments', answerFields); assert.equal(failedResponse.status, 201);
    const failed = await failedResponse.json(); assert.equal(failed.receipt.passed, false); assert.equal(failed.phase, 'explain');
    assert.equal((await post(sessionPath + '/assessments', { ...answerFields, passed: true })).status, 400);
    assert.equal((await post(sessionPath + '/assessments', { ...answerFields, commandId: randomUUID(), selection: 9 })).status, 400);
    assert.equal((await post(sessionPath + '/assessments', { ...answerFields, commandId: randomUUID(), workspaceId: 'other:student' })).status, 409);
    assert.equal((await post(sessionPath + '/assessments', { ...answerFields, commandId: randomUUID(), expectedRevision: 0 })).status, 409);
    assert.equal((await post(sessionPath + '/cancel', { version: 1, commandId: randomUUID(), expectedRevision: failed.revision,
      workspaceId: view.workspaceId, sourceVersion: view.concept.sourceVersion, criteriaVersion: view.concept.criteriaVersion })).status, 201);
    const closed = await (await fetch(url + sessionPath, { headers })).json();
    assert.equal(closed.status, 'cancelled'); assert.equal(closed.failedChecks, 1);
    assert.match(JSON.stringify([session, presentedReceipt, failed, closed]), /"concept":\{"conceptId"/);
    assert.doesNotMatch(JSON.stringify([session, presentedReceipt, failed, closed]), /answerIndex|master|taught|teacher|email|cookie|device|fingerprint/);
    for (const query of ['', '?limit=1000', '?after=..%2Fother', '?limit=0', '?workspaceId=' + 'a'.repeat(129)]) assert.equal((await fetch(url + query, { headers })).status, 400);
    const listed = await (await fetch(url + '?limit=2&workspaceId=' + encodeURIComponent(view.workspaceId), { headers })).json();
    assert.equal(listed.items.length, 1); assert.equal(listed.items[0].sessionId, session.sessionId);
    assert.equal((await fetch(url + '/not-a-uuid', { headers })).status, 400);
    assert.equal((await fetch(url + '/' + randomUUID(), { headers })).status, 404);
    const otherHeaders = { ...headers, Cookie: headers.Cookie.replace('session=owner', 'session=other'), 'X-Visionary-Account': 'other' };
    const otherPage = url + '?workspaceId=' + encodeURIComponent(view.workspaceId);
    assert.equal((await fetch(otherPage, { headers: otherHeaders })).status, 200);
    assert.equal((await (await fetch(otherPage, { headers: otherHeaders })).json()).items.length, 0);
    assert.equal((await fetch(url + sessionPath, { headers: otherHeaders })).status, 404);
    f.db.runTransaction = async () => { throw Error('Private database detail'); };
    const failure = await post('', startCommand()); assert.equal(failure.status, 503); assert.doesNotMatch(await failure.text(), /Private database detail/);
  } finally { await app.close(); }
});


test('present, assess and cancel command retries stay bound to their original route session with no cross-session writes', async () => {
  for (const kind of ['present', 'assess', 'cancel']) {
    const { f, service } = memory();
    let a = await service.start('owner', startCommand()), b = await service.start('owner', startCommand());
    if (kind === 'assess') {
      a = await service.present('owner', a.sessionId, presented(a));
      b = await service.present('owner', b.sessionId, presented(b));
    }
    const body = kind === 'present' ? presented(a) : kind === 'assess' ? answered(a) : cancelled(a);
    const original = await service[kind]('owner', a.sessionId, body);
    assert.deepEqual(await service[kind]('owner', a.sessionId, body), original);
    const before = JSON.stringify([...f.rows]);
    await assert.rejects(service[kind]('owner', b.sessionId, body), e => e.getStatus() === 409);
    assert.equal(JSON.stringify([...f.rows]), before);
    assert.deepEqual(await service.get('owner', b.sessionId), b);
    const key = `visionary_accounts/owner/learningCommands/${body.commandId}`;
    const saved = f.rows.get(key);
    f.rows.set(key, { ...saved, sessionId: b.sessionId });
    const corrupted = JSON.stringify([...f.rows]);
    await assert.rejects(service[kind]('owner', a.sessionId, body), e => e.getStatus() === 409);
    assert.equal(JSON.stringify([...f.rows]), corrupted);
  }
});

const { learningCheckpoint } = req('./dist/src/learning/learning-resume.contract.js');
const resumeCommand = (session, overrides = {}) => ({
  version: 1, commandId: randomUUID(), workspaceId: session.workspaceId, expectedRevision: 0,
  expectedTeachingRevision: session.revision, sourceVersion: session.concept.sourceVersion,
  criteriaVersion: session.concept.criteriaVersion, step: 'practice', position: { anchor: 'lesson-view', offset: 84 },
  ...overrides,
});

test('lesson position resumes by exact UID/workspace/session, replays once and preserves the teaching revision', async () => {
  const { f, service } = memory();
  const otherDevice = new LearningService({ getDatabase: () => f.db });
  const session = await service.start('owner', startCommand());
  const sameWorkspace = await service.start('owner', startCommand({ conceptId: 'another-lesson' }));
  const initial = await otherDevice.readResume('owner', scope.workspaceId, session.sessionId);
  assert.equal(initial.resume, null);
  assert.equal(initial.effectiveStep, 'explain');

  const command = learningCheckpoint(resumeCommand(session));
  const [saved, replay] = await Promise.all([
    service.checkpointResume('owner', session.sessionId, command),
    otherDevice.checkpointResume('owner', session.sessionId, command),
  ]);
  assert.equal(saved.replayed, false);
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.resume, saved.resume);
  assert.equal(saved.session.revision, 0);
  assert.equal(saved.resume.revision, 1);
  assert.equal(saved.effectiveStep, 'practice');
  const restored = await otherDevice.readResume('owner', scope.workspaceId, session.sessionId);
  assert.deepEqual(restored.resume.position, { anchor: 'lesson-view', offset: 84 });
  assert.doesNotMatch(JSON.stringify(restored), /answerIndex/);
  await assert.rejects(otherDevice.readResume('different-owner', scope.workspaceId, session.sessionId), e => e.getStatus() === 404);
  await assert.rejects(otherDevice.readResume('owner', 'another-workspace', session.sessionId), e => e.getStatus() === 404);
  await assert.rejects(otherDevice.checkpointResume('owner', sameWorkspace.sessionId, command), e => e.getStatus() === 409);
  await assert.rejects(otherDevice.checkpointResume('owner', session.sessionId, { ...command, step: 'build' }), e => e.getStatus() === 409);
  await assert.rejects(service.checkpointResume('owner', session.sessionId, learningCheckpoint(resumeCommand(session))),
    e => e.getStatus() === 409 && e.getResponse().currentRevision === 1);

  const check = await service.present('owner', session.sessionId, presented(session));
  const position = await service.readResume('owner', scope.workspaceId, session.sessionId);
  assert.equal(position.effectiveStep, 'check');
  assert.equal(position.resume.teachingRevision, 0);
  assert.equal(position.session.revision, 1);
  await assert.rejects(service.checkpointResume('owner', session.sessionId,
    learningCheckpoint(resumeCommand(session, { expectedRevision: 1 }))), e => e.getStatus() === 409);

  const updated = await service.checkpointResume('owner', session.sessionId,
    learningCheckpoint(resumeCommand(check, { expectedRevision: 1, step: 'check' })));
  assert.equal(updated.resume.teachingRevision, 1);
  assert.equal(updated.resume.revision, 2);
});

test('published checks and practice use the reviewed edition across devices and never project answer keys', async t => {
  const { db, rows } = billingMemory();
  const topicId = 'division-in-equal-groups';
  const curriculum = {
    node: { id: topicId, kind: 'topic', title: 'Division in equal groups' },
    trail: ['Mathematics', 'Arithmetic', 'Whole numbers', 'Division in equal groups'].map(title => ({ title })),
    children: [],
    release: { id: 'school-maths-v3', revision: 3, manifestDigest: 'c'.repeat(64) },
    source: { provider: 'Test curriculum', officialUrl: 'https://example.test/division', version: '2026',
      verifiedOn: '2026-12-01', medium: 'en', sha256: 'd'.repeat(64) },
  };
  const { curriculumDigest } = req('./dist/src/learning/curriculum-bundle.js');
  const study = {
    version: 1, answerKeySalt: 'e'.repeat(64), reviewReference: 'fixture-review', sourceSection: 'Division exercise',
    explanation: ['Division puts objects into equal groups.'],
    checks: [
      { id: 'check-one', strategy: 'worked_example', prompt: 'Share six blocks between two people.', options: ['2', '3'], answerIndex: 1,
        feedback: 'Two groups of three make six.' },
      { id: 'check-two', strategy: 'practice', prompt: 'Share eight blocks between two people.', options: ['4', '6'], answerIndex: 0,
        feedback: 'Two groups of four make eight.' },
    ],
    practice: [{ id: 'practice-one', prompt: 'Share ten blocks between two people.', options: ['10', '20', '5', '2'], answerIndex: 2,
      feedback: 'Two groups of five make ten.' }],
  };
  const config = { get: key => key === 'DATA_PERSONAL_CURRICULUM_ENABLED' ? 'true' : 'production' };
  const catalogue = new PublishedLessonSource({ async lesson() {
    return { view: curriculum, study: { content: study, contentDigest: curriculumDigest(study), sourceDigest: curriculum.source.sha256 } };
  } }, config);
  const first = new LearningService({ getDatabase: () => db }, config, catalogue);
  const second = new LearningService({ getDatabase: () => db }, config, catalogue);
  const session = await first.openPublished('owner', { commandId: randomUUID(), workspaceId: scope.workspaceId, topicId,
    edition: curriculum.release.manifestDigest });
  const read = (service = second) => service.readResume('owner', scope.workspaceId, session.sessionId);
  const prepare = (view, overrides) => learningCheckpoint(resumeCommand(view.session, {
    expectedRevision: view.resume.revision, step: 'check', ...overrides,
  }));
  const initial = await read(first);
  assert.equal(initial.effectiveStep, 'explain');
  assert.deepEqual(initial.publishedLesson.study.explanation, study.explanation);
  assert.doesNotMatch(JSON.stringify(initial), /answerKeySalt|answerIndex|Share six|Share ten|fixture-review/);
  await assert.rejects(first.present('owner', session.sessionId, presented(session)), { status: 400 });
  await assert.rejects(first.checkpointResume('owner', session.sessionId, prepare(initial, {
    step: 'practice', practice: { kind: 'submit', round: 0, selection: 2 },
  })), { status: 400 });
  const begin = prepare(initial);
  const opened = await first.checkpointResume('owner', session.sessionId, begin);
  assert.deepEqual(opened.question, { checkId: 'check-one', prompt: study.checks[0].prompt, options: ['2', '3'] });
  assert.equal(opened.session.revision, 1);
  assert.equal((await second.checkpointResume('owner', session.sessionId, begin)).replayed, true);
  const saved = await first.checkpointResume('owner', session.sessionId, prepare(opened, { answerDraft: { checkId: 'check-one', selection: 1 } }));
  assert.equal((await read()).resume.answerDraft.selection, 1);
  assert.doesNotMatch(JSON.stringify([saved, ...rows.values()]), /answerKeySalt|answerIndex|Share ten/);
  const assess = (view, selection) => answered(view.session, { checkId: view.question.checkId, selection, expectedResumeRevision: view.resume.revision });
  await assert.rejects(second.assess('owner', session.sessionId, assess(opened, 0)), { status: 409 });
  const attempt = assess(saved, 0);
  // Two authorized sessions submit the same reviewed check. An exact replay
  // must see the original result and a competing command cannot add a row.
  const submitCheck = (service, body) => service.assess('owner', session.sessionId, body);
  const [failure, replay] = await Promise.all([submitCheck(second, attempt), submitCheck(first, attempt)]);
  assert.deepEqual(replay, failure);
  await assert.rejects(submitCheck(first, { ...attempt, commandId: randomUUID() }), { status: 409 });
  const attempts = () => [...rows.keys()].filter(key => key.includes('/learningSessions/' + session.sessionId + '/assessments/'));
  assert.equal(attempts().length, 1);
  const original = rows.get(attempts()[0]);
  const grading = { sourceVersion: saved.session.concept.sourceVersion,
    criteriaVersion: saved.session.concept.criteriaVersion, teachingRevision: saved.session.revision };
  assert.deepEqual(original.grading, grading);
  assert.equal(original.selection, 0);
  assert.doesNotMatch(JSON.stringify(original), /answerIndex|answerDraft|prompt|options/);
  assert.doesNotMatch(JSON.stringify(failure), /"selection":/);
  for (const invalid of [null, {}, { ...grading, sourceVersion: 'stale' },
    { ...grading, criteriaVersion: 'wrong' }, { ...grading, teachingRevision: grading.teachingRevision + 1 }]) {
    original.grading = invalid;
    await assert.rejects(read(), { status: 503 });
  }
  delete original.grading;
  assert.equal((await read()).lastAssessment.id, attempt.commandId);
  original.grading = grading;
  assert.deepEqual(await first.assess('owner', session.sessionId, attempt), failure);
  assert.equal(failure.receipt.passed, false);
  const retryView = await read();
  assert.equal(retryView.resume.answerDraft, undefined);
  assert.equal(Object.hasOwn(retryView.lastAssessment, 'selection'), false);
  assert.equal(retryView.effectiveStep, 'explain');
  assert.equal(retryView.lastAssessment.feedback, study.checks[0].feedback);
  const retry = await first.checkpointResume('owner', session.sessionId, prepare(retryView));
  assert.equal(retry.question.checkId, 'check-two');
  const pass = assess(retry, 0);
  assert.equal((await second.assess('owner', session.sessionId, pass)).receipt.passed, true);
  assert.deepEqual(await submitCheck(first, attempt), failure);
  const commandKey = `visionary_accounts/owner/learningCommands/${attempt.commandId}`;
  const storedCommand = rows.get(commandKey);
  for (const [name, alter] of [
    ['private key in the lesson pin', result => { result.publishedTopic.answerIndex = 1; }],
    ['mismatched published concept', result => { result.concept.conceptId = 'another-concept'; }],
    ['missing published pin', result => { delete result.publishedTopic; }],
  ]) await t.test(name, async () => {
    const damaged = structuredClone(storedCommand);
    alter(damaged.receipt);
    rows.set(commandKey, damaged);
    const before = structuredClone([...rows]);
    await assert.rejects(submitCheck(second, attempt), { status: 503 });
    assert.deepEqual([...rows], before);
  });
  rows.set(commandKey, storedCommand);
  const knowledge = new KnowledgeProjectionService({ getDatabase: () => db },
    { withOwner: (uid, workspace, operation) => operation() }, catalogue);
  const project = receiptId => knowledge.project('owner', { version: 1, commandId: randomUUID(), sessionId: session.sessionId, receiptId });
  assert.equal(attempts().length, 2);
  // The earlier failure cannot become a pass after a subsequent attempt.
  const earlier = rows.get(attempts().find(path => path.endsWith('/' + attempt.commandId)));
  assert.deepEqual(earlier.grading, grading);
  const newest = rows.get(attempts().find(path => path.endsWith('/' + pass.commandId)));
  assert.deepEqual(newest.grading, { ...grading, teachingRevision: retry.session.revision });
  assert.equal(newest.selection, 0);
  earlier.passed = true;
  await assert.rejects(project(attempt.commandId), { status: 503 });
  assert.equal([...rows.keys()].some(path => path.includes('/knowledge')), false);
  earlier.passed = false;
  // The first receipt still represents a reviewed answer after the learner retries.
  assert.equal((await project(attempt.commandId)).assessedCount, 1);
  assert.equal((await project(pass.commandId)).assessedCount, 2);
  assert.equal((await project(attempt.commandId)).replay, true);
  for (const [key, row] of rows) {
    if (key.includes('/knowledge')) assert.doesNotMatch(JSON.stringify(row), /"selection":/);
  }
  const unlocked = await read();
  assert.equal(unlocked.effectiveStep, 'practice');
  assert.equal(unlocked.practice.question.prompt, study.practice[0].prompt);
  assert.equal(unlocked.practice.explanation, undefined);
  const due = (await first.practice('owner', scope.workspaceId)).items[0];
  assert.equal(due.title, curriculum.node.title);
  assert.deepEqual(due.practice, { subject: 'Mathematics', round: 0, total: 1 });
  await t.test('a saved count that disagrees with the reviewed bank affects only that session, including on later pages', async () => {
    const path = [...rows.keys()].find(key => key.endsWith('/learningSessions/' + session.sessionId));
    const record = rows.get(path);
    const inserted = [];
    try {
      for (let i = 1; i <= 21; i++) {
        const id = randomUUID();
        const key = path.replace(session.sessionId, id);
        inserted.push(key);
        rows.set(key, { ...record, sessionId: id, loop: { ...record.loop, sessionId: id },
          updatedAt: new Date(Date.parse(record.updatedAt) + i).toISOString(),
          reviewedPractice: { ...record.reviewedPractice, total: 2 } });
      }
      const before = JSON.stringify([...rows]);
      const page = await first.practice('owner', scope.workspaceId);
      assert.deepEqual(page.items, []);
      assert.equal(page.archivedScanned, 20);
      const [updatedAt, id] = page.nextCursor.split('~');
      const next = await first.practice('owner', scope.workspaceId, { updatedAt, id });
      assert.deepEqual(next.items, [due]);
      assert.equal(next.archivedScanned, 1);
      assert.equal(next.nextCursor, null);
      assert.equal(JSON.stringify([...rows]), before);
    } finally {
      for (const key of inserted) rows.delete(key);
    }
  });
  await t.test('changed editions disappear from due work without losing history or the next page', async () => {
    const path = [...rows.keys()].find(key => key.endsWith('/learningSessions/' + session.sessionId));
    const record = rows.get(path);
    const edition = curriculum.release.manifestDigest;
    const other = await first.start('owner', startCommand());
    const lesson = await first.present('owner', other.sessionId, presented(other));
    await first.assess('owner', lesson.sessionId, answered(lesson));
    const otherPath = path.replace(session.sessionId, other.sessionId);
    const inserted = [otherPath];
    try {
      rows.set(otherPath, { ...rows.get(otherPath), updatedAt: '2020-01-01T00:00:00.000Z' });
      for (let i = 0; i < 19; i++) {
        const id = randomUUID();
        const key = path.replace(session.sessionId, id);
        inserted.push(key);
        rows.set(key, { ...record, sessionId: id, updatedAt: new Date(Date.UTC(2026, 3, 1, 0, i)).toISOString() });
      }
      const snapshot = JSON.stringify([...rows]);
      curriculum.release.manifestDigest = 'a'.repeat(64);
      let confirmations = 0;
      const reader = new LearningService({ getDatabase: () => db }, config, {
        confirm(...args) {
          assert.equal(args[0], 'owner');
          assert.equal(args[1], scope.workspaceId);
          confirmations++;
          return catalogue.confirm(...args);
        },
      });
      const firstPage = await reader.practice('owner', scope.workspaceId);
      assert.deepEqual(firstPage.items, []);
      assert.equal(firstPage.archivedScanned, 20);
      assert.equal(confirmations, 1, 'one confirmation for the same pinned edition per page');
      assert.doesNotMatch(JSON.stringify(firstPage), /Division in equal groups|Mathematics|school-maths/);
      const [updatedAt, id] = firstPage.nextCursor.split('~');
      const lastPage = await reader.practice('owner', scope.workspaceId, { updatedAt, id });
      assert.deepEqual(lastPage.items.map(row => row.sessionId), [other.sessionId]);
      assert.equal(lastPage.nextCursor, null);
      assert.equal(JSON.stringify([...rows]), snapshot);
    } finally {
      curriculum.release.manifestDigest = edition;
      for (const key of inserted) rows.delete(key);
    }
    assert.deepEqual((await first.practice('owner', scope.workspaceId)).items, [due]);
  });
  await t.test('catalogue outage cannot advertise a lesson or report an empty queue', async () => {
    const outage = new LearningService({ getDatabase: () => db }, config, {
      async confirm() { throw new Error('catalogue unavailable'); },
    });
    await assert.rejects(outage.practice('owner', scope.workspaceId), { status: 503 });
  });
  const practice = (view, kind, fields = {}) => prepare(view, { step: 'practice', practice: { kind, round: 0, ...fields } });
  const draft = await first.checkpointResume('owner', session.sessionId, practice(unlocked, 'draft', { selection: 2 }));
  assert.equal((await read()).practice.selection, 2);
  await t.test('the emulator keeps published practice in the queue without misidentifying it as a missing example', async () => {
    const runtime = { get: key => ({ NODE_ENV: 'test', FIREBASE_PROJECT_KIND: 'emulator' })[key] };
    const emulator = new LearningService({ getDatabase: () => db }, runtime, catalogue);
    const queue = () => emulator.practice('owner', scope.workspaceId);
    const active = await queue();
    assert.deepEqual(active, await first.practice('owner', scope.workspaceId));
    assert.deepEqual(active.items, [{ ...due, updatedAt: draft.session.updatedAt }]);
    const sessionKey = [...rows.keys()].find(key => key.endsWith('/learningSessions/' + session.sessionId));
    const position = sessionKey + '/resume/current';
    const record = rows.get(sessionKey);
    const saved = rows.get(position);
    assert.ok(record.practiceActive && saved);
    try {
      rows.set(position, { ...saved, revision: -1 });
      assert.equal((await queue()).currentPracticeUnavailable, true);
    } finally { rows.set(position, saved); }
    try {
      rows.set(sessionKey, { ...record, reviewedPractice: { ...record.reviewedPractice, total: 2 } });
      const mismatched = await queue();
      assert.equal(mismatched.currentPracticeUnavailable, true);
      assert.deepEqual(mismatched.items, []);
      rows.set(sessionKey, { ...record, authoredExample: 'cube' });
      assert.equal((await queue()).currentPracticeUnavailable, true);
    } finally { rows.set(sessionKey, record); }
    const outage = new LearningService({ getDatabase: () => db }, runtime, {
      async confirm() { throw new Error('catalogue unavailable'); },
    });
    // The queue itself now needs the catalogue. A failed lookup must be retryable, even in fixture mode.
    await assert.rejects(outage.practice('owner', scope.workspaceId), { status: 503 });
  });
  const submit = practice(draft, 'submit', { selection: 2 });
  const scored = await second.checkpointResume('owner', session.sessionId, submit);
  assert.equal(scored.practice.passed, true);
  assert.equal(scored.practice.explanation, study.practice[0].feedback);
  assert.equal((await first.checkpointResume('owner', session.sessionId, submit)).replayed, true);
  const finish = await first.checkpointResume('owner', session.sessionId, practice(scored, 'next'));
  assert.equal(finish.practice.question, null);
  await t.test('guided project pins a reviewed objective, check and complete practice without copying answers', async () => {
    const { projectLessonOrigin } = req('./dist/src/projects/project-lesson-origin.js');
    const owner = { uid: 'owner', workspaceId: scope.workspaceId };
    const reference = { sessionId: session.sessionId, sourceRevision: session.concept.sourceVersion };
    const view = await read();
    const project = data => projectLessonOrigin(owner, reference, data);
    const origin = project(view);
    assert.equal(origin.title, curriculum.node.title);
    assert.equal(origin.brief.objective, curriculum.node.title);
    assert.equal(origin.brief.rubric, 'apply-review-v1');
    assert.equal(origin.brief.practiceCount, 1);
    assert.match(origin.brief.evidenceDigest, /^[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify(origin), /answerIndex|selection|prompt|check-two|practice-one|feedback|assessedAt/);
    assert.deepEqual(project(await read(first)), origin);
    for (const incomplete of [initial, retryView, unlocked, { ...view, lastAssessment: undefined },
      { ...view, practiceEvidence: [] }, { ...view, practiceEvidence: [{ ...view.practiceEvidence[0], passed: false }] }]) {
      assert.deepEqual(project(incomplete), { title: curriculum.node.title });
    }
    assert.notEqual(project({ ...view, lastAssessment: { ...view.lastAssessment, id: randomUUID() } }).brief.evidenceDigest, origin.brief.evidenceDigest);
    for (const change of [{ sessionId: randomUUID() }, { uid: 'other' }, { workspaceId: 'other' }, { status: 'cancelled' }]) {
      assert.throws(() => project({ ...view, session: { ...view.session, ...change } }), { status: 404 });
    }
    assert.throws(() => projectLessonOrigin(owner, { ...reference, sourceRevision: 'f'.repeat(64) }, view), { status: 409 });
  });
  assert.deepEqual((await second.practice('owner', scope.workspaceId)).items, []);
  const record = [...rows.entries()].find(([key]) => key.endsWith('/learningSessions/' + session.sessionId))[1];
  assert.ok(record.practiceResults.length === 1 && record.practiceResults[0].passed);
  assert.doesNotMatch(JSON.stringify([finish, record]), /answerKeySalt|answerIndex/);
  curriculum.release.manifestDigest = 'f'.repeat(64);
  const before = JSON.stringify([...rows]);
  await assert.rejects(read(), error => error.getResponse().code === 'curriculum_source_changed');
  await assert.rejects(second.assess('owner', session.sessionId, attempt), { status: 409 });
  assert.equal(JSON.stringify([...rows]), before);
});

test('the lesson checkpoint wire contract excludes private evidence and accepts only the bounded lesson anchor', () => {
  const original = resumeCommand({ ...scope, revision: 0, concept: scope });
  assert.equal(learningCheckpoint(original).step, 'practice');
  for (const invalid of [
    { ...original, answerIndex: 1 }, { ...original, step: 'completed' }, { ...original, expectedRevision: -1 },
    { ...original, position: { anchor: 'lesson-view', offset: 100_001 } },
    { ...original, position: { anchor: 'another-anchor', offset: 0 } },
  ]) assert.throws(() => learningCheckpoint(invalid), e => e.getStatus() === 400);
});

test('the tutor contract binds every scene to its request and accepts only bounded drawing primitives', () => {
  const { tutorCommand, tutorInput, tutorResult } = req('./dist/src/learning/tutor.contract.js');
  const request = tutorInput({ version: 1, requestId: randomUUID(), uid: 'owner', workspaceId: 'personal',
    sessionId: randomUUID(), sourceRevision: 'a'.repeat(64), category: 'student', subcategory: 'school', locale: 'en',
    kind: 'explanation', position: { stage: 'explain', stepTitle: '', stepText: '' }, question: null,
    topic: { title: 'Equal parts', trail: ['Mathematics', 'Number systems', 'Fractions'], concepts: [],
      reference: { provider: 'Curriculum publisher', url: 'https://example.test/lesson.pdf', version: '2026' }, explanation: [] } });
  const frame = { description: 'A block represents one unit.', camera: { yaw: 25, pitch: -15, zoom: 110 },
    nodes: [{ id: 'block', shape: 'box', center: [0, 0, 0], size: [2, 2, 2], color: 'blue' }],
    hotspots: [{ id: 'unit', nodeId: 'block', label: 'One unit', text: 'This block is a unit.' }] };
  const reply = { version: 1, requestId: request.requestId, adapterVersion: 'tutor-v1', sourceRevision: request.sourceRevision,
    outcome: 'answered', sequence: { locale: 'en', steps: [{ title: 'Inspect the model', text: 'Turn the block.', scene: frame }] } };
  assert.deepEqual(tutorResult(reply, request, 'tutor-v1'), reply.sequence);
  for (const invalid of [
    { ...reply, requestId: randomUUID() }, { ...reply, sourceRevision: 'b'.repeat(64) }, { ...reply, adapterVersion: 'old' },
    { ...reply, sequence: { ...reply.sequence, locale: 'hi' } }, { ...reply, outcome: 'abstained' },
    { ...reply, sequence: { ...reply.sequence, steps: [{ ...reply.sequence.steps[0], scene: null }] } },
    ...[
      { ...frame, nodes: [{ ...frame.nodes[0], assetUrl: 'https://example.test/unreleased' }] },
      { ...frame, nodes: [{ ...frame.nodes[0], size: [1, Infinity, 1] }] },
      { ...frame, hotspots: [{ ...frame.hotspots[0], nodeId: 'unknown' }] },
      { ...frame, camera: { ...frame.camera, pitch: 76 } },
    ].map(scene => ({ ...reply, sequence: { ...reply.sequence, steps: [{ ...reply.sequence.steps[0], scene }] } })),
  ]) assert.throws(() => tutorResult(invalid, request, 'tutor-v1'));
  const command = { version: 1, commandId: randomUUID(), workspaceId: 'personal', sourceVersion: request.sourceRevision,
    expectedRevision: 4, expectedPositionRevision: 8, expectedTeachingRevision: 1,
    action: { kind: 'position', track: 'explanation', cursor: { step: 0, mode: 'model', camera: frame.camera, hotspot: 'unit' } } };
  assert.deepEqual(tutorCommand(command, 'tutor/position').action, command.action);
  for (const [body, endpoint] of [
    [command, 'step-stream'], [{ ...command, action: { ...command.action, answerIndex: 0 } }, 'tutor/position'],
    [{ ...command, action: { kind: 'draft', question: '界'.repeat(700) } }, 'doubt'],
  ]) assert.throws(() => tutorCommand(body, endpoint), { status: 400 });
});

test('practice model selection is bound to one request and its reviewed candidates', () => {
  const { practiceModelChoice, practiceGuidanceCommand } = req('./dist/src/learning/practice-guidance.js');
  const input = { requestId: randomUUID(), sourceRevision: 'a'.repeat(64), operation: 'next', candidates: [{ index: 1 }, { index: 2 }] };
  const { requestId, sourceRevision, operation } = input;
  const reply = { version: 1, requestId, sourceRevision, operation, adapterVersion: 'practice-v1', index: 2 };
  assert.equal(practiceModelChoice(reply, input, reply.adapterVersion), 2);
  for (const invalid of [
    { ...reply, index: 0 }, { ...reply, requestId: randomUUID() }, { ...reply, sourceRevision: 'b'.repeat(64) },
    { ...reply, operation: 'hint' }, { ...reply, adapterVersion: 'retired' }, { ...reply, answerIndex: 0 },
  ]) assert.throws(() => practiceModelChoice(invalid, input, reply.adapterVersion));
  const checkpoint = { ...resumeCommand({ ...scope, revision: 1, concept: scope }),
    criteriaVersion: 'published-study-v1', practice: { kind: 'review', round: 8 } };
  const body = { sessionId: randomUUID(), checkpoint };
  assert.equal(practiceGuidanceCommand('published-topic', 'next', body).command.practice.kind, 'review');
  assert.throws(() => practiceGuidanceCommand('published-topic', 'hint', body), { status: 400 });
  assert.throws(() => practiceGuidanceCommand('published-topic', 'next', { ...body, answeredCorrectly: true }), { status: 400 });
});

test('saved adaptive order preserves grading, hint visibility and the due review evidence', async () => {
  const { changePractice, practiceView } = req('./dist/src/learning/learning-example-practice.js');
  const { beginPracticeReview, practiceEvidence, practiceReviewDueAt, revealPracticeHint, selectPracticeQuestion } =
    req('./dist/src/learning/published-practice.js');
  const bank = [
    { id: 'first', prompt: 'First prompt', options: ['a', 'b'], key: 0, explanation: 'First explanation' },
    { id: 'second', prompt: 'Second prompt', options: ['c', 'd'], key: 1, explanation: 'Second explanation' },
    { id: 'third', prompt: 'Third prompt', options: ['e', 'f'], key: 0, explanation: 'Third explanation',
      hintLadders: [{ approach: 'Place value', steps: ['Read the units', 'Compare the tens'] }] },
  ];
  const initial = changePractice(bank, undefined, { kind: 'submit', round: 0, selection: 1 });
  assert.equal(initial.passed, false);
  const next = changePractice(bank, initial, { kind: 'next', round: 0 });
  assert.throws(() => selectPracticeQuestion(bank, next, 0), { status: 503 });
  const adaptive = selectPracticeQuestion(bank, next, 2);
  assert.deepEqual(adaptive.order, [0, 2, 1]);
  const hinted = revealPracticeHint(bank, adaptive, 0);
  assert.deepEqual(practiceView(bank, hinted).guidance, { steps: ['Read the units'], more: true });
  assert.doesNotMatch(JSON.stringify(practiceView(bank, hinted)), /Compare the tens|Third explanation|"key"/);
  const grade = changePractice(bank, hinted, { kind: 'submit', round: 1, selection: 0 });
  assert.equal(grade.passed, true);
  assert.throws(() => revealPracticeHint(bank, grade, 0), { status: 400 });
  const assessedAt = new Date().toISOString();
  const results = [{ round: 0, selection: 1, passed: false, assessedAt },
    { round: 1, selection: 0, passed: true, assessedAt, questionId: 'third' },
    { round: 2, selection: 1, passed: true, assessedAt, questionId: 'second' }];
  const complete = { round: 3, order: adaptive.order };
  assert.deepEqual(practiceEvidence(results, bank, complete).map(row => row.questionId), ['first', 'third', 'second']);
  assert.equal(practiceReviewDueAt(results, 3), assessedAt);
  assert.deepEqual(beginPracticeReview(bank, complete, 3, results), { round: 0, order: [0, 2, 1] });
  assert.throws(() => beginPracticeReview(bank, complete, 3, results.map(row => ({ ...row, passed: true }))), { status: 409 });

  const { ContinuityQueryService } = req('./dist/src/continuity/continuity-query.service.js');
  const sessionId = randomUUID();
  const due = { session: { sessionId, title: 'Rational Numbers', updatedAt: assessedAt },
    effectiveStep: 'build', practiceReview: { dueAt: assessedAt, due: true } };
  const continuity = new ContinuityQueryService({ currentScope: async () => 'personal' },
    { latestResume: async () => ({ active: null, due }) }, undefined, { get: () => false });
  const action = (await continuity.next('owner', scope.workspaceId, { identity: 'student', includeProjects: false })).next;
  assert.equal(action.kind, 'PRACTICE');
  assert.equal(action.route, '/dashboard/learn?session=' + sessionId + '&step=practice');

  const savedDeferrals = new Set();
  const enabled = new ContinuityQueryService({ currentScope: async () => 'personal' },
    { latestResume: async () => ({ active: null, due: { ...due, session: { ...due.session, concept: { conceptId: 'topic:rational' } } } }) },
    { progress: async () => ({ progress: null }) },
    { get: name => ['DATA_PLAN_DEFERRALS_ENABLED', 'DATA_PERSONAL_CURRICULUM_ENABLED'].includes(name) ? 'true' : undefined },
    undefined, undefined, undefined, undefined, undefined, undefined, { read: async () => savedDeferrals });
  const home = () => enabled.next('owner', scope.workspaceId, { identity: 'student', includeProjects: false });
  const reminder = (await home()).next.reminder;
  assert.equal(reminder.stepKey, 'review:topic:rational');
  savedDeferrals.add(reminder.stepKey);
  assert.equal((await home()).next.kind, 'FIRST_STEP');
});
