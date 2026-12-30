import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fixture from './postgres-fixture.cjs';

const { backend, req, stagingDatabase } = fixture;
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { AccountUpdatesStore, verifyAccountUpdatesAccess } = req('./dist/src/notifications/account-updates.store.js');
const { SupportService } = req('./dist/src/notifications/support.service.js');
const { casesQuery, emptyIntake, openCase, saveIntake, savePosition, supportPosition } = req('./dist/src/notifications/account-updates.contract.js');
const command = fields => ({ version: 1, commandId: randomUUID(), ...fields });

test('Support intake follows workspace access and opens one case from its confirmed revision under restricted grants', async t => {
  const environment = await stagingDatabase();
  t.after(() => environment.close());
  const { db, runtime, runtimeRole, schema } = environment;
  await new MigrationRunner(environment.store(), canonicalMigrations(backend)).applyAll();
  const role = '"' + runtimeRole + '"';
  await db.$executeRawUnsafe('GRANT SELECT ON persons,workspaces,workspace_memberships,deletion_tombstones TO ' + role);
  await db.$executeRawUnsafe('GRANT UPDATE (uid) ON persons TO ' + role);
  const grants = readFileSync('infrastructure/gcp/account-updates/grants.sql', 'utf8').replace(/^--.*$/gm, '');
  for (const statement of grants.split(';').filter(part => part.trim())) {
    await db.$executeRawUnsafe(statement.replaceAll('product.', '"' + schema + '".').replaceAll('WORKSPACE_ROLE', role));
  }
  const check = tx => verifyAccountUpdatesAccess(tx, 'support');
  await runtime.$transaction(check);
  await db.$executeRawUnsafe('GRANT UPDATE (workspace_id) ON support_case_intakes TO ' + role);
  await assert.rejects(runtime.$transaction(check), /Account update storage is unavailable/);
  await db.$executeRawUnsafe('REVOKE UPDATE (workspace_id) ON support_case_intakes FROM ' + role);

  const writer = 'support-intake-writer', owner = 'support-intake-owner', stranger = 'support-intake-stranger';
  const workspaceId = 'support-intake-workspace', personalId = 'support-intake-personal';
  await db.person.createMany({ data: [writer, owner, stranger].map(uid => ({ uid })) });
  await db.workspace.create({ data: { id: workspaceId, uid: owner, name: 'Study team', slug: workspaceId,
    memberships: { create: [{ uid: owner, role: 'OWNER', source: 'direct' }, { uid: writer, role: 'MEMBER', source: 'direct' }] } } });
  await db.workspace.create({ data: { id: personalId, uid: writer, name: 'Personal workspace', slug: personalId } });
  const identity = { role: runtimeRole, schema, database: new URL(environment.config.runtimeUrl).pathname.slice(1) };
  const support = new SupportService(new AccountUpdatesStore({ connect: () => ({ client: runtime, identity }) }));

  const value = { category: 'learning', subject: ' Saved class activity ', body: 'The screen opens on the previous unit. ',
    editor: { field: 'body', start: 4, end: 10, direction: 'backward', scrollTop: 28 } };
  const first = saveIntake(command({ workspaceId, expectedRevision: 0, value }));
  const saved = await support.saveIntake(writer, first);
  assert.equal(saved.revision, 1);
  assert.deepEqual(await support.saveIntake(writer, first), saved);
  assert.deepEqual((await support.cases(writer, casesQuery({ workspaceId }))).intake, { revision: 1, value });
  assert.deepEqual((await support.readIntake(owner, workspaceId)).intake, { revision: 0, value: emptyIntake });
  assert.deepEqual((await support.readIntake(writer, personalId)).intake, { revision: 0, value: emptyIntake });
  await assert.rejects(support.readIntake(stranger, workspaceId), { status: 404 });
  await assert.rejects(support.saveIntake(stranger, first), { status: 404 });
  await assert.rejects(support.saveIntake(writer, { ...first, value: { ...value, subject: 'Changed replay' } }), { status: 409 });
  assert.throws(() => saveIntake(command({ workspaceId, expectedRevision: 0, value: { ...value, subject: 'শ'.repeat(61) } })),
    /Invalid account updates request/);
  assert.throws(() => openCase(command({ workspaceId, expectedRevision: 1, body: 'Unconfirmed body' })), /Invalid account updates request/);

  const latest = { ...value, body: 'I opened the new assignment and saw the previous unit.' };
  await support.saveIntake(writer, saveIntake(command({ workspaceId, expectedRevision: 1, value: latest })));
  await assert.rejects(support.open(writer, openCase(command({ workspaceId, expectedRevision: 1 }))), { status: 409 });
  const request = openCase(command({ workspaceId, expectedRevision: 2 }));
  const [opened, replay] = await Promise.all([support.open(writer, request), support.open(writer, request)]);
  assert.deepEqual(opened, replay);
  assert.equal(opened.revision, 3);
  assert.deepEqual((await support.readIntake(writer, workspaceId)).intake, { revision: 3, value: emptyIntake });
  const cases = await support.cases(writer, casesQuery({ workspaceId }));
  assert.deepEqual(cases.items.map(item => item.id), [opened.id]);
  assert.equal(cases.selected, opened.id);
  const thread = await support.thread(writer, opened.id, 2);
  assert.equal(thread.case.subject, value.subject.trim());
  assert.deepEqual(thread.items.map(item => [item.sequence, item.body]), [[1, latest.body]]);
  await assert.rejects(support.thread(owner, opened.id, 2), { status: 404 });
  await assert.rejects(support.open(writer, openCase(command({ workspaceId, expectedRevision: 3 }))), { status: 409 });

  const pixelPosition = { caseId: opened.id, after: null, before: null, scrollTop: 34 };
  const oldCommand = { commandId: randomUUID(), expectedRevision: cases.saved.revision, position: pixelPosition };
  const previous = await support.position(writer, oldCommand);
  assert.deepEqual(await support.position(writer, savePosition({ version: 1, ...oldCommand }, supportPosition)), previous);
  const anchor = { sequence: 1, through: 1, offsetRatio: 0.35 };
  const current = savePosition(command({ expectedRevision: previous.revision, position: { ...pixelPosition, anchor } }), supportPosition);
  const positioned = await support.position(writer, current);
  assert.deepEqual(await support.position(writer, current), positioned);
  assert.deepEqual((await support.cases(writer, casesQuery({ workspaceId }))).saved.position.anchor, anchor);
  await assert.rejects(support.position(owner, current), { status: 404 });
  await assert.rejects(support.position(writer, { ...current, commandId: randomUUID() }), { status: 409 });
  const missing = savePosition(command({ expectedRevision: positioned.revision,
    position: { ...pixelPosition, anchor: { ...anchor, through: 2 } } }), supportPosition);
  await assert.rejects(support.position(writer, missing), { status: 404 });
  assert.throws(() => supportPosition({ ...pixelPosition, anchor: { ...anchor, offsetRatio: 1.1 } }), /Invalid account updates request/);
  assert.throws(() => supportPosition({ ...pixelPosition, before: 1, anchor }), /Invalid account updates request/);

  const legacy = openCase(command({ workspaceId: personalId, subject: 'Existing client', category: 'account', body: 'Case body' }));
  assert.deepEqual(await support.open(writer, legacy), await support.open(writer, legacy));
  const teamRequest = openCase(command({ workspaceId, subject: 'Class help', category: 'learning', body: 'Check access' }));
  const recorded = await support.open(writer, teamRequest);
  assert.deepEqual(await support.open(writer, teamRequest), recorded);
  await db.workspaceMembership.deleteMany({ where: { workspaceId, uid: writer } });
  await assert.rejects(support.open(writer, teamRequest), { status: 404 });
  await assert.rejects(support.open(writer, { ...teamRequest, commandId: randomUUID() }), { status: 404 });
  // Leaving a workspace does not remove private support history from its author.
  assert.equal((await support.thread(writer, recorded.id, null)).case.id, recorded.id);
  await assert.rejects(support.thread(owner, recorded.id, null), { status: 404 });
  await assert.rejects(support.readIntake(writer, workspaceId), { status: 404 });
  await assert.rejects(support.saveIntake(writer, first), { status: 404 });
  await assert.rejects(support.open(writer, request), { status: 404 });
});
