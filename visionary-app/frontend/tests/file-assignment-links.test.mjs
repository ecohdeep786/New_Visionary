import test from 'node:test';
import assert from 'node:assert/strict';
import { assignmentLinks, fileAssignmentCopy } from '../src/lib/fileAssignmentLinks.js';

const fileId = '15012999-6099-4fd6-a724-63a031c05960';
const scope = { personId: 'teacher', workspaceId: 'workspace', role: 'teacher' };
const assignment = {
  classId: '188de7f3-3439-4320-aa9f-a196edc2d3fa', className: 'Class 9 Mathematics',
  assignmentId: '7e013149-0409-4f7d-a3c1-2fba9c80f569', title: 'Linear equations',
  draft: true, published: false, scheduled: false,
};
const envelope = { version: 1, uid: scope.personId, workspaceId: scope.workspaceId, role: scope.role,
  fileId, items: [assignment], nextAfter: null };

test('File assignment links round trip to the precise assignment without adopting a caller-supplied URL', () => {
  const page = assignmentLinks({ ...envelope, nextAfter: assignment.assignmentId,
    items: [{ ...assignment, to: 'https://example.test', state: { fileReturn: {} } }] }, scope, fileId, null);
  const to = '/dashboard/class/' + assignment.classId + '?tab=assignments&assignment=' + assignment.assignmentId;
  assert.equal(page.nextAfter, assignment.assignmentId);
  assert.deepEqual(page.items, [{ to, status: 'Draft', title: assignment.title, className: assignment.className,
    state: { fileReturn: { scope: JSON.stringify([scope.personId, scope.workspaceId, scope.role]), item: fileId, source: to } } }]);
  assert.deepEqual(assignmentLinks({ ...envelope, items: [] }, scope, fileId, page.nextAfter), { items: [], nextAfter: null });
});

test('File assignment pages reject stale actors and malformed or repeated cursors', () => {
  for (const change of [{ uid: 'another' }, { workspaceId: 'wrong' }, { role: 'learner' }, { version: 2 },
    { fileId: assignment.classId }, { items: null }, { items: [assignment, assignment] }, { nextAfter: assignment.classId }]) {
    assert.throws(() => assignmentLinks({ ...envelope, ...change }, scope, fileId, null));
  }
  for (const change of [{ classId: 'https://example.test/' }, { assignmentId: assignment.assignmentId + '#other' },
    { className: '' }, { title: 'x'.repeat(181) }, { draft: 'true' }, { draft: false }, { scheduled: true }]) {
    assert.throws(() => assignmentLinks({ ...envelope, items: [{ ...assignment, ...change }] }, scope, fileId, null));
  }
  assert.throws(() => assignmentLinks(envelope, scope, fileId, assignment.assignmentId));
  assert.throws(() => assignmentLinks(envelope, { ...scope, role: 'student' }, fileId, null));
});

test('Draft, live and scheduled references have distinct English, Hindi and Bengali status labels', () => {
  for (const [draft, published, scheduled, status] of [[true, false, false, 'Draft'], [false, true, false, 'Published'],
    [true, true, false, 'Published and in draft'], [false, true, true, 'Scheduled'], [true, true, true, 'Scheduled and in draft']]) {
    const row = { ...assignment, draft, published, scheduled };
    assert.equal(assignmentLinks({ ...envelope, items: [row] }, scope, fileId, null).items[0].status, status);
    for (const locale of ['hi', 'bn']) assert.notEqual(fileAssignmentCopy(locale)(status), status);
  }
});
