import assert from 'node:assert/strict';
import test from 'node:test';
import { cacheFilePreferences, readFilePreferences } from '../src/services/continuityCache.ts';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';

test('File caches display choices only, never old queries or supplied identity and content', () => {
  const values = new Map([['visionary.files.recent-searches.v1', 'private search']]);
  const before = globalThis.window;
  try {
    globalThis.window = { localStorage: {
      getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key),
    } };
    assert.equal(cacheFilePreferences({ fullPdf: true, density: 'compact', startPage: 'invalid',
      rememberSearches: false, transferSounds: true, suggestFiles: false, suggestNames: false, itemId: 'secret', accountId: 'private', query: 'answer' }), true);
    assert.deepEqual([...values.keys()], ['visionary.files.preferences.v1']);
    assert.deepEqual(JSON.parse([...values.values()][0]), {
      density: 'compact', fullPdf: true, startPage: 'home', rememberSearches: false, foldersFirst: false, previewCards: true,
      transferSounds: true, suggestFiles: false, suggestNames: false,
    });
    assert.equal(readFilePreferences().fullPdf, true);
    globalThis.window = {};
    assert.equal(cacheFilePreferences({}), false);
    assert.equal(readFilePreferences().fullPdf, false);
    assert.equal(readFilePreferences().transferSounds, false);
    assert.equal(readFilePreferences().suggestNames, true);
  } finally {
    if (before === undefined) delete globalThis.window;
    else globalThis.window = before;
  }
});

test('a confirmed copy transmits only the reviewed timestamp, audience, destination and retry identity', async () => {
  const id = crypto.randomUUID(), parentId = crypto.randomUUID(), commandId = crypto.randomUUID();
  const expectedUpdatedAt = '2026-12-22T03:15:00.000Z', audience = 'a'.repeat(64);
  const calls = [];
  const client = createWorkspaceFilesClient({ workspaceId: 'school', getAccountId: () => 'teacher',
    request: async (path, options) => { calls.push({ path, body: options.body }); return {}; } });
  for (let i = 0; i < 2; i++) await client.duplicate(id, parentId, undefined, expectedUpdatedAt, audience, commandId);
  assert.deepEqual(calls[1], calls[0]);
  assert.ok(calls[0].path.endsWith('/files/items/' + id + '/duplicate'));
  assert.deepEqual(calls[0].body, { version: 1, commandId, parentId, expectedUpdatedAt, audience });
});
