import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardianClient, guardianMode, guardianSummaryKey, loadGuardianPage } from '../src/services/guardianClient.js';
import { randomUUID } from 'node:crypto';

test('the family bell counts only unread guardian reports and refreshes in the inbox invalidation scope', async () => {
  const account = { identity: 'parent', account_features: { guardian: true, notifications: false } };
  const active = { isPersonal: true, role: 'OWNER', id: 'home' };
  assert.equal(guardianMode(account, active, '/dashboard/notifications'), 'notifications');
  assert.equal(guardianMode(account, { ...active, isPersonal: false }, '/dashboard/notifications'), null);
  assert.deepEqual(guardianSummaryKey('parent','home').slice(0,4), ['account','parent','guardian','home']);
  const notice = { id: randomUUID(), linkId: randomUUID(), snapshotId: randomUUID(), event: 'shared',
    createdAt: new Date().toISOString(), readAt: null };
  const rows = [notice];
  const envelope = { version: 1, uid: 'parent', workspaceId: 'home' };
  const client = guardianClient('parent','home',() => 'parent',async (url, options) => {
    if (options.method === 'POST') {
      assert.equal(options.body.id,notice.id);
      rows.pop();
      return { ...envelope, ...options.body };
    }
    assert.equal(url,'/workspaces/home/guardian/notifications?filter=unread');
    return { ...envelope, items: rows, next: null };
  });
  assert.deepEqual(await client.summary(), { unread: 1 });
  await client.markRead({ id: notice.id, commandId: randomUUID() });
  assert.deepEqual(await client.summary(), { unread: 0 });
});

test('the family badge follows paging, discards stale identities and never caches a partial read', async () => {
  const first = { id: randomUUID(), linkId: randomUUID(), snapshotId: null, event: 'ended',
    createdAt: new Date().toISOString(), readAt: null };
  const second = { ...first, id: randomUUID() };
  let uid = 'parent';
  const client = guardianClient(uid,'home',() => uid,async url => ({
    version: 1, uid, workspaceId: 'home', ...(url.includes(first.id) ? { items: [second], next: null } :
      { items: [first], next: first.id }),
  }));
  assert.deepEqual(await client.summary(), { unread: 2 });
  uid = 'different';
  await assert.rejects(client.summary(), { status: 404 });
});

test('closing a link between report reads clears the earlier child details from the page', async () => {
  const linkId = 'shared-link';
  const other = { id: 'another-link', state: 'active', learnerName: 'Another learner' };
  const closed = { id: linkId, state: 'closed', learnerName: null, guardianName: null, period: null };
  const client = {
    children: async () => ({
      items: [{ id: linkId, state: 'active', learnerName: 'Previously shared learner' }, other],
      position: { linkId, snapshotId: 'previous-snapshot', questionId: 'previous-answer' },
    }),
    reports: async id => {
      assert.equal(id, linkId);
      return { link: closed, report: null, periods: [], questions: [], position: null };
    },
    question: () => assert.fail('A closed report cannot read an earlier question.'),
  };

  const result = await loadGuardianPage(client, 'reports',
    { child: linkId, period: 'previous-snapshot', question: 'previous-answer' }, { identity: 'parent' });
  assert.deepEqual(result.list.items, [closed, other]);
  assert.equal(result.list.position, null);
  assert.equal(result.report.report, null);
  assert.equal(result.question, null);
});
