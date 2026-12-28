import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { orgAuditKey, orgAuditURL } from '../src/services/organizationClient.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, Organization;
before(async () => {
  server = await screenServer({
    'hooks/useWorkspace.js': "export const useWorkspace = () => ({ ctx: { role: 'organization', personId: 'operator', workspaceId: 'school', locale: 'en' } });",
    'lib/AuthContext.jsx': 'export const useAuth = () => ({ user: { account_features: { organization: true } } });',
    'lib/roleSetup.js': 'export const hasOrganizationRole = () => true;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
    'components/dashboard/RoleSetup.jsx': 'export default () => null;',
    'components/dashboard/OrganizationInvitations.jsx': 'export default () => null;',
  });
  ({ default: Organization } = await server.ssrLoadModule('/src/components/dashboard/AccountOrganization.jsx'));
});
after(() => server.close());

const position = { period: 30, source: 'all', cursor: null, eventId: 'event' };
const record = { position, revision: 5, workspaceName: 'Private School', asOf: '2026-12-01T00:00:00Z',
  entries: [{ id: 'event', operation: 'workspace.create', at: '2026-11-01T00:00:00Z', actorName: 'Private Member' }] };
const key = orgAuditKey('operator', 'school', position);
const sibling = orgAuditKey('operator', 'school', { ...position, period: 7 });
const unrelated = [orgAuditKey('another', 'school', position), orgAuditKey('operator', 'another', position)];
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });

async function audit(t, read = async () => record) {
  const root = screenRoot(t);
  const cache = new QueryClient({ defaultOptions: { queries: { staleTime: 300000, refetchOnWindowFocus: false } } });
  t.after(() => cache.clear());
  for (const k of [key, sibling, ...unrelated]) cache.setQueryData(k, record);
  const service = { audit: read };
  let tree, location;
  function Harness() {
    location = useLocation();
    const page = Organization({ area: 'audit' });
    const component = page.type(page.props);
    tree = component.type({ ...component.props, client: service });
    return null;
  }
  await act(async () => root.render(createElement(QueryClientProvider, { client: cache },
    createElement(MemoryRouter, { initialEntries: [orgAuditURL(position)] }, createElement(Harness)))));
  await flush();
  const find = text => findElement(tree, node => node.props?.children === text)?.props;
  const hidden = () => {
    assert.equal(find('Private School'), undefined);
    assert.equal(find('Close details'), undefined);
    assert.equal(find('Retry change'), undefined);
    assert.equal(Boolean(findElement(tree, node => node.props?.event?.actorName === 'Private Member')), false);
  };
  return { cache, service, hidden, find, location: () => location, query: cache.getQueryCache().find({ queryKey: key }) };
}

test('Audit rechecks even a fresh page and hides private details while refreshing or paused', async t => {
  const fresh = Promise.withResolvers();
  const { cache, query, hidden, find, service } = await audit(t, () => fresh.promise);
  hidden();
  fresh.resolve(record);
  await flush();
  const stale = find('Close details').onClick;
  const next = Promise.withResolvers();
  service.audit = () => next.promise;
  cache.getQueryCache().onFocus();
  assert.equal(query.state.fetchStatus, 'fetching');
  let writes = 0;
  service.save = () => { writes++; };
  await act(async () => { await stale(); });
  await flush();
  assert.equal(writes, 0);
  hidden();
  next.resolve(record);
  await flush();
  assert.ok(find('Private School'));
  query.setState({ fetchStatus: 'paused' });
  await flush();
  hidden();
});

for (const saveDenied of [true, false]) test('Audit clears the whole private page set after ' +
    (saveDenied ? 'a denied change' : 'a denied read') + ' even when recovery fails', async t => {
  const { cache, service, hidden, find } = await audit(t);
  const close = find('Close details').onClick;
  const later = Promise.withResolvers();
  service.audit = saveDenied ? () => later.promise : async () => { throw { status: 403 }; };
  service.save = async () => { throw { status: 404 }; };
  await act(async () => {
    if (saveDenied) await close();
    else await cache.refetchQueries({ queryKey: key, exact: true });
  });
  await flush();
  hidden();
  for (const k of [key, sibling]) assert.equal(cache.getQueryData(k), null);
  for (const k of unrelated) assert.equal(cache.getQueryData(k), record);
  service.audit = async () => { throw { status: 503 }; };
  if (saveDenied) later.reject({ status: 503 });
  else await cache.refetchQueries({ queryKey: key, exact: true });
  await flush();
  hidden();
  service.audit = async () => record;
  await cache.refetchQueries({ queryKey: key, exact: true });
  await flush();
  assert.ok(find('Private School'));
});

test('Audit keeps one interrupted command and accepts the server cursor on confirmed retry', async t => {
  const { service, find, location } = await audit(t);
  const commands = [];
  const updated = { ...record, revision: 6, position: { ...position, cursor: 'page.' + 'a'.repeat(64), eventId: null } };
  service.save = async command => {
    commands.push(command);
    if (commands.length === 1) throw { status: 503 };
    return { revision: updated.revision };
  };
  service.audit = async () => updated;
  const closeDetails = find('Close details').onClick;
  await act(async () => { await closeDetails(); });
  await act(async () => { find('Retry change').onClick(); });
  await flush();
  assert.equal(commands.length, 2);
  assert.deepEqual(commands[1], commands[0]);
  assert.equal(location().pathname + location().search, orgAuditURL(updated.position));
  assert.ok(find('View details'));
  await act(async () => { await closeDetails(); });
  assert.equal(commands.length, 2);
});

test('Audit refreshes expired filters without reusing an expired cursor and respects rate limits', async t => {
  const { cache, query, find, service } = await audit(t, async () => { throw { status: 409 }; });
  const reset = { ...position, eventId: null };
  const next = { ...record, position: reset, revision: 6 };
  service.audit = async view => view === null ? next : { ...record, position: view };
  let saved;
  service.save = async command => { saved = command; return { revision: 6 }; };
  await act(async () => { await find('Refresh audit').onClick(); });
  await flush();
  assert.deepEqual(saved.position, reset);
  assert.equal(saved.expectedRevision, 5);
  assert.equal(find('Private School').children, record.workspaceName);
  assert.equal(query.getObserversCount(), 0);
  const page = cache.getQueryCache().find({ queryKey: orgAuditKey('operator', 'school', reset) });
  const error = { status: 429, retryAt: Date.now() + 60000 };
  page.setState({ status: 'error', error });
  cache.getQueryCache().onFocus();
  cache.getQueryCache().onOnline();
  assert.equal(page.state.fetchStatus, 'idle');
});

for (const status of [409, 503]) test('an expired Audit page offers safe recovery when its change returns ' + status, async t => {
  const { service, find, location } = await audit(t, async () => { throw { status: 409 }; });
  const replacement = { ...position, eventId: null, period: status === 409 ? 7 : 30 };
  const commands = [];
  service.audit = async view => ({ ...record, position: view ?? replacement, revision: view ? 5 : 6 });
  service.save = async command => {
    commands.push(command);
    if (commands.length === 1) throw { status };
    return { revision: 6 };
  };
  await act(async () => { await find('Refresh audit').onClick(); });
  assert.equal(find('Private School'), undefined);
  const action = status === 409 ? 'Load saved view' : 'Retry change';
  assert.ok(find(action));
  await act(async () => { await find(action).onClick(); });
  await flush();
  assert.equal(commands.length, status === 409 ? 1 : 2);
  if (status === 503) assert.deepEqual(commands[1], commands[0]);
  assert.equal(location().pathname + location().search, orgAuditURL(replacement));
  assert.ok(find('Private School'));
});

test('a late audit save cannot repopulate a filter after access is withdrawn', async t => {
  const { cache, hidden, service, find, location } = await audit(t);
  const later = Promise.withResolvers();
  service.save = () => later.promise;
  let pending;
  await act(async () => { pending = find('Close details').onClick(); });
  service.audit = async () => { throw { status: 403 }; };
  await act(async () => { await cache.refetchQueries({ queryKey: key, exact: true }); });
  await flush();
  hidden();
  const other = { ...position, eventId: null };
  service.audit = async () => ({ ...record, position: other, revision: 6 });
  later.resolve({ revision: 6 });
  await act(async () => { await pending; });
  await flush();
  hidden();
  assert.equal(cache.getQueryData(orgAuditKey('operator', 'school', other)), undefined);
  assert.equal(location().pathname + location().search, orgAuditURL(position));
});

test('a successful recheck during a pending change offers confirmation of the original command', async t => {
  const { cache, service, find } = await audit(t);
  const later = Promise.withResolvers();
  const commands = [];
  service.save = command => { commands.push(command); return later.promise; };
  let pending;
  await act(async () => { pending = find('Close details').onClick(); });
  await act(async () => { await cache.refetchQueries({ queryKey: key, exact: true }); });
  await flush();
  later.resolve({ revision: 6 });
  await act(async () => { await pending; });
  await flush();
  service.audit = async () => ({ ...record, position: { ...position, eventId: null }, revision: 6 });
  await act(async () => { find('Retry change').onClick(); });
  await flush();
  assert.equal(commands.length, 2);
  assert.deepEqual(commands[1], commands[0]);
});
