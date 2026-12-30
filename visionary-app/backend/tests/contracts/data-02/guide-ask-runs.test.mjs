import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fixture from './postgres-fixture.cjs';
import checkHealth from './guide-ask-health.cjs';

const { backend, req, stagingDatabase } = fixture;
const { PrismaClient } = req('@prisma/client');
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { checkGuideAccess } = req('./dist/src/platform/production-readiness.js');
const { GuideService } = req('./dist/src/guide/guide.service.js');
const { IntelligenceGateway } = req('./dist/src/guide/intelligence-gateway.js');
const { AskRunWorker, guideWorkerScope } = req('./dist/src/guide/ask-run-worker.js');
const { AskIntelligenceAdapter } = req('./dist/src/guide/ask-intelligence-adapter.js');
const { createConversation, draftInput, historyQuery, turnInput } = req('./dist/src/guide/guide.contract.js');
const { CareerDatabase, verifyCareerAccess } = req('./dist/src/career/career-database.js');
const { CareerService } = req('./dist/src/career/career.service.js');

const command = fields => ({ version: 1, commandId: randomUUID(), ...fields });
const quote = value => '"' + value + '"';
const adapterVersion = 'ask-contract-1';
const modelOrigin = 'https://ask-contract.a.run.app';
const authToken = 'Bearer contract.header.signature';
const curriculum = {
  async node(uid, workspaceId, id) {
    assert.equal(uid, 'guide-ask-learner');
    assert.equal(workspaceId, 'guide-ask-personal');
    return { node: { title: 'Light exposure', id }, release: { id: 'guides-edition-1' },
      source: { sha256: 'a'.repeat(64), provider: 'Published curriculum test edition', officialUrl: 'https://example.test/biology' } };
  },
};

function modelContract() {
  let outcome = 'answered';
  let badCitation = false;
  const transport = async (url, options) => {
    assert.equal(options.headers.get('Authorization'), authToken);
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers.get('Cache-Control'), 'no-cache, no-store');
    assert.equal(options.redirect, 'error');
    if (url === modelOrigin + '/ml/capabilities') {
      assert.equal(options.method, 'GET');
      return Response.json({ version: 1, capabilities: [{ capability: 'ask', state: 'ready', adapterVersion }] });
    }
    assert.equal(url, modelOrigin + '/ml/ask');
    const input = JSON.parse(options.body);
    assert.equal(options.headers.get('Idempotency-Key'), input.runId);
    assert.equal(input.uid, 'guide-ask-learner');
    assert.equal(input.workspaceId, 'guide-ask-personal');
    assert.equal(input.locale, 'en');
    assert.equal(input.category, 'student');
    assert.equal(input.subcategory, 'school');
    assert.equal(input.sourceRevision, 'guides-edition-1');
    assert.equal(input.context.title, 'Light exposure');
    return Response.json({ version: 1, requestId: input.requestId, runId: input.runId, adapterVersion,
      sourceRevision: input.sourceRevision, outcome,
      cards: outcome === 'answered' ? [{ title: 'Plan an observation', text: 'Compare two samples under the same conditions.' }] : [],
      citations: outcome === 'answered' ? [badCitation ? 'foreign' : input.sources[0].id] : [] });
  };
  const adapter = new AskIntelligenceAdapter(modelOrigin, async audience => {
    assert.equal(audience, modelOrigin);
    return { Authorization: authToken };
  }, transport);
  return { adapter, change(next, invalid = false) {
    outcome = next;
    badCitation = invalid;
  } };
}

async function guideFixture(t) {
  const environment = await stagingDatabase();
  const { admin, db, runtime, runtimeRole, schema } = environment;
  const workerRole = 'guide_worker_' + randomUUID().replaceAll('-', '');
  const workerUrl = new URL(environment.config.runtimeUrl);
  workerUrl.username = workerRole;
  const workerDb = new PrismaClient({ datasources: { db: { url: workerUrl.href } } });
  let roleCreated = false;
  t.after(async () => {
    await workerDb.$disconnect();
    await environment.close();
    if (roleCreated) {
      const cleanup = new PrismaClient({ datasources: { db: { url: process.env.DATA_TEST_DATABASE_URL } } });
      try { await cleanup.$executeRawUnsafe('DROP ROLE ' + quote(workerRole)); }
      finally { await cleanup.$disconnect(); }
    }
  });
  await new MigrationRunner(environment.store(), canonicalMigrations(backend)).applyAll();
  await admin.$executeRawUnsafe("CREATE ROLE " + quote(workerRole) + " LOGIN PASSWORD 'synthetic-local-only'");
  roleCreated = true;
  await db.$executeRawUnsafe('GRANT SELECT ON workspaces,workspace_memberships,deletion_tombstones TO ' + quote(runtimeRole));
  async function applyGrants(path) {
    const grants = readFileSync('infrastructure/gcp/' + path, 'utf8').replace(/^--.*$/gm, '');
    for (const statement of grants.split(';').filter(part => part.trim())) {
      await db.$executeRawUnsafe(statement.replaceAll('product.', quote(schema) + '.')
        .replaceAll('SCHEMA product TO', 'SCHEMA ' + quote(schema) + ' TO')
        .replaceAll('WORKSPACE_ROLE', quote(runtimeRole)).replaceAll('GUIDE_WORKER_ROLE', quote(workerRole)));
    }
  }
  for (const name of ['grants.sql', 'ask-product-grants.sql', 'ask-worker-grants.sql']) await applyGrants('guide/' + name);
  const identity = { schema, database: workerUrl.pathname.slice(1) };
  const connection = { connect: () => ({ client: runtime, identity: { ...identity, role: runtimeRole } }) };
  return { db, runtime, workerDb, workerRole, identity, connection, applyGrants };
}

test('KAN-71 Ask readiness follows the latest confirmed capability for both roles', async t => {
  const { workerDb, workerRole, identity, connection } = await guideFixture(t);
  const config = { get: key => ['DATA_GUIDE_ENABLED', 'DATA_GUIDE_RUNS_ENABLED'].includes(key) ? 'true' : 'false' };
  await checkHealth(adapter => new AskRunWorker(workerDb, { ...identity, role: workerRole }, adapter, false),
    new IntelligenceGateway(config, connection));
});

test('Ask queues the confirmed draft, fences the worker, and reopens a committed reply under restricted grants', async t => {
  const { db, runtime, workerDb, workerRole, identity, connection } = await guideFixture(t);
  await runtime.$transaction(tx => checkGuideAccess(tx, false, true));
  await assert.rejects(runtime.$queryRaw`SELECT request FROM guide_ask_jobs`, /permission denied/);
  await assert.rejects(workerDb.$queryRaw`SELECT "createdAt" FROM persons`, /permission denied/);
  await assert.rejects(workerDb.$queryRaw`SELECT name FROM workspaces`, /permission denied/);

  const actor = { uid: 'guide-ask-learner', workspaceId: 'guide-ask-personal' };
  const outsider = { uid: 'guide-ask-stranger', workspaceId: actor.workspaceId };
  await db.person.createMany({ data: [actor, outsider].map(({ uid }) => ({ uid })) });
  await db.workspace.create({ data: {
    id: actor.workspaceId, uid: actor.uid, isPersonal: true, name: 'Learning', slug: actor.workspaceId,
    memberships: { create: [{ uid: actor.uid, role: 'OWNER', source: 'direct' }, { uid: outsider.uid, role: 'MEMBER', source: 'direct' }] },
  } });
  const shared = { uid: actor.uid, workspaceId: 'guide-ask-shared' };
  await db.workspace.create({ data: {
    id: shared.workspaceId, uid: shared.uid, isPersonal: false, name: 'Shared', slug: shared.workspaceId,
    memberships: { create: [{ uid: shared.uid, role: 'OWNER', source: 'direct' }] },
  } });
  for (const contextKind of ['curriculum', 'lesson']) {
    const context = { contextKind, contextId: 'released-topic', sourceRevision: 'guides-edition-1', archived: false };
    const allowed = who => workerDb.$transaction(tx => guideWorkerScope(tx, { ...who, ...context }, false));
    assert.equal(await allowed(actor), true);
    assert.equal(await allowed(shared), false);
    assert.equal(await allowed(outsider), false);
  }
  const config = { get: key => ['DATA_GUIDE_ENABLED', 'DATA_GUIDE_RUNS_ENABLED'].includes(key) ? 'true' : undefined };
  const guide = new GuideService(connection, null, null, curriculum, config);
  const gateway = new IntelligenceGateway(config, connection);
  const { adapter, ...model } = modelContract();
  const worker = new AskRunWorker(workerDb, { ...identity, role: workerRole }, adapter, false);
  assert.equal((await gateway.askStatus()).state, 'degraded');
  assert.equal(await worker.probe(), adapterVersion);
  assert.deepEqual(await gateway.askStatus(), { capability: 'ask', state: 'ready', adapterVersion });
  const profile = { identity: 'student', education_stage: 'school', learning_language: 'English' };
  const runtimeStatus = async () => ({ adapterVersion, profile });
  const thread = randomUUID();
  await guide.create(actor, createConversation(command({ conversationId: thread, context: { kind: 'curriculum', id: 'released-topic' } })));
  const question = 'How can I compare two plants exposed to light?';
  const draft = expectedRevision => draftInput(command({ expectedRevision, text: question, selectionStart: 0, selectionEnd: 0, scrollTop: 0 }));
  await guide.save(actor, thread, draft(0));
  const send = turnInput(command({ expectedRevision: 1 }));
  const queued = await guide.submitTurn(actor, thread, send, runtimeStatus);
  assert.equal(queued.runId, send.commandId);
  assert.equal((await guide.submitTurn(actor, thread, send, () => { throw Error('A replay must not call the model.'); })).replayed, true);
  await assert.rejects(guide.submitTurn(actor, thread, turnInput(command({ expectedRevision: 1 })), runtimeStatus), { status: 409 });
  await assert.rejects(guide.save(actor, thread, draft(1)), { status: 409 });
  await assert.rejects(guide.events(outsider, queued.runId, null), { status: 404 });
  assert.equal((await guide.detail(actor, thread, null)).run.status, 'pending');

  const old = await worker.claim(adapterVersion);
  const running = await guide.detail(actor, thread, null);
  assert.equal(running.run.id, queued.runId);
  assert.equal(running.run.status, 'running');
  assert.equal(running.draft.text, question);
  assert.deepEqual(running.turns, []);
  model.change('answered', true);
  await assert.rejects(adapter.reply(old.input, old.adapterVersion), /Invalid Ask model contract/);
  model.change('answered');
  await db.$executeRaw`UPDATE guide_ask_jobs SET lease_until=clock_timestamp() - interval '1 second' WHERE run_id=${old.id}`;
  const reclaimed = await worker.claim(adapterVersion);
  assert.notEqual(reclaimed.token, old.token);
  const result = await adapter.reply(reclaimed.input, reclaimed.adapterVersion);
  assert.equal(await worker.finish(old, result), false);
  assert.equal(await worker.finish(reclaimed, result), true);
  assert.equal(await worker.finish(reclaimed, result), false);
  const restored = await guide.detail(actor, thread, null);
  assert.equal(restored.run.status, 'completed');
  assert.equal(restored.draft.text, '');
  assert.deepEqual(restored.turns.map(turn => [turn.sequence, turn.role]), [[1, 'user'], [2, 'guide']]);
  assert.equal(restored.turns[1].cards[0].title, 'Plan an observation');
  assert.equal(restored.turns[1].sources[0].url, 'https://example.test/biology');
  assert.deepEqual((await guide.events(actor, queued.runId, 1)).items.map(item => item.state), ['running', 'running', 'completed']);
  await assert.rejects(guide.detail(outsider, thread, null), { status: 404 });

  await guide.save(actor, thread, draft(2));
  const next = await guide.submitTurn(actor, thread, turnInput(command({ expectedRevision: 3 })), runtimeStatus);
  const pending = await worker.claim(adapterVersion);
  const cancellation = randomUUID();
  assert.equal((await guide.cancelRun(actor, next.runId, cancellation)).runId, next.runId);
  assert.equal((await guide.detail(actor, thread, null)).run.cancelling, true);
  assert.equal(await worker.finish(pending, result), false);
  assert.equal((await guide.cancelRun(actor, next.runId, cancellation)).replayed, true);
  const cancelled = await guide.detail(actor, thread, null);
  assert.equal(cancelled.draft.text, question);
  assert.equal(cancelled.run.status, 'cancelled');
  assert.equal(cancelled.turns.length, 2);

  model.change('abstained');
  const refused = await guide.submitTurn(actor, thread, turnInput(command({ expectedRevision: 3 })), runtimeStatus);
  assert.equal(await worker.runOne(adapterVersion), true);
  const failed = await guide.detail(actor, thread, null);
  assert.equal(failed.run.status, 'failed');
  assert.equal(failed.draft.text, question);
  assert.equal(failed.turns.length, 2);
  model.change('answered');
  const retry = await guide.submitTurn(actor, thread, turnInput(command({ expectedRevision: 3, retryRunId: refused.runId })), runtimeStatus);
  assert.equal(retry.runId, refused.runId);
  assert.equal(await worker.runOne(adapterVersion), true);
  const recovered = await guide.detail(actor, thread, null);
  assert.equal(recovered.run.status, 'completed');
  assert.equal(recovered.turns.length, 4);
  assert.deepEqual((await guide.events(actor, retry.runId, null)).items.map(item => item.state),
    ['pending', 'running', 'failed', 'pending', 'running', 'completed']);

  // Use the real worker grant and cancel through the owner while reply() is
  // waiting. Neither the draft nor the previous turns may be consumed.
  await guide.save(actor, thread, draft(4));
  const stopped = await guide.submitTurn(actor, thread, turnInput(command({ expectedRevision: 5 })), runtimeStatus);
  let interrupted = false;
  const waiting = new AskRunWorker(workerDb, { ...identity, role: workerRole }, {
    async reply(input, version, signal) {
      await guide.cancelRun(actor, stopped.runId, randomUUID());
      if (!signal.aborted) await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error('Cancellation was not observed')), 8000);
        signal.addEventListener('abort', () => { clearTimeout(timeout); resolve(); }, { once: true });
      });
      interrupted = true;
      return { outcome: 'answered', answer: 'late', sources: [], cards: [] };
    },
  }, false);
  assert.equal(await waiting.runOne(adapterVersion), true);
  assert.equal(interrupted, true);
  const afterStop = await guide.detail(actor, thread, null);
  assert.equal(afterStop.run.status, 'cancelled');
  assert.equal(afterStop.draft.text, question);
  assert.equal(afterStop.turns.length, 4);

  // A valid reply cannot outlive the conversation's pinned source. Withdrawing
  // it during the provider round-trip must preserve the draft and earlier turns.
  await guide.submitTurn(actor, thread, turnInput(command({ expectedRevision: 5 })), runtimeStatus);
  const inFlight = await worker.claim(adapterVersion);
  assert.equal(inFlight.input.history.length, 4);
  assert.deepEqual(inFlight.input.history.map(turn => turn.role), ['user', 'guide', 'user', 'guide']);
  assert.equal(inFlight.input.uid, actor.uid);
  assert.equal(inFlight.input.workspaceId, actor.workspaceId);
  const answer = await adapter.reply(inFlight.input, adapterVersion);
  await db.guideConversation.update({ where: { id: thread }, data: { sourceRevision: 'withdrawn-edition' } });
  assert.equal(await worker.finish(inFlight, answer), false);
  assert.equal(await worker.finish(inFlight, answer), false);
  assert.equal((await db.guideRun.findUniqueOrThrow({ where: { id: inFlight.id } })).status, 'cancelled');
  assert.equal(await db.guideTurn.count({ where: { conversationId: thread } }), 4);
  assert.equal((await db.guideDraft.findUniqueOrThrow({ where: { conversationId: thread } })).text, question);
});

for (const identityRole of ['professional', 'teacher']) test(`an adult ${identityRole} resumes the same private goal in text and voice, with stale runs fenced`, async t => {
  const { db, runtime, workerDb, workerRole, identity, connection, applyGrants } = await guideFixture(t);
  await applyGrants('career/grants.sql');
  await applyGrants('guide/ask-worker-career-grants.sql');
  await runtime.$transaction(tx => verifyCareerAccess(tx, true));
  await assert.rejects(workerDb.$queryRaw`SELECT data FROM career_goals`, /permission denied/);
  const actor = { uid: 'career-' + identityRole, workspaceId: 'career-personal' };
  const goalKind = identityRole === 'teacher' ? 'teaching' : 'professional';
  const goalOwner = { ...actor, goalKind };
  const outsider = { uid: 'career-colleague', workspaceId: actor.workspaceId };
  const company = { ...actor, workspaceId: 'career-company' };
  await db.person.createMany({ data: [actor, outsider].map(({ uid }) => ({ uid })) });
  for (const workspace of [
    { id: actor.workspaceId, owner: actor.uid, member: outsider.uid, personal: true },
    { id: company.workspaceId, owner: outsider.uid, member: actor.uid, personal: false },
  ]) {
    await db.workspace.create({ data: { id: workspace.id, uid: workspace.owner, isPersonal: workspace.personal,
      name: workspace.id, slug: workspace.id, memberships: { create: [
        { uid: workspace.owner, role: 'OWNER', source: 'direct' }, { uid: workspace.member, role: 'MEMBER', source: 'direct' },
      ] } } });
  }
  const config = { get: key => ['DATA_GUIDE_ENABLED', 'DATA_GUIDE_RUNS_ENABLED', 'DATA_CAREER_ENABLED'].includes(key) ? 'true' : undefined };
  const profile = { identity: identityRole, age_band: 'adult', onboarding_complete: true, learning_language: 'English' };
  const accounts = { me: async uid => uid === actor.uid ? profile : { ...profile } };
  const career = new CareerService(new CareerDatabase(connection), config, null, null, null);
  const makeGuide = () => new GuideService(connection, null, null, null, config, accounts);
  const guide = makeGuide();
  const goalId = randomUUID();
  const data = { title: 'Build a clear sales dashboard', category: 'Analytics', skill: 'Data presentation',
    outcome: 'Deliver a weekly dashboard for managers.', step: 'direction',
    evidence: { source: null, note: 'A private evidence draft' }, portfolio: null, recipient: 'recipient@example.invalid' };
  await career.save(goalOwner, command({ expectedRevision: 0, id: goalId, data }));
  const open = command({ expectedRevision: 1 });
  const [opened, repeated] = await Promise.all([
    career.openMentoring(goalOwner, goalId, open), career.openMentoring(goalOwner, goalId, command({ expectedRevision: 1 })),
  ]);
  assert.equal(repeated.id, opened.id);
  assert.equal((await career.openMentoring(goalOwner, goalId, open)).id, opened.id);
  const id = opened.id;
  assert.equal((await makeGuide().list(actor, historyQuery({ filter: 'career' }))).items[0].id, id);
  await assert.rejects(career.openMentoring({ ...company, goalKind }, goalId, command({ expectedRevision: 1 })), { status: 404 });
  await assert.rejects(guide.detail(company, id, null), { status: 404 });
  await assert.rejects(guide.detail(outsider, id, null), { status: 404 });
  const question = 'How should I get feedback on a first draft?';
  const draft = expectedRevision => draftInput(command({ expectedRevision, text: question, selectionStart: 0, selectionEnd: 0, scrollTop: 0 }));
  await guide.save(actor, id, draft(0));
  const fresh = await makeGuide().detail(actor, id, null);
  assert.equal(fresh.draft.text, question);
  assert.deepEqual(fresh.context, { state: 'ready', kind: 'career', id: goalId, title: data.title,
    sourceRevision: await guide.voiceContext(actor, id) });

  const requests = [];
  const adapter = new AskIntelligenceAdapter(modelOrigin, async () => ({ Authorization: authToken }), async (url, options) => {
    if (url.endsWith('/ml/capabilities')) {
      return Response.json({ version: 1, capabilities: [{ capability: 'ask', state: 'ready', adapterVersion }] });
    }
    const input = JSON.parse(options.body);
    requests.push(input);
    assert.equal(input.uid, actor.uid);
    assert.equal(input.workspaceId, actor.workspaceId);
    assert.equal(input.category, identityRole);
    assert.equal(input.sourceRevision, fresh.context.sourceRevision);
    assert.deepEqual(input.context, { kind: 'career', id: goalId, title: data.title, category: data.category,
      skill: data.skill, outcome: data.outcome });
    assert.deepEqual(input.sources, []);
    assert.doesNotMatch(options.body, /private evidence draft|recipient@example/);
    return Response.json({ version: 1, requestId: input.requestId, runId: input.runId, adapterVersion,
      sourceRevision: input.sourceRevision, outcome: 'answered',
      cards: [{ title: 'Ask for a walkthrough', text: 'Ask a manager to narrate how they find one metric.' }], citations: [] });
  });
  const worker = new AskRunWorker(workerDb, { ...identity, role: workerRole }, adapter, false, true);
  assert.equal(await worker.probe(), adapterVersion);
  const model = async () => ({ adapterVersion, profile });
  await guide.submitTurn(actor, id, turnInput(command({ expectedRevision: 1 })), model);
  assert.equal(await worker.runOne(adapterVersion), true);
  assert.equal((await makeGuide().detail(actor, id, null)).turns[1].cards[0].title, 'Ask for a walkthrough');

  await career.save(goalOwner, command({ expectedRevision: 1, id: goalId, data: { ...data, step: 'review' } }));
  assert.equal((await career.openMentoring(goalOwner, goalId, command({ expectedRevision: 2 }))).id, id);
  const spoken = randomUUID();
  await guide.submitVoiceTurn(actor, id, spoken, 'What should I ask the manager?', fresh.context.sourceRevision, model);
  assert.equal(await worker.runOne(adapterVersion), true);
  assert.match((await makeGuide().voiceAnswer(actor, id, spoken)).text, /find one metric/);
  assert.deepEqual(requests.map(request => request.question), [question, 'What should I ask the manager?']);

  await guide.save(actor, id, draft(2));
  await guide.submitTurn(actor, id, turnInput(command({ expectedRevision: 3 })), model);
  const claimed = await worker.claim(adapterVersion);
  const reply = await adapter.reply(claimed.input, claimed.adapterVersion);
  await career.save(goalOwner, command({ expectedRevision: 2, id: goalId,
    data: { ...data, outcome: 'Prepare a dashboard for a new audience.' } }));
  assert.equal(await worker.finish(claimed, reply), false);
  const retained = await makeGuide().detail(actor, id, null);
  assert.deepEqual(retained.context, { state: 'unavailable', kind: 'career', id: goalId });
  assert.equal(retained.draft.text, question);
  assert.equal(retained.run.status, 'cancelled');
  assert.equal(retained.turns.length, 4);
  await assert.rejects(guide.voiceContext(actor, id), { status: 409 });
  await assert.rejects(guide.save(actor, id, draft(3)), { status: 409 });
  assert.notEqual((await career.openMentoring(goalOwner, goalId, command({ expectedRevision: 3 }))).id, id);

  profile.identity = identityRole === 'teacher' ? 'professional' : 'teacher';
  assert.deepEqual((await makeGuide().list(actor, historyQuery({ filter: 'career' }))).items, []);
  await assert.rejects(guide.detail(actor, id, null), { status: 404 });
});
