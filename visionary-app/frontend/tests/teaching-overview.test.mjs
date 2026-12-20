import test from 'node:test';
import assert from 'node:assert/strict';
import { classroomClient, classroomLink, classroomSelection, loadClassroomPage, reviewParams } from '../src/services/classroomClient.js';
import { classroomCopy } from '../src/lib/classroomCopy.js';

const classId = '643e9d69-aa8c-44d2-a230-720fbd59eabc';
const assignmentId = '14c4451f-ab57-4c8c-9b9e-34dc24252be4';
const selection = params => classroomSelection(new URL(classroomLink(classId, params), 'https://example.com').searchParams);

test('Overview is a teacher view and never fetches classmates for a learner', async () => {
  const view = selection({ tab: 'overview' });
  assert.equal(view.tab, 'overview');
  const student = { detail: async () => ({ role: 'learner' }) };
  await assert.rejects(loadClassroomPage(student, classId, view), { status: 404 });
  assert.equal(selection({}).tab, 'assignments');
  assert.equal(selection({ tab: 'unknown' }).tab, 'assignments');
});

test('an overview assignment opens in the same class and review links retain the assignment filter', async () => {
  const client = {
    detail: async () => ({ role: 'teacher', classroom: { classId } }),
    list: async () => ({ items: [{ classId, name: 'Mechanics' }] }),
    assignment: async id => ({ assignmentId: id, classroom: { classId } }),
    reviewQueue: async (id, filters) => ({ id, filters }),
  };
  const view = await loadClassroomPage(client, classId, selection({ tab: 'overview', assignment: assignmentId }));
  assert.equal(view.assignment.assignmentId, assignmentId);
  const reviews = await loadClassroomPage(client, classId, selection({ tab: 'review', filterAssignment: assignmentId }));
  assert.equal(reviews.queue.filters.assignmentId, assignmentId);
  client.assignment = async () => ({ assignmentId, classroom: { classId: 'different-class' } });
  await assert.rejects(loadClassroomPage(client, classId, selection({ tab: 'overview', assignment: assignmentId })), { status: 404 });
});

test('reviewed work retains assignment and learner filters and rejects a mismatched response', async () => {
  const params = { tab: 'review', filterAssignment: assignmentId, reviewed: '1', learner: classId };
  const { reviewFilters } = selection(params);
  assert.deepEqual({ tab: 'review', ...reviewParams(reviewFilters) }, params);
  assert.equal(selection({ tab: 'review' }).reviewFilters.reviewed, false);
  const scope = { personId: 't', workspaceId: 'w', role: 'teacher' };
  const row = { submissionId: classId, assignmentId, enrollmentId: classId, learnerName: 'Mila',
    title: 'Fields', revision: 1, submittedAt: '2026-12-19T01:00:00.000Z', hasDraft: false, state: 'graded' };
  const response = { version: 1, uid: 't', workspaceId: 'w', role: 'teacher', classId, reviewed: true, nextAfter: null,
    assignment: { assignmentId, title: 'Fields' }, learner: { enrollmentId: classId, name: 'Mila' }, items: [row] };
  const client = classroomClient(scope, () => true, () => 't', async path => {
    assert.equal(new URL(path, 'https://example.com').searchParams.get('reviewed'), '1');
    return response;
  });
  await client.reviewQueue(classId, reviewFilters);
  row.state = 'returned';
  await client.reviewQueue(classId, reviewFilters);
  row.state = 'submitted';
  await assert.rejects(client.reviewQueue(classId, reviewFilters), { status: 503 });
  response.items = [];
  response.reviewed = false;
  await assert.rejects(client.reviewQueue(classId, reviewFilters), { status: 503 });
});

test('the teacher overview and gradebook labels are localized', () => {
  for (const language of ['hi', 'bn']) {
    const t = classroomCopy(language);
    for (const key of ['Overview', 'Back to overview', 'Class access', 'Published assignments',
      'Assignment drafts', 'Open assignments', 'Sort by learner', 'Sort by assignment', 'To review', 'Reviewed', 'Clear filters']) {
      assert.notEqual(t(key), key);
    }
  }
});
