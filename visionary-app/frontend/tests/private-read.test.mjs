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
