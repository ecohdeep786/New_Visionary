import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatchFileBatch, restartFileBatch } from '../src/lib/fileBatch.js';
import { canMoveFile, forbiddenDestinations, planFileMoves, prepareFileMoves, reviewFileMoves } from '../src/lib/fileMoveReview.js';

const folder = (name, parentId = null) => ({
  id: crypto.randomUUID(), name, parentId, updatedAt: '2026-12-20T12:00:00.000Z', capability: 'owner', kind: 'folder',
});
const target = folder('Reviewed exercises');
const review = item => ({
  itemId: item.id, parentId: target.id, expectedUpdatedAt: item.updatedAt, audience: 'a'.repeat(64),
  sourceAudience: 'c'.repeat(64), shortcutCount: 0, suspendedCount: 0, classworkCount: 0, itemCount: 1,
  people: [{ recipientEmail: 'student@example.test', direct: true, viaLink: false, before: null, after: 'viewer', includesRoot: true, itemCount: 1 }],
  links: { before: 0, after: 0, retained: 0, gained: 0, lost: 0 },
});
const files = ['Unit A', 'Unit B', 'Unit C'].map(name => folder(name));
const run = (client, plan) => dispatchFileBatch(client, plan, new AbortController().signal, () => {});

test('multi-move preserves selected subtrees and existing destinations and excludes cycles', () => {
  const child = folder('Nested', files[0].id);
  const leaf = { ...folder('Notes', child.id), kind: 'file' };
  const present = folder('In place', target.id);
  const folders = [...files, child, target, present];
  const byId = new Map(folders.map(row => [row.id, row]));
  const selection = [files[0], files[1], files[0], present, leaf];
  const plan = planFileMoves(selection, byId, target.id);
  assert.deepEqual(plan.targets, files.slice(0, 2));
  assert.deepEqual(plan.included, [leaf]);
  assert.deepEqual(plan.unchanged, [present]);
  assert.deepEqual(forbiddenDestinations(folders, selection, 'move'), new Set([files[0].id, files[1].id, child.id, present.id]));
  assert.equal(planFileMoves(selection, new Map(), target.id), null);
  assert.equal(canMoveFile({ ...leaf, shared: true }), false);
  assert.equal(canMoveFile({ ...leaf, capability: 'viewer' }), false);
  assert.equal(canMoveFile({ ...leaf, trashedAt: '2026-12-20' }), false);
});

test('consent cannot be reused across a stale, mismatched, missing or duplicated multi-move selection', () => {
  const reviews = files.map(review);
  for (const invalid of [[], [...reviews].reverse(), reviews.map(row => ({ ...row, parentId: null })),
    reviews.map(row => ({ ...row, expectedUpdatedAt: '2026-12-22T00:00:00Z' })), reviews.map(row => ({ ...row, sourceAudience: '' }))]) {
    assert.throws(() => prepareFileMoves(files, target.id, invalid, true));
  }
  assert.throws(() => prepareFileMoves(files, target.id, reviews, undefined));
  assert.throws(() => prepareFileMoves([files[0], files[0]], target.id, [reviews[0], reviews[0]], true));
  assert.throws(() => prepareFileMoves([target], target.id, null, false));
  assert.throws(() => prepareFileMoves([folder('Already there', target.id)], target.id, null, false));
  const orgPlan = prepareFileMoves(files, target.id, null, false);
  assert.equal(orgPlan.rows[0].sourceAudience, undefined);
  assert.equal(orgPlan.rows[0].expectedUpdatedAt, files[0].updatedAt);
});

test('review reads preserve order, cap parallelism and stop on cancellation', async () => {
  const controller = new AbortController();
  const selection = [...files, folder('Last')];
  let calls = 0, active = 0, peak = 0;
  const client = { reviewMove: async (id, parentId) => {
    assert.equal(parentId, target.id);
    calls++;
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, id === files[0].id ? 10 : 1));
    active--;
    return id;
  } };
  assert.deepEqual(await reviewFileMoves(client, selection, target.id, controller.signal), selection.map(item => item.id));
  assert.equal(peak, 3);
  const second = reviewFileMoves(client, selection, target.id, controller.signal);
  controller.abort();
  await assert.rejects(second, { name: 'AbortError' });
  assert.equal(calls, 7);
});

test('individual move receipts retain the exact approval fences and retry only unconfirmed writes', async () => {
  const batch = prepareFileMoves(files, target.id, files.map(review), true);
  const attempts = [];
  assert.doesNotMatch(JSON.stringify(batch), /student@example/);
  const client = { move: async (id, parentId, signal, stamp, audience, sourceAudience, commandId) => {
    attempts.push({ id, parentId, stamp, audience, sourceAudience, commandId });
    if (attempts.length === 1) throw Object.assign(Error(), { code: 'audience_changed' });
    if (attempts.length === 2) throw Error('connection interrupted');
    return { item: { id, parentId } };
  } };
  const result = await run(client, batch);
  assert.deepEqual(result.rows.map(row => row.status), ['failed', 'failed', 'complete']);
  const retry = await run(client, restartFileBatch(result));
  assert.deepEqual(retry.rows.map(row => row.status), ['failed', 'complete', 'complete']);
  assert.equal(new Set(attempts.map(row => row.commandId)).size, 3);
  assert.equal(attempts.length, 4);
  assert.deepEqual(attempts[3], attempts[1]);
  assert.equal(attempts[1].sourceAudience, review(files[1]).sourceAudience);
  assert.equal(attempts[1].audience, review(files[1]).audience);
  assert.equal(attempts[1].stamp, files[1].updatedAt);
  assert.equal(attempts[1].parentId, target.id);
});
