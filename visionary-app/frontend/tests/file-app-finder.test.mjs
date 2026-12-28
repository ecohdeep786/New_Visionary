import test from 'node:test';
import assert from 'node:assert/strict';
import { appForKind, recentAppWork } from '../src/lib/recentAppWork.js';

const items = Object.entries(appForKind).map(([kind, app], i) => ({
  kind, app, id: String(i), name: 'Lesson ' + i, updatedAt: '2026-01-20T12:00:00Z',
}));
items.push({ ...items[0], id: 'shared', name: 'Lesson 10', shared: true });

test('Library bounds are opt-in and count the full response before ownership filtering', async () => {
  const counts = { documents: 120, notes: 119, sheets: 121 };
  const signal = new AbortController().signal;
  const client = { async appList(app, params, requestSignal) {
    assert.deepEqual(params, {});
    assert.equal(requestSignal, signal);
    const kind = Object.keys(appForKind).find(key => appForKind[key] === app);
    const rows = Array.from({ length: counts[app] || 0 }, (_, i) => ({
      ...items.find(row => row.kind === kind), shared: true,
      id: '00000000-0000-4000-8000-' + String(counts[app] * 1000 + i).padStart(12, '0'),
    }));
    return { app, items: rows };
  } };
  const ordinary = await recentAppWork(client, signal);
  assert.deepEqual(Object.keys(ordinary).sort(), ['items', 'partial']);
  assert.equal(ordinary.items.length, 360);
  const { searchLimits, ...finder } = await recentAppWork(client, signal, { reportLimits: true });
  assert.deepEqual(finder, ordinary);
  assert.deepEqual(searchLimits, { document: 120, sheet: 121 });
});
