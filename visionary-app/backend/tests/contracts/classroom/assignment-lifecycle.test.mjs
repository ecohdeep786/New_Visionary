import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';

const req = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { Prisma } = req('@prisma/client');
const { ClassroomController } = req('./dist/src/classroom/classroom.controller.js');
const { ClassroomService } = req('./dist/src/classroom/classroom.service.js');
const { ClassworkService } = req('./dist/src/classroom/classwork.service.js');
const { scopedSubmission } = req('./dist/src/classroom/classroom-scope.js');
const { assignmentLifecycle } = req('./dist/src/classroom/classroom-contract.js');
const { importDeviceClasswork } = req('./dist/src/migration/device-classwork-transfer.js');
const teacher = { uid: 'teacher', role: 'teacher', workspaceId: 'school' };
const learner = { uid: 'student', role: 'learner', workspaceId: 'personal' };
const classId = randomUUID(), assignmentId = randomUUID(), submissionId = randomUUID();
const command = (action = 'close', expectedRevision = 0, expectedVersion = 2) =>
  ({ version: 1, commandId: randomUUID(), action, expectedRevision, expectedVersion });
const status = code => error => error.getStatus?.() === code;
const conflict = code => error => status(409)(error) && error.getResponse().code === code;

test('the lifecycle endpoint requires an authenticated write and a complete, versioned teacher command', async () => {
  const controller = Object.create(ClassroomController.prototype), calls = [];
  controller.actor = async (_req, workspace, write) => {
    assert.equal(workspace, teacher.workspaceId);
    assert.equal(write, true);
    return teacher;
  };
  controller.classrooms = { assignmentLifecycle: (...args) => calls.push(args) };
  const send = body => controller.assignmentLifecycle({}, teacher.workspaceId, assignmentId, body);
  for (const input of [{ version: 2 }, { commandId: 'old' }, { action: 'open' }, { action: 'delete' },
    { expectedRevision: -1 }, { expectedRevision: 0.5 }, { expectedVersion: 0 }, { expectedVersion: '2' }, { released: true }]) {
    await assert.rejects(send({ ...command(), ...input }), status(400));
  }
  const { version, ...parsed } = command();
  await assert.rejects(send(parsed), status(400));
  await send({ ...parsed, version });
  assert.deepEqual(calls, [[teacher, assignmentId, parsed]]);
});

// Exercise the real scope checks, command digest and transition code. PostgreSQL
// visibility, locking and rollback are covered in assignment-lifecycle.sql.test.mjs.
function fixture({ state = 'open', revision = 0, released = true, version = 2, submitted = false } = {}) {
  const access = { allowed: true, enrolled: true, visible: true, changed: 1 };
  const room = { id: classId, workspace_id: teacher.workspaceId, teacher_uid: teacher.uid, archived: false, created_at: new Date(0) };
  const assignment = { id: assignmentId, classroom_id: classId, lifecycle_state: state, lifecycle_revision: revision,
    current_version: version, released, draft_revision: 3, instructions: 'Keep this draft', practice_questions: [],
    checks: [], materials: [], rubric: [], max_points: 10 };
  const submission = { id: submissionId, classroom_id: classId, assignment_id: assignmentId,
    learner_uid: learner.uid, learner_workspace_id: learner.workspaceId, assignment_version: 1,
    current_revision: submitted ? 1 : 0, state: submitted ? 'returned' : 'draft' };
  const writes = [], reads = [], receipts = new Map();
  const tx = {
    async $queryRaw(strings, ...params) {
      const query = Prisma.sql(strings, ...params);
      const sql = query.sql.replace(/\s+/g, ' ').trim();
      reads.push(sql);
      if (sql.includes(' AS allowed')) return [{ allowed: access.allowed }];
      if (sql.includes(' FROM persons p')) return [teacher, learner];
      if (sql.includes(' FROM workspaces ')) return [teacher, learner].map(({ uid, workspaceId }) => ({ uid, id: workspaceId }));
      if (sql.includes(' FROM workspace_memberships ')) return [];
      if (sql.includes(' FROM classrooms ')) return [room];
      if (sql.startsWith('SELECT assignment_id,version_no,')) return [{ assignment_id: assignmentId,
        version_no: query.values[1], published_at: new Date(0), details: { topic: 'Forces', dueTime: null },
        title: 'Released instructions', checks: [], materials: [], rubric: [], curriculum_link: null }];
      if (sql.includes(' FROM submission_revisions ')) return [];
      if (sql.includes(' FROM classwork_drafts ')) return [{ answer: 'Private draft', step: 'review', revision: 3, updated_at: new Date(0) }];
      if (sql.includes(' FROM assignments ')) {
        if (sql.includes(' FROM classroom_enrollments ') && !access.visible) return [];
        return [{ ...assignment }];
      }
      if (sql.includes(' FROM classroom_enrollments ')) return access.enrolled ? [{ id: 'enrolled' }] : [];
      if (sql.includes(' FROM submissions ')) return [submission];
      if (sql.includes(' FROM assignment_versions ')) return [];
      if (sql.includes(' FROM classroom_commands ')) return [receipts.get(query.values[2])].filter(Boolean);
      throw Error('Unexpected read ' + sql);
    },
    async $executeRaw(strings, ...params) {
      const query = Prisma.sql(strings, ...params);
      if (query.sql.includes('INSERT INTO classroom_commands')) {
        const [, , id, request_digest, receipt] = query.values;
        receipts.set(id, { request_digest, receipt: JSON.parse(receipt) });
      } else {
        assert.match(query.sql, /UPDATE assignments/);
        writes.push(query);
        return access.changed;
      }
      return 1;
    },
  };
  const db = { transaction: run => run(tx) };
  const service = new ClassroomService(db);
  const run = (input, actor = teacher) => service.assignmentLifecycle(actor, assignmentId, assignmentLifecycle(input));
  return { access, room, assignment, tx, run, reads, writes, receipts, service, work: new ClassworkService(db) };
}

test('only the five permitted transitions commit a lifecycle change and a reusable receipt', async () => {
  const allowed = { open: { close: 'closed', archive: 'archived' },
    closed: { archive: 'archived', reopen: 'open' }, archived: { restore: 'closed' } };
  for (const [state, transitions] of Object.entries(allowed)) {
    for (const action of ['close', 'archive', 'restore', 'reopen']) {
      const revision = state === 'open' ? 0 : 3;
      const { run, reads, writes, receipts, assignment } = fixture({ state, revision });
      const input = command(action, revision), next = transitions[action];
      if (!next) {
        await assert.rejects(run(input), conflict('assignment_lifecycle_changed'));
        assert.equal(writes.length + receipts.size, 0);
        continue;
      }
      const result = await run(input);
      assert.deepEqual(result, { version: 1, ...teacher, assignmentId, commandId: input.commandId,
        lifecycle: { state: next, revision: revision + 1, released: true } });
      assert.ok(reads.some(sql => sql.includes('FROM classrooms ') && sql.includes('FOR UPDATE')));
      assert.ok(reads.some(sql => sql.includes('FROM workspaces ') && sql.includes('FOR SHARE')));
      assert.match(writes[0].sql, /SET lifecycle_state=\?,\s*lifecycle_revision=lifecycle_revision\+1\s+WHERE/);
      assert.ok(writes[0].sql.includes('statement_timestamp()'));
      assert.deepEqual(writes[0].values, [next, assignmentId, classId, state, revision, input.expectedVersion]);
      Object.assign(assignment, { lifecycle_state: next, lifecycle_revision: revision + 1 });
      assert.deepEqual(await run(input), result);
      await assert.rejects(run({ ...input, expectedVersion: 3 }), conflict('command_conflict'));
      assert.equal(writes.length, 1);
      assert.equal(receipts.size, 1);
    }
  }
});

test('unpublished, scheduled and stale commands write nothing, and replay requires current teacher authority', async () => {
  for (const opts of [{ version: 0, released: false }, { released: false }, { revision: 1 }, { version: 3 }]) {
    const { run, receipts, writes } = fixture(opts);
    await assert.rejects(run(command()), conflict(opts.released === false ? 'assignment_not_released' : 'revision_conflict'));
    assert.equal(writes.length + receipts.size, 0);
  }
  const lostRace = fixture();
  lostRace.access.changed = 0;
  await assert.rejects(lostRace.run(command()), conflict('revision_conflict'));
  assert.equal(lostRace.receipts.size, 0);
  const { run, room, access, writes } = fixture(), input = command();
  await run(input);
  assert.throws(() => run(input, learner), status(404));
  await assert.rejects(run(input, { ...teacher, uid: 'other' }), status(404));
  await assert.rejects(run(input, { ...teacher, workspaceId: 'other' }), status(404));
  access.allowed = false;
  await assert.rejects(run(input), status(404));
  access.allowed = true;
  room.archived = true;
  await assert.rejects(run(input), status(404));
  assert.equal(writes.length, 1);
});

test('the list, assignment and submission show the same lifecycle while keeping an earlier draft readable', async () => {
  const { service, work, reads } = fixture({ state: 'closed', revision: 3 });
  const lesson = await service.assignment(learner, assignmentId);
  const list = await service.detail(learner, classId, null);
  const response = await work.read(learner, submissionId);
  const expected = { state: 'closed', revision: 3, released: true };
  for (const view of [lesson, list.assignments[0], response]) assert.deepEqual(view.lifecycle, expected);
  assert.equal(lesson.draft, undefined);
  assert.equal(lesson.published.version, 1);
  assert.equal(response.assignment.version, 1);
  assert.equal(response.currentAssignmentVersion, 2);
  assert.equal(response.draft.answer, 'Private draft');
  const admissions = reads.filter(sql => sql.includes('FROM assignments a') && sql.includes('jsonb_exists'));
  assert.equal(admissions.length, 3);
  for (const sql of admissions) {
    assert.match(sql, /e\.status='active' AND e\.revoked_at IS NULL/);
    assert.match(sql, /a\.lifecycle_state='archived'.*retained\.learner_uid=e\.learner_uid/);
    assert.match(sql, /retained\.learner_workspace_id=e\.learner_workspace_id AND retained\.current_revision>0/);
  }
});

test('closing blocks new and earlier-version responses and replacement publication, while preserving private study and reviews', async () => {
  for (const state of ['closed', 'archived']) {
    const { work, tx, service, receipts, writes, access } = fixture({ state, submitted: true });
    const input = { commandId: randomUUID(), expectedRevision: 3 };
    for (const attempt of [
      () => work.start(learner, assignmentId, input),
      () => work.save(learner, submissionId, { ...input, answer: 'Draft', step: 'revise' }),
      () => work.adopt(learner, submissionId, input),
      () => work.submit(learner, submissionId, input),
      () => importDeviceClasswork(tx, learner, { id: submissionId }, { id: assignmentId, classId, assignmentVersion: 2 }),
      () => service.publish(teacher, assignmentId, input),
    ]) await assert.rejects(attempt(), conflict('assignment_closed'));
    assert.equal((await scopedSubmission(tx, learner, submissionId, 'study')).submission.current_revision, 1);
    assert.equal((await scopedSubmission(tx, teacher, submissionId, true)).submission.current_revision, 1);
    access.visible = false;
    await assert.rejects(scopedSubmission(tx, learner, submissionId, false), status(404));
    await assert.rejects(scopedSubmission(tx, learner, submissionId, 'study'), status(404));
    access.enrolled = false;
    await assert.rejects(scopedSubmission(tx, teacher, submissionId, true), status(404));
    assert.equal(writes.length + receipts.size, 0);
  }
});
