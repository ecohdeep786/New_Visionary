import assert from 'node:assert/strict';
import test from 'node:test';
import { continuityClient, homeReviewLinks } from '../src/services/continuityClient.js';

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

test('Teacher Home groups repeated submissions into the matching review queue while keeping other links direct', () => {
  const another = { ...review, assignmentId: activityId, route: '/other' };
  const result = homeReviewLinks([review, another, { ...review, route: '/second' }, work]);
  assert.equal(result.length, 2);
  assert.equal(result[0].route, visit + 'tab=review&filterAssignment=' + assignmentId);
  assert.equal(result[0].grouped, true);
  assert.equal(result[1].route, '/other');
  assert.equal(homeReviewLinks([review])[0].route, review.route);
});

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

test('Home preserves the workspace on a private continuation and rejects a foreign summary link', async () => {
  const targetWorkspaceId = 'previous-workspace';
  const updatedAt = work.updatedAt;
  const records = [
    { kind: 'LEARN', step: 'check', route: '/dashboard/learn?' + new URLSearchParams({ session: activityId, step: 'check' }) },
    { kind: 'PRACTICE', step: 'review', route: '/dashboard/learn?' + new URLSearchParams({ session: activityId, step: 'review' }) },
    { kind: 'CURRICULUM', subtitle: 'Science › Biology', route: '/dashboard/learn?' + new URLSearchParams({ node: activityId }) },
    { kind: 'ASK', step: 'composer', route: '/dashboard/ask?' + new URLSearchParams({ conversation: activityId }) },
    { kind: 'CAREER', step: 'review', route: '/dashboard/career?' + new URLSearchParams({ goal: activityId, step: 'review' }) },
  ];
  for (const record of records) {
    const identity = record.kind === 'CAREER' ? 'professional' : 'student';
    const action = { ...record, title: 'Saved activity', activityId, updatedAt, targetWorkspaceId };
    const restored = await next(identity, action);
    assert.equal(restored.targetWorkspaceId, targetWorkspaceId);
    assert.equal(restored.activityId, activityId, record.kind + ' retains its verified activity identity');
    assert.equal(restored.route, record.route);
    await assert.rejects(next(identity, { ...action, targetWorkspaceId: workspaceId }), { status: 503 });
    await assert.rejects(next(identity, { ...action, route: record.route + '&unexpected=1' }), { status: 503 });
    if (record.kind === 'CAREER') await assert.rejects(next(identity, action, { career: action }), { status: 503 });
  }
});

test('Family Home confirms the child, report period, exact section and saved question together', async () => {
  const report = { kind: 'FAMILY_REPORT', activityId: assignmentId, linkId: classId, questionId: activityId,
    title: 'Jamie', step: 'practice', saved: true, updatedAt: null, period: { from: '2026-12-01', to: '2026-12-07' },
    route: '/dashboard/reports?' + new URLSearchParams({ child: classId, period: assignmentId, section: 'practice', question: activityId }) };
  const restored = await next('parent', report);
  assert.equal(restored.route, report.route);
  assert.equal(restored.updatedAt, null);
  assert.equal((await next('parent', { ...report, title: 'a'.repeat(240) })).title.length, 240);
  await assert.rejects(next('parent', { ...report, route: report.route.replace('practice', 'updates') }), { status: 503 });
  await assert.rejects(next('parent', { ...report, saved: false }), { status: 503 });
  await assert.rejects(next('parent', { ...report, period: { ...report.period, from: '2026-12-32' } }), { status: 503 });
  await assert.rejects(next('parent', { ...report, targetWorkspaceId: 'other-workspace' }), { status: 503 });
  await assert.rejects(next('student', report), { status: 503 });
});

test('Organization Home confirms the editor anchor and summaries only for its own role', async () => {
  const draft = { kind: 'ORGANIZATION_DRAFT', step: 'cohort', activityId: null, title: 'Cohort draft',
    route: '/dashboard/cohorts#cohort-editor-title', updatedAt: '2026-12-09T10:00:00Z', targetWorkspaceId: 'approved-workspace' };
  const organization = { unread: 0, seatPending: false };
  const home = await next('organization', draft, { organization });
  assert.equal(home.route, draft.route);
  assert.equal(home.targetWorkspaceId, draft.targetWorkspaceId);
  assert.deepEqual(home.organization, organization);
  await assert.rejects(next('organization', { ...draft, route: '/dashboard/subscription?section=seats#plan-seats' }), { status: 503 });
  await assert.rejects(next('organization', { ...draft, targetWorkspaceId: workspaceId }), { status: 503 });
  await assert.rejects(next('organization', draft, { organization: { ...organization, unread: -1 } }), { status: 503 });
  await assert.rejects(next('organization', draft, { organization: { unread: 1, seatPending: 'yes' } }), { status: 503 });
  await assert.rejects(next('parent', draft), { status: 503 });
  await assert.rejects(next('student', work, { organization }), { status: 503 });
});
