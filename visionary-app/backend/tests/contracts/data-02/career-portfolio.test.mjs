import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import fixture from './postgres-fixture.cjs';

const { backend, req, stagingDatabase } = fixture;
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { CareerDatabase, verifyCareerAccess } = req('./dist/src/career/career-database.js');
const { CareerService } = req('./dist/src/career/career.service.js');
const { PortfolioService } = req('./dist/src/career/portfolio.service.js');
const { goalCommand, shareCommand, revokeCommand } = req('./dist/src/career/career-contract.js');
const command = fields => ({ version: 1, commandId: randomUUID(), ...fields });
const missing = { status: 404 };

test('only the goal owner can identify active recipients and revoke one link to the same revision', async t => {
  const environment = await stagingDatabase();
  t.after(() => environment.close());
  const { db, runtime, runtimeRole, schema } = environment;
  await new MigrationRunner(environment.store(), canonicalMigrations(backend)).applyAll();
  const grants = readFileSync('infrastructure/gcp/career/grants.sql', 'utf8').replace(/^--.*$/gm, '');
  for (const statement of grants.split(';').filter(entry => entry.trim())) {
    await db.$executeRawUnsafe(statement.replaceAll('product.', '"' + schema + '".').replaceAll('WORKSPACE_ROLE', '"' + runtimeRole + '"'));
  }
  await runtime.$transaction(tx => verifyCareerAccess(tx));
  const identity = { role: runtimeRole, schema, database: new URL(environment.config.runtimeUrl).pathname.slice(1) };
  const store = new CareerDatabase({ connect: () => ({ client: runtime, identity }) });
  const owner = { uid: 'portfolio-author', workspaceId: randomUUID(), goalKind: 'professional' };
  const first = { uid: 'private-id-1', displayName: 'Asha Roy', email: 'asha@example.test', emailVerified: true, disabled: false };
  const second = { uid: 'private-id-2', displayName: 'Anil Sen', email: 'anil@example.test', emailVerified: true, disabled: false };
  const member = { ...owner, uid: first.uid };
  await db.person.createMany({ data: [owner, first, second].map(({ uid }) => ({ uid })) });
  await db.workspace.create({ data: {
    id: owner.workspaceId, uid: owner.uid, name: 'Portfolio', slug: owner.workspaceId, isPersonal: false,
    memberships: { create: [{ uid: owner.uid, role: 'OWNER', source: 'direct' }, { uid: member.uid, role: 'MEMBER', source: 'direct' }] },
  } });
  const goalId = randomUUID(), pin = { projectId: 'prj_' + randomUUID(), revision: 1 };
  const snapshot = { title: 'Field guide', body: 'Illustrations', files: [], savedAt: new Date().toISOString() };
  const payloadText = JSON.stringify({ title: snapshot.title, body: snapshot.body, milestones: [true,false,false], status: 'draft' });
  await db.buildProject.create({ data: { id: pin.projectId, ownerUid: owner.uid, workspaceId: owner.workspaceId,
    title: snapshot.title, initialTitle: snapshot.title, createKey: 'created' } });
  await db.buildRevision.create({ data: { projectId: pin.projectId, revisionNo: 1, baseRevision: 0, saveKey: 'saved',
    payloadText, contentDigest: createHash('sha256').update(payloadText).digest('hex') } });

  // Only the external identity provider and Build's source reader are synthetic.
  const people = [first, second];
  const auth = {
    getUserByEmail: async email => people.find(user => user.email === email),
    getUsers: async ids => ({ users: ids.map(({ uid }) => people.find(user => user.uid === uid)).reverse() }),
  };
  const career = new CareerService(store, {}, { open: async () => ({ portfolioRevision: async () => snapshot }) });
  const portfolio = new PortfolioService(store, career, { getAuth: () => auth });
  const { digest } = await portfolio.preview(owner, pin);
  async function grant(recipient, expectedRevision) {
    const data = { title: 'Illustrate', skill: 'Drawing', category: 'Art', outcome: '', step: 'portfolio',
      portfolio: pin, recipient, evidence: { source: null, note: '' } };
    await career.save(owner, goalCommand(command({ id: goalId, expectedRevision, data })));
    const result = await portfolio.share(owner, shareCommand(command({ goalId, pin, digest, recipient })));
    return result.id;
  }
  const a = await grant(first.email, 0), b = await grant(second.email, 1);
  const list = () => portfolio.list(owner, goalId, null);
  await assert.rejects(portfolio.list(member, goalId, null), missing);
  await assert.rejects(portfolio.revoke(member, b, revokeCommand(command())), missing);
  const page = await list();
  assert.deepEqual(Object.fromEntries(page.items.map(item => [item.id, item.recipientName])), { [a]: 'Asha Roy', [b]: 'Anil Sen' });
  assert.doesNotMatch(JSON.stringify(page), /private-id|@example.test/);
  assert.deepEqual((await portfolio.read(first.uid, a)).snapshot, snapshot);
  await assert.rejects(portfolio.read(first.uid, b), missing);
  const other = await portfolio.read(second.uid, b);
  assert.doesNotMatch(JSON.stringify(other), /recipientName|Asha Roy|Anil Sen|private-id-1|@example.test/);

  await portfolio.revoke(owner, a, revokeCommand(command()));
  await assert.rejects(portfolio.read(first.uid, a), missing);
  assert.deepEqual(await portfolio.read(second.uid, b), other);
  const after = await list();
  assert.ok(after.items.find(item => item.id === a).revokedAt);
  assert.doesNotMatch(JSON.stringify(after), /Asha Roy|private-id|@example.test/);
  assert.equal(after.items.find(item => item.id === b).recipientName, 'Anil Sen');

  for (const displayName of [second.email, second.uid, '', null]) {
    second.displayName = displayName;
    assert.equal((await list()).items.find(item => item.id === b).recipientName, null);
  }
  second.displayName = 'New name';
  second.disabled = true;
  assert.equal((await list()).items.find(item => item.id === b).recipientName, null);
  second.disabled = false;
  second.emailVerified = false;
  assert.equal((await list()).items.find(item => item.id === b).recipientName, null);
  second.emailVerified = true;
  assert.equal((await list()).items.find(item => item.id === b).recipientName, 'New name');
  const offline = new PortfolioService(store, career, { getAuth: () => { throw Error('Identity service offline'); } });
  const fallback = await offline.list(owner, goalId, null);
  assert.deepEqual(fallback.items.find(item => item.id === b), { ...after.items.find(item => item.id === b), recipientName: null });
  await db.deletionTombstone.create({ data: { uid: second.uid, resourceType: 'person', resourceId: second.uid } });
  assert.equal((await list()).items.find(item => item.id === b).recipientName, null);
  await assert.rejects(portfolio.read(second.uid, b), missing);
});
