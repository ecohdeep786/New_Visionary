import test from 'node:test';
import assert from 'node:assert/strict';
import { assignmentPreview, homeDate } from '../src/lib/homeAgenda.js';

test('Home uses the local calendar day with padded month and day', () => {
  assert.equal(homeDate(new Date(2026, 0, 5, 0, 30)), '2026-01-05');
  assert.equal(homeDate(new Date(2026, 8, 9, 23, 59)), '2026-09-09');
});

test('the nearest published deadline appears once before drafts and old work', () => {
  const drafts = Array.from({ length: 7 }, (_, id) => ({ version: null, id, dueDate: '2026-01-05' }));
  const due = { version: 1, id: 9, dueDate: '2026-01-05' };
  const list = Object.freeze([...drafts, { version: 3, dueDate: '2026-01-01' },
    { version: 1, dueDate: '2026-01-12' }, due]);
  assert.deepEqual(assignmentPreview(list, '2026-01-05'), [due, ...drafts.slice(0, 5)]);
  assert.equal(list[0], drafts[0]);
});

test('a published deadline remains active while a teacher edits a new draft', () => {
  const changed = { version: 2, draftChanged: true, dueDate: '2026-01-04' };
  const next = { version: 1, dueDate: '2026-01-06' };
  const open = { version: 2 };
  const oldDrafts = Array.from({ length: 6 }, () => ({ version: null, dueDate: '2026-01-02' }));
  assert.deepEqual(assignmentPreview([open, next, changed], '2026-01-04'), [changed, next, open]);
  assert.deepEqual(assignmentPreview([...oldDrafts, next, changed], '2026-01-04'), [changed, ...oldDrafts.slice(0, 5)]);
  const earlier = { version: 1, dueDate: '2026-01-03' };
  assert.deepEqual(assignmentPreview([changed, earlier], '2026-01-03'), [earlier, changed]);
  assert.deepEqual(assignmentPreview([open, next, changed], '2026-01-07'), [changed, next, open]);
  assert.deepEqual(assignmentPreview([], '2026-01-04'), []);
});
