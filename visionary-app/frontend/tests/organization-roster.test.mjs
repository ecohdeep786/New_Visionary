import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { StaticRouter } from 'react-router-dom';
import { screenRoot, screenServer } from './helpers/reactScreen.mjs';
import { orgPeopleKey } from '../src/services/organizationClient.js';

const view = { role: 'all', after: null };
const key = orgPeopleKey('operator', 'school', view);
const row = { id: 'member', name: 'Private Member', role: 'MEMBER', membershipRevision: 'a'.repeat(64),
  joinedAt: '2026-01-01T00:00:00.000Z' };
const roster = { workspaceName: 'Private School', entries: [row] };

async function setup(t) {
  const server = await screenServer({
    'hooks/useWorkspace.js': "export const useWorkspace = () => ({ ctx: { role: 'organization', personId: 'operator', workspaceId: 'school', locale: 'en' } });",
    'lib/AuthContext.jsx': 'export const useAuth = () => ({ user: { account_features: { organization: true } } });',
    'lib/roleSetup.js': 'export const hasOrganizationRole = () => true;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
    'components/dashboard/RoleSetup.jsx': 'export default () => null;',
    'components/dashboard/OrganizationInvitations.jsx': 'export default () => null;',
  });
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300000, refetchOnWindowFocus: false } } });
  t.after(() => { client.clear(); return server.close(); });
  const { default: Organization } = await server.ssrLoadModule('/src/components/dashboard/AccountOrganization.jsx');
  const render = () => renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(StaticRouter, { location: '/dashboard/people' }, createElement(Organization, { area: 'people' }))));
  client.setQueryData(key, roster);
  const query = client.getQueryCache().find({ queryKey: key });
  return { client, query, render, server };
}

test('People hides the workspace name and members after a denied or paused read', async t => {
  const { query, render } = await setup(t);
  query.setState({ status: 'error', error: { status: 403 } });
  assert.doesNotMatch(render(), /Private School|Private Member|Remove access/);
  query.setState({ status: 'success', fetchStatus: 'paused', error: null });
  assert.doesNotMatch(render(), /Private School|Private Member|Remove access/);
});

test('a fresh cached roster is hidden on re-entry until authority is rechecked', async t => {
  const { render } = await setup(t);
  assert.doesNotMatch(render(), /Private School|Private Member|Remove access/);
});

test('denial followed by an outage cannot reveal the old roster or enable a stale action', async t => {
  const { client, server } = await setup(t);
  const { rosterOptions, currentMember } = await server.ssrLoadModule('/src/hooks/useOrganizationPeople.js');
  let status = 403;
  const directory = { people: async () => { if (status) throw { status }; return roster; } };
  const options = rosterOptions('operator', 'school', view, directory);
  const other = orgPeopleKey('another', 'school', view);
  client.setQueryData(other, roster);
  const observer = new QueryObserver(client, options);
  assert.equal(observer.shouldFetchOnWindowFocus(), true);
  assert.equal(observer.shouldFetchOnReconnect(), true);
  assert.equal(currentMember(client, key, row), true);
  for (status of [403, 503]) {
    const running = observer.refetch();
    assert.equal(currentMember(client, key, row), false);
    await running;
    assert.equal(client.getQueryData(key), null);
    assert.equal(client.getQueryData(other), roster);
    assert.equal(currentMember(client, key, row), false);
  }
  status = 0;
  await observer.refetch();
  assert.equal(currentMember(client, key, row), true);
  assert.equal(currentMember(client, key, { ...row }), false);
  const query = client.getQueryCache().find({ queryKey: key });
  query.setState({ status: 'error', error: { status: 429, retryAt: Date.now() + 60000 } });
  assert.equal(observer.shouldFetchOnWindowFocus(), false);
  assert.equal(observer.shouldFetchOnReconnect(), false);
  observer.destroy();
});

test('cohort picker submits only the available member from this read', async t => {
  const { client, query, server } = await setup(t);
  const { addCurrentMember, currentMember } = await server.ssrLoadModule('/src/hooks/useOrganizationPeople.js');
  const entries = [];
  const submit = (candidate, blocked = false) =>
    addCurrentMember(candidate, blocked, person => currentMember(client, key, person), id => entries.push(id));
  assert.equal(submit(null), false);
  assert.equal(submit(row, true), false);
  query.setState({ fetchStatus: 'fetching' });
  assert.equal(submit(row), false);
  query.setState({ fetchStatus: 'paused' });
  assert.equal(submit(row), false);
  const changed = { ...row, membershipRevision: 'b'.repeat(64) };
  query.setState({ fetchStatus: 'idle', data: { entries: [changed] } });
  assert.equal(submit(row), false);
  assert.equal(submit(changed), true);
  query.setState({ status: 'error', error: { status: 403 } });
  assert.equal(submit(changed), false);
  assert.deepEqual(entries, [row.id]);
});

test('a paused roster hides removal, then rechecks the exact membership before retrying the original command', async t => {
  const { server, client } = await setup(t);
  const { useMemberRemoval } = await server.ssrLoadModule('/src/hooks/useOrganizationPeople.js');
  const root = screenRoot(t);
  const calls = [];
  let review, fail;
  const directory = { revokeMember: async (member, command) => {
    calls.push([member, command]);
    return new Promise((_, reject) => { fail = reject; });
  } };
  let visible;
  function Harness({ query }) {
    review = useMemberRemoval({ client: directory, cache: client, personId: 'operator', workspaceId: 'school',
      view, query, people: visible, isCurrent: member => visible?.entries.includes(member) });
    return null;
  }
  const show = async (people, query = {}) => {
    visible = people;
    await act(async () => root.render(createElement(Harness, { query })));
  };
  await show(roster);
  await act(() => review.changeReview(row));
  const stale = review.confirmRemoval;
  let result;
  await act(() => { result = review.confirmRemoval(); });
  await show(null, { isPaused: true });
  assert.ok(!review.member);
  await act(async () => { fail({ status: 503 }); await result; });
  await act(stale);
  assert.equal(calls.length, 1);
  const reloaded = { ...row, name: 'New Name' };
  await show({ entries: [reloaded] });
  assert.equal(review.member, reloaded);
  assert.equal(review.error, 'retry');
  await act(() => { result = review.confirmRemoval(); });
  assert.equal(calls[1][1], calls[0][1]);
  assert.equal(calls[1][0], reloaded);
  await act(async () => { fail({ status: 409 }); await result; });
  await show(null);
  await show(roster);
  assert.ok(!review.member);
  assert.equal(review.error, 'changed');
  await act(stale);
  assert.equal(calls.length, 2);
  for (const next of [{ entries: [] }, { entries: [{ ...row, membershipRevision: 'b'.repeat(64) }] }, null]) {
    await show(roster);
    await act(() => review.changeReview(row));
    const original = review.confirmRemoval;
    await show(next, next ? {} : { isError: true, error: { status: 403 } });
    await show(roster);
    assert.ok(!review.member);
    await act(original);
    assert.equal(calls.length, 2);
  }
});
