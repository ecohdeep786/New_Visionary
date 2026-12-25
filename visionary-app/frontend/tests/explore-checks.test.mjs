import test from 'node:test';
import assert from 'node:assert/strict';
import { readExploreChecks, recordExploreCheck, summarizeExploreChecks } from '../src/lib/exploreChecks.js';

function fakeWindow() {
  const store = new Map();
  return {
    localStorage: {
      getItem: key => store.has(key) ? store.get(key) : null,
      setItem: (key, value) => store.set(key, String(value)),
    },
    dispatchEvent() {},
  };
}

test('Explore self-checks survive reload for the same account and workspace only', () => {
  globalThis.CustomEvent = class CustomEvent { constructor(type, options) { this.type = type; this.detail = options?.detail; } };
  globalThis.window = fakeWindow();
  const saved = recordExploreCheck('account-a', 'workspace-a', {
    nodeId: 'chapter-1', example: 'field', title: 'Fields at the midpoint', subject: 'Physics', choice: 1, correct: false,
  });
  assert.ok(saved);
  assert.equal(readExploreChecks('account-a', 'workspace-a').length, 1);
  assert.equal(readExploreChecks('account-b', 'workspace-a').length, 0);
  assert.equal(readExploreChecks('account-a', 'workspace-b').length, 0);
});

test('summary marks wrong or day-old checks for gentle review and keeps weekly counts', () => {
  const now = Date.parse('2026-12-23T10:00:00.000Z');
  const summary = summarizeExploreChecks([
    { nodeId: 'chapter-1', example: 'field', title: 'Fields', subject: 'Physics', choice: 1, correct: true, checkedAt: '2026-12-22T09:00:00.000Z' },
    { nodeId: 'chapter-2', example: 'current', title: 'Current', subject: 'Physics', choice: 0, correct: false, checkedAt: '2026-12-23T08:00:00.000Z' },
    { nodeId: 'chapter-3', example: 'slope', title: 'Slope', subject: 'Maths', choice: 2, correct: true, checkedAt: '2026-12-20T08:00:00.000Z' },
  ], now);
  assert.equal(summary.due.length, 3);
  assert.equal(summary.due[0].nodeId, 'chapter-2');
  assert.equal(summary.weekCount, 3);
  assert.equal(summary.weekCorrect, 2);
});
