import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fixture from './postgres-fixture.cjs';

const { backend, req, stagingDatabase } = fixture;
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { checkGuideAccess } = req('./dist/src/platform/production-readiness.js');
const { GuideService } = req('./dist/src/guide/guide.service.js');
const { emptyGuidePosition, guideTitleInput, guideViewInput, historyQuery } = req('./dist/src/guide/guide.contract.js');

const command = fields => ({ version: 1, commandId: randomUUID(), ...fields });
const quote = value => '"' + value + '"';

test('Guide titles and snapshots replay under scoped grants and restore only private, current history', async t => {
  const environment = await stagingDatabase();
  t.after(() => environment.close());
  const { db, runtime, runtimeRole, schema } = environment;
  await new MigrationRunner(environment.store(), canonicalMigrations(backend)).applyAll();
  await db.$executeRawUnsafe('GRANT SELECT ON workspaces,workspace_memberships,deletion_tombstones TO ' + quote(runtimeRole));
  await db.$executeRawUnsafe('GRANT SELECT (uid) ON persons TO ' + quote(runtimeRole));
  const guideGrants = readFileSync('infrastructure/gcp/guide/grants.sql', 'utf8').replace(/^--.*$/gm, '');
  for (const statement of guideGrants.split(';').filter(part => part.trim())) {
    await db.$executeRawUnsafe(statement.replaceAll('product.', quote(schema) + '.').replaceAll('WORKSPACE_ROLE', quote(runtimeRole)));
  }
  await runtime.$transaction(checkGuideAccess);
  await db.$executeRawUnsafe('GRANT UPDATE (uid) ON guide_workspace_views TO ' + quote(runtimeRole));
  await assert.rejects(runtime.$transaction(checkGuideAccess), /Guide continuity is unavailable/);
  await db.$executeRawUnsafe('REVOKE UPDATE (uid) ON guide_workspace_views FROM ' + quote(runtimeRole));

  const owner = { uid: 'guide-view-owner', workspaceId: 'guide-view-workspace' };
  const other = { uid: 'guide-view-other', workspaceId: owner.workspaceId };
  await db.person.createMany({ data: [{ uid: owner.uid }, { uid: other.uid }] });
  await db.workspace.create({ data: { id: owner.workspaceId, uid: owner.uid, name: 'Study workspace', slug: owner.workspaceId,
    memberships: { create: [{ uid: owner.uid, role: 'OWNER', source: 'direct' }, { uid: other.uid, role: 'MEMBER', source: 'direct' }] } } });
  const identity = { role: runtimeRole, schema, database: new URL(environment.config.runtimeUrl).pathname.slice(1) };
  const guide = new GuideService({ connect: () => ({ client: runtime, identity }) }, null, null, null, { get: () => 'false' });

  const thread = randomUUID(), foreign = randomUUID(), otherSubject = randomUUID();
  await db.guideConversation.createMany({ data: [
    { ...owner, id: thread, title: 'Light exposure', updatedAt: new Date('2026-12-06T00:00:00.000Z') },
    { ...other, id: foreign, title: 'Growth at 50%' },
    { ...owner, id: otherSubject, title: 'Growth at 500 units' },
  ] });
  await db.guideTurn.createMany({ data: Array.from({ length: 12 }, (_, index) => ({
    conversationId: thread, sequence: index + 1, role: 'user', text: 'Study note ' + (index + 1),
  })) });
  const title = guideTitleInput(command({ expectedRevision: 0, title: ' Growth at 50% ' }));
  assert.equal((await guide.rename(owner, thread, title)).revision, 1);
  assert.equal((await guide.rename(owner, thread, title)).replayed, true);
  await assert.rejects(guide.rename(owner, thread, { ...title, title: 'Changed replay' }), { status: 409 });
  await assert.rejects(guide.rename(other, thread, title), { status: 404 });
  assert.throws(() => historyQuery({ q: 'Growth at 50%' }), /Invalid Guide request/);

  const position = { ...emptyGuidePosition(), conversationId: thread, q: '50%', filter: 'general',
    before: 9, anchor: 5, offset: 8, listScroll: 24 };
  const request = guideViewInput(command({ expectedRevision: 0, position }));
  assert.equal((await guide.saveView(owner, request)).revision, 1);
  assert.equal((await guide.saveView(owner, request)).replayed, true);
  await assert.rejects(guide.saveView(owner, { ...request, position: { ...position, offset: 9 } }), { status: 409 });
  await assert.rejects(guide.saveView(owner, { ...request, commandId: randomUUID() }), { status: 409 });
  await assert.rejects(guide.saveView(owner, { ...request, commandId: randomUUID(), expectedRevision: 1,
    position: { ...position, before: null, anchor: 99 } }), { status: 409 });
  await assert.rejects(guide.saveView(other, request), { status: 404 });
  assert.equal((await guide.readView(other)).view.revision, 0);

  const restored = await guide.list(owner, historyQuery({ resume: '1' }));
  assert.deepEqual(restored.view, { revision: 1, position });
  assert.deepEqual(restored.items.map(row => [row.id, row.title]), [[thread, 'Growth at 50%']]);
  assert.deepEqual((await guide.list(other, historyQuery({ resume: '1' }))).items.map(row => row.id), [foreign]);
  assert.deepEqual((await guide.detail(owner, thread, position.before)).turns.map(turn => turn.sequence), [1, 2, 3, 4, 5, 6, 7, 8]);

  const remote = { uid: owner.uid, workspaceId: 'guide-shared-workspace' };
  await db.workspace.create({ data: { id: remote.workspaceId, uid: other.uid, name: 'Study group', slug: remote.workspaceId,
    memberships: { create: [{ uid: other.uid, role: 'OWNER', source: 'direct' }, { uid: owner.uid, role: 'MEMBER', source: 'direct' }] } } });
  const remoteThread = randomUUID();
  await db.guideConversation.create({ data: { ...remote, id: remoteThread, title: 'Group notes', updatedAt: new Date('2030-01-01T10:00:00Z') } });
  const workingDraft = id => ({ conversationId: id, text: 'My saved question', revision: 1, selectionStart: 0, selectionEnd: 0, scrollTop: 0 });
  await db.guideDraft.createMany({ data: [thread, foreign, remoteThread].map(workingDraft) });
  assert.equal((await guide.latestDraft(owner)).id, thread);
  await db.guideDraft.update({ where: { conversationId: thread }, data: { text: '' } });
  const continuation = await guide.latestDraft(owner);
  assert.equal(continuation.id, remoteThread);
  assert.equal(continuation.workspaceId, remote.workspaceId);
  assert.equal((await guide.latestDraft({ uid: other.uid, workspaceId: remote.workspaceId })).id, foreign);
  await db.workspaceMembership.update({ where: { uid_workspaceId: remote }, data: { role: 'GUEST' } });
  assert.equal(await guide.latestDraft(owner), null);
  await db.workspaceMembership.delete({ where: { uid_workspaceId: remote } });
  await assert.rejects(guide.detail(remote, remoteThread, null), { status: 404 });

  await db.workspaceMembership.deleteMany({ where: { workspaceId: owner.workspaceId, uid: owner.uid } });
  await assert.rejects(guide.readView(owner), { status: 404 });
  await assert.rejects(guide.saveView(owner, request), { status: 404 });
});
