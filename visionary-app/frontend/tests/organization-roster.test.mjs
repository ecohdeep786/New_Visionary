import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { StaticRouter } from 'react-router-dom';
import { screenServer } from './helpers/reactScreen.mjs';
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
