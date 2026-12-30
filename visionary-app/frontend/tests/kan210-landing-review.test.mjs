import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkHomeSections } from '../scripts/kan210-landing-review.mjs';

const home = ['01-hero', '13-explore', '06-questions', '05-intelligence', '11-trust', '12-cta']
  .map((id, index) => ({ id, heading: index ? 'H2' : 'H1', readable: true, inViewport: index < 2, armed: false }));

test('KAN-210 checks all six current home sections even without animation wrappers', () => {
  assert.equal(checkHomeSections(home), 6);
  for (const rows of [[], home.slice(0, -1), home.toReversed(), [...home, home[0]]]) {
    assert.throws(() => checkHomeSections(rows), /sections/);
  }
});

test('KAN-210 refuses hidden or missing content, a misplaced hero and armed visible sections', () => {
  for (const [index, change] of [[0, { heading: 'H2' }], [0, { inViewport: false }],
    [1, { armed: true }], [2, { readable: false }], [5, { heading: null }]]) {
    const rows = home.map((row, i) => i === index ? { ...row, ...change } : row);
    assert.throws(() => checkHomeSections(rows), new RegExp(home[index].id));
  }
});
