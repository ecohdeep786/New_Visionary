// Disposable PostgreSQL only. Run separately from the in-process contract suite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import fixture from '../data-02/postgres-fixture.cjs';

const { req, backend, stagingDatabase } = fixture;
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations, splitSql } = req('./dist/src/data/migration-registry.js');
const { ClassroomService } = req('./dist/src/classroom/classroom.service.js');
const { ClassworkService } = req('./dist/src/classroom/classwork.service.js');
const input = (fields = {}) => ({ commandId: randomUUID(), ...fields });
const change = (action, expectedRevision, expectedVersion = 1) => input({ action, expectedRevision, expectedVersion });
const denied = e => e.getStatus?.() === 404;
const conflict = code => e => e.getStatus?.() === 409 && e.getResponse().code === code;
const original = { title: 'Impulse', instructions: 'Describe the change.', maxPoints: 10, dueDate: '2024-01-15' };

async function setup(t) {
  const f = await stagingDatabase();
  t.after(() => f.close());
  const migrations = canonicalMigrations(backend);
  await new MigrationRunner(f.store(), migrations.filter(m => m.version < 107)).applyAll();
  const classId = randomUUID(), id = randomUUID();
  async function actor(uid, role) {
    await f.db.person.create({ data: { uid } });
    const space = await f.db.workspace.create({ data: { uid, name: uid, slug: 'class-' + uid, isPersonal: true } });
    return { uid, role, workspaceId: space.id, name: uid, photo: '' };
  }
  const teacher = await actor('teacher', 'teacher');
  const student = await actor('student', 'learner'), peer = await actor('peer', 'learner');
  await f.db.$executeRaw`INSERT INTO classrooms(id,workspace_id,teacher_uid,teacher_name,name,subject,join_code)
    VALUES (${classId}::uuid,${teacher.workspaceId},${teacher.uid},${teacher.name},'Forces','Physics','12345678')`;
  for (const learner of [student, peer]) {
    learner.enrollmentId = randomUUID();
    await f.db.$executeRaw`INSERT INTO classroom_enrollments(id,classroom_id,learner_uid,learner_workspace_id,learner_name)
      VALUES (${learner.enrollmentId}::uuid,${classId}::uuid,${learner.uid},${learner.workspaceId},${learner.name})`;
  }
  await f.db.$executeRaw`INSERT INTO assignments(id,classroom_id,title,instructions,max_points,current_version,due_date)
    VALUES (${id}::uuid,${classId}::uuid,${original.title},${original.instructions},10,1,${original.dueDate}::date)`;
  await f.db.$executeRaw`INSERT INTO assignment_versions(assignment_id,version_no,draft_revision,title,instructions,max_points,due_date)
    SELECT id,1,1,title,instructions,max_points,due_date FROM assignments WHERE id=${id}::uuid`;
  await new MigrationRunner(f.store(), migrations).applyAll();
  // The upgrade preserves existing classes without implicitly verifying their owners.
  assert.deepEqual(await f.db.$queryRaw`SELECT uid FROM classroom_teacher_approvals`, []);
  await f.db.$executeRaw`INSERT INTO classroom_teacher_approvals(uid,workspace_id,reviewer_uid,evidence_ref,approved_at,expires_at)
    VALUES (${teacher.uid},${teacher.workspaceId},'reviewer','proof_lifecycle_test_01',now(),now()+interval '1 day')`;

  assert.match(f.schema, /^data02_[a-f0-9]{32}$/);
  assert.match(f.runtimeRole, /^data02r_[a-f0-9]{32}$/);
  const sql = readFileSync(new URL('../../../../infrastructure/gcp/classroom/grants.sql', import.meta.url), 'utf8')
    .replace(/--[^\n]*/g, '').replaceAll('product.', '"' + f.schema + '".').replaceAll('WORKSPACE_ROLE', '"' + f.runtimeRole + '"');
  for (const grant of splitSql(sql)) {
    assert.match(grant, /^GRANT /i);
    // The disposable workspace schema has no separate curriculum catalog.
    if (!grant.includes('.curriculum_releases')) await f.admin.$executeRawUnsafe(grant);
  }
  const db = { transaction: work => f.runtime.$transaction(work) };
  const classes = new ClassroomService(db), work = new ClassworkService(db, { get: () => 'false' });
  const lifecycle = body => classes.assignmentLifecycle(teacher, id, body);
  return { classes, work, teacher, student, peer, id, classId, lifecycle };
}

test('an existing release keeps its deadline, drafts, pinned versions and feedback across archive, restore and reopen', async t => {
  const { classes, work, teacher, student, peer, id, classId, lifecycle } = await setup(t);
  const list = async actor => (await classes.detail(actor, classId, null)).assignments;
  const first = await classes.assignment(teacher, id);
  assert.deepEqual(first.lifecycle, { state: 'open', revision: 0, released: true });
  assert.equal(first.published.dueDate, original.dueDate);
  const a = await work.start(student, id, input()), b = await work.start(peer, id, input());
  const draft = text => input({ answer: text, step: 'review', expectedRevision: 1 });
  const saved = await work.save(student, a.id, draft('An impulse changes momentum.'));
  await work.save(peer, b.id, draft('Private notes'));
  await work.submit(student, a.id, input({ expectedRevision: saved.revision }));
  const close = change('close', 0);
  const closed = await lifecycle(close);
  assert.deepEqual(closed.lifecycle, { state: 'closed', revision: 1, released: true });
  assert.deepEqual((await list(peer))[0].lifecycle, closed.lifecycle);
  assert.deepEqual((await work.read(peer, b.id)).lifecycle, closed.lifecycle);
  await assert.rejects(work.save(peer, b.id, input({ answer: 'new', expectedRevision: 2, step: 'review' })), conflict('assignment_closed'));
  await assert.rejects(work.submit(peer, b.id, input({ expectedRevision: 2 })), conflict('assignment_closed'));
  const edited = await classes.saveAssignment(teacher, id, input({ ...original, title: 'New topic', expectedRevision: 1 }));
  const publish = input({ expectedRevision: edited.revision });
  await assert.rejects(classes.publish(teacher, id, publish), conflict('assignment_closed'));
  const review = await work.saveReview(teacher, a.id, input({ submissionRevision: 1, expectedRevision: 0, feedback: 'Good explanation', points: 8 }));
  const archived = await lifecycle(change('archive', 1));
  assert.deepEqual(await lifecycle(close), closed);
  assert.deepEqual(await list(peer), []);
  await assert.rejects(classes.assignment(peer, id), denied);
  await assert.rejects(work.read(peer, b.id), denied);
  await assert.rejects(work.start(peer, id, input()), denied);
  assert.deepEqual((await list(student))[0].lifecycle, archived.lifecycle);
  assert.equal((await work.read(teacher, a.id)).reviewDraft.feedback, 'Good explanation');
  await work.releaseReview(teacher, a.id, 'graded', input({ submissionRevision: 1, expectedRevision: review.revision }));
  const graded = await work.read(student, a.id);
  assert.equal(graded.history[0].review.points, 8);
  assert.equal(graded.history[0].review.feedback, 'Good explanation');
  assert.deepEqual(graded.lifecycle, { state: 'archived', revision: 2, released: true });
  const restored = await lifecycle(change('restore', 2));
  assert.deepEqual(restored.lifecycle, { state: 'closed', revision: 3, released: true });
  assert.equal((await work.read(peer, b.id)).draft.answer, 'Private notes');
  await assert.rejects(work.adopt(peer, b.id, input({ expectedRevision: 2 })), conflict('assignment_closed'));
  await lifecycle(change('reopen', 3));
  assert.equal((await classes.publish(teacher, id, publish)).assignmentVersion, 2);
  await assert.rejects(lifecycle(change('close', 4)), conflict('revision_conflict'));
  await lifecycle(change('close', 4, 2));
  await assert.rejects(work.adopt(peer, b.id, input({ expectedRevision: 2 })), conflict('assignment_closed'));
  const retained = await work.read(student, a.id);
  assert.deepEqual(retained.history, graded.history);
  assert.equal(retained.assignment.version, 1);
  assert.equal(retained.assignment.dueDate, original.dueDate);
  assert.equal(retained.currentAssignmentVersion, 2);
  await classes.revoke(teacher, classId, student.enrollmentId, input());
  await assert.rejects(work.read(student, a.id), denied);
  await assert.rejects(work.read(teacher, a.id), denied);
});

test('only a released version can change and two simultaneous commands from one teacher have one winner', async t => {
  const { classes, teacher, student, classId, lifecycle } = await setup(t);
  const future = await classes.createAssignment(teacher, classId, input({ ...original, dueDate: null,
    plan: { topic: 'Forces', recipients: [], releaseAt: '2999-01-01T00:00:00.000Z', dueTime: null } }));
  const deny = () => classes.assignmentLifecycle(teacher, future.id, change('archive', 0));
  await assert.rejects(deny(), conflict('assignment_not_released'));
  await classes.publish(teacher, future.id, input({ expectedRevision: 1 }));
  assert.equal((await classes.assignment(teacher, future.id)).lifecycle.released, false);
  await assert.rejects(classes.assignment(student, future.id), denied);
  await assert.rejects(deny(), conflict('assignment_not_released'));
  const commands = [change('close', 0), change('archive', 0)];
  const results = await Promise.allSettled(commands.map(lifecycle));
  const winner = results.findIndex(row => row.status === 'fulfilled');
  assert.notEqual(winner, -1);
  assert.ok(conflict('revision_conflict')(results[1 - winner].reason));
  assert.deepEqual(await lifecycle(commands[winner]), results[winner].value);
});
