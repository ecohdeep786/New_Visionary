import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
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

async function conflict(t, { latest = newer, filesEdited = false, firstReadFails = '', remoteDraft } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const root = screenRoot(t);
  Object.assign(window, { setTimeout, clearTimeout });
  globalThis.document = new EventTarget();
  const writes = [];
  let tree, reads = 0, positions = 0;
  const client = {
    filesEnabled: true, revisionFilesEnabled: true,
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
  const props = { id, client, initial: { record: original, position: place }, locale: 'en' };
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
  await act(async () => { input().onChange({ target: { value: edits } }); });
  if (filesEdited) await act(async () => { files().onSelect('a', false); });
  await flush();
  assert.deepEqual(writes, [{ projectId: id, expectedRevision: 4, content: {
    ...payload(edits), sourceRevision: 1, fileIds: filesEdited ? ['b'] : ['a', 'b'],
  } }]);
  assert.ok(label('Keep my edits'));
  const attemptToLeave = () => act(async () => { await router.navigate('/dashboard/home'); });
  return { writes, input, files, label, click, flush, attemptToLeave };
}

function unloadBlocked() {
  const event = new Event('beforeunload', { cancelable: true });
  Object.defineProperty(event, 'returnValue', { writable: true });
  return !window.dispatchEvent(event);
}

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
