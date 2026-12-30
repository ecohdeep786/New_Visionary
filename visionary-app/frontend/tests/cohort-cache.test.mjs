import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { act, createElement as h } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { cohortsKey, emptyCohortDraft } from '../src/services/organizationCohortsClient.js';
import { orgPeopleKey } from '../src/services/organizationClient.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, AccountCohorts, fixture;
before(async () => {
  server = await screenServer({
    'api/firebase/authAdapter.js': "export const firebaseAuth = { currentProfile: () => ({ id: 'operator' }) };",
    'api/firebase/authTransport.js': 'export const fixture = {}; export const createAuthTransport = () => (...args) => fixture.request(...args);',
  });
  ({ fixture } = await server.ssrLoadModule('/src/api/firebase/authTransport.js'));
  ({ default: AccountCohorts } = await server.ssrLoadModule('/src/components/dashboard/AccountCohorts.jsx'));
});
after(() => server?.close());

const cohortId = '60000000-1111-4000-8111-000000000001';
const position = { status: 'active', search: '', after: null, cohortId };
const selection = { view: position, membersAfter: null };
const key = cohortsKey('operator', 'school', selection);
const peopleKey = orgPeopleKey('operator', 'school', { role: 'all', after: null });
const candidate = { id: 'applicant', role: 'MEMBER', name: 'New member', currentAccount: false, joinedAt: '2026-12-01T00:00:00.000Z' };
const saved = cohortsKey('operator', 'school', { view: null, membersAfter: null });
const later = cohortsKey('operator', 'school', { ...selection, membersAfter: 'other' });
const other = [cohortsKey('another', 'school', selection), cohortsKey('operator', 'elsewhere', selection),
  ['account', 'operator', 'organization', 'school', 'people']];
const card = { id: cohortId, name: 'Robotics', purpose: '', size: 1, revision: 2,
  createdAt: '2026-12-01T00:00:00.000Z', archivedAt: null };
const snapshot = { version: 1, uid: 'operator', workspaceId: 'school', workspaceName: 'Private School',
  draft: { revision: 0, value: emptyCohortDraft }, viewRevision: 1, position, items: [card], next: null, pageReset: false,
  selected: { ...card, members: [{ id: 'person', role: 'MEMBER', name: 'Private Member' }], membersAfter: null, nextMember: null } };
const failure = status => { throw Object.assign(Error('Read unavailable'), { status }); };

async function mount(t) {
  const root = screenRoot(t);
  const cache = new QueryClient();
  const writes = [];
  let workspace, detail, picker;
  const state = { read: () => structuredClone(snapshot), write: () => null, people: () => [candidate] };
  fixture.request = async (path, options) => {
    if (path === '/workspaces/school/organization/people?role=all') {
      return { version: 1, uid: 'operator', workspaceId: 'school', workspaceName: 'Private School',
        role: 'all', after: null, nextCursor: null, entries: structuredClone(state.people()) };
    }
    assert.ok(path.startsWith('/workspaces/school/organization/cohorts'));
    if (options.method !== 'POST') return state.read();
    const { action, commandId, expectedRevision } = options.body;
    writes.push(options.body);
    state.write(options.body);
    return { version: 1, uid: 'operator', workspaceId: 'school', commandId, action,
      cohortId: action === 'draft' ? options.body.value.cohortId : cohortId,
      revision: expectedRevision + 1, replayed: false };
  };
  const scope = AccountCohorts({ account: { id: 'operator', account_features: { organization_cohorts: true } },
    active: { id: 'school', role: 'ADMIN' }, locale: 'en' }).props.children;
  function Picker({ element }) {
    picker = element.type(element.props);
    return null;
  }
  function Detail({ element }) {
    detail = element.type(element.props);
    const add = findElement(detail, node => node.props?.add);
    picker = null;
    return add ? h(Picker, { element: add }) : null;
  }
  function Workspace({ element }) {
    workspace = element.type(element.props);
    const row = findElement(workspace, node => node.props?.changeMember);
    detail = null;
    return row ? h(Detail, { element: row }) : null;
  }
  function Screen() {
    const element = scope.type(scope.props);
    workspace = detail = picker = null;
    return element.props.current ? h(Workspace, { element }) : null;
  }
  const router = createMemoryRouter([{ path: '*', element: h(Screen) }],
    { initialEntries: ['/dashboard/cohorts?status=active&cohortId=' + cohortId] });
  t.after(() => { router.dispose(); cache.clear(); });
  await act(async () => root.render(h(QueryClientProvider, { client: cache }, h(RouterProvider, { router }))));
  const find = predicate => findElement([workspace, detail, picker], el => el.props && predicate(el.props))?.props;
  const label = text => find(props => props.children === text);
  const remove = () => label('Remove member');
  const flush = () => act(async () => { await delay(10); });
  const refresh = async () => {
    await act(async () => { await cache.refetchQueries({ queryKey: key, exact: true }); });
    await flush();
  };
  await flush();
  assert.equal(remove().disabled, false);
  for (const k of [saved, later, ...other]) cache.setQueryData(k, snapshot);
  return { cache, state, writes, find, label, remove, refresh, flush, query: cache.getQueryCache().find({ queryKey: key }) };
}

function assertHidden(page) {
  assert.equal(page.label('Private School'), undefined);
  assert.equal(page.label('Private Member'), undefined);
  assert.equal(page.remove(), undefined);
  for (const k of [key, saved, later]) assert.equal(page.cache.getQueryData(k), null);
  for (const k of other) assert.equal(page.cache.getQueryData(k), snapshot);
}

for (const status of [401, 403, 404]) {
  test('cohort ' + status + ' clears every view despite a late page and a subsequent outage', async t => {
    const page = await mount(t);
    const late = Promise.withResolvers();
    const pending = page.cache.fetchQuery({ queryKey: later, queryFn: () => late.promise }).catch(() => null);
    page.state.read = () => failure(status);
    await page.refresh();
    late.resolve(snapshot);
    await pending;
    page.state.read = () => failure(503);
    await page.refresh();
    assertHidden(page);
    page.state.read = () => structuredClone(snapshot);
    await page.refresh();
    assert.ok(page.label('Private Member'));
    assert.equal(page.remove().disabled, false);
    assert.equal(page.writes.length, 0);
  });
}

for (const deniedAt of ['command', 'confirmation']) {
  test('denied membership ' + deniedAt + ' followed by an outage cannot restore the cohort', async t => {
    const page = await mount(t);
    let denied = false;
    page.state.write = () => { if (deniedAt === 'command') failure(403); };
    page.state.read = () => {
      if (!denied && deniedAt === 'confirmation') { denied = true; failure(404); }
      failure(503);
    };
    await act(async () => { await page.remove().onClick(); });
    await page.flush();
    assert.equal(page.writes.length, 1);
    assertHidden(page);
  });
}

for (const fetchStatus of ['paused', 'fetching']) {
  test(fetchStatus + ' cohorts block removal even before the observer renders', async t => {
    const page = await mount(t);
    const previous = page.remove();
    await act(async () => {
      page.query.setState({ fetchStatus });
      await previous.onClick();
    });
    await page.flush();
    assert.equal(page.writes.length, 0);
    assert.equal(page.remove()?.disabled ?? true, true);
    page.query.setState({ fetchStatus: 'idle' });
    await page.refresh();
    assert.equal(page.remove().disabled, false);
    await act(async () => { await previous.onClick(); });
    assert.equal(page.writes.length, 0);
    await act(async () => { await page.remove().onClick(); });
    assert.equal(page.writes.length, 1);
    assert.equal(page.writes[0].memberId, 'person');
    assert.equal(page.writes[0].add, false);
  });
}

test('a late draft read cannot recreate a cohort after denial', async t => {
  const page = await mount(t);
  await act(async () => page.label('Create cohort').onClick());
  const name = () => page.find(props => props.id === 'cohort-name');
  await act(async () => name().onChange({ target: { value: 'Unsaved title' } }));
  const late = Promise.withResolvers();
  const started = Promise.withResolvers();
  page.state.read = () => { started.resolve(); return late.promise; };
  let resolving;
  await act(async () => {
    resolving = page.find(props => props.draft?.resolve).draft.resolve(false);
    await started.promise;
  });
  page.state.read = () => failure(403);
  await page.refresh();
  await act(async () => { late.resolve(snapshot); await resolving; });
  await page.flush();
  assertHidden(page);
});

test('a failed member change can only be retried against its original roster revision', async t => {
  const page = await mount(t);
  page.state.write = () => failure(503);
  await act(async () => { await page.remove().onClick(); });
  const retry = page.label('Retry change');
  assert.ok(retry);
  page.state.read = () => ({ ...snapshot, selected: { ...snapshot.selected, revision: 3 } });
  await page.refresh();
  await act(async () => { await retry.onClick(); });
  assert.equal(page.writes.length, 1);
  assert.equal(page.label('Retry change'), undefined);
  assert.equal(page.remove().disabled, false);
});

test('a pending removal cannot target a person missing from the latest member page', async t => {
  const page = await mount(t);
  page.state.write = () => failure(503);
  await act(async () => { await page.remove().onClick(); });
  page.state.read = () => ({ ...snapshot, selected: { ...snapshot.selected, members: [] } });
  await page.refresh();
  assert.equal(page.remove(), undefined);
  assert.equal(page.label('Retry change'), undefined);
  assert.equal(page.label('Add a person').disabled, false);
  assert.equal(page.writes.length, 1);
});

test('an explicit retry after a fresh unchanged read keeps the original membership command', async t => {
  const page = await mount(t);
  page.state.write = () => failure(503);
  await act(async () => { await page.remove().onClick(); });
  page.state.write = () => null;
  await page.refresh();
  await act(async () => { await page.label('Retry change').onClick(); });
  assert.deepEqual(page.writes, [page.writes[0], page.writes[0]]);
  assert.equal(page.label('Retry change'), undefined);
});

for (const mode of ['paused', 'failed']) test(mode + ' read suspends manual and automatic saves until a fresh read', async t => {
  const page = await mount(t);
  await act(async () => page.label('Create cohort').onClick());
  const name = () => page.find(props => props.id === 'cohort-name');
  const status = () => page.find(props => props.draft?.save);
  await act(async () => name().onChange({ target: { value: 'Unsaved title' } }));
  const earlier = status().draft.save;
  if (mode === 'failed') {
    page.state.read = () => failure(503);
    await page.refresh();
  } else {
    await act(async () => page.query.setState({ fetchStatus: 'paused' }));
    await page.flush();
  }
  await act(async () => { await delay(750); });
  assert.equal(name().value, 'Unsaved title');
  assert.equal(page.writes.length, 0);
  assert.ok(status().disabled || status().draft.readOnly);
  await act(async () => { await earlier(); });
  assert.equal(page.writes.length, 0);
  page.state.read = () => structuredClone(snapshot);
  page.state.write = command => {
    page.state.read = () => ({ ...snapshot, draft: { revision: 1, value: command.value } });
  };
  page.query.setState({ fetchStatus: 'idle' });
  await page.refresh();
  assert.equal(name().value, 'Unsaved title');
  await act(async () => { await status().draft.save(); });
  assert.equal(page.writes.length, 1);
  assert.equal(page.writes[0].value.name, 'Unsaved title');
  assert.equal(status().draft.phase, 'saved');
});

for (const action of ['archive', 'save', 'discard']) {
  for (const mode of ['paused', 'denied']) test(action + ' confirmation cannot write after a ' + mode + ' read', async t => {
    const page = await mount(t);
    if (action !== 'archive') {
      page.state.read = () => ({ ...snapshot, draft: { revision: 2, value: { ...emptyCohortDraft, name: 'My draft' } } });
      await page.refresh();
    }
    await act(async () => {
      if (action === 'save') page.find(props => props.onSubmit).onSubmit({ preventDefault() {} });
      else page.label(action === 'archive' ? 'Archive cohort' : 'Discard draft').onClick();
    });
    const confirm = () => page.find(props => props.variant === 'primary' && props.busy !== undefined && props.onClick);
    const earlier = confirm();
    assert.ok(earlier);
    if (mode === 'paused') {
      await act(async () => {
        page.query.setState({ fetchStatus: 'paused' });
        earlier.onClick();
      });
      await page.flush();
      assert.equal(page.writes.length, 0);
      assert.equal(confirm().disabled, true);
      assert.equal(page.label('Cancel').disabled, false);
      page.query.setState({ fetchStatus: 'idle' });
      await page.refresh();
      await act(async () => earlier.onClick());
      assert.equal(page.writes.length, 0);
      assert.equal(confirm().disabled, false);
      await act(async () => confirm().onClick());
      await page.flush();
      assert.equal(page.writes.length, 1);
      assert.equal(page.writes[0].action, action === 'discard' ? 'draft' : action);
    } else {
      page.state.read = () => failure(403);
      await page.refresh();
      assertHidden(page);
      await act(async () => earlier.onClick());
      assert.equal(page.writes.length, 0);
    }
  });
}

for (const change of ['removed', 'guest', 'denied']) {
  test('an interrupted add requires an eligible selection after the person is ' + change, async t => {
    const page = await mount(t);
    page.state.write = () => failure(503);
    await act(async () => page.label('Add a person').onClick());
    await page.flush();
    const select = () => page.find(props => props.id === 'add-cohort-member');
    const choose = () => act(async () => select().onChange({ target: { value: candidate.id } }));
    const form = () => page.find(props => props.onSubmit);
    await choose();
    const earlier = form();
    await act(async () => earlier.onSubmit({ preventDefault() {} }));
    await page.flush();
    assert.equal(page.writes.length, 1);
    assert.equal(page.writes[0].add, true);
    const retry = page.label('Retry change');
    page.state.people = () => change === 'denied' ? failure(403) : change === 'guest' ? [{ ...candidate, role: 'GUEST' }] : [];
    const reload = async () => {
      await act(async () => { await page.cache.refetchQueries({ queryKey: peopleKey, exact: true }); });
      await page.flush();
    };
    await reload();
    await act(async () => {
      earlier.onSubmit({ preventDefault() {} });
      await retry?.onClick();
    });
    assert.equal(page.writes.length, 1);
    assert.equal(page.label('Add member')?.disabled ?? true, true);
    page.state.write = () => null;
    page.state.people = () => [candidate];
    await reload();
    await choose();
    await act(async () => form().onSubmit({ preventDefault() {} }));
    await page.flush();
    assert.deepEqual(page.writes, [page.writes[0], page.writes[0]]);
  });
}
