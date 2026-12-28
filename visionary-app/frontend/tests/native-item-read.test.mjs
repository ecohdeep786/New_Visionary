import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeLoadIssue, retryNativeDetail } from '../src/lib/nativeItemRead.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';

test('computer editor detail permits one delayed read retry only for temporary failures', () => {
  for (const error of [{ status: 502 }, { status: 503 }, { response: { status: 504 } }, { name: 'TimeoutError' }]) {
    assert.equal(nativeLoadIssue(error), 'temporary');
    assert.equal(retryNativeDetail(0, error, true), true);
    assert.equal(retryNativeDetail(1, error, true), false);
    assert.equal(retryNativeDetail(0, error, false), false);
  }
  for (const error of [{ status: 401 }, { status: 403 }, { status: 404 }, { status: 409 },
    { status: 429 }, { name: 'AbortError' }, new TypeError('offline'), null]) {
    assert.equal(retryNativeDetail(0, error, true), false);
  }
});

test('a temporary load failure does not suggest that the user lost permission', () => {
  assert.equal(nativeLoadIssue(new TypeError('offline')), 'temporary');
  assert.equal(nativeLoadIssue({ status: 403 }), 'access');
  assert.equal(nativeLoadIssue({ status: 404 }), 'access');
  assert.equal(nativeLoadIssue({ status: 404, code: 'workspace_unavailable' }), 'workspace');
  assert.equal(nativeLoadIssue({ status: 401 }), 'workspace');
  assert.equal(nativeLoadIssue({ status: 409 }), 'workspace');
  assert.equal(nativeLoadIssue({ status: 429 }), 'limited');
  for (const locale of ['hi', 'bn']) {
    const t = workspaceAppsCopy(locale);
    for (const label of ['Could not open document', 'Check your connection and try again in a moment.',
      'Check that you’re signed in to the right workspace and try again.', 'Wait a minute and try again.']) {
      assert.notEqual(t(label), label);
    }
  }
});
