import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountUpdatesClient, inboxKey, updatesAccessLost } from '../src/services/accountUpdatesClient.js';
import { act, createElement as h } from 'react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

const uid = 'student';
const through = crypto.randomUUID();
const unread = { filter: 'unread', after: null };
const createdAt = '2026-12-30T03:00:00.000Z';
const item = { id: through, workspaceId: 'personal', kind: 'classwork_graded', className: 'Test class',
  assignmentTitle: 'Test assignment', createdAt, readAt: null,
  href: '/dashboard/class/' + crypto.randomUUID() + '?assignment=' + crypto.randomUUID() +
    '&submission=' + crypto.randomUUID() + '&step=review' };
const page = { version: 1, uid, through, unread: 1, page: unread, next: null, items: [item],
  saved: { revision: 1, position: { ...unread, scrollTop: 0 } } };

test('KAN-113 an unread request refuses a stale All page and records already read elsewhere', async () => {
  let reply = page;
  const client = accountUpdatesClient(uid, () => uid, async () => reply);
  assert.deepEqual(await client.inbox(unread), page);
  reply = { ...page, page: { ...unread, filter: 'all' } };
  await assert.rejects(client.inbox(unread), updatesAccessLost);
  reply = { ...page, items: [{ ...item, readAt: createdAt }] };
  await assert.rejects(client.inbox(unread), updatesAccessLost);
  reply = { ...reply, page: { ...unread, filter: 'all' } };
  assert.equal((await client.inbox(reply.page)).items.length, 1);
});

test('KAN-113 a wrong owner reply hides cached inbox and bell data, including after account change', async () => {
  let active = uid;
  const client = accountUpdatesClient(uid, () => active, async () => ({ ...page, uid: 'different' }));
  await assert.rejects(client.summary(), updatesAccessLost);
  await assert.rejects(client.inbox(unread), updatesAccessLost);
  const switched = accountUpdatesClient(uid, () => active, async () => { active = 'other'; return page; });
  await assert.rejects(switched.inbox(unread), updatesAccessLost);
});

test('KAN-113 returning to All after Unread reads a fresh position under the dashboard cache policy', async t => {
  const server = await screenServer({
    'hooks/useWorkspace.js': 'export const useWorkspace=()=>({ctx:{locale:"en",personId:"student"}});',
    'api/firebase/authAdapter.js': 'export const firebaseAuth={currentProfile:() => ({id:"student"})};',
    'api/firebase/authTransport.js': 'export const createAuthTransport=()=>path=>window.inboxRead(path);',
    'hooks/useCareerAction.js': 'export const useCareerAction=()=>({});',
    'components/dashboard/ReadRecovery.jsx': 'export default ()=>null;export const RetryRead=()=>null;',
  });
  t.after(() => server.close());
  const { default: Notifications } = await server.ssrLoadModule('/src/components/dashboard/AccountNotificationInbox.jsx');
  const cache = new QueryClient({ defaultOptions: { queries: { staleTime: 300000, gcTime: 600000 } } });
  // Dashboard hydration can retain the first list even after its last observer
  // leaves. Its position revision is no longer current after another filter.
  const all = { ...unread, filter: 'all' };
  cache.setQueryData(inboxKey(uid, all), { ...page, page: all, saved: { ...page.saved, revision: 0 } });
  const root = screenRoot(t);
  t.after(() => cache.clear());
  const reads = [];
  let offline = false;
  window.inboxRead = async path => {
    const filter = new URL(path, 'https://example.test').searchParams.get('filter');
    reads.push(filter);
    if (offline) throw Object.assign(Error('Unavailable'), { status: 503 });
    return { ...page, page: { filter, after: null }, saved: { ...page.saved, revision: reads.length } };
  };
  let navigate, retry;
  const rendered = [];
  function Capture() {
    navigate = useNavigate();
    const inbox = Notifications();
    const tree = inbox.type(inbox.props);
    const view = tree.props.children.find(child => child?.props?.data);
    retry = tree.props.children.find(child => child?.props?.onRetry)?.props.onRetry;
    if (view) rendered.push(view.props.data.saved.revision);
    return null;
  }
  await act(async () => root.render(h(QueryClientProvider, { client: cache },
    h(MemoryRouter, { initialEntries: ['/?filter=all'] }, h(Capture)))));
  // Flush the query observer's batched notifications after each transition.
  const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 15)));
  await settle();
  await act(async () => navigate('/?filter=unread'));
  await settle();
  assert.ok(rendered.includes(1) && rendered.includes(2));
  rendered.length = 0;
  offline = true;
  await act(async () => navigate('/?filter=all'));
  await settle();
  assert.deepEqual(reads, ['all', 'unread', 'all']);
  assert.deepEqual(rendered, [], 'an error must not activate the stale position writer');
  offline = false;
  await act(async () => retry());
  await settle();
  assert.equal(rendered.at(-1), 4);
  offline = true;
  await act(async () => cache.refetchQueries({ queryKey: inboxKey(uid, all) }));
  await settle();
  assert.equal(rendered.at(-1), 4, 'a later transient outage preserves the current confirmed page');
});

test('KAN-113 class notification reads respect Retry-After on refresh, focus and reconnect', async t => {
  const server = await screenServer({
    'hooks/useClassroomClient.js': 'export const useClassroomClient=()=>({list:window.readClasses});',
    'hooks/useClassroomCommand.js': 'export const useClassroomCommand=()=>({clearNotice(){}});',
    'lib/AuthContext.jsx': 'export const useAuth=()=>({});',
    'hooks/useWorkspace.js': 'export const useWorkspace=()=>({});',
  });
  t.after(() => server.close());
  const { default: Alerts } = await server.ssrLoadModule('/src/components/dashboard/ClassNotifications.jsx');
  const cache = new QueryClient();
  const root = screenRoot(t);
  t.after(() => cache.clear());
  let tree, reads = 0;
  const retryAt = Date.now() + 30000;
  window.readClasses = async () => {
    if (++reads === 1) throw Object.assign(Error(), { status: 429, retryAt });
    return { classManagement: true, items: [{ classId: 'one', name: 'Class', submissionAlerts: true }] };
  };
  const ctx = { personId: 'teacher', workspaceId: 'school', locale: 'en' };
  function Capture({ scope }) {
    tree = Alerts({ ctx: scope });
    return null;
  }
  const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 15)));
  const show = scope => act(async () => root.render(h(QueryClientProvider, { client: cache },
    scope ? h(Capture, { scope }) : null)));
  await show(ctx);
  await settle();
  const control = findElement(tree, child => child.props?.onRetry || child.props?.onClick);
  assert.match(renderToStaticMarkup(control), /disabled/);
  assert.equal(control.props.error.retryAt, retryAt);
  const query = cache.getQueryCache().getAll()[0];
  await act(async () => { query.onFocus(); query.onOnline(); });
  await settle();
  assert.equal(reads, 1);
  await show(null);
  await settle();
  assert.equal(cache.getQueryData(query.queryKey), undefined);
  await show(ctx);
  await settle();
  assert.equal(reads, 1, 'reopening Settings must not send another read during the wait');
  assert.equal(findElement(tree, child => child.props?.onRetry).props.error.retryAt, retryAt);
  await show({ ...ctx, workspaceId: 'another-school' });
  await settle();
  await show({ ...ctx, personId: 'another-person' });
  await settle();
  assert.equal(reads, 3, 'different workspace and account can each read their own classes');
  await show(ctx);
  await settle();
  assert.equal(reads, 3);
  t.mock.method(Date, 'now', () => retryAt + 1);
  await act(async () => findElement(tree, child => child.props?.onRetry).props.onRetry());
  await settle();
  assert.equal(reads, 4);
  assert.equal(findElement(tree, child => child.props?.role === 'switch').props.checked, true);
});

test('Inbox groups consecutive same-day assignment events without dropping individual read actions', async t => {
  const server = await screenServer({
    'api/firebase/authAdapter.js': 'export const firebaseAuth={};',
    'hooks/useWorkspace.js': 'export const useWorkspace=()=>({});',
    'hooks/useCareerAction.js': 'export const useCareerAction=()=>({});',
    'components/dashboard/ReadRecovery.jsx': 'export default ()=>null;export const RetryRead=()=>null;',
  });
  t.after(() => server.close());
  const { inboxGroups } = await server.ssrLoadModule('/src/components/dashboard/AccountNotificationInbox.jsx');
  const next = changes => ({ ...item, id: crypto.randomUUID(), ...changes });
  const earlier = next({ kind: 'classwork_returned', readAt: createdAt,
    href: item.href.split('&submission=')[0] + '&submission=' + crypto.randomUUID() + '&step=revise' });
  const other = next({ href: item.href.replace(/assignment=[^&]+/, 'assignment=' + crypto.randomUUID()) });
  const events = [item, earlier, other, next({}), next({ workspaceId: 'another' }),
    next({ workspaceId: 'another', createdAt: '2026-12-29T23:58:00Z' })];
  const grouped = inboxGroups(events);
  assert.deepEqual(grouped.map(group => group.rows.length), [2, 1, 1, 1, 1]);
  assert.deepEqual(grouped.flatMap(group => group.rows), events);
  assert.deepEqual(inboxGroups([]), []);
});
