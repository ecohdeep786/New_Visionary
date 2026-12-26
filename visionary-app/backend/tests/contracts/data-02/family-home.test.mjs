import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import fixture from './postgres-fixture.cjs';

const { backend, req, stagingDatabase } = fixture;
const { canonicalMigrations, registerMigration, splitSql } = req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { GuardianDatabase, verifyGuardianAccess } = req('./dist/src/guardian/guardian.database.js');
const { GuardianService } = req('./dist/src/guardian/guardian.service.js');

test('Family Home and report conversations retain each view through migration and enforce active consent', async t => {
  const environment = await stagingDatabase();
  t.after(() => environment.close());
  const { db, runtime, config, runtimeRole, schema } = environment;
  const migrations = canonicalMigrations(backend);
  const predecessors = migrations.filter(migration => migration.version < 54);
  await new MigrationRunner(environment.store(), predecessors).applyAll();
  const role = '"' + runtimeRole + '"';
  await db.$executeRawUnsafe('GRANT SELECT ON persons,workspaces,workspace_memberships,deletion_tombstones TO ' + role);
  for (const [table, column] of [['persons', 'uid'], ['workspaces', 'id'], ['workspace_memberships', 'id']]) {
    await db.$executeRawUnsafe('GRANT UPDATE (' + column + ') ON ' + table + ' TO ' + role);
  }
  const grants = async directory => {
    const sql = readFileSync('infrastructure/gcp/' + directory, 'utf8');
    for (const statement of splitSql(sql.replace(/^--.*$/gm, ''))) {
      await db.$executeRawUnsafe(statement.replaceAll('product.', '"' + schema + '".').replaceAll('WORKSPACE_ROLE', role));
    }
  };
  await grants('guardian-reports/grants.sql');

  const guardian = { uid: 'test-report-guardian', workspaceId: 'test-guardian-space', role: 'guardian' };
  const learner = { uid: 'test-report-learner', workspaceId: 'test-learner-space' };
  for (const account of [guardian, learner]) {
    await db.person.create({ data: { uid: account.uid } });
    await db.workspace.create({ data: { id: account.workspaceId, uid: account.uid, name: 'Personal workspace',
      slug: account.workspaceId, isPersonal: true, memberships: { create: { uid: account.uid, role: 'OWNER', source: 'direct' } } } });
  }
  const reviewer = 'test-report-reviewer';
  const report = (offset, title) => ({ linkId: randomUUID(), snapshotId: randomUUID(), offset, title });
  const first = report(30, 'Saved report name');
  const latest = report(1, 'Newest report name');
  const others = Array.from({ length: 20 }, (_, offset) => report(offset + 2, 'Other report'));
  for (const { linkId, snapshotId, offset, title } of [first, latest, ...others]) {
    await db.$executeRaw`INSERT INTO guardian_links
      (id,learner_uid,learner_workspace,guardian_uid,guardian_workspace,guardian_name,learner_name,reviewer_uid,
      proof_ref,verified_until,consented_at,consent_until,period_from,period_to,created_at)
      VALUES (${linkId}::uuid,${learner.uid},${learner.workspaceId},${guardian.uid},${guardian.workspaceId},'Guardian',${title},
      ${reviewer},'proof_disposable_family_home',now()+interval '30 days',now()-interval '1 day',now()+interval '15 days',
      current_date-7,current_date-1,now()-${offset}::int*interval '1 day')`;
    await db.$executeRaw`INSERT INTO guardian_report_snapshots
      (id,link_id,period_from,period_to,lesson_count,passed_count,review_count,captured_at)
      VALUES (${snapshotId}::uuid,${linkId}::uuid,current_date-7,current_date-1,1,0,0,now()-${offset}::int*interval '1 day')`;
  }
  await db.$executeRaw`INSERT INTO guardian_report_positions(uid,workspace_id,link_id,snapshot_id,section,scroll_top)
    VALUES (${guardian.uid},${guardian.workspaceId},${first.linkId}::uuid,${first.snapshotId}::uuid,'practice',180)`;
  await db.$executeRaw`UPDATE guardian_report_positions SET prompt='learning' WHERE uid=${guardian.uid}`;

  const migration = migrations.find(migration => migration.version === 54);
  assert.ok(migration);
  const unreviewed = registerMigration({ ...migration, statements: [
    ...migration.statements, 'ALTER TABLE guardian_report_positions ADD COLUMN unreviewed_column INTEGER',
  ] });
  await assert.rejects(new MigrationRunner(environment.store(), [...predecessors, unreviewed]).applyAll(), /NON_EMPTY_STAGING_DENIED/);
  const upgraded = await new MigrationRunner(environment.store(), [...predecessors, migration]).applyAll();
  assert.equal(upgraded.applied, 1);
  await grants('role-home/grants.sql');
  await new MigrationRunner(environment.store(), migrations).applyAll();
  await assert.rejects(runtime.$transaction(verifyGuardianAccess), { status: 503 });
  await grants('guardian-reports/view-grants.sql');
  await runtime.$transaction(verifyGuardianAccess);
  await assert.rejects(runtime.$executeRaw`DELETE FROM guardian_report_views`, /permission denied/);
  const [retained] = await db.$queryRaw`SELECT section,scroll_top,prompt FROM guardian_report_views WHERE snapshot_id=${first.snapshotId}::uuid`;
  assert.deepEqual(retained, { section: 'practice', scroll_top: 180, prompt: 'learning' });
  const identity = { role: runtimeRole, schema, database: new URL(config.runtimeUrl).pathname.slice(1) };
  const service = new GuardianService({ get: () => reviewer },
    new GuardianDatabase({ connect: () => ({ client: runtime, identity }) }), {});
  const listing = await service.links(guardian, null, true);
  const noticeId = randomUUID();
  await db.$executeRaw`INSERT INTO guardian_notifications(id,link_id,snapshot_id,event)
    VALUES (${noticeId}::uuid,${first.linkId}::uuid,${first.snapshotId}::uuid,'shared')`;
  const unread = () => service.notifications(guardian, { after: null, filter: 'unread' });
  assert.deepEqual((await unread()).items.map(item => item.id), [noticeId]);
  const markRead = { commandId: randomUUID(), id: noticeId };
  await service.readNotification(guardian, markRead);
  await service.readNotification(guardian, markRead);
  assert.deepEqual((await unread()).items, []);
  assert.ok(listing.next);
  assert.ok(!listing.items.some(item => item.id === first.linkId));
  const legacy = await service.home(guardian);
  assert.equal(legacy.linkId, first.linkId);
  assert.equal(legacy.step, 'practice');
  assert.equal(legacy.saved, true);
  assert.equal(legacy.updatedAt, null);

  const original = await service.reports(guardian, first.linkId, first.snapshotId);
  const position = (snapshot, input) => service.setPosition(guardian, {
    linkId: snapshot.linkId, snapshotId: snapshot.snapshotId, commandId: randomUUID(),
    section: 'updates', scrollTop: 20, questionId: null, ...input,
  });
  const switched = await position(latest, { prompt: 'updates', expectedRevision: original.positionRevision });
  const reopened = await service.reports(guardian, first.linkId, first.snapshotId);
  assert.equal(reopened.currentView, false);
  assert.equal(reopened.positionRevision, switched.revision);
  assert.equal(reopened.position.scrollTop, 180);
  assert.equal(reopened.position.prompt, 'learning');
  assert.equal(reopened.position.section, 'practice');
  const ready = await position(first, { prompt: 'learning', section: 'practice', scrollTop: 180, expectedRevision: switched.revision });
  const input = { commandId: randomUUID(), snapshotId: first.snapshotId, prompt: 'learning', expectedRevision: ready.revision };
  await assert.rejects(service.ask(guardian, first.linkId, { ...input, expectedRevision: ready.revision-1 }), { status: 409 });
  await assert.rejects(service.ask(guardian, first.linkId, { ...input, prompt: 'updates' }), { status: 409 });
  const asked = await service.ask(guardian, first.linkId, input);
  assert.deepEqual(await service.ask(guardian, first.linkId, input), asked);
  const saved = await service.home(guardian);
  assert.equal(saved.route, '/dashboard/reports?' + new URLSearchParams({ child: first.linkId, period: first.snapshotId,
    section: 'practice', question: asked.id }));
  assert.ok(Date.parse(saved.updatedAt));
  const askedView = await service.reports(guardian, first.linkId, first.snapshotId);
  assert.equal(askedView.position.prompt, null);
  assert.deepEqual(askedView.questions.map(question => [question.id, question.count]), [[asked.id, 1]]);
  assert.equal((await service.question(guardian, asked.id)).count, 1);
  assert.equal((await service.reports(guardian, latest.linkId, latest.snapshotId)).position.prompt, 'updates');
  await db.$executeRaw`INSERT INTO guardian_questions(id,link_id,snapshot_id,prompt,asked_at)
    SELECT gen_random_uuid(),${first.linkId}::uuid,${first.snapshotId}::uuid,'practice',
      now()-interval '1 day'+n*interval '1 microsecond' FROM generate_series(1,23) n`;
  const currentQuestions = await service.reports(guardian, first.linkId, first.snapshotId);
  assert.equal(currentQuestions.questions.length, 20);
  const earlier = await service.reports(guardian, first.linkId, first.snapshotId, currentQuestions.nextQuestion);
  assert.equal(earlier.questions.length, 4);
  assert.equal(earlier.nextQuestion, null);
  assert.equal(new Set([...currentQuestions.questions,...earlier.questions].map(question => question.id)).size, 24);
  assert.ok(earlier.questions.every(question => question.prompt === 'practice' && question.count === 0));
  await assert.rejects(service.reports(guardian, latest.linkId, latest.snapshotId, currentQuestions.nextQuestion), { status: 404 });
  await db.$executeRaw`UPDATE guardian_links SET revoked_at=now() WHERE id=${first.linkId}::uuid`;
  const next = await service.home(guardian);
  assert.equal(next.linkId, latest.linkId);
  assert.equal(next.saved, false);
  assert.equal(next.questionId, null);
  assert.equal(next.step, 'learning');
  const closed = await service.reports(guardian, first.linkId, first.snapshotId);
  assert.equal(closed.link.state, 'closed');
  assert.equal(closed.report, null);
  assert.equal(closed.position, null);
  assert.deepEqual(closed.questions, []);
  await assert.rejects(service.question(guardian, asked.id), { status: 404 });
});
