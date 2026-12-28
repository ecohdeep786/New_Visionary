import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { projectCopilotCopy } from '../src/lib/projectCopilotCopy.js';
import { projectCopilotClient } from '../src/services/projectCopilotClient.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

const owner = { version: 1, uid: 'owner', workspaceId: 'studio', projectId: 'portfolio' };
const project = owner.projectId;
const runId = '10000000-0000-4000-8000-000000000001';
const otherId = '10000000-0000-4000-8000-000000000002';
const stamp = '2026-12-27T12:00:00.000Z';
const proposalDigest = 'b'.repeat(64);
const original = { runId, status: 'ready', revision: 4, projectRevision: 3, createdAt: stamp, updatedAt: stamp };
const ready = { ...original, sourceDigest: 'a'.repeat(64), prompt: 'Organize my notes', appliedRevision: null, proposalDigest,
  plan: { summary: 'Organize the header', steps: [{ title: 'Notes', detail: 'Insert a header' }] },
  changes: [{ path: 'notes.txt', before: 'Before', after: 'Private replacement' }] };
const dismissed = { ...ready, status: 'cancelled', dismissed: true, revision: 5, plan: null, changes: [], proposalDigest: null };
const receipt = { ...owner, runId, proposalDigest, revision: 5, status: 'cancelled', dismissed: true, replayed: false };
const review = { proposalDigest, revision: 4 };
const path = '/projects/portfolio/copilot/runs/' + runId;
const clientFor = send => projectCopilotClient(owner.uid, owner.workspaceId, id => '/projects/' + id, send);
const state = (run = ready, items = [original]) => ({ ...owner, canDismiss: true, adapterVersion: null, run, items,
  prompt: { revision: 3, text: ready.prompt, updatedAt: stamp },
  source: { projectRevision: 3, baseRevision: 3, draftRevision: 2, digest: ready.sourceDigest } });

test('Dismiss sends only the reviewed digest and confirms both the first decision and a replay', async () => {
  const calls = [];
  const client = clientFor(async (endpoint, options) => {
    calls.push([endpoint, options]);
    return { ...receipt, replayed: calls.length > 1 };
  });
  for (const replayed of [false, true]) {
    const saved = await client.reject(project, runId, review);
    assert.equal(saved.dismissed, true);
    assert.equal(saved.revision, 5);
    assert.equal(saved.replayed, replayed);
  }
  const expected = [path + '/reject', { method: 'POST', body: { version: 1, proposalDigest } }];
  assert.deepEqual(calls, [expected, expected]);
  await assert.rejects(client.reject(project, runId, { ...review, proposalDigest: 'bad' }));
  await assert.rejects(client.reject(project, '../other', review));
  assert.equal(calls.length, 2);
});

test('a wrong account, scope, digest, decision, revision or private content cannot confirm dismissal', async () => {
  for (const patch of [{ uid: 'other' }, { workspaceId: 'elsewhere' }, { projectId: 'other' }, { runId: otherId },
    { version: 2 }, { proposalDigest: 'd'.repeat(64) }, { revision: 4 }, { revision: 6 }, { dismissed: false },
    { status: 'ready' }, { replayed: 'false' }, { prompt: 'private' }, { proposal: ready.plan }]) {
    const client = clientFor(async () => ({ ...receipt, ...patch }));
    await assert.rejects(client.reject(project, runId, review), { status: 503 });
  }
});

test('selected history and progress refuse contradictory or unredacted dismissal records', async () => {
  for (const run of [{ ...ready, dismissed: true }, { ...dismissed, dismissed: 'yes' }, { ...dismissed, plan: ready.plan },
    { ...dismissed, proposalDigest }, { ...dismissed, changes: ready.changes }]) {
    const client = clientFor(async () => ({ ...state(run), runId, revision: run.revision }));
    await assert.rejects(client.state(project, runId), { status: 503 });
    await assert.rejects(client.read(project, runId, 2), { status: 503 });
  }
  const corruptHistory = clientFor(async () => state(ready, [{ ...original, runId: otherId, dismissed: true }]));
  await assert.rejects(corruptHistory.state(project), { status: 503 });
  const cancelled = { ...dismissed };
  delete cancelled.dismissed;
  const legacy = clientFor(async (endpoint, options) => {
    assert.equal(endpoint, path + '/cancel');
    assert.deepEqual(options, { method: 'POST' });
    return { ...owner, run: cancelled };
  });
  assert.equal((await legacy.cancel(project, runId)).dismissed, undefined);
  await assert.rejects(clientFor(async () => ({ ...owner, run: dismissed })).cancel(project, runId), { status: 503 });
});

let server, Panel;
before(async () => {
  server = await screenServer({ 'api/firebase/authAdapter.js': 'export const firebaseAuth = {};' });
  ({ default: Panel } = await server.ssrLoadModule('/src/components/dashboard/ProjectCopilotPanel.jsx'));
});
after(() => server?.close());

const prefix = ['account', owner.uid, 'project-copilot', owner.workspaceId, project];
const freshSummary = { ...original, revision: 5, status: 'cancelled', dismissed: true };
const noop = () => {};

async function mount(t, { run = ready, send, selected = null, locale = 'en', stale = false, capabilities = {} } = {}) {
  // Flush the query notification queue without racing the prompt's 650 ms autosave.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const root = screenRoot(t);
  const cache = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  t.after(() => cache.clear());
  const snapshot = await clientFor(async () => ({
    ...state(run, [run.dismissed ? freshSummary : original, { ...original, runId: otherId }]), ...capabilities,
  })).state(project, selected);
  const requests = [];
  let tree, reload, sourceChanges = 0;
  const client = clientFor(async (url, options) => {
    if (options.method === 'POST') requests.push([url, options.body]);
    return send ? send(url, options) : options.method === 'POST' ? receipt : state(dismissed, [freshSummary]);
  });
  const props = { client, accountId: owner.uid, workspaceId: owner.workspaceId, projectId: project, selected,
    seed: { value: snapshot }, locale, onSelect: noop, onPending: noop, onApplying: noop, onSourceChange: () => { sourceChanges++; },
    sourceState: { headRevision: 3, draft: { digest: stale ? 'f'.repeat(64) : ready.sourceDigest, revision: 2 }, blocksVersion: stale } };
  function Capture({ content }) {
    reload = content.props.reload;
    tree = content.type(content.props);
    return null;
  }
  function Harness() {
    const panel = Panel(props);
    const content = findElement(panel, child => child.props?.client === client);
    if (content) return createElement(Capture, { content });
    tree = panel;
    return null;
  }
  await act(async () => root.render(createElement(QueryClientProvider, { client: cache }, createElement(Harness))));
  const text = label => findElement(tree, node => node.props?.children === label)?.props;
  const input = () => findElement(tree, node => node.type === 'textarea')?.props;
  return {
    cache, requests, text, input, sourceChanges: () => sourceChanges,
    proposal: () => renderToStaticMarkup(findElement(tree, node => node.props?.run?.runId === runId) ?? null),
    error: () => findElement(tree, node => node.props?.role === 'alert')?.props,
    click: label => act(async () => { await text(label).onClick(); t.mock.timers.tick(10); }),
    reload: () => act(async () => { await reload(); t.mock.timers.tick(10); }),
  };
}

test('Dismiss leaves an unsaved prompt and changed source alone and removes the patch from every local view', async t => {
  const view = await mount(t, { stale: true });
  assert.equal(view.text('Apply to source draft').disabled, true);
  assert.equal(view.text('Dismiss')?.variant, 'quiet');
  assert.ok(!view.text('Dismiss').disabled);
  const selectedKey = [...prefix, runId];
  const secondKey = [...prefix, otherId];
  const otherProject = [...prefix.slice(0, -1), 'other', runId];
  view.cache.setQueryData(selectedKey, state());
  view.cache.setQueryData([...selectedKey, 'progress', runId], ready);
  view.cache.setQueryData(secondKey, state({ ...ready, runId: otherId }, [original, { ...original, runId: otherId }]));
  view.cache.setQueryData(otherProject, state());
  await act(async () => view.input().onChange({ target: { value: 'Unsent changes' } }));
  await view.click('Dismiss');
  assert.deepEqual(view.requests, [[path + '/reject', { version: 1, proposalDigest }]]);
  assert.equal(view.sourceChanges(), 0);
  assert.equal(view.input().value, 'Unsent changes');
  assert.equal(view.text('Dismissed')?.role, 'status');
  assert.equal(view.text('Apply to source draft'), undefined);
  assert.equal(view.proposal(), '');
  for (const key of [[...prefix, null], selectedKey]) {
    const snapshot = view.cache.getQueryData(key);
    assert.equal(snapshot.run.dismissed, true);
    assert.equal(snapshot.run.proposalDigest, null);
    assert.deepEqual(snapshot.run.changes, []);
    assert.equal(snapshot.run.plan, null);
    assert.equal(snapshot.items[0].dismissed, true);
    assert.equal(view.cache.getQueryData([...key, 'progress', runId])?.plan, null);
  }
  assert.equal(view.cache.getQueryData(secondKey).run.runId, otherId);
  assert.equal(view.cache.getQueryData(secondKey).items[0].dismissed, true);
  assert.equal(view.cache.getQueryData(otherProject).run.status, 'ready');
});

test('plan-only dismissal survives a lost reply, blocks double clicks and retries exactly the reviewed proposal', async t => {
  let first = true;
  const view = await mount(t, { run: { ...ready, changes: [] }, send: async (_url, options) => {
    if (options.method !== 'POST') return state(dismissed, [freshSummary]);
    if (first) { first = false; throw Object.assign(Error('offline'), { status: 503 }); }
    return { ...receipt, replayed: true };
  } });
  assert.equal(view.text('Apply to source draft'), undefined);
  assert.ok(view.text('Dismiss'));
  const dismiss = view.text('Dismiss').onClick;
  await act(async () => Promise.all([dismiss(), dismiss()]));
  assert.equal(view.requests.length, 1);
  assert.ok(view.error());
  assert.ok(view.text('Dismiss').disabled);
  assert.match(view.proposal(), /Organize the header/);
  await view.click('Try again');
  assert.equal(view.requests.length, 2);
  assert.deepEqual(view.requests[0], view.requests[1]);
  assert.equal(view.text('Dismissed')?.role, 'status');
  assert.equal(view.error(), undefined);
});

test('another device’s decision clears stale selections and delayed ready data cannot restore the action', async t => {
  let next = state(dismissed, [freshSummary]);
  const view = await mount(t, { send: async () => next });
  view.cache.setQueryData([...prefix, runId], state());
  assert.ok(view.text('Dismiss'));
  await view.reload();
  assert.equal(view.text('Dismissed')?.role, 'status');
  assert.equal(view.cache.getQueryData([...prefix, runId]).run.dismissed, true);
  next = state();
  await view.reload();
  assert.equal(view.text('Dismissed')?.role, 'status');
  assert.equal(view.text('Dismiss'), undefined);
  assert.equal(view.text('Apply to source draft'), undefined);
  assert.equal(view.cache.getQueryData([...prefix, null]).run.plan, null);
  assert.deepEqual(view.requests, []);
});

test('legacy Copilot or a non-boolean capability keeps Apply available and suppresses Dismiss', async t => {
  const view = await mount(t, { capabilities: { canDismiss: undefined } });
  assert.equal(view.text('Apply to source draft').disabled, false);
  assert.equal(view.text('Dismiss'), undefined);
  for (const canDismiss of [false, null, 1, 'true']) {
    const value = await clientFor(async () => ({ ...state(), canDismiss })).state(project);
    assert.notEqual(value.canDismiss, true);
  }
});

test('a decision conflict rechecks the selected run without overwriting a changed source draft', async t => {
  const applied = { ...ready, status: 'applied', revision: 5, appliedRevision: 3 };
  const view = await mount(t, { stale: true, send: async (_url, options) => {
    if (options.method === 'POST') throw Object.assign(Error('already applied'), { status: 409, code: 'copilot_conflict' });
    return state(applied, [{ ...original, status: 'applied', revision: 5 }]);
  } });
  assert.ok(view.text('Dismiss'));
  await view.click('Dismiss');
  assert.equal(view.sourceChanges(), 0);
  assert.equal(view.text('Applied to source draft')?.role, 'status');
  assert.equal(view.text('Dismissed'), undefined);
  assert.equal(view.text('Try again'), undefined);
});

test('a device cancelling a stale generation refreshes the saved dismissal without reloading the draft', async t => {
  const running = { ...ready, status: 'running', revision: 3, plan: null, changes: [], proposalDigest: null };
  const view = await mount(t, { run: running, stale: true, send: async (url, options) => {
    if (options.method === 'POST') throw Object.assign(Error('already dismissed'), { status: 409, code: 'copilot_conflict' });
    if (url.includes(runId)) return { ...owner, runId, revision: 3, run: null };
    return state(dismissed, [freshSummary]);
  } });
  await view.click('Cancel generation');
  assert.equal(view.sourceChanges(), 0);
  assert.equal(view.error(), undefined);
  assert.equal(view.text('Dismissed')?.role, 'status');
  assert.equal(view.text('Cancel generation'), undefined);
  assert.equal(view.text('Try again'), undefined);
});

test('restored dismissals and cancelled generations have distinct localized labels', async t => {
  const view = await mount(t, { run: dismissed, selected: runId });
  assert.equal(view.text('Dismissed')?.role, 'status');
  assert.equal(view.text('Dismiss'), undefined);
  for (const [locale, script] of [['hi-IN', /\p{Script=Devanagari}/u], ['bn-BD', /\p{Script=Bengali}/u]]) {
    const copy = projectCopilotCopy(locale);
    assert.match(copy('Dismiss'), script);
    assert.match(copy('Dismissed'), script);
    assert.notEqual(copy('Dismissed'), copy('Cancelled'));
  }
});
