import assert from 'node:assert/strict';
import test from 'node:test';
import { continuityClient } from '../src/services/continuityClient.js';

const accountId = 'case-account';
const workspaceId = 'case-workspace';
const classId = '00000000-0000-4000-8000-000000000001';
const assignmentId = '00000000-0000-4000-8000-000000000002';
const activityId = '00000000-0000-4000-8000-000000000003';
const visit = '/dashboard/class/' + classId + '?';
const work = { kind: 'CLASSWORK', classId, assignmentId, submissionId: activityId, activityId,
  step: 'revise', title: 'Observation', subtitle: 'Science', updatedAt: '2026-12-08T10:00:00Z',
  route: visit + new URLSearchParams({ assignment: assignmentId, submission: activityId, step: 'revise' }) };
const review = { ...work, kind: 'CLASSROOM_REVIEW', step: 'review',
  route: visit + new URLSearchParams({ tab: 'review', assignment: assignmentId, submission: activityId, step: 'review' }) };
const next = (identity, action, extra = {}) => continuityClient({ accountId, workspaceId, identity },
  () => accountId, async () => ({ version: 1, uid: accountId, workspaceId, stale: false, next: action, secondary: [], ...extra })).next();

test('Home restores the saved learner step and requires an eligible classroom route', async () => {
  const home = await next('student', { ...work, targetWorkspaceId: 'previous-workspace' });
  assert.equal(home.step, 'revise');
  assert.equal(home.targetWorkspaceId, 'previous-workspace');
  assert.equal(home.route, work.route);
  await assert.rejects(next('student', { ...work, route: work.route.replace('revise', 'respond') }), { status: 503 });
  await assert.rejects(next('student', { ...work, targetWorkspaceId: workspaceId }), { status: 503 });
  await assert.rejects(next('teacher', work), { status: 503 });
});

test('Home admits private review links and bounded queues only for the teacher', async () => {
  const teaching = { activeClasses: 1, pendingReviews: 1 };
  assert.deepEqual((await next('teacher', review, { teaching })).teaching, teaching);
  await next('teacher', { ...review, route: review.route.replace('tab=review', 'tab=gradebook') }, { teaching });
  await assert.rejects(next('student', review), { status: 503 });
  await assert.rejects(next('teacher', review, { secondary: [{ ...review, queued: true }] }), { status: 503 });
  await assert.rejects(next('teacher', review, { teaching: { ...teaching, pendingReviews: -1 } }), { status: 503 });
  await assert.rejects(next('teacher', review, { uid: 'switched-account' }), { status: 503 });
});

test('Home keeps the calendar date and admits urgency only for a published assignment', async () => {
  const published = { ...work, kind: 'CLASSROOM_ASSIGNMENT', activityId: assignmentId, submissionId: null, step: 'understand',
    route: visit + new URLSearchParams({ assignment: assignmentId, step: 'understand' }),
    queued: true, dueDate: '2028-02-29', dueSoon: true };
  const confirmed = await next('student', published);
  assert.equal(confirmed.dueDate, published.dueDate);
  assert.equal(confirmed.dueSoon, true);
  await assert.rejects(next('student', { ...published, dueDate: '2027-02-29' }), { status: 503 });
  await assert.rejects(next('student', { ...work, dueDate: published.dueDate, dueSoon: true }), { status: 503 });
});
