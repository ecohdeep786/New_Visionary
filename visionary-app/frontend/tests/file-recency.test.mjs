import test from 'node:test';
import assert from 'node:assert/strict';
import { openedPeriod, suggestionReason } from '../src/lib/fileRecency.js';

test('Date opened follows the local day even when clocks change or the week crosses a year', () => {
  const tz = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const fallMonday = new Date(2026, 10, 2, 12);
    assert.equal(openedPeriod(new Date(2026, 10, 1, 0, 15).toISOString(), fallMonday), 'Yesterday');
    const springMonday = new Date(2026, 2, 9, 0, 15);
    assert.equal(openedPeriod(new Date(2026, 2, 7, 23, 45).toISOString(), springMonday), 'Last 7 days');
    const jan = new Date(2027, 0, 1, 12);
    assert.equal(openedPeriod(new Date(2026, 11, 31, 22).toISOString(), jan), 'Yesterday');
    assert.equal(openedPeriod(new Date(2026, 11, 25, 22).toISOString(), jan), 'Older');
    assert.equal(openedPeriod(jan.toISOString(), jan), 'Today');
    assert.equal(openedPeriod(null, jan), null);
  } finally {
    if (tz) process.env.TZ = tz;
    else delete process.env.TZ;
  }
});

test('Suggestions only claim an open or star when supported by the active account', () => {
  const updatedAt = '2026-10-12T13:10:00Z';
  assert.equal(suggestionReason({ updatedAt }), 'Last modified');
  assert.equal(suggestionReason({ updatedAt, shared: true }), 'Shared with you');
  assert.equal(suggestionReason({ updatedAt, starred: true }), 'You starred this');
  assert.equal(suggestionReason({ updatedAt, openedAt: updatedAt }), 'You opened this');
  assert.equal(suggestionReason({ updatedAt, openedAt: '2026-08-12T12:00:00Z' }), 'Last modified');
});
