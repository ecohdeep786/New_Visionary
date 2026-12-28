import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { stagingDatabase, backend, req } = require('../../backend/tests/contracts/data-02/postgres-fixture.cjs');
const { ActivityService } = req('./dist/src/continuity/activity.service.js');
const { activityCommand } = req('./dist/src/continuity/activity.contract.js');
const { verifyProjectAuthority } = req('./dist/src/projects/product-projects.js');
const uid = 'continuity-student-fixture';
const workspaceId = 'continuity-workspace-fixture';
const other = { uid: 'different-student-fixture', workspaceId };
const scope = { uid, workspaceId };
const objectId = 'prj_' + randomUUID();

function envelope(payload, expectedRevision = 0) {
  return { version: 1, commandId: randomUUID(), expectedRevision, workspaceId, objectId, payload };
}
function rejectsStatus(status) {
  return error => error.getStatus?.() === status;
}

test('strict command normalization binds the route and rejects arbitrary position or authority fields', () => {
  const valid = envelope({ stepKey: 'editor', position: { scrollY: 200, anchor: 'project-title' } });
  assert.deepEqual(activityCommand('checkpoint', valid, workspaceId).payload, valid.payload);
  const run = { runId: randomUUID(), revision: 2, sequence: 31, offset: 8 };
  const logs = envelope({ stepKey: 'run', position: { anchor: 'project-run', scrollY: 74, run } });
  assert.deepEqual(activityCommand('checkpoint', logs, workspaceId).payload, logs.payload);
  for (const change of [{ runId: 'foreign/path' }, { revision: 0 }, { sequence: 65 }, { offset: -1 }]) {
    assert.throws(() => activityCommand('checkpoint', {
      ...logs, payload: { ...logs.payload, position: { ...logs.payload.position, run: { ...run, ...change } } },
    }, workspaceId), rejectsStatus(400));
  }
  assert.throws(() => activityCommand('checkpoint', {
    ...logs, payload: { ...logs.payload, stepKey: 'editor' },
  }, workspaceId), rejectsStatus(400));
  for (const invalid of [
    { ...valid, uid: other.uid },
    { ...valid, version: 2 },
    { ...valid, workspaceId: 'somewhere-else' },
    { ...valid, commandId: 'not-a-command' },
    { ...valid, expectedRevision: -1 },
    { ...valid, payload: { stepKey: 'editor', position: { answerText: 'private' } } },
    { ...valid, payload: { stepKey: 'editor', position: { scrollY: -1 } } },
    { ...valid, payload: { stepKey: 'editor', position: { mediaTime: Infinity } } },
    { ...valid, payload: { stepKey: 'editor', position: { textSelection: { field: 'title', start: 0, end: 181, direction: 'forward', scrollTop: 0 } } } },
  ]) assert.throws(() => activityCommand('checkpoint', invalid, workspaceId), rejectsStatus(400));
  const content = { title: 'Draft', body: 'First paragraph', sourceRevision: 0, milestones: [true, false, false], status: 'in-progress', fileIds: [] };
  const draft = envelope({ content, stepKey: 'editor', position: { scrollY: 12,
    textSelection: { field: 'body', start: 0, end: 5, direction: 'backward', scrollTop: 0 } } }, 1);
  assert.deepEqual(activityCommand('draft', draft, workspaceId).payload, draft.payload);
  for (const change of [{ milestones: [true] }, { milestones: [0, 0, 0] }, { status: 'published' }, { fileIds: ['another-project'] }]) {
    assert.throws(() => activityCommand('draft', envelope({ content: { ...content, ...change } }, 1), workspaceId), rejectsStatus(400));
  }
});

test('Home cannot replace an unconfirmed recent activity with a project or curriculum suggestion', async () => {
  const { ContinuityQueryService } = req('./dist/src/continuity/continuity-query.service.js');
  const service = new ContinuityQueryService(
    { currentScope: async () => 'personal' },
    { latestResume: async () => ({ active: null, incomplete: true }) },
    { progress: () => assert.fail('An incomplete read cannot choose the curriculum.') },
    { get: () => 'true' },
    { latestProject: async () => ({ activity: {}, checkpoint: { stepKey: 'editor' }, object: {} }) },
    { latestDraft: async () => ({ id: 'an-ask-draft', updatedAt: new Date() }) },
  );
  for (const includeProjects of [true, false]) {
    await assert.rejects(service.next(uid, workspaceId, { includeProjects }), rejectsStatus(503));
  }
});

test('Home compares saved Classroom work, limits review queues and gives current-workspace work priority', async () => {
  const { ContinuityQueryService } = req('./dist/src/continuity/continuity-query.service.js');
  const lesson = { session: { sessionId: 'saved-lesson', title: 'Current lesson', updatedAt: '2026-12-08T10:00:00Z' },
    effectiveStep: 'explain' };
  let active = lesson;
  const scope = { uid, workspaceId, role: 'teacher', name: 'Test teacher' };
  const review = { kind: 'CLASSROOM_REVIEW', activityId: 'submitted-work', route: '/dashboard/class/review', updatedAt: '2026-12-08T11:00:00Z' };
  const pending = { kind: 'CLASSROOM_REVIEW', activityId: 'queued-work', route: '/dashboard/class/queue', updatedAt: '2026-12-07T10:00:00Z', queued: true };
  const teaching = { activeClasses: 1, pendingReviews: 2 };
  let recent = review;
  const service = new ContinuityQueryService(
    { currentScope: async () => 'personal' },
    { latestResume: async () => ({ active, due: lesson, incomplete: false }) },
    { progress: () => assert.fail('Confirmed work precedes the curriculum.') },
    { get: () => 'false' }, {}, {},
    { read: async actor => {
      assert.equal(actor, scope);
      return { recent, queue: [{ ...review, queued: true }, pending], teaching };
    } },
  );
  const options = { includeProjects: false, identity: 'teacher', classroom: scope };
  let result = await service.next(uid, workspaceId, options);
  assert.equal(result.next, review);
  assert.deepEqual(result.secondary, [pending]);
  assert.deepEqual(result.teaching, teaching);
  recent = { ...review, targetWorkspaceId: 'another-workspace' };
  assert.equal((await service.next(uid, workspaceId, options)).next.kind, 'LEARN');
  active = null;
  assert.equal((await service.next(uid, workspaceId, options)).next.targetWorkspaceId, 'another-workspace');
  recent = null;
  result = await service.next(uid, workspaceId, options);
  assert.equal(result.next.queued, true);
  assert.deepEqual(result.secondary, [pending]);
});

test('Home chooses an approaching assignment after saved work and due practice', async () => {
  const { ContinuityQueryService } = req('./dist/src/continuity/continuity-query.service.js');
  const upcoming = { kind: 'CLASSROOM_ASSIGNMENT', activityId: 'due-soon', route: '/dashboard/class/due', dueDate: '2026-12-12',
    dueSoon: true, queued: true, updatedAt: '2026-12-08T11:00:00Z' };
  const unscheduled = { kind: 'CLASSROOM_ASSIGNMENT', activityId: 'no-deadline', route: '/dashboard/class/unscheduled',
    queued: true, updatedAt: '2026-12-08T12:00:00Z' };
  const lesson = { session: { sessionId: 'saved-lesson', title: 'Current lesson', updatedAt: '2026-12-08T10:00:00Z' },
    effectiveStep: 'explain' };
  let active = lesson;
  let due = lesson;
  let queue = [upcoming, unscheduled];
  const service = new ContinuityQueryService(
    { currentScope: async () => 'personal' },
    { latestResume: async () => ({ active, due }) },
    { progress: async () => ({ progress: null }) },
    { get: key => key === 'DATA_PERSONAL_CURRICULUM_ENABLED' ? 'true' : undefined }, {}, { latestDraft: async () => null },
    { read: async () => ({ recent: null, queue, teaching: null }) },
  );
  const options = { includeProjects: false, identity: 'student', classroom: { uid, workspaceId, role: 'learner' } };
  assert.equal((await service.next(uid, workspaceId, options)).next.kind, 'LEARN');
  active = null;
  assert.equal((await service.next(uid, workspaceId, options)).next.kind, 'PRACTICE');
  due = null;
  const requested = await service.next(uid, workspaceId, options);
  assert.equal(requested.next, upcoming);
  assert.deepEqual(requested.secondary, [unscheduled]);
  queue = [unscheduled];
  assert.equal((await service.next(uid, workspaceId, options)).next.kind, 'FIRST_STEP');
});

test('Home selects an authorized workspace before reopening an unfinished lesson or draft', async () => {
  const { ContinuityQueryService } = req('./dist/src/continuity/continuity-query.service.js');
  const { NotFoundException } = req('@nestjs/common');
  const personal = 'personal-saved-work', shared = 'shared-saved-work', guideSpace = 'guide-saved-work';
  let personalReads = 0;
  let guideAllowed = true;
  let lesson = { session: { sessionId: 'saved-lesson', title: 'Saved topic', updatedAt: '2026-12-08T12:00:00Z' }, effectiveStep: 'check' };
  let draft = { id: 'saved-question', workspaceId: shared, updatedAt: new Date('2026-12-08T10:00:00Z') };
  const service = new ContinuityQueryService({
    currentScope: async (_uid, id) => {
      if (id === guideSpace && !guideAllowed) throw new NotFoundException();
      return id === personal ? 'personal' : 'member';
    },
    ownedPersonalWorkspace: async (account, from) => {
      assert.equal(account, uid);
      assert.equal(from, shared);
      return personal;
    },
    withOwner: (_uid, id, call) => { assert.equal(id, personal); return call(); },
  }, {
    latestResume: async (_uid, id) => {
      assert.equal(id, personal);
      personalReads++;
      return { active: lesson, due: null, incomplete: false };
    },
  }, { progress: async (_uid, id) => {
    assert.equal(id, personal);
    return { progress: { nodeId: 'current-topic', title: 'Published topic',
      trail: [{ title: 'Science' }], updatedAt: '2026-12-08T09:00:00Z' } };
  } }, { get: key => ['DATA_GUIDE_ENABLED', 'DATA_PERSONAL_CURRICULUM_ENABLED'].includes(key) ? 'true' : undefined },
  {}, { latestDraft: async () => draft });
  const options = { includeProjects: false, identity: 'student' };
  assert.equal((await service.next(uid, shared, options)).next.activityId, draft.id);
  assert.equal(personalReads, 0);
  draft = { ...draft, workspaceId: guideSpace };
  const resumed = (await service.next(uid, shared, options)).next;
  assert.equal(resumed.targetWorkspaceId, personal);
  assert.equal(resumed.route, '/dashboard/learn?session=saved-lesson&step=check');
  draft.updatedAt = new Date('2026-12-08T14:00:00Z');
  assert.equal((await service.next(uid, shared, options)).next.targetWorkspaceId, guideSpace);
  guideAllowed = false;
  await assert.rejects(service.next(uid, shared, options), rejectsStatus(503));
  draft = null;
  lesson = null;
  const curriculum = (await service.next(uid, shared, options)).next;
  assert.equal(curriculum.targetWorkspaceId, personal);
  assert.equal(curriculum.route, '/dashboard/learn?node=current-topic');
});

test('assignment commands validate calendar dates and reject duplicate or out-of-shape scores', () => {
  const { assignmentDraft, completeRubric, reviewDraft } = req('./dist/src/classroom/classroom-contract.js');
  const rubric = [{ id: randomUUID(), label: 'Observation', description: '', maxPoints: 10 }];
  const draft = { version: 1, commandId: randomUUID(), title: 'Scored work', instructions: 'Describe an observation.',
    maxPoints: 10, expectedRevision: 1, dueDate: '2028-02-29', rubric };
  assert.equal(assignmentDraft(draft).dueDate, '2028-02-29');
  assert.deepEqual(assignmentDraft(draft).rubric, rubric);
  for (const date of ['2027-02-29', '0000-01-01', '2026-12-09T12:00:00Z', '2026-1-01']) {
    assert.throws(() => assignmentDraft({ ...draft, dueDate: date }), rejectsStatus(400));
  }
  assert.equal(completeRubric(rubric, 10), true);
  assert.equal(completeRubric(rubric, 9), false);
  const score = { criterionId: rubric[0].id, points: 0 };
  const review = { version: 1, commandId: randomUUID(), submissionRevision: 1, expectedRevision: 0, feedback: '', points: null };
  assert.deepEqual(reviewDraft({ ...review, rubricScores: [score] }).rubricScores, [score]);
  assert.throws(() => reviewDraft({ ...review, rubricScores: [score, score] }), rejectsStatus(400));
});

test('the assignment body budget covers authored criteria and other routes retain 24 KiB', async t => {
  const express = req('express');
  const { productJson } = req('./dist/src/platform/product-json.js');
  const app = express();
  app.use(productJson);
  app.use((_request, response) => response.sendStatus(204));
  app.use((error, _request, response, _next) => response.sendStatus(error.status ?? 500));
  const server = await new Promise(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const send = async (path, length) => (await fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'a'.repeat(length) }),
  })).status;
  const assignment = '/api/workspaces/workspace/assignments/' + randomUUID() + '/draft';
  const create = '/api/workspaces/workspace/classes/' + randomUUID() + '/assignments';
  assert.equal(await send(assignment, 40 * 1024), 204);
  assert.equal(await send(create, 40 * 1024), 204);
  assert.equal(await send(assignment, 56 * 1024), 413);
  assert.equal(await send('/api/account/preferences', 25 * 1024), 413);
});

test('workspace selection survives an API restart with read-only membership grants', async t => {
  const f = await stagingDatabase();
  t.after(() => f.close());
  const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
  const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
  const { AccountPreferenceStore } = req('./dist/src/preferences/account-preference.store.js');
  await new MigrationRunner(f.store(), canonicalMigrations(backend)).applyAll();
  const qualified = name => '"' + f.schema + '"."' + name + '"';
  const role = '"' + f.runtimeRole + '"';
  for (const name of ['persons', 'workspaces', 'workspace_memberships', 'deletion_tombstones']) {
    await f.admin.$executeRawUnsafe('GRANT SELECT ON ' + qualified(name) + ' TO ' + role);
  }
  await f.admin.$executeRawUnsafe('GRANT SELECT, INSERT ON ' + qualified('command_results') + ' TO ' + role);
  const grant = await readFile(new URL('../../infrastructure/gcp/account-preferences/grants.sql', import.meta.url), 'utf8');
  await f.admin.$executeRawUnsafe(grant.replace(/^--.*$/gm, '').replace('product.account_preferences', qualified('account_preferences'))
    .replace('WORKSPACE_ROLE', role).trim());
  const { checkWorkspacePreferenceAccess } = req('./dist/src/platform/production-readiness.js');
  await f.runtime.$transaction(checkWorkspacePreferenceAccess);
  const actor = 'preference-member', owner = 'preference-owner';
  await f.db.person.createMany({ data: [{ uid: actor }, { uid: owner }] });
  const shared = await f.db.workspace.create({ data: { uid: owner, name: 'Shared', slug: 'preference-shared' } });
  await f.db.workspaceMembership.create({ data: { uid: actor, workspaceId: shared.id, role: 'GUEST', source: 'qa' } });
  const client = require('../../backend/tests/contracts/data-01/postgres-fixture.cjs').client(f.config.runtimeUrl);
  t.after(() => client.$disconnect());
  const target = { role: f.runtimeRole, schema: f.schema, database: new URL(f.config.runtimeUrl).pathname.slice(1) };
  const first = new AccountPreferenceStore(f.runtime, target), second = new AccountPreferenceStore(client, target);
  const command = { workspaceId: shared.id, commandId: randomUUID(), expectedRevision: 0 };
  assert.deepEqual(await first.read(actor), { version: 1, uid: actor, lastWorkspaceId: null, revision: 0 });
  const concurrent = await Promise.all([first.select(actor, command), second.select(actor, command)]);
  assert.deepEqual(concurrent.map(reply => reply.replayed).sort(), [false, true]);
  assert.deepEqual(await second.read(actor), { version: 1, uid: actor, lastWorkspaceId: shared.id, revision: 1 });
  assert.equal((await second.read(owner)).lastWorkspaceId, null);
  await assert.rejects(second.select(actor, { ...command, commandId: randomUUID() }), error => error.reason === 'conflict');
  await assert.rejects(second.select(actor, { ...command, expectedRevision: 1 }), error => error.reason === 'conflict');
  await f.db.deletionTombstone.create({ data: { uid: owner, resourceType: 'workspace', resourceId: shared.id } });
  assert.equal((await first.read(actor)).lastWorkspaceId, null);
  await assert.rejects(first.select(actor, command), error => error.reason === 'workspace');
  await f.db.deletionTombstone.create({ data: { uid: actor, resourceType: 'person', resourceId: actor } });
  await assert.rejects(second.read(actor), error => error.reason === 'account');
  assert.equal(await f.db.commandResult.count({ where: { uid: actor } }), 1);
  await f.admin.$executeRawUnsafe('REVOKE UPDATE (revision) ON ' + qualified('account_preferences') + ' FROM ' + role);
  await assert.rejects(f.runtime.$transaction(checkWorkspacePreferenceAccess), /Workspace preferences are unavailable/);
});

test('migration and activity protocol against a disposable PostgreSQL schema', { timeout: 120_000 }, async t => {
  assert.ok(process.env.DATA_TEST_DATABASE_URL, 'Set DATA_TEST_DATABASE_URL to the disposable synthetic test database.');
  const fixture = await stagingDatabase();
  t.after(() => fixture.close());
  const env = { ...process.env, DATABASE_URL: fixture.config.migrationUrl, DIRECT_URL: fixture.config.migrationUrl };
  function deploy(schema) {
    const result = spawnSync(process.execPath, [req.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', schema],
      { cwd: backend, env, encoding: 'utf8', timeout: 90000 });
    assert.equal(result.status, 0, result.stderr || 'Prisma migration deploy did not complete.');
  }
  // Upgrade the schema after a predecessor receipt exists. Keep copies and
  // migration history isolated from the checkout and all other test realms.
  const staged = await mkdtemp(join(tmpdir(), 'visionary-continuity-upgrade-'));
  const prisma = join(backend, 'prisma');
  const migration = '20261207000025_continuity_kernel';
  const schema = join(staged, 'schema.prisma');
  await cp(join(prisma, 'schema.prisma'), schema);
  const priorEntries = await readdir(join(prisma, 'migrations'), { withFileTypes: true });
  await mkdir(join(staged, 'migrations'));
  for (const entry of priorEntries) {
    if (entry.name >= migration && entry.isDirectory()) continue;
    await cp(join(prisma, 'migrations', entry.name), join(staged, 'migrations', entry.name), { recursive: true });
  }
  deploy(schema);
  const db = fixture.db;
  await db.person.createMany({ data: [{ uid }, { uid: other.uid }] });
  const legacyCommandId = randomUUID();
  await db.commandResult.create({ data: { uid, commandId: legacyCommandId, kind: 'before-continuity',
    payloadDigest: 'old-fixture-digest', status: 'COMMITTED', revision: 1 }, select: { id: true } });
  await cp(join(prisma, 'migrations', migration), join(staged, 'migrations', migration), { recursive: true });
  deploy(schema);
  const legacy = await db.commandResult.findUnique({ where: { commandId: legacyCommandId } });
  assert.equal(legacy.revision, 1);
  assert.equal(legacy.objectType, null);
  assert.equal(legacy.expectedRevision, null);
  // The historical receipt was checked at migration 25. Exercise current grants
  // and runtime queries against the rest of the supported schema.
  for (const entry of priorEntries) {
    if (entry.name <= migration || !entry.isDirectory()) continue;
    await cp(join(prisma, 'migrations', entry.name), join(staged, 'migrations', entry.name), { recursive: true });
  }
  deploy(schema);
  for (const file of ['grants.sql', 'continuity-grants.sql']) {
    const sql = await readFile(new URL('../../infrastructure/gcp/project-api/' + file, import.meta.url), 'utf8');
    const grants = sql.replace(/^--.*$/gm, '').replace(/\bproduct\b/g, '"' + fixture.schema + '"')
      .replaceAll('PROJECT_ROLE', '"' + fixture.runtimeRole + '"');
    for (const statement of grants.split(';').map(value => value.trim()).filter(Boolean)) {
      await fixture.admin.$executeRawUnsafe(statement);
    }
  }
  const runGrants = await readFile(new URL('../../infrastructure/gcp/build-worker/grants.sql', import.meta.url), 'utf8');
  for (const sql of runGrants.replace(/^--.*$/gm, '').split(';').filter(statement => statement.includes('PROJECT_ROLE'))) {
    await fixture.admin.$executeRawUnsafe(sql.replace(/\bproduct\b/g, '"' + fixture.schema + '"')
      .replaceAll('PROJECT_ROLE', '"' + fixture.runtimeRole + '"'));
  }
  const database = new URL(fixture.config.runtimeUrl).pathname.slice(1);
  await verifyProjectAuthority(fixture.runtime, fixture.runtimeRole, database, fixture.schema);
  const { checkProjectContinuityAccess } = req('./dist/src/platform/production-readiness.js');
  await fixture.runtime.$transaction(checkProjectContinuityAccess);
  const [prohibited] = await fixture.runtime.$queryRaw`
    SELECT has_table_privilege('activity_checkpoints','UPDATE,DELETE') AS "changesHistory",
      has_table_privilege('command_results','UPDATE,DELETE') AS "changesReceipts",
      has_column_privilege('command_results','error','SELECT') AS "readsErrors"`;
  assert.deepEqual(prohibited, { changesHistory: false, changesReceipts: false, readsErrors: false });
  await db.workspace.create({ data: { id: workspaceId, uid, name: 'Continuity QA', slug: 'continuity-qa', isPersonal: true } });
  await db.workspace.create({ data: { id: 'another-workspace', uid, name: 'Other QA', slug: 'other-qa' } });
  await db.workspaceMembership.createMany({ data: [
    { ...scope, role: 'OWNER', source: 'test' },
    { ...other, role: 'MEMBER', source: 'test' },
    { uid, workspaceId: 'another-workspace', role: 'OWNER', source: 'test' },
  ] });
  await db.buildProject.create({ data: {
    id: objectId, ownerUid: uid, workspaceId, createKey: randomUUID(), initialTitle: 'A real saved project', title: 'A real saved project',
  } });

  // Separate Prisma clients stand in for two API instances. All reads are PostgreSQL readbacks.
  const left = new ActivityService({ continuityConnection: async () => fixture.runtime });
  const { client } = require('../../backend/tests/contracts/data-01/postgres-fixture.cjs');
  const secondConnection = client(fixture.config.runtimeUrl);
  t.after(() => secondConnection.$disconnect());
  const right = new ActivityService({ continuityConnection: async () => secondConnection });
  const ensure = envelope({ kind: 'BUILD', objectType: 'project' });
  const created = await left.command(scope, 'ensure', ensure);
  const id = created.activity.id;
  assert.equal(created.revision, 1);
  assert.equal(created.activity.route, '/dashboard/build?artifact=' + objectId);
  assert.equal((await right.read(scope, id)).checkpoint.id, created.checkpoint.id);

  const checkpoint = envelope({ stepKey: 'history', position: { scrollY: 840, anchor: 'latest-version' } }, 1);
  const writes = await Promise.all([left.command(scope, 'checkpoint', checkpoint, id), right.command(scope, 'checkpoint', checkpoint, id)]);
  assert.deepEqual(writes.map(result => result.replayed).sort(), [false, true]);
  assert.equal(writes[0].checkpoint.id, writes[1].checkpoint.id);
  assert.equal(writes[0].committedAt, writes[1].committedAt);
  assert.equal((await right.read(scope, id)).revision, 2);
  await assert.rejects(right.command(scope, 'checkpoint', { ...checkpoint, payload: { stepKey: 'editor', position: {} } }, id),
    error => rejectsStatus(409)(error) && error.getResponse().error === 'command_conflict');
  await assert.rejects(left.command(scope, 'checkpoint', envelope({ stepKey: 'editor', position: {} }), id),
    error => rejectsStatus(409)(error) && error.getResponse().currentRevision === 2 &&
      error.getResponse().currentCheckpoint.position.anchor === 'latest-version');

  const content = { title: 'A draft', body: 'Private draft', sourceRevision: 0, milestones: [true, false, true], status: 'in-progress', fileIds: [] };
  const draftCommand = envelope({ content, stepKey: 'history', position: { anchor: 'version-history', scrollY: 840 } }, 2);
  const draft = await right.command(scope, 'draft', draftCommand, id);
  assert.equal(draft.revision, 3);
  assert.equal(draft.checkpoint.position.scrollY, 840);
  const resumed = await left.read(scope, id);
  assert.equal(resumed.checkpoint.stepKey, 'history');
  assert.deepEqual((await left.readDraft(scope, id, resumed.checkpoint.draftRef)).draft.content, content);
  const replay = await left.command(scope, 'draft', draftCommand, id);
  assert.equal(replay.replayed, true);
  assert.equal(replay.revision, draft.revision);
  await assert.rejects(left.command(scope, 'draft', envelope({ content: { ...content, body: 'Other edit' } }, 2), id), rejectsStatus(409));
  assert.deepEqual((await right.readDraft(scope, id, draft.checkpoint.draftRef)).draft.content, content);
  assert.ok(!JSON.stringify(draft).includes('Private draft'));
  assert.ok(!JSON.stringify((await db.commandResult.findMany())).includes('Private draft'));
  await assert.rejects(left.read(other, id), rejectsStatus(404));
  await assert.rejects(left.read({ uid, workspaceId: 'another-workspace' }, id), rejectsStatus(404));
  await assert.rejects(left.readDraft(other, id, draft.checkpoint.draftRef), rejectsStatus(404));
  assert.equal((await right.list(scope, { status: 'IN_PROGRESS', limit: 1 })).items[0].id, id);

  const runId = randomUUID();
  const sourceDigest = '3'.repeat(64), contentDigest = '4'.repeat(64);
  await db.projectSourceSnapshot.create({ data: { projectId: objectId, digest: sourceDigest, sourceFiles: [] } });
  await db.buildRevision.create({ data: { projectId: objectId, revisionNo: 1, baseRevision: 0,
    saveKey: 'fixture-run', payloadText: '{}', contentDigest } });
  await db.buildProject.update({ where: { id: objectId }, data: { currentRevision: 1 }, select: { id: true } });
  await db.buildRun.create({ data: { projectId: objectId, runId, revisionNo: 1, sourceDigest, contentDigest, eventNo: 2 } });
  await db.buildRunEvent.createMany({ data: [
    { projectId: objectId, runId, seq: 1, kind: 'status', message: 'Queued' },
    { projectId: objectId, runId, seq: 2, kind: 'stdout', message: 'Reading one' },
  ] });
  const run = { runId, revision: 1, sequence: 2, offset: 5 };
  const runCheckpoint = (bookmark = run) => envelope({ stepKey: 'run',
    position: { anchor: 'project-run', scrollY: 38, run: bookmark } }, 3);
  for (const change of [{ runId: randomUUID() }, { revision: 2 }, { sequence: 3 }]) {
    await assert.rejects(left.command(scope, 'checkpoint', runCheckpoint({ ...run, ...change }), id), rejectsStatus(404));
  }
  const logs = await left.command(scope, 'checkpoint', runCheckpoint(), id);
  assert.equal(logs.revision, 4);
  const readLogs = await right.read(scope, id);
  assert.equal(readLogs.checkpoint.stepKey, 'run');
  assert.deepEqual(readLogs.checkpoint.position.run, run);
  assert.deepEqual((await right.readDraft(scope, id, readLogs.checkpoint.draftRef)).draft.content, content);

  const complete = await left.command(scope, 'complete', envelope({}, 4), id);
  assert.equal(complete.activity.status, 'COMPLETED');
  assert.equal((await right.read(scope, id)).revision, 5);
  await assert.rejects(right.command(scope, 'abandon', envelope({}, 5), id), rejectsStatus(409));
  const sharedId = 'another-workspace';
  const sharedScope = { uid, workspaceId: sharedId };
  const sharedProject = 'prj_' + randomUUID();
  await db.buildProject.create({ data: { id: sharedProject, ownerUid: uid, workspaceId: sharedId,
    createKey: randomUUID(), initialTitle: 'Group notebook', title: 'Group notebook' } });
  const sharedCommand = (payload, revision) => ({ ...envelope(payload, revision), workspaceId: sharedId, objectId: sharedProject });
  const opened = await left.command(sharedScope, 'ensure', sharedCommand({ kind: 'BUILD', objectType: 'project' }, 0));
  assert.equal(await right.latestProject(scope), null);
  await left.command(sharedScope, 'checkpoint', sharedCommand({ stepKey: 'editor', position: { anchor: 'project-editor' } }, 1), opened.activity.id);
  assert.equal((await right.latestProject(scope)).activity.id, opened.activity.id);
  assert.equal(await right.latestProject(other), null);
  const membership = { uid_workspaceId: sharedScope };
  await db.workspaceMembership.update({ where: membership, data: { role: 'GUEST' } });
  assert.equal(await right.latestProject(scope), null);
  await db.workspaceMembership.update({ where: membership, data: { role: 'OWNER' } });
  await db.deletionTombstone.create({ data: { uid, resourceId: sharedId, resourceType: 'workspace', reason: 'qa' } });
  assert.equal(await right.latestProject(scope), null);
  const beforeRevoke = await db.activityCheckpoint.count({ where: { activityId: id } });
  await db.workspaceMembership.delete({ where: { uid_workspaceId: scope } });
  await assert.rejects(right.read(scope, id), rejectsStatus(404));
  await assert.rejects(right.command(scope, 'checkpoint', checkpoint, id), rejectsStatus(404));
  assert.equal(await db.activityCheckpoint.count({ where: { activityId: id } }), beforeRevoke);
  await fixture.admin.$executeRawUnsafe('REVOKE UPDATE ("contentDigest") ON "' + fixture.schema + '".activity_drafts FROM "' + fixture.runtimeRole + '"');
  await assert.rejects(fixture.runtime.$transaction(checkProjectContinuityAccess), /Project continuity is unavailable/);
});
