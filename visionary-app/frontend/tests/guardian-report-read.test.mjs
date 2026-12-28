import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardianClient, guardianKey, guardianMode, guardianSelection, guardianSummaryKey, loadGuardianPage } from '../src/services/guardianClient.js';
import { randomUUID } from 'node:crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screenServer } from './helpers/reactScreen.mjs';

test('family inbox announces the same language as its heading and unread status', async t => {
  const server = await screenServer({
    'hooks/useWorkspace.js': "export const ctx = { personId: 'parent', workspaceId: 'home' }; export const useWorkspace = () => ({ ctx });",
    'hooks/useCareerAction.js': 'export const useCareerAction = () => ({});',
    'lib/AuthContext.jsx': "export const useAuth = () => ({ user: { identity: 'parent' } });",
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  t.after(() => server.close());
  const { default: Guardian } = await server.ssrLoadModule('/src/components/dashboard/AccountGuardian.jsx');
  const { ctx } = await server.ssrLoadModule('/src/hooks/useWorkspace.js');
  const { accountUpdatesCopy } = await server.ssrLoadModule('/src/lib/accountUpdatesCopy.js');
  const client = new QueryClient();
  t.after(() => client.clear());
  const selection = guardianSelection(new URLSearchParams('filter=unread'));
  client.setQueryData(guardianKey('parent', 'home', 'notifications', selection), { list: { items: [] } });
  for (const locale of ['en', 'hi', 'bn']) {
    ctx.locale = locale;
    const page = renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(MemoryRouter, { initialEntries: ['/dashboard/notifications?filter=unread'] },
        createElement(Guardian, { mode: 'notifications' }))));
    const copy = accountUpdatesCopy(locale);
    assert.ok(page.includes(copy('Family updates')));
    assert.ok(page.includes(copy('You have no unread family updates.')));
    assert.ok(page.startsWith('<div') && page.split('>')[0].includes('lang="' + locale + '"'), locale);
  }
});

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
