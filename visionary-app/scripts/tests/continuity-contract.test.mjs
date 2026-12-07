import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { stagingDatabase, backend, req } = require('../../backend/tests/contracts/data-02/postgres-fixture.cjs');
const { ActivityService } = req('./dist/src/continuity/activity.service.js');
const { activityCommand } = req('./dist/src/continuity/activity.contract.js');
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
  for (const invalid of [
    { ...valid, uid: other.uid },
    { ...valid, version: 2 },
    { ...valid, workspaceId: 'somewhere-else' },
    { ...valid, commandId: 'not-a-command' },
    { ...valid, expectedRevision: -1 },
    { ...valid, payload: { stepKey: 'editor', position: { answerText: 'private' } } },
    { ...valid, payload: { stepKey: 'editor', position: { scrollY: -1 } } },
    { ...valid, payload: { stepKey: 'editor', position: { mediaTime: Infinity } } },
  ]) assert.throws(() => activityCommand('checkpoint', invalid, workspaceId), rejectsStatus(400));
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
  await fixture.grantRuntime();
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
  const left = new ActivityService({ connect: () => ({ client: fixture.runtime }) });
  const { client } = require('../../backend/tests/contracts/data-01/postgres-fixture.cjs');
  const secondConnection = client(fixture.config.runtimeUrl);
  t.after(() => secondConnection.$disconnect());
  const right = new ActivityService({ connect: () => ({ client: secondConnection }) });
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

  const draft = await right.command(scope, 'draft', envelope({ content: { title: 'A draft', body: 'Private draft', sourceRevision: 0 } }, 2), id);
  assert.equal(draft.revision, 3);
  assert.equal(draft.checkpoint.position.scrollY, 840);
  assert.equal((await left.readDraft(scope, id, draft.checkpoint.draftRef)).draft.content.body, 'Private draft');
  assert.ok(!JSON.stringify(draft).includes('Private draft'));
  assert.ok(!JSON.stringify((await db.commandResult.findMany())).includes('Private draft'));
  await assert.rejects(left.read(other, id), rejectsStatus(404));
  await assert.rejects(left.read({ uid, workspaceId: 'another-workspace' }, id), rejectsStatus(404));
  await assert.rejects(left.readDraft(other, id, draft.checkpoint.draftRef), rejectsStatus(404));
  assert.equal((await right.list(scope, { status: 'IN_PROGRESS', limit: 1 })).items[0].id, id);

  const complete = await left.command(scope, 'complete', envelope({}, 3), id);
  assert.equal(complete.activity.status, 'COMPLETED');
  assert.equal((await right.read(scope, id)).revision, 4);
  await assert.rejects(right.command(scope, 'abandon', envelope({}, 4), id), rejectsStatus(409));
  const beforeRevoke = await db.activityCheckpoint.count({ where: { activityId: id } });
  await db.workspaceMembership.delete({ where: { uid_workspaceId: scope } });
  await assert.rejects(right.read(scope, id), rejectsStatus(404));
  await assert.rejects(right.command(scope, 'checkpoint', checkpoint, id), rejectsStatus(404));
  assert.equal(await db.activityCheckpoint.count({ where: { activityId: id } }), beforeRevoke);
});
