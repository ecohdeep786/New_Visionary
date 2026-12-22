import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAuthTransport } from '../src/api/firebase/authTransport.js';
import { readFailure, readState, recoveryText, retryDeadline } from '../src/lib/readRecovery.js';

const source = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const reference = '00000000-0000-4000-8000-000000000010';

test('Retry-After supports seconds and HTTP dates without restarting an elapsed delay', () => {
  const now = Date.UTC(2026, 11, 1, 9, 0);
  assert.equal(retryDeadline(' 15 ', now), now + 15000);
  assert.equal(retryDeadline('0', now), now);
  assert.equal(retryDeadline(new Date(now + 25000).toUTCString(), now), now + 25000);
  for (const value of [null, '', '-5', '0.5', '5 seconds', '9'.repeat(21), new Date(now - 5000).toUTCString()]) {
    assert.equal(retryDeadline(value, now), undefined);
  }
});

test('a rate limit pauses the explicit retry without automatically repeating the read', async () => {
  for (const body of ['{"message":"untrusted provider text"}', 'malformed response']) {
    let reads = 0;
    const transport = createAuthTransport({ fetchImpl: async () => {
      reads++;
      return new Response(body, { status: 429, headers: { 'Retry-After': '4', 'X-Request-Id': reference } });
    } });
    const before = Date.now();
    await assert.rejects(transport('/me'), error => {
      assert.ok(error.retryAt >= before + 4000 && error.retryAt <= Date.now() + 4000);
      assert.deepEqual(readFailure(error), { status: 429, requestId: reference, retryAt: error.retryAt });
      return true;
    });
    assert.equal(reads, 1);
  }
});

test('only safe support fields cross the server-rendering boundary', () => {
  const privateFailure = { requestId: 'personal@example.test', status: 503, retryAt: 4000,
    message: 'untrusted provider text', stack: 'sensitive context', body: { token: 'secret' } };
  assert.deepEqual(readFailure(privateFailure), { status: 503 });
  assert.deepEqual(readFailure({ ...privateFailure, requestId: reference }), { status: 503, requestId: reference });
  assert.deepEqual(readFailure(null), { status: 0 });
  const disclosure = source('components/ui/RequestReference.jsx');
  assert.match(disclosure, /<details [^>]+>\s*<summary>/);
  assert.doesNotMatch(disclosure, /<details [^>]*\bopen\b/);
  assert.match(disclosure, /requestReference\(id\)/);
});

test('access restrictions, interrupted reads and sign-in recovery stay distinct', () => {
  for (const status of [400, 403, 404, 410]) assert.equal(readState({ status }), 'blocked');
  for (const status of [0, 409, 500, 502, 503, 504]) assert.equal(readState({ status }), 'error');
  assert.equal(readState(null, { blocked: true }), 'blocked');
  assert.equal(readState({ status: 401 }, { blocked: true }), 'expired');
  assert.equal(readState({ status: 429 }), 'rate-limited');
  assert.equal(readState({ status: 429 }, { offline: true }), 'offline');
});

test('recovery messages are localized for all three interface languages', () => {
  const keys = ['retry','countdown','offline','expired','limited','support','details','missing','classes','teaching','career','plans','notifications',
    'connections', 'classroomAlternative', 'learnAlternative', 'sessions'];
  for (const key of keys) {
    const values = ['en','hi','bn'].map(locale => recoveryText(locale, key, 7));
    assert.ok(values.every(text => text && !text.includes('{')));
    assert.equal(new Set(values).size, 3);
  }
});
