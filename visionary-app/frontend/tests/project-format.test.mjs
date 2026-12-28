import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROJECT_HEALTH, PROJECT_STATUSES, latestProjectHealth, localDateKey, milestoneTiming, projectProgress, sortedProjectUpdates, sortedRoadmapMilestones,
} from '../src/lib/projectFormat.js';

test('project progress counts done milestones and rounds percentages', () => {
  assert.deepEqual(projectProgress([{ done: true }, { done: false }, { done: true }]), { done: 2, total: 3, percent: 67 });
  assert.deepEqual(projectProgress([]), { done: 0, total: 0, percent: 0 });
  assert.deepEqual(projectProgress(null), { done: 0, total: 0, percent: 0 });
  assert.deepEqual(PROJECT_STATUSES, ['active', 'paused', 'done']);
  assert.deepEqual(PROJECT_HEALTH, ['on-track', 'at-risk', 'off-track']);
});

test('project updates sort newest first and latest health falls back safely', () => {
  const updates = [
    { id: 'old', health: 'on-track', createdAt: '2026-12-01T10:00:00.000Z' },
    { id: 'bad', health: 'on-track', createdAt: 'not-a-date' },
    { id: 'new', health: 'at-risk', createdAt: '2026-12-21T10:00:00.000Z' },
    { id: 'mid', health: 'off-track', createdAt: '2026-12-10T10:00:00.000Z' },
  ];
  assert.deepEqual(sortedProjectUpdates(updates).map(row => row.id), ['new', 'mid', 'old', 'bad']);
  assert.equal(latestProjectHealth(updates), 'at-risk');
  assert.equal(latestProjectHealth([{ health: 'great', createdAt: '2026-12-21T00:00:00Z' }]), 'on-track');
  assert.equal(latestProjectHealth([]), 'on-track');
  assert.deepEqual(sortedProjectUpdates(null), []);
});

test('roadmap milestones sort by due date with undated items last in original order', () => {
  const milestones = [
    { id: 'a', due: '' },
    { id: 'b', due: '2026-12-20' },
    { id: 'c', due: '2026-11-01' },
    { id: 'd', due: '' },
    { id: 'e', due: '2026-12-20' },
  ];
  assert.deepEqual(sortedRoadmapMilestones(milestones).map(row => row.id), ['c', 'b', 'e', 'a', 'd']);
  assert.deepEqual(sortedRoadmapMilestones(null), []);
});

test('milestone timing labels overdue, today, upcoming, done and missing dates', () => {
  assert.equal(milestoneTiming({ done: true, due: '2020-01-01' }, '2026-12-21'), 'done');
  assert.equal(milestoneTiming({ done: false, due: '2026-12-20' }, '2026-12-21'), 'overdue');
  assert.equal(milestoneTiming({ done: false, due: '2026-12-21' }, '2026-12-21'), 'today');
  assert.equal(milestoneTiming({ done: false, due: '2026-12-22' }, '2026-12-21'), 'upcoming');
  assert.equal(milestoneTiming({ done: false, due: '' }, '2026-12-21'), 'none');
  assert.equal(milestoneTiming({ done: false, due: 'tomorrow' }, '2026-12-21'), 'none');
  assert.equal(localDateKey(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(localDateKey(new Date(Number.NaN)), '');
});
