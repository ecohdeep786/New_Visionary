import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { projectSourceClient } from '../src/services/projectSourceClient.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, Editor;
before(async () => {
  server = await screenServer({});
  ({ default: Editor } = await server.ssrLoadModule('/src/components/dashboard/ProjectSourceEditor.jsx'));
});
after(() => server?.close());

const owner = { version: 1, uid: 'owner', workspaceId: 'studio', projectId: 'notes' };
const path = 'src/notes.txt';
const start = { start: 0, end: 0, scrollTop: 0 };
const local = 'My unsaved notes';
const cursor = { start: 2, end: 5, scrollTop: 12 };
function draft(revision, text, selection = start) {
  return {
    ...owner, mode: 'draft', baseRevision: 1, headRevision: 1, revision, changed: true,
    manifestDigest: 'a'.repeat(64), selectedPath: path, selection, updatedAt: null, removed: [],
    files: [{ path, size: text.length, digest: 'b'.repeat(64) }],
    file: { path, text }, baseFile: { path, text: 'Saved version' },
  };
}
const original = draft(1, 'Stored draft');
const detached = { ...original, headRevision: 2 };
const rebased = { ...detached, baseRevision: 2, revision: 2 };
const interrupted = () => { throw Error('Response interrupted'); };

async function mount(t, initial = original) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const root = screenRoot(t);
  Object.assign(window, { setTimeout, clearTimeout, confirm: () => true });
  globalThis.document = new EventTarget();
  t.after(() => { delete globalThis.document; });
  const calls = [];
  let tree, state, view = initial;
  const client = projectSourceClient(owner.uid, owner.workspaceId, id => '/projects/' + id, async (_, { body }) => {
    if (!body) return view;
    calls.push(body);
    return reply(body);
  });
  let reply = interrupted;
  const props = { id: owner.projectId, client, revision: null, seed: { draft: initial }, locale: 'en',
    onState: next => { state = next; } };
  function Capture({ head }) {
    tree = Editor({ ...props, head });
    return null;
  }
  const render = head => act(async () => root.render(createElement(Capture, { head })));
  await render(initial.headRevision);
  const field = () => findElement(tree, node => node.type === 'textarea')?.props;
  const action = label => findElement(tree, node => [node.props?.children].flat().includes(label))?.props;
  const click = async label => {
    const button = action(label);
    assert.ok(button?.onClick && !button.disabled, 'Expected enabled action ' + label);
    await act(async () => { button.onClick(); });
  };
  const edit = (value, selection = cursor) => act(async () => {
    field().onChange({ type: 'change', currentTarget: { value,
      selectionStart: selection.start, selectionEnd: selection.end, scrollTop: selection.scrollTop } });
  });
  return {
    calls, field, click, edit, state: () => state, flush: () => act(async () => { t.mock.timers.tick(1000); }),
    async detach() {
      await edit(local);
      view = detached;
      reply = () => { throw Object.assign(Error('New head'), { code: 'draft_conflict', status: 409 }); };
      await click('Save file draft');
      await render(2);
      reply = interrupted;
    },
    confirm(next, replayed = true) {
      view = next;
      reply = ({ commandId }) => ({ ...owner, commandId, revision: next.revision, manifestDigest: next.manifestDigest, replayed });
    },
  };
}

test('a lost rebase reply keeps the local file and selection until a separate write is confirmed', async t => {
  const tab = await mount(t);
  await tab.detach();
  await tab.click('Keep draft changes');
  assert.equal(tab.field().value, local);
  tab.confirm(rebased);
  await tab.click('Try again');
  assert.equal(tab.calls[1].operation, 'rebase');
  assert.deepEqual(tab.calls[2], tab.calls[1]);
  assert.equal(tab.field().value, local);
  assert.equal(tab.state().unsaved, true);
  assert.equal(tab.state().blocksVersion, true);
  tab.confirm({ ...draft(3, local, cursor), headRevision: 2, baseRevision: 2 }, false);
  await tab.flush();
  assert.deepEqual(tab.calls[3], { version: 1, commandId: tab.calls[3]?.commandId, operation: 'write', path,
    text: local, selection: cursor, expectedHeadRevision: 2, expectedDraftRevision: 2 });
  assert.notEqual(tab.calls[3].commandId, tab.calls[2].commandId);
  assert.equal(tab.state().unsaved, false);
});

test('retrying a clean rebase does not create a file edit', async t => {
  const tab = await mount(t, detached);
  await tab.click('Keep draft changes');
  tab.confirm(rebased);
  await tab.click('Try again');
  await tab.flush();
  assert.deepEqual(tab.calls[1], tab.calls[0]);
  assert.equal(tab.calls.length, 2);
  assert.equal(tab.field().value, 'Stored draft');
  assert.equal(tab.state().blocksVersion, false);
});

test('an unconfirmed removal locks the old file against edits until retry', async t => {
  const tab = await mount(t);
  await tab.click('Remove file');
  assert.equal(tab.field().readOnly, true);
  await tab.edit('Ghost edit');
  assert.equal(tab.field().value, 'Stored draft');
  tab.confirm({ ...original, revision: 2, files: [], removed: original.files, selectedPath: null, file: null });
  await tab.click('Try again');
  assert.deepEqual(tab.calls[1], tab.calls[0]);
  assert.equal(tab.field(), undefined);
  assert.equal(tab.state().unsaved, false);
});

for (const [change, text, selection] of [
  ['text', 'An even newer edit', cursor],
  ['selection', local, start],
]) {
  test('a write retry preserves newer ' + change + ' and autosaves it separately', async t => {
    const tab = await mount(t);
    await tab.edit(local);
    await tab.click('Save file draft');
    assert.equal(tab.field().readOnly, false);
    await tab.edit(text, selection);
    tab.confirm(draft(2, local, cursor));
    await tab.click('Try again');
    assert.deepEqual(tab.calls[1], tab.calls[0]);
    assert.equal(tab.field().value, text);
    assert.equal(tab.state().unsaved, true);
    tab.confirm(draft(3, text, selection), false);
    await tab.flush();
    assert.equal(tab.calls[2].text, text);
    assert.deepEqual(tab.calls[2].selection, selection);
    assert.equal(tab.calls[2].expectedDraftRevision, 2);
    assert.equal(tab.state().unsaved, false);
  });
}

test('only a confirmed choice to use saved version files discards a detached edit', async t => {
  const tab = await mount(t);
  await tab.detach();
  window.confirm = () => false;
  await tab.click('Use saved version files');
  assert.equal(tab.field().value, local);
  assert.equal(tab.calls.length, 1);
  window.confirm = () => true;
  await tab.click('Use saved version files');
  assert.equal(tab.field().value, local);
  tab.confirm({ ...draft(2, 'Saved version'), headRevision: 2, baseRevision: 2, changed: false });
  await tab.click('Try again');
  assert.equal(tab.calls[1].operation, 'reset');
  assert.deepEqual(tab.calls[2], tab.calls[1]);
  assert.equal(tab.field().value, 'Saved version');
  assert.equal(tab.state().unsaved, false);
});
