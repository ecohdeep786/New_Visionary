import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { privateRead } from '../src/lib/privateRead.js';
import { guardianAccessLost } from '../src/services/guardianClient.js';
import { careerAccessLost } from '../src/services/careerClient.js';
import { guideAccessLost, guideConversationKey, guideHistoryKey } from '../src/services/guideClient.js';
import { updatesAccessLost } from '../src/services/accountUpdatesClient.js';
import { organizationNotificationUnavailable } from '../src/services/organizationNotificationsClient.js';

const problem = status => Object.assign(Error('Read failed'), { status });
test('KAN-119 changed-account lesson reads cannot restore a previous page or draft after an outage', async t => {
  const { createQueryClient } = await import('../src/lib/queryClientSetup.js');
  const { preparationListKey, preparationKey } = await import('../src/services/classroomClient.js');
  const cache = createQueryClient();
  t.after(() => cache.clear());
  const other = preparationKey('teacher', 'another', 'lesson');
  const unrelated = ['account', 'teacher', 'another-feature', 'school'];
  cache.setQueryData(other, 'Separate');
  cache.setQueryData(unrelated, 'Separate');
  const list = preparationListKey('teacher', 'school', null);
  const page = preparationListKey('teacher', 'school', 'page-two');
  const lesson = preparationKey('teacher', 'school', 'lesson');
  for (const queryKey of [list, lesson]) {
    for (const key of [list, page, lesson]) cache.setQueryData(key, 'Old');
    let reply = problem(409);
    const reader = new QueryObserver(cache, { queryKey, enabled: false, retry: false,
      queryFn: async () => { if (reply instanceof Error) throw reply; return reply; } });
    const stop = reader.subscribe(() => {});
    assert.equal((await reader.refetch()).data, undefined);
    for (const key of [list, page, lesson]) assert.equal(cache.getQueryData(key), undefined);
    assert.equal(cache.getQueryData(other), 'Separate');
    assert.equal(cache.getQueryData(unrelated), 'Separate');
    reply = problem(503);
    assert.equal((await reader.refetch()).data, undefined);
    reply = 'Authorized';
    assert.equal((await reader.refetch()).data, 'Authorized');
    stop();
  }
});

test('KAN-119 a late draft response cannot undo a denied list refresh', async t => {
  const { createQueryClient } = await import('../src/lib/queryClientSetup.js');
  const { preparationListKey, preparationKey } = await import('../src/services/classroomClient.js');
  const cache = createQueryClient();
  t.after(() => cache.clear());
  const detail = preparationKey('teacher', 'school', 'lesson');
  cache.setQueryData(detail, 'Before');
  const pending = Promise.withResolvers();
  const read = cache.fetchQuery({ queryKey: detail, staleTime: 0, queryFn: () => pending.promise });
  const cancelled = assert.rejects(read);
  await assert.rejects(cache.fetchQuery({ queryKey: preparationListKey('teacher', 'school', null),
    queryFn: async () => { throw problem(409); }, retry: false }));
  pending.resolve('Too late');
  await cancelled;
  assert.equal(cache.getQueryData(detail), undefined);
  assert.equal(cache.getQueryState(detail).fetchStatus, 'idle');
  assert.equal(cache.getQueryState(detail).error.status, 409);
});

test('dashboard query defaults forget revoked results even without a feature wrapper', async t => {
  const { createQueryClient } = await import('../src/lib/queryClientSetup.js');
  const { resetQueryCache, setQueryClient } = await import('../src/lib/query-client.js');
  const client = createQueryClient();
  setQueryClient(client);
  t.after(() => { client.clear(); setQueryClient(null); });
  const other = ['account', 'other', 'progress'];
  client.setQueryData(other, 'Separate');
  for (const reason of [problem(401), problem(403), problem(404), problem(410),
    Object.assign(problem(409), {code: 'curriculum_source_changed'}), Object.assign(Error(), {code: 'edition_changed'})]) {
    const queryKey = ['account', 'reader', 'progress'];
    client.setQueryData(queryKey, 'Before');
    let failure = reason, calls = 0;
    const reader = new QueryObserver(client, { queryKey, enabled: false, retryDelay: 0,
      queryFn: async () => { calls++; throw failure; } });
    const stop = reader.subscribe(() => {});
    const result = await reader.refetch();
    assert.equal(calls, 1);
    assert.equal(result.error, reason);
    assert.equal(result.data, undefined);
    assert.equal(client.getQueryData(queryKey), undefined);
    assert.equal(client.getQueryData(other), 'Separate');
    failure = problem(503);
    assert.equal((await reader.refetch()).data, undefined);
    assert.equal(calls, 3);
    stop();
  }
  await resetQueryCache();
  assert.equal(client.getQueryCache().getAll().length, 0);
});
for (const [mode, denied, codes] of [
  ['guardian', guardianAccessLost, [401, 403, 404, 410]],
  ['career', careerAccessLost, [400, 401, 403, 404, 409]],
  ['guide', guideAccessLost, [401, 403, 404]],
  ['inbox', updatesAccessLost, [400, 401, 403, 404, 409]],
  ['organization', organizationNotificationUnavailable, [401, 403, 404]],
]) {
  test(mode + ' loses cached details on denial through a failed retry and remount', async t => {
    const cache = new QueryClient();
    t.after(() => cache.clear());
    for (const status of codes) {
      const queryKey = ['account', 'test', mode, status];
      const other = ['account', 'other', mode, status];
      cache.setQueryData(other, { name: 'Separate' });
      let reply = { name: 'Before' };
      const options = { queryKey, retry: false, enabled: false, queryFn: privateRead(denied, async () => {
        if (reply instanceof Error) throw reply;
        return reply;
      }) };
      const observer = new QueryObserver(cache, options);
      const stop = observer.subscribe(() => {});
      assert.equal((await observer.refetch()).data.name, 'Before');
      reply = problem(503);
      assert.equal((await observer.refetch()).data.name, 'Before');
      reply = problem(status);
      const lost = await observer.refetch();
      assert.equal(lost.error.status, status);
      assert.equal(cache.getQueryData(queryKey)?.name, undefined);
      assert.equal(cache.getQueryData(other).name, 'Separate');
      reply = problem(503);
      assert.equal((await observer.refetch()).data?.name, undefined);
      stop();
      const reopened = new QueryObserver(cache, options);
      assert.equal(reopened.getCurrentResult().data?.name, undefined);
      reply = { name: 'New' };
      assert.equal((await reopened.refetch()).data.name, 'New');
      reopened.destroy();
    }
  });
}

test('a cancelled read cannot clear a newer authorized result', async () => {
  const cache = new QueryClient();
  const queryKey = ['account', 'test', 'guardian', 1];
  const pending = Promise.withResolvers();
  const read = cache.fetchQuery({ queryKey, queryFn: privateRead(guardianAccessLost, () => pending.promise), retry: false });
  await cache.cancelQueries({ queryKey });
  cache.setQueryData(queryKey, { name: 'New' });
  pending.reject(problem(403));
  await assert.rejects(read);
  assert.equal(cache.getQueryData(queryKey).name, 'New');
  cache.clear();
});

test('renewed list access cannot restore a denied conversation before a fresh detail read', async t => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  t.after(() => client.clear());
  const scope = ['account', 'reader', 'guide-conversation', 'home'];
  const key = guideConversationKey('reader', 'home', 'thread');
  const older = guideConversationKey('reader', 'home', 'thread', 'earlier');
  const other = guideConversationKey('reader', 'work', 'thread');
  const account = guideConversationKey('other', 'home', 'thread');
  const history = guideHistoryKey('reader', 'home', {});
  for (const k of [key, older, other, account]) client.setQueryData(k, { title: 'Previous' });
  const pending = Promise.withResolvers();
  const late = client.fetchQuery({ queryKey: key, queryFn: privateRead(guideAccessLost, () => pending.promise) });
  // A cancelled query can resolve with the reverted cache value.
  const settled = late.catch(() => null);
  const read = (queryKey, status) => client.fetchQuery({ queryKey, queryFn: privateRead(guideAccessLost,
    async () => { if (status) throw problem(status); return { items: [] }; }, scope) });
  await assert.rejects(read(history, 403));
  pending.resolve({ title: 'Late' });
  assert.equal((await settled)?.title, undefined);
  await assert.rejects(read(history, 503));
  await read(history);
  await assert.rejects(read(key, 503));
  assert.equal(client.getQueryData(key)?.title, undefined);
  assert.equal(client.getQueryData(older)?.title, undefined);
  for (const k of [account, other]) assert.equal(client.getQueryData(k).title, 'Previous');
  await client.fetchQuery({ queryKey: key, queryFn: async () => ({ title: 'Allowed' }) });
  assert.equal(client.getQueryData(key).title, 'Allowed');
});
