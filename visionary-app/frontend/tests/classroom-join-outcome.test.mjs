import assert from 'node:assert/strict';
import test from 'node:test';
import { readJoinOutcome } from '../src/components/dashboard/joinOutcome.js';
import { joinScopeKey } from '../src/components/dashboard/joinSelection.js';

const scope = { personId: 'teacher', workspaceId: 'school', role: 'teacher' };
const classId = crypto.randomUUID();
const ids = Array.from({ length: 503 }, () => crypto.randomUUID()).sort();
const [a, b] = ids;
const row = enrollmentId => ({ enrollmentId, name: 'Sam', device: 'phone', requestedAt: '2026-12-24T10:00:00Z' });
const page = (items, nextAfter = null) => ({ version: 1, uid: scope.personId, role: scope.role,
  workspaceId: scope.workspaceId, classId, items: items.map(row), nextAfter, approvalMode: 'reviewed_ids' });
let writes = 0;
function outcome(active, pending, selected = [a], overrides = {}, signal = new AbortController().signal) {
  const review = { scopeKey: joinScopeKey(scope, classId), ids: selected, rows: selected.map(row) };
  const client = { roster: async () => page(active), joinRequests: async () => page(pending),
    approveJoinRequests: () => { writes++; }, ...overrides };
  return readJoinOutcome({ scope, classId, review, client, signal });
}

test('active and pending evidence must agree for the whole group, including visible details', async () => {
  assert.equal(await outcome([a], [b]), 'active');
  assert.equal(await outcome([], [a, b]), 'pending');
  assert.equal(await outcome([], [b]), 'changed');
  assert.equal(await outcome([a], [b], [a, b]), 'changed');
  assert.equal(await outcome([a], [a]), 'changed');
  assert.equal(await outcome([], [], [a], {
    joinRequests: async () => ({ ...page([a]), items: [{ ...row(a), name: 'Changed' }] }),
  }), 'changed');
  assert.equal(writes, 0);
});

test('fresh roster reads advance past page two and the pending display limit, stopping at the target', async () => {
  for (const index of [20, 500]) {
    let calls = 0;
    const result = await outcome([], [], [ids[index]], { roster: async (_, after, signal) => {
      assert.equal(signal.aborted, false);
      assert.equal(after, ids[calls * 20 - 1] ?? null);
      const next = ids.slice(calls * 20, ++calls * 20);
      return page(next, next.at(-1));
    } });
    assert.equal(result, 'active');
    assert.equal(calls, index / 20 + 1);
  }
  assert.equal(writes, 0);
});

test('no guesses or writes when a read is forbidden, throttled, invalid or aborted', async () => {
  for (const status of [403, 429, 503]) {
    await assert.rejects(outcome([], [], [a], { joinRequests: async () => { throw Object.assign(Error(), { status }); } }), { status });
  }
  for (const invalid of [{ approvalMode: undefined }, { classId: b }, { uid: 'other' }]) {
    await assert.rejects(outcome([], [], [a], { joinRequests: async () => ({ ...page([]), ...invalid }) }));
  }
  await assert.rejects(outcome([], [], [b], { roster: async () => page([a], a) }));
  await assert.rejects(outcome([], [], [a], {}, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(writes, 0);
});
