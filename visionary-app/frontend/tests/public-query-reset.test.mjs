import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resetQueryCache, setQueryClient } from '../src/lib/query-client.js';

test('a public visit clears an empty cache without loading the dashboard', async () => {
  await resetQueryCache();
});

test('an account change cancels queries and clears the registered cache', async () => {
  const calls = [];
  setQueryClient({
    cancelQueries: () => calls.push('cancel'),
    clear: () => calls.push('clear'),
  });
  try {
    await resetQueryCache();
    assert.deepEqual(calls, ['cancel', 'clear']);
  } finally {
    setQueryClient(null);
  }
});
