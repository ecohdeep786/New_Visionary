const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { analyticsCommand, analyticsQuery, initialAnalyticsPosition } =
  require('../upstream/backend/dist/src/organization/organization-analytics.contract.js');
const invalid = error => error.getStatus?.() === 400;
const base = { version: 1, commandId: randomUUID(), expectedRevision: 0 };

test('analytics capture accepts only supported fixed periods and organization sources', () => {
  const filters = { period: 7, source: 'curriculum', cohortId: randomUUID() };
  const body = { ...base, action: 'capture', filters };
  assert.deepEqual(analyticsCommand(body).filters, filters);
  for (const input of [{ ...filters, period: 8 }, { ...filters, source: 'personal' },
    { ...filters, cohortId: 'external' }, { ...filters, uid: 'somebody' }]) {
    assert.throws(() => analyticsCommand({ ...body, filters: input }), invalid);
  }
  assert.throws(() => analyticsCommand({ ...body, expectedRevision: -1 }), invalid);
});

test('day cursor requires a calendar date and pinned activity snapshot', () => {
  const snapshotId = randomUUID();
  assert.equal(analyticsQuery({}).position, null);
  const view = { ...initialAnalyticsPosition, snapshotId, detail: 'activity', activityAfter: '2026-12-08' };
  assert.deepEqual(analyticsCommand({ ...base, action: 'position', position: view }).position, view);
  assert.throws(() => analyticsCommand({ ...base, action: 'position', position: { ...view, activityAfter: '2026-02-30' } }), invalid);
  assert.throws(() => analyticsQuery({ snapshotId, activityAfter: '2026-12-08' }), invalid);
  assert.throws(() => analyticsQuery({ period: '7', source: 'all' }), invalid);
  assert.equal(analyticsQuery({ snapshotId, period: '7', source: 'all', detail: 'summary' }).filters.period, 7);
});
