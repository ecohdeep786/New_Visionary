import assert from 'node:assert/strict';
import test from 'node:test';
import { joinList, reviewSelection, sameReview } from '../src/components/dashboard/joinSelection.js';

const scope = { personId: 'teacher', workspaceId: 'school', role: 'teacher' };
const classId = crypto.randomUUID();
const ids = Array.from({ length: 501 }, () => crypto.randomUUID()).sort();
const [a, b] = ids;
const row = enrollmentId => ({ enrollmentId, name: 'Sam', device: 'phone', photo: null, requestedAt: '2026-12-24T10:00:00Z' });
function pages(count, more = false) {
  const pages = [], pageParams = [];
  for (let i = 0; i < count; i += 20) {
    const items = ids.slice(i, Math.min(count, i + 20)).map(row);
    pageParams.push(pages.at(-1)?.nextAfter ?? null);
    pages.push({ version: 1, uid: scope.personId, workspaceId: scope.workspaceId, classId, role: scope.role,
      approvalMode: 'reviewed_ids', items, nextAfter: more || i + 20 < count ? items.at(-1).enrollmentId : null });
  }
  return { isSuccess: true, hasNextPage: more, data: { pages, pageParams } };
}
const list = requests => joinList(scope, classId, requests);

test('only checked visible requests can reach review, even with matching names and an unloaded page', () => {
  const first = list(pages(20, true));
  assert.equal(first.more, true);
  for (const invalid of [[], [a, a], [ids[20]], [a, ids[20]], ['unknown']]) assert.equal(reviewSelection(first, invalid), null);
  assert.deepEqual(reviewSelection(first, [b]).ids, [b]);
  const review = reviewSelection(first, [b, a]);
  assert.deepEqual(review.ids, [a, b]);
  assert.ok([review, review.rows, review.ids, ...review.rows].every(Object.isFrozen));
  assert.ok(sameReview(review, list(pages(21))));
  assert.equal(review.rows.length, 2);
  assert.equal(sameReview(reviewSelection(first, ids.slice(0, 20)), list(pages(21))), true);
  const full = list(pages(500, true));
  assert.equal(full.more, false);
  assert.equal(reviewSelection(full, ids), null);
  assert.equal(reviewSelection(full, ids.slice(0, 500)).ids.length, 500);
  assert.deepEqual(list(pages(501)).rows, []);
});

test('a selected identity or displayed detail changing cancels confirmation without absorbing a replacement', () => {
  const review = reviewSelection(list(pages(2)), [a]);
  for (const change of [{ name: 'Renamed' }, { device: 'tablet' }, { photo: 'other' }, { requestedAt: '2026-12-23T10:00:00Z' }]) {
    const next = pages(2);
    Object.assign(next.data.pages[0].items[0], change);
    assert.equal(sameReview(review, list(next)), false);
  }
  const replaced = pages(2);
  replaced.data.pages[0].items = ids.slice(1, 3).map(row);
  assert.equal(sameReview(review, list(replaced)), false);
  assert.equal(sameReview(review, { ...list(pages(2)), scopeKey: 'another class' }), false);
});

test('missing, unknown or mixed approval modes leave authorized requests readable with no decision', () => {
  for (const mode of [undefined, 'all', null]) {
    const next = pages(21);
    next.data.pages[1].approvalMode = mode;
    const view = list(next);
    assert.equal(view.mode, 'readOnly');
    assert.equal(view.rows.length, 21);
    assert.equal(reviewSelection(view, [a]), null);
  }
});

test('a broken chain or unauthorized page hides the entire list', () => {
  for (const change of [{ version: 2 }, { uid: 'another' }, { role: 'learner' }, { workspaceId: 'other' },
    { classId: a }, { items: [row(b)] }, { items: [row(ids[22]), row(ids[21])] }, { nextAfter: b }, { items: [row('bad')] }]) {
    const next = pages(21);
    Object.assign(next.data.pages[1], change);
    assert.deepEqual(list(next).rows, []);
  }
  const next = pages(21);
  next.data.pageParams[1] = b;
  assert.deepEqual(list(next).rows, []);
  for (const flags of [{ isPaused: true }, { isError: true }, { isSuccess: false }, { hasNextPage: true }]) {
    assert.deepEqual(list({ ...pages(21), ...flags }).rows, []);
  }
  assert.deepEqual(joinList({ ...scope, role: 'student' }, classId, pages(2)).rows, []);
});
