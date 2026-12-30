import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import test from 'node:test';

const req = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { Prisma } = req('@prisma/client');
const { joinApproval } = req('./dist/src/classroom/classroom-contract.js');
const { ClassroomController } = req('./dist/src/classroom/classroom.controller.js');
const { ClassroomService } = req('./dist/src/classroom/classroom.service.js');
const scope = req('./dist/src/classroom/classroom-scope.js');
const { productJson } = req('./dist/src/platform/product-json.js');
const teacher = { uid: 'teacher', role: 'teacher', workspaceId: randomUUID() };
const learner = { ...teacher, role: 'learner' };
const classId = randomUUID();
const commandId = randomUUID();
const ids = Array.from({ length: 501 }, () => randomUUID()).sort();
const [a, b] = ids;
const command = enrollmentIds => ({ version: 1, commandId, enrollmentIds });
const status = code => error => error.getStatus?.() === code;

test('only an explicit group of 1–500 different enrollment IDs can be reviewed', () => {
  const input = joinApproval(command([b, a]));
  assert.deepEqual(input.enrollmentIds, [a, b]);
  assert.ok(Object.isFrozen(input.enrollmentIds));
  const max = command(ids.slice(0, 500));
  assert.equal(joinApproval(max).enrollmentIds.length, 500);
  assert.ok(Buffer.byteLength(JSON.stringify(max)) <= 24 * 1024);
  for (const list of [undefined, [], [a, a], ['bad'], ids]) assert.throws(() => joinApproval(command(list)), status(400));
});

test('the controller rejects the old class-wide body before entering the service', async () => {
  const calls = [];
  const controller = Object.create(ClassroomController.prototype);
  controller.actor = async () => teacher;
  controller.classrooms = { approveJoinRequests: (...args) => calls.push(args) };
  const send = body => controller.approveJoinRequests({}, teacher.workspaceId, classId, body);
  for (const body of [{ version: 1, commandId }, { ...command([a]), extra: true }, { ...command([a]), version: 2 }]) {
    await assert.rejects(send(body), status(400));
  }
  assert.equal(calls.length, 0);
  await send(command([b, a]));
  assert.deepEqual(calls, [[teacher, classId, { commandId, enrollmentIds: [a, b] }]]);
});

test('the enrollment endpoint retains the 24 KiB product JSON limit', async () => {
  const body = Buffer.from(JSON.stringify(command([a])).padEnd(24 * 1024 + 1));
  const stream = Object.assign(Readable.from([body]), {
    method: 'POST', path: '/api/workspaces/school/classes/' + classId + '/join-requests',
    headers: { 'content-type': 'application/json', 'content-length': String(body.length) },
  });
  const error = await new Promise(resolve => productJson(stream, {}, resolve));
  assert.equal(error.status, 413);
});

// Exercise the real service and command replay logic. No database is connected.
// Capturing the bound statement proves its target, not PostgreSQL rollback.
test('KAN-93 an adult teacher profile and active workspace do not authorize a class without independent approval', async () => {
  const calls = [];
  const tx = {
    async $queryRaw(parts, ...args) {
      const query = Prisma.sql(parts, ...args);
      const sql = query.sql.trim();
      if (sql.includes('classroom_teacher_approvals')) {
        calls.push(query.values);
        return [{ allowed: false }];
      }
      if (sql.startsWith('SELECT p.uid') || sql.startsWith('SELECT uid FROM workspaces')) return [{ uid: teacher.uid }];
      if (sql.includes('AS allowed')) return [{ allowed: true }];
      if (sql.includes('workspace_memberships')) return [];
      throw Error('Unverified teacher reached classroom data');
    },
  };
  const service = new ClassroomService({ transaction: run => run(tx) });
  await assert.rejects(service.create(teacher, { commandId, name: 'Science', subject: 'Light' }), status(404));
  assert.deepEqual(calls, [[teacher.uid, teacher.workspaceId]]);
});

test('KAN-93 withdrawal during an approval prevents the command receipt from being committed', async () => {
  let performed = false, recorded = false;
  const tx = {
    async $queryRaw(parts, ...args) {
      const query = Prisma.sql(parts, ...args);
      if (query.sql.includes('classroom_commands')) return [];
      assert.match(query.sql, /classroom_teacher_approvals/);
      assert.deepEqual(query.values, [teacher.uid, teacher.workspaceId]);
      return [{ allowed: !performed }];
    },
    async $executeRaw() { recorded = true; },
  };
  await assert.rejects(scope.classroomCommand(tx, teacher, 'approve_join_requests', classId, command([a]), async () => {
    performed = true;
    return { id: classId };
  }), status(404));
  assert.equal(performed, true);
  assert.equal(recorded, false);
});

function harness(t, count = 1) {
  const updates = [], receipts = [];
  t.mock.method(scope, 'scopedClassroom', async (_tx, actor, id) => {
    assert.equal(actor, teacher);
    assert.equal(id, classId);
  });
  const tx = {
    async $queryRaw(parts, ...args) {
      if (Prisma.sql(parts, ...args).sql.includes('classroom_teacher_approvals')) return [{ allowed: true }];
      if (parts[0].includes('classroom_commands')) return receipts;
      return [];
    },
    async $executeRaw(parts, ...values) {
      if (parts[0].includes('INSERT INTO classroom_commands')) {
        receipts.push({ request_digest: values[3], receipt: JSON.parse(values[4]) });
        return 1;
      }
      updates.push(Prisma.sql(parts, ...values));
      return count;
    },
  };
  const service = new ClassroomService({ transaction: run => run(tx) });
  const approve = selected => service.approveJoinRequests(teacher, classId, joinApproval(command(selected)));
  return { service, updates, receipts, approve };
}

test('every teacher page advertises reviewed approvals, including empty pages', async t => {
  const { service } = harness(t);
  assert.throws(() => service.joinRequests(learner, classId, null), status(404));
  assert.throws(() => service.approveJoinRequests(learner, classId, command([a])), status(404));
  for (const cursor of [null, a]) {
    const page = await service.joinRequests(teacher, classId, cursor);
    assert.equal(page.approvalMode, 'reviewed_ids');
    assert.deepEqual(page.items, []);
  }
});

test('only A is targeted, an identical command replays and a changed audience conflicts', async t => {
  const { approve, updates, receipts } = harness(t);
  const first = await approve([a]);
  assert.equal(first.approved, 1);
  assert.equal(first.state, 'joined');
  assert.deepEqual(await approve([a]), first);
  await assert.rejects(approve([b]), e => status(409)(e) && e.getResponse().code === 'command_conflict');
  assert.equal(updates.length, 1);
  assert.equal(receipts.length, 1);
  assert.match(updates[0].sql, /e\.classroom_id=\?::uuid AND e\.status='pending' AND e\.revoked_at IS NULL/);
  assert.match(updates[0].sql, /AND e\.id IN \(\?::uuid\)/);
  assert.deepEqual(updates[0].values, [classId, a]);
});

test('a group with a stale request throws inside the transaction before storing a receipt', async t => {
  const { approve, receipts } = harness(t);
  await assert.rejects(approve([a, b]), e => status(409)(e) && e.getResponse().code === 'join_requests_changed');
  assert.deepEqual(receipts, []);
});
