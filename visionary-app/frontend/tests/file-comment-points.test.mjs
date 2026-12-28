import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';
import { movePosition, pointerPosition, pointForSurface, pointLabel, validCommentPoint } from '../src/lib/fileCommentPoints.js';

const image = { revision: 7, page: null, x: 0.25, y: 0.75 };
const page = { ...image, page: 2 };

test('File point coordinates stay normalized across zoom, scrolling, touch edges and keyboard placement', () => {
  const expected = { x: 0.25, y: 0.75 };
  assert.deepEqual(pointerPosition({ clientX: 150, clientY: 300 }, { width: 400, height: 320, left: 50, top: 60 }), expected);
  assert.deepEqual(pointerPosition({ clientX: 200, clientY: 300 }, { width: 1200, height: 640, left: -100, top: -180 }), expected);
  assert.deepEqual(pointerPosition({ clientX: -3, clientY: 181 }, { width: 90, height: 180, left: 0, top: 0 }), { x: 0, y: 1 });
  assert.equal(pointerPosition({ clientX: 4, clientY: 2 }, { width: 0, height: 10, left: 0, top: 0 }), null);
  assert.deepEqual(movePosition(expected, { key: 'ArrowLeft' }), { x: 0.2, y: 0.75 });
  assert.deepEqual(movePosition(expected, { key: 'ArrowUp', shiftKey: true }), { x: 0.25, y: 0.74 });
  assert.deepEqual(movePosition(expected, { key: 'Home' }), { x: 0.5, y: 0.5 });
  assert.equal(movePosition(expected, { key: 'Enter' }), null);
});

test('File markers only draw on their exact revision and PDF page', () => {
  assert.equal(pointForSurface(page, { revision: 7, page: 2 }), true);
  assert.equal(pointForSurface(page, { revision: 7, page: 1 }), false);
  assert.equal(pointForSurface(page, { revision: 8, page: 2 }), false);
  assert.equal(pointForSurface(image, { revision: 7, page: 2 }), false);
  assert.equal(pointForSurface(image, { revision: 8, page: null }), false);
  for (const point of [null, {}, { ...page, revision: 0 }, { ...page, x: 1.01 }, { ...page, y: -1 },
    { ...page, page: 1.25 }, { ...page, page: 0 }, { ...page, page: 10001 }, { ...image, y: '0.25' }]) {
    assert.equal(validCommentPoint(point), false);
  }
  for (const language of ['en', 'hi', 'bn']) {
    const t = workspaceFilesCopy(language);
    assert.ok(pointLabel(page, t).includes(t('Page {page}', { page: 2 })));
    assert.match(pointLabel(image, t), /25%.*75%/);
    if (language !== 'en') assert.notEqual(t('Pin a comment'), 'Pin a comment');
  }
});

test('File client verifies anchor identity, revision and location without changing ordinary comments', async () => {
  const id = crypto.randomUUID(), commentId = crypto.randomUUID();
  const calls = [];
  const client = request => createWorkspaceFilesClient({ workspaceId: 'course', getAccountId: () => 'teacher', request });
  const receipt = { itemId: id, comment: { itemId: id, id: commentId, anchor: page } };
  const files = client((path, { body, signal }) => {
    calls.push({ path, body, signal });
    return receipt;
  });
  const { signal } = new AbortController();
  await files.addAnchoredComment(id, 'Check step two', page, signal);
  assert.equal(calls[0].signal, signal);
  assert.equal(calls[0].path, '/workspaces/course/files/items/' + id + '/comments');
  assert.deepEqual(calls[0].body.anchor, page);
  assert.equal('parentId' in calls[0].body, false);
  await files.addComment(id, 'General feedback', signal);
  assert.equal('anchor' in calls[1].body, false);
  await files.addComment(id, 'Reply', signal, commentId);
  assert.equal(calls[2].body.parentId, commentId);
  assert.equal('anchor' in calls[2].body, false);
  await assert.rejects(files.addAnchoredComment(id, 'Invalid', { ...image, page: 0 }), /Invalid comment location/);
  assert.equal(calls.length, 3);
  for (const changes of [{ parentId: commentId }, { itemId: crypto.randomUUID() }, { anchor: null },
    { anchor: { ...page, x: 0.1 } }, { anchor: { ...page, revision: 6 } }]) {
    await assert.rejects(client(() => ({ ...receipt, comment: { ...receipt.comment, ...changes } }))
      .addAnchoredComment(id, 'Feedback', page), /Invalid comment response/);
  }
});
