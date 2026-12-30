import assert from 'node:assert/strict';
import test from 'node:test';
import { activeClasswork, classroomClient } from '../src/services/classroomClient.js';

const [classId, assignmentId, commandId] = Array.from({ length: 3 }, () => crypto.randomUUID());
const scope = { personId: 't', workspaceId: 'personal', role: 'teacher' };
const envelope = { version: 1, uid: scope.personId, workspaceId: scope.workspaceId, role: scope.role };
const adapter = (request, role = 'teacher', active = () => true) =>
  classroomClient({ ...scope, role }, active, () => scope.personId, request);
const command = { commandId, action: 'restore', expectedRevision: 4, expectedVersion: 2 };
const lifecycle = { state: 'closed', revision: 5, released: true };
const receipt = { ...envelope, assignmentId, commandId, lifecycle };

test('Home and upcoming work never ask for an unavailable response', () => {
  assert.equal(activeClasswork({ state: 'returned' }), true);
  assert.equal(activeClasswork({ state: 'draft', lifecycle: { ...lifecycle, state: 'open' } }), true);
  for (const item of [{ state: 'returned', lifecycle }, { state: 'draft', lifecycle: { ...lifecycle, state: 'archived' } },
    { lifecycle: { ...lifecycle, state: 'open', released: false } }, { state: 'submitted' }, { state: 'graded' },
    { workMark: 'excused' }]) assert.equal(activeClasswork(item), false);
});

test('each manual action targets the reviewed version and exact lifecycle revision', async () => {
  for (const [action, state] of Object.entries({ close: 'closed', archive: 'archived', restore: 'closed', reopen: 'open' })) {
    const payload = { ...command, action };
    const client = adapter(async (path, options) => {
      assert.equal(path, '/workspaces/personal/assignments/' + assignmentId + '/lifecycle');
      assert.equal(options.method, 'POST');
      assert.deepEqual(options.body, { version: 1, ...payload });
      options.beforeSend();
      return { ...receipt, lifecycle: { ...lifecycle, state } };
    });
    const result = await client.changeAssignmentLifecycle(assignmentId, payload);
    assert.equal(result.lifecycle.state, state);
    assert.equal(result.lifecycle.revision, 5);
  }
});

test('unknown actions, old scope, learner writes and invalid command revisions never reach transport', async () => {
  const never = () => assert.fail('unexpected network request');
  for (const client of [adapter(never, 'student'), adapter(never, 'professional'), adapter(never, 'teacher', () => false)]) {
    await assert.rejects(client.changeAssignmentLifecycle(assignmentId, command), { status: 404 });
  }
  for (const patch of [{ action: 'publish' }, { action: 'constructor' }, { action: ['restore'] },
    { commandId: '' }, { expectedRevision: -1 }, { expectedRevision: 2.5 }, { expectedVersion: 0 }]) {
    await assert.rejects(adapter(never).changeAssignmentLifecycle(assignmentId, { ...command, ...patch }), { status: 404 });
  }
});

test('restore never confirms a reopened assignment, stale receipt, unreleased work or foreign response', async () => {
  for (const patch of [{ commandId: classId }, { assignmentId: classId }, { workspaceId: 'elsewhere' },
    { role: 'learner' }, { uid: 'other' }, { lifecycle: null }, { lifecycle: { ...lifecycle, state: 'open' } },
    { lifecycle: { ...lifecycle, revision: 4 } }, { lifecycle: { ...lifecycle, released: false } }]) {
    const client = adapter(async () => ({ ...receipt, ...patch }));
    await assert.rejects(client.changeAssignmentLifecycle(assignmentId, command), { status: 503 });
  }
  let current = true;
  const client = adapter(async () => { current = false; return receipt; }, 'teacher', () => current);
  await assert.rejects(client.changeAssignmentLifecycle(assignmentId, command), { status: 404 });
});

test('legacy assignments remain readable while inconsistent lifecycle data fails closed', async () => {
  const classroom = { classId, name: 'Math', subject: '', teacherName: 'Teacher', teacherDevice: 'laptop',
    createdAt: '2026-01-02T00:00:00Z', joinCode: '12345678' };
  const item = { assignmentId, title: 'Symmetry', dueDate: null, version: 2, draftChanged: false };
  const read = patch => adapter(async () => ({ ...envelope, classroom, learnerCount: 2, nextAfter: null,
    assignments: [{ ...item, ...patch }] })).detail(classId);
  assert.equal((await read({})).assignments[0].lifecycle, undefined);
  assert.deepEqual((await read({ lifecycle })).assignments[0].lifecycle, lifecycle);
  for (const value of [null, { ...lifecycle, revision: -1 }, { ...lifecycle, state: 'draft' },
    { ...lifecycle, released: 'false' }, { ...lifecycle, released: false }]) {
    await assert.rejects(read({ lifecycle: value }), { status: 503 });
  }
  await assert.rejects(read({ version: null, lifecycle }), { status: 503 });
});
