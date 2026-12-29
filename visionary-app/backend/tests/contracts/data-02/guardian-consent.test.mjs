import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { guardianClient } from '../../../../frontend/src/services/guardianClient.js';
import fixture from './postgres-fixture.cjs';

const { req, backend, stagingDatabase } = fixture;
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations, splitSql } = req('./dist/src/data/migration-registry.js');
const { GuardianDatabase, verifyGuardianAccess } = req('./dist/src/guardian/guardian.database.js');
const { GuardianController } = req('./dist/src/guardian/guardian.controller.js');
const { GuardianService } = req('./dist/src/guardian/guardian.service.js');
const command = body => ({ commandId: randomUUID(), ...body });
const denied = e => e.getStatus?.() === 404;
const origin = 'http://localhost:5197';

async function setup(t) {
  const f = await stagingDatabase();
  t.after(() => f.close());
  const { db, runtime, runtimeRole, schema } = f;
  await new MigrationRunner(f.store(), canonicalMigrations(backend)).applyAll();
  assert.match(schema, /^data02_[a-f0-9]{32}$/);
  assert.match(runtimeRole, /^data02r_[a-f0-9]{32}$/);
  for (const file of ['guardian-reports/grants', 'guardian-reports/view-grants', 'role-home/grants']) {
    const sql = readFileSync('infrastructure/gcp/' + file + '.sql', 'utf8').replace(/--[^\n]*/g, '');
    for (const grant of splitSql(sql)) {
      assert.match(grant, /^GRANT /);
      await db.$executeRawUnsafe(grant.replaceAll('product.', '"' + schema + '".').replaceAll('WORKSPACE_ROLE', '"' + runtimeRole + '"'));
    }
  }
  for (const table of ['persons', 'workspaces', 'workspace_memberships', 'deletion_tombstones']) {
    const lock = table === 'deletion_tombstones' ? '' : ', UPDATE ("updatedAt")';
    await db.$executeRawUnsafe('GRANT SELECT' + lock + ' ON "' + table + '" TO "' + runtimeRole + '"');
  }
  await runtime.$transaction(verifyGuardianAccess);
  const settings = { NODE_ENV: 'test', AUTH_PUBLIC_ORIGIN: origin, DATA_GUARDIAN_ENABLED: 'true',
    DATA_GUARDIAN_REVIEWER_UIDS: 'reviewer,parent' };
  const config = { get: key => settings[key] };
  const database = new GuardianDatabase({ connect: () => ({ client: runtime,
    identity: { role: runtimeRole, schema, database: new URL(f.config.runtimeUrl).pathname.slice(1) } }) });
  const identities = { student: 'student', parent: 'parent', stranger: 'parent', reviewer: 'teacher' };
  for (const uid of Object.keys(identities)) {
    const space = 'personal-' + uid;
    await db.$executeRaw`INSERT INTO persons(uid,"updatedAt") VALUES(${uid},now())`;
    await db.$executeRaw`INSERT INTO workspaces(id,uid,name,slug,"isPersonal","updatedAt")
      VALUES(${space},${uid},${uid},${space},true,now())`;
    await db.$executeRaw`INSERT INTO workspace_memberships(id,uid,"workspaceId",role,source,"updatedAt")
      VALUES(${randomUUID()},${uid},${space},'OWNER','direct',now())`;
  }
  // Disposable account sessions and the Firestore aggregate are controlled inputs.
  // The product validates the requests and owns every relationship, snapshot and receipt in SQL.
  const counts = { lessons: 5, passed: 2 };
  const service = new GuardianService(config, database, { async captureGuardianCounts(uid, workspace) {
    assert.equal(uid, 'student');
    assert.equal(workspace, 'personal-student');
    return { ...counts };
  } });
  const sessions = new Map();
  const controller = new GuardianController({
    async authenticate(token) { assert.ok(sessions.has(token)); return { uid: sessions.get(token) }; },
    async me(id) { return { id, identity: identities[id], full_name: id }; },
    async rateLimit() {},
  }, config, service);

  const client = (uid, workspace = 'personal-' + uid) => {
    const token = randomUUID(), csrf = 'b'.repeat(64);
    sessions.set(token, uid);
    return guardianClient(uid, workspace, () => uid, async (path, options) => {
      const url = new URL(path, origin);
      const [, , space, domain, route, key, action] = url.pathname.split('/');
      assert.equal(space, workspace);
      assert.equal(domain, 'guardian');
      const headers = { Origin: origin, 'X-CSRF-Token': csrf, 'X-Visionary-Account': options.accountId };
      const req = { cookies: { 'visionary-session': token, 'visionary-csrf': csrf }, get: name => headers[name] };
      const input = options.body ?? Object.fromEntries(url.searchParams);
      const method = action === 'questions' ? 'ask' : action ?? (route === 'links' && options.body ? 'saveLink' :
        route === 'reports' ? 'position' : route === 'questions' ? 'question' : route);
      const result = await controller[method](req, workspace, ...(action || route === 'questions' ? [key] : []), input);
      return JSON.parse(JSON.stringify(result));
    });
  };
  const [clock] = await db.$queryRaw`SELECT clock_timestamp() AS now`;
  const day = n => new Date(+clock.now + n * 86400000).toISOString().slice(0, 10);
  return { db, settings, counts, client, day };
}

test('KAN-96 independently reviewed consent fences saved positions, reports and questions across sessions and reconsent', async t => {
  const { db, settings, counts, client, day } = await setup(t);
  const learner = client('student'), parent = client('parent'), otherDevice = client('parent');
  const establish = async () => {
    const invite = command({ action: 'invite' });
    const { id } = await learner.linkCommand(invite);
    assert.equal((await learner.linkCommand(invite)).id, id);
    await parent.linkCommand(command({ action: 'claim', linkId: id }));
    const proof = command({ action: 'review', linkId: id, expectedRevision: 2, proofRef: 'proof_guardian_test_01', expires: day(20) });
    await assert.rejects(parent.linkCommand(proof), denied);
    await client('reviewer').linkCommand(proof);
    assert.equal((await parent.reports(id)).report, null);
    const consent = command({ action: 'consent', linkId: id, expectedRevision: 3,
      name: 'Learner', from: day(-6), to: day(-1), expires: day(7) });
    const result = await learner.linkCommand(consent);
    assert.deepEqual(await learner.linkCommand(consent), result);
    return { id, consent };
  };
  const { id, consent } = await establish();
  const original = await parent.reports(id);
  const snapshotId = original.report.id;
  assert.equal(original.report.lessons, 5);
  counts.lessons = 8;
  assert.equal((await otherDevice.reports(id)).report.lessons, 5);
  await assert.rejects(client('stranger').reports(id), denied);
  await assert.rejects(client('parent', 'personal-stranger').reports(id), denied);
  await assert.rejects(learner.linkCommand(command({ action: 'capture', linkId: id, expectedRevision: 4,
    from: day(-7), to: day(-1) })), denied);
  const save = command({ linkId: id, snapshotId, prompt: 'learning', section: 'learning', scrollTop: 52,
    questionId: null, expectedRevision: 0 });
  await parent.position(save);
  const ask = command({ snapshotId, prompt: 'learning', expectedRevision: 1 });
  const question = await parent.ask(id, ask);
  assert.deepEqual(await otherDevice.ask(id, ask), question);
  assert.equal((await otherDevice.question(question.id)).count, 5);
  assert.equal((await otherDevice.children()).position.questionId, question.id);
  settings.DATA_GUARDIAN_REVIEWER_UIDS = 'otherReviewer';
  assert.equal((await otherDevice.children()).position, null);
  assert.equal((await parent.reports(id)).report, null);
  settings.DATA_GUARDIAN_REVIEWER_UIDS = 'reviewer';
  const revoke = command({ expectedRevision: 4 });
  const ended = await learner.revoke(id, revoke);
  assert.deepEqual(await learner.revoke(id, revoke), ended);
  await learner.linkCommand(consent); // lost receipt must never reactivate the old link
  assert.equal((await parent.children()).position, null);
  assert.equal((await otherDevice.reports(id, snapshotId)).report, null);
  await assert.rejects(otherDevice.position(save), denied);
  await assert.rejects(otherDevice.ask(id, ask), denied);
  await assert.rejects(parent.question(question.id), denied);
  const notices = await parent.notifications({ filter: 'all' });
  assert.deepEqual(notices.items.map(row => row.event), ['ended']);
  const fresh = await establish();
  const next = await otherDevice.reports(fresh.id);
  assert.notEqual(fresh.id, id);
  assert.equal(next.report.lessons, 8);
  assert.equal(next.position, null);
  assert.equal(next.positionRevision, 2);
  assert.equal((await parent.children()).position, null);
  await assert.rejects(otherDevice.ask(id, ask), denied);
  await assert.rejects(parent.reports(fresh.id, snapshotId), denied);
  await parent.position({ ...save, commandId: randomUUID(), linkId: fresh.id, snapshotId: next.report.id,
    expectedRevision: next.positionRevision });
  await db.$executeRaw`UPDATE guardian_links SET consented_at=now()-interval '2 days',consent_until=now()-interval '1 day'
    WHERE id=${fresh.id}::uuid`;
  assert.equal((await otherDevice.children()).position, null);
  assert.equal((await parent.reports(fresh.id)).report, null);
});
