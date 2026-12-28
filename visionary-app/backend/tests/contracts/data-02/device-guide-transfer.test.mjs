
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fixture from './postgres-fixture.cjs';

const { req, backend, stagingDatabase } = fixture;
const { GuideService } = req('./dist/src/guide/guide.service.js');
const { LocalMigrationService } = req('./dist/src/migration/local-migration.service.js');
const { migrationSession, migrationBatch, migrationDigest } = req('./dist/src/migration/local-migration.contract.js');
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { checkGuideAccess, checkLocalMigrationAccess } = req('./dist/src/platform/production-readiness.js');

test('Ask transfer, history and receipt work under the scoped runtime grants', async t => {
  const env = await stagingDatabase();
  t.after(() => env.close());
  const { db, runtime, schema, runtimeRole } = env;
  const runner = new MigrationRunner(env.store(), canonicalMigrations(backend));
  await runner.applyAll();
  const quote = name => '"' + name + '"';
  const grant = async file => {
    for (const statement of readFileSync('infrastructure/gcp/' + file, 'utf8').replace(/^--.*$/gm, '').split(';')) {
      if (statement.trim()) await db.$executeRawUnsafe(statement.replace(/\bproduct\b/g, quote(schema))
        .replaceAll('WORKSPACE_ROLE', quote(runtimeRole)));
    }
  };
  for (const table of ['workspaces', 'workspace_memberships', 'deletion_tombstones']) {
    await db.$executeRawUnsafe('GRANT SELECT ON ' + quote(table) + ' TO ' + quote(runtimeRole));
  }
  for (const file of ['guide/grants.sql', 'guide/device-transfer-grants.sql', 'local-migration/grants.sql',
    'local-migration/mentor-history-grants.sql']) await grant(file);

  const owner = { uid: 'guide-transfer-owner', workspaceId: randomUUID() };
  const outsider = { uid: 'guide-transfer-outsider', workspaceId: randomUUID() };
  for (const actor of [owner, outsider]) {
    await db.person.create({ data: { uid: actor.uid } });
    await db.workspace.create({ data: { id: actor.workspaceId, uid: actor.uid, name: 'Personal', slug: actor.workspaceId, isPersonal: true } });
    await db.workspaceMembership.create({ data: { ...actor, role: 'OWNER', source: 'direct' } });
  }
  const ordinary = await db.guideConversation.create({ data: { ...owner, id: randomUUID() } });
  const config = { get: key => key === 'DATA_GUIDE_ENABLED' ? 'true' : undefined };
  const connection = { connect: () => ({ client: runtime,
    identity: { role: runtimeRole, schema, database: new URL(env.config.runtimeUrl).pathname.slice(1) } }) };
  const service = new LocalMigrationService(connection, {}, {}, { available: () => false }, config);
  const guide = new GuideService(connection, {}, {}, {}, config);
  await runtime.$transaction(async tx => {
    await checkGuideAccess(tx, true);
    await checkLocalMigrationAccess(tx, false, true);
  });

  const date = '2026-12-01T16:00:00.000Z';
  const source = { id: 'earlier-questions', title: 'Water and soil observations', createdAt: date, updatedAt: date,
    draft: 'Can mulching change the result?', turns: Array.from({ length: 21 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'guide', text: 'Field record ' + (i + 1), createdAt: date,
    })) };
  const target = { sourceWorkspaceId: owner.uid + ':student', targetWorkspaceId: owner.workspaceId, role: 'student' };
  const manifest = [{ batchIndex: 0, digest: migrationDigest([source]), count: 1, kind: 'guideConversations' }];
  const sourceDigest = migrationDigest([1, owner.uid, target, manifest]);
  const plan = migrationSession({ version: 1, commandId: randomUUID(), sourcePersonId: owner.uid, sourceDigest,
    targets: [target], batches: manifest }, owner.uid, 'student');
  const { migrationId } = await service.begin(owner.uid, plan);
  const batch = { version: 1, commandId: randomUUID(), batchIndex: 0, sourceDigest,
    sourceWorkspaceId: target.sourceWorkspaceId, targetWorkspaceId: owner.workspaceId, records: { guideConversations: [source] } };
  const apply = () => service.batch(owner.uid, 'student', migrationId, migrationBatch(batch));
  await db.$executeRawUnsafe('REVOKE INSERT ("text") ON guide_device_turns FROM ' + quote(runtimeRole));
  await assert.rejects(apply(), error => error.getStatus() === 503);
  assert.equal(await db.localMigrationBatch.count({ where: { migrationId } }), 0);
  assert.equal(await db.guideConversation.count({ where: { uid: owner.uid } }), 1);
  assert.equal(await db.guideDeviceTurn.count(), 0);
  await grant('guide/device-transfer-grants.sql');

  const copies = await Promise.all([apply(), apply()]);
  assert.deepEqual(copies.map(copy => copy.replayed).sort(), [false, true]);
  const copied = copies[0].mapping[source.id];
  assert.equal(copies[1].mapping[source.id], copied);
  assert.equal(await db.guideConversation.count({ where: { uid: owner.uid } }), 2);
  await assert.rejects(service.batch(owner.uid, 'student', migrationId, migrationBatch({ ...batch,
    records: { guideConversations: [{ ...source, draft: 'Changed payload' }] } })), error => error.getStatus() === 409);
  await assert.rejects(guide.detail(outsider, copied, null), error => error.getStatus() === 404);

  const latest = await guide.detail(owner, copied, null);
  assert.equal(latest.conversation.title, source.title);
  assert.equal(latest.conversation.createdAt, date);
  assert.equal(latest.draft.text, source.draft);
  assert.equal(latest.before, 14);
  assert.equal(latest.turns.length, 8);
  let cursor = latest.before;
  let restored = latest.turns;
  while (cursor !== null) {
    const older = await guide.detail(owner, copied, cursor);
    assert.ok(older.before === null || older.before < cursor);
    restored = [...older.turns, ...restored];
    cursor = older.before;
  }
  assert.deepEqual(restored.map(({ sequence, text, createdAt, origin, runId, sources }) => ({
    sequence, text, createdAt, origin, runId, sources,
  })), source.turns.map(({ text }, index) => ({ sequence: index + 1, text, createdAt: date, origin: 'device', runId: null, sources: [] })));

  const receipt = await service.commit(owner.uid, 'student', migrationId, { commandId: randomUUID(), sourceDigest });
  assert.equal(receipt.status, 'complete');
  assert.deepEqual(receipt.counts, { learningUnits: 0, guideConversations: 1 });
  assert.equal((await service.read(owner.uid, 'student', { workspaceId: owner.workspaceId })).transfer.conversationId, copied);
  assert.equal((await apply()).replayed, true);
  assert.equal(await db.auditEvent.count({ where: { uid: owner.uid, resourceId: migrationId, operation: 'device_transfer.batch_applied' } }), 1);
  assert.equal(await db.guideRun.count(), 0);
  assert.equal(await db.guideTurn.count(), 0);

  await assert.rejects(runtime.guideDeviceTurn.create({ data: { conversationId: ordinary.id,
    deviceFingerprint: migrationDigest(source), sequence: 1, text: 'Fixture', role: 'guide', createdAt: new Date(date) } }),
    error => error.code === 'P2003');
  await assert.rejects(runtime.guideTurn.create({ data: { conversationId: ordinary.id,
    sequence: 1, text: 'Fixture', role: 'guide' } }), /permission denied|denied access/);
});
