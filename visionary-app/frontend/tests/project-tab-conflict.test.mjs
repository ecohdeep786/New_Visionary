import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { connectedSurfaceCopy } from '../src/lib/connectedSurfaceCopy.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, Editor;
before(async () => {
  server = await screenServer({
    'hooks/useWorkspace.js': 'export const useWorkspace = () => ({});',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  ({ default: Editor } = await server.ssrLoadModule('/src/components/dashboard/PrivateProjectEditor.jsx'));
});
after(() => server?.close());

const id = 'two-tabs';
const payload = body => ({ title: 'Project', body, status: 'draft', milestones: [false, false, false] });
const head = (revision, body, ids) => ({
  project: { id, title: 'Project', currentRevision: revision },
  head: { revisionNo: revision, payload: payload(body), files: ids.map(uploadId => ({ uploadId, name: uploadId })) },
});
const original = head(1, 'First version', ['a', 'b']);
const newer = head(2, 'Saved by the other tab', ['c']);
const place = { id: 'activity', open: true, step: 'editor', offset: 0, revision: 4 };
const edits = 'Changes in this tab';

test('KAN-73 returning to the original document address never reuses the first project or position', async t => {
  const app = await screenServer({
    'hooks/useWorkspace.js': 'export const useWorkspace = () => ({ctx: {personId:"one", workspaceId:"personal", locale:"en"}});',
    'lib/AuthContext.jsx': 'export const useAuth = () => ({serverSession: window.firstVisit});',
    'hooks/useHydrated.js': 'export const useHydrated = () => window.hydrated;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
    'services/privateProjects.js': 'export const privateProjects = () => ({available: async () => true});',
    'components/dashboard/PrivateProjectEditor.jsx': 'export default function Editor() {}',
    'components/dashboard/PrivateProjectList.jsx': 'export default function List() {}',
  });
  t.after(() => app.close());
  const { default: Projects } = await app.ssrLoadModule('/src/pages/dashboard/AccountProjects.jsx');
  const root = screenRoot(t);
  const path = '/dashboard/build?artifact=' + id;
  window.firstVisit = { path, build: { workspaceId: 'personal', projectId: id, activityId: null,
    features: { private_projects: true }, record: original, position: place } };
  window.hydrated = false;
  let view;
  function Capture() {
    const access = Projects();
    view = access.type(access.props);
    return null;
  }
  const router = createMemoryRouter([{ path: '/dashboard/build', Component: Capture }], { initialEntries: [path] });
  t.after(() => router.dispose());
  await act(async () => root.render(createElement(RouterProvider, { router })));
  assert.equal(view.props.initial.record, original);
  window.hydrated = true;
  await act(async () => view.props.onBack());
  assert.equal(view.props.initialPage, undefined);
  await act(async () => router.navigate(-1));
  assert.equal(router.state.location.search, '?artifact=' + id);
  assert.equal(view.props.initial, null, 'the editor must request the current revision and position again');
});

async function conflict(t, { latest = newer, filesEdited = false, firstReadFails = '', remoteDraft, tools = false } = {}) {
  const writes = [];
  let reads = 0, positions = 0;
  const client = {
    filesEnabled: true, revisionFilesEnabled: true,
    ...(tools && { sources: {}, copilot: {} }),
    async current() {
      if (++reads === 1 && firstReadFails === 'project') throw Error('Interrupted project read');
      return latest;
    },
    position: {
      async read() {
        if (++positions === 1 && firstReadFails === 'position') throw Error('Interrupted position read');
        return { ...place, revision: 5, draft: remoteDraft };
      },
      async save(projectId, base, { content }) {
        writes.push({ projectId, expectedRevision: base.revision, content });
        if (writes.length === 1) throw Object.assign(Error('Changed on another device'), {
          status: 409, code: latest === original ? 'revision_conflict' : 'source_revision_conflict',
        });
        return { ...base, revision: base.revision + 1, draft: content };
      },
    },
  };
  const tab = await mountEditor(t, client, { record: original, position: place });
  const { input, files, flush, label } = tab;
  await act(async () => { input().onChange({ target: { value: edits } }); });
  if (filesEdited) await act(async () => { files().onSelect('a', false); });
  await flush();
  assert.deepEqual(writes, [{ projectId: id, expectedRevision: 4, content: {
    ...payload(edits), sourceRevision: 1, fileIds: filesEdited ? ['b'] : ['a', 'b'],
  } }]);
  assert.ok(label('Keep my edits'));
  return { ...tab, writes, readCounts: () => [reads, positions] };
}

async function mountEditor(t, client, initial) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const root = screenRoot(t);
  Object.assign(window, { setTimeout, clearTimeout });
  globalThis.document = new EventTarget();
  let tree;
  const props = { id, client, initial, locale: 'en' };
  function Capture() {
    tree = Editor(props);
    return null;
  }
  const router = createMemoryRouter([{ path: '*', element: createElement(Capture) }]);
  t.after(() => { router.dispose(); delete globalThis.document; });
  await act(async () => root.render(createElement(RouterProvider, { router })));
  const input = () => findElement(tree, node => node.props?.['aria-label'] === 'Your working document')?.props;
  const files = () => findElement(tree, node => node.props?.selection)?.props;
  const label = value => findElement(tree, node => [node.props?.children].flat().includes(value))?.props;
  const click = async value => {
    const button = label(value);
    assert.ok(button?.onClick, 'Expected action ' + value);
    assert.ok(!button.disabled, 'Action disabled ' + value);
    await act(async () => { button.onClick(); });
  };
  const flush = () => act(async () => { t.mock.timers.tick(500); });
  const attemptToLeave = () => act(async () => { await router.navigate('/dashboard/home'); });
  const source = () => findElement(tree, node => node.props?.onState)?.props;
  const copilot = () => findElement(tree, node => node.props?.onPending)?.props;
  return { input, files, label, click, flush, attemptToLeave, source, copilot };
}

function unloadBlocked() {
  const event = new Event('beforeunload', { cancelable: true });
  Object.defineProperty(event, 'returnValue', { writable: true });
  return !window.dispatchEvent(event);
}

test('KAN-73 a saved working copy does not confirm a failed revision and retry keeps its text', async t => {
  const writes = [];
  const client = {
    draftOnly: true, revisionFilesEnabled: true,
    position: {
      async read() { return place; },
      async save(_, base, { content }) { return { ...base, revision: base.revision + 1, draft: content }; },
    },
    async save(_, command) {
      writes.push(command);
      throw Object.assign(Error('Invalid project command.'), { status: 400 });
    },
  };
  const tab = await mountEditor(t, client, { record: original, position: place });
  await act(async () => { tab.input().onChange({ target: { value: edits } }); });
  await tab.flush();
  await tab.click('Save');
  assert.equal(writes.length, 1);
  assert.equal(tab.input().value, edits);
  assert.equal(tab.label('Saved to your account'), undefined);
  assert.equal(tab.label('Project saved.'), undefined);
  assert.ok(tab.label('Working draft saved. The project version is unchanged.'));
  assert.equal(writes[0].baseRevision, 1);
  assert.deepEqual(writes[0].fileIds, ['a', 'b']);
  assert.deepEqual(writes[0].draft, payload(edits));
  await tab.click('Save');
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1].draft, payload(edits));
});

test('KAN-73 capable workspaces always pin self-review and never retry with fewer fields on an error', async t => {
  const writes = [];
  const client = { draftOnly: false, async save(_, command) {
    writes.push(command);
    throw Object.assign(Error('Invalid project command.'), { status: 400 });
  } };
  const tab = await mountEditor(t, client, { record: original });
  await act(async () => { tab.input().onChange({ target: { value: edits } }); });
  await tab.click('Save');
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].draft, { ...payload(edits), reviewVersion: 1 });
  assert.equal(tab.input().value, edits);
});

test('KAN-73 a reviewed head cannot be saved as a plain draft on an older connection', async t => {
  const reviewed = { ...original, head: { ...original.head, payload: {
    ...original.head.payload, review: { kind: 'self-review', version: 1 },
  } } };
  const tab = await mountEditor(t, { draftOnly: true }, { record: reviewed });
  await act(async () => { tab.input().onChange({ target: { value: edits } }); });
  assert.ok(tab.label('Save').disabled);
  assert.ok(tab.label('Saving this review requires an updated project service. Keep your edits here.'));
  assert.equal(tab.input().value, edits);
});

test('a tab whose original base moved must compare before any autosave or manual save', async t => {
  const tab = await conflict(t);
  await tab.click('Keep my edits');
  await tab.flush();
  assert.equal(tab.writes.length, 1, 'No implicit rebase after refreshing the position');
  assert.ok(tab.label('Saved by the other tab'));
  assert.equal(tab.input().value, edits);
  assert.equal(tab.label('Save').disabled, true);
  assert.equal(tab.label('Save my place').disabled, true);
  assert.equal(tab.label('Saving your draft…'), undefined);
  assert.ok(unloadBlocked());
  await act(async () => { document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); });
  assert.equal(tab.writes.length, 1);
  await tab.click('Keep my edits');
  await tab.flush();
  assert.deepEqual(tab.writes.slice(1), [{ projectId: id, expectedRevision: 5,
    content: { ...payload(edits), fileIds: ['c'], sourceRevision: 2 } }]);
});

test('keeping edits after comparison preserves the tab’s explicit attachment changes', async t => {
  const tab = await conflict(t, { filesEdited: true });
  await tab.click('Keep my edits');
  assert.ok(tab.label('Use saved version'));
  await tab.click('Keep my edits');
  await tab.flush();
  assert.deepEqual(tab.writes[1].content, { ...payload(edits), sourceRevision: 2, fileIds: ['b'] });
});

test('choosing the saved version replaces a stale draft with its saved text and attachments', async t => {
  const tab = await conflict(t, { filesEdited: true, remoteDraft: { ...payload('Old draft'), sourceRevision: 1, fileIds: [] } });
  await tab.click('Keep my edits');
  await tab.click('Use saved version');
  await tab.flush();
  assert.equal(tab.input().value, newer.head.payload.body);
  assert.deepEqual(tab.files().selection, ['c']);
  assert.deepEqual(tab.writes[1].content, { ...newer.head.payload, sourceRevision: 2, fileIds: ['c'] });
});

test('a position-only conflict with the same project version needs no second choice', async t => {
  const tab = await conflict(t, { latest: original });
  await tab.click('Keep my edits');
  assert.equal(tab.label('Use saved version'), undefined);
  await tab.flush();
  assert.deepEqual(tab.writes.slice(1), [{ ...tab.writes[0], expectedRevision: 5 }]);
});

test('Load saved place directly still opens the other tab’s confirmed work', async t => {
  const tab = await conflict(t);
  await tab.click('Load saved place');
  assert.equal(tab.input().value, newer.head.payload.body);
  assert.equal(tab.label('Use saved version'), undefined);
  assert.ok(!unloadBlocked());
  await tab.flush();
  assert.equal(tab.writes.length, 1);
});

for (const firstReadFails of ['project', 'position']) {
  test('retrying an interrupted ' + firstReadFails + ' read still compares against the original base', async t => {
    const tab = await conflict(t, { firstReadFails });
    await tab.click('Keep my edits');
    assert.ok(unloadBlocked());
    await tab.attemptToLeave();
    await tab.click('Keep editing');
    await tab.click(firstReadFails === 'project' ? 'Retry' : 'Load saved place');
    await tab.flush();
    assert.equal(tab.input().value, edits);
    assert.ok(tab.label('Saved by the other tab'));
    assert.equal(tab.writes.length, 1);
  });
}

const pendingNotice = 'Save or resolve pending changes to source files or your Copilot prompt before reloading.';

for (const editor of ['source file', 'Copilot prompt']) {
  test('an unsettled ' + editor + ' prevents either position reload until it can be resolved', async t => {
    const tab = await conflict(t, { tools: true });
    const pending = value => act(async () => {
      if (editor === 'source file') tab.source().onState({ unsaved: value, headRevision: 1 });
      else tab.copilot().onPending(value);
    });
    await pending(true);
    const actions = ['Load saved place', 'Keep my edits'];
    for (const action of actions) {
      const button = tab.label(action);
      // Exercise the editor handler directly as well as checking the native disabled state.
      await act(async () => { button.onClick(); });
      assert.deepEqual(tab.readCounts(), [0, 0]);
      assert.equal(button.disabled, true);
    }
    assert.ok(tab.label(pendingNotice));
    assert.equal(tab.input().value, edits);
    assert.equal(tab.source().locked, false);
    assert.equal(tab.copilot().blocked, false);
    await pending(false);
    assert.equal(tab.label(pendingNotice), undefined);
    for (const action of actions) assert.equal(tab.label(action).disabled, false);
    await tab.click(editor === 'source file' ? 'Load saved place' : 'Keep my edits');
    assert.deepEqual(tab.readCounts(), [1, 1]);
    assert.equal(tab.input().value, editor === 'source file' ? newer.head.payload.body : edits);
  });
}

test('resolving the source conflict alone leaves the Copilot prompt protected', async t => {
  const tab = await conflict(t, { tools: true });
  await act(async () => {
    tab.source().onState({ unsaved: true, headRevision: 1 });
    tab.copilot().onPending(true);
  });
  await act(async () => { tab.source().onState({ unsaved: false, headRevision: 1 }); });
  assert.equal(tab.label('Keep my edits').disabled, true);
  assert.equal(tab.label('Load saved place').disabled, true);
  await act(async () => { tab.copilot().onPending(false); });
  await tab.click('Keep my edits');
  assert.ok(tab.label('Use saved version'));
});

test('the pending-edit guidance is translated for Hindi and Bengali', () => {
  assert.match(connectedSurfaceCopy('hi')(pendingNotice), /[\u0900-\u097f]/);
  assert.match(connectedSurfaceCopy('bn')(pendingNotice), /[\u0980-\u09ff]/);
});

for (const state of ['loading', 'saving', 'retry', 'conflict', 'unavailable', 'no position']) {
  test('restore confirmation follows the project position while ' + state, async t => {
    const pending = Promise.withResolvers();
    const saves = [];
    const restored = { ...original.head, revisionNo: 3, manifest: { contentDigest: 'restored' } };
    const restore = t.mock.fn(async () => restored);
    const position = {
      read: async () => state === 'loading' ? pending.promise : { ...place, revision: 6 },
      async save(projectId, base, change) {
        saves.push(change);
        if (saves.length === 1) {
          if (state === 'saving') await pending.promise;
          const status = { retry: 503, conflict: 409, unavailable: 403 }[state];
          if (status) throw Object.assign(Error('Position not confirmed'), { status });
        }
        return { ...base, step: change.step, revision: base.revision + 1 };
      },
    };
    const client = {
      position: state === 'no position' ? undefined : position,
      restore,
      current: async () => restore.mock.callCount()
        ? { ...newer, project: { ...newer.project, currentRevision: 3 }, head: restored } : newer,
    };
    const tab = await mountEditor(t, client, { record: newer, position: state === 'loading' ? undefined : place,
      history: { items: [{ ...original.head, savedAt: '2026-01-01T12:00:00Z', manifest: { restoredFrom: null } }] } });
    let accept = false;
    const confirm = t.mock.fn(() => accept);
    window.confirm = confirm;
    if (state !== 'loading' && client.position) {
      await tab.click('Save my place');
      assert.equal(saves.length, 1);
      assert.equal(saves[0].content, undefined, 'Only the view changed');
    }

    const label = 'Restore this version';
    if (['loading', 'saving', 'retry', 'conflict'].includes(state)) {
      const button = tab.label(label);
      assert.equal(button.disabled, true);
      await act(async () => { button.onClick(); });
      assert.equal(confirm.mock.callCount(), 0);
      if (state === 'retry') await tab.click('Try again');
      else if (state === 'conflict') await tab.click('Keep my edits');
      else await act(async () => { pending.resolve(place); });
      await tab.flush();
      assert.equal(confirm.mock.callCount(), 0);
      assert.equal(restore.mock.callCount(), 0);
    }

    await tab.click(label);
    assert.equal(confirm.mock.callCount(), 1);
    assert.equal(restore.mock.callCount(), 0);
    accept = true;
    await tab.click(label);
    assert.equal(confirm.mock.callCount(), 2);
    assert.equal(restore.mock.callCount(), 1);
    const [projectId, command] = restore.mock.calls[0].arguments;
    assert.equal(projectId, id);
    assert.equal(command.baseRevision, 2);
    assert.equal(command.fromRevision, 1);
  });
}
