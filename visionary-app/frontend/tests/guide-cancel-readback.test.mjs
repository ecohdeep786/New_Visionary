import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement, useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { guideClient } from '../src/services/guideClient.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, Composer;
before(async () => {
  server = await screenServer({});
  ({ default: Composer } = await server.ssrLoadModule('/src/components/dashboard/GuideDraftComposer.jsx'));
});
after(() => server?.close());

test('Ask and voice cannot advertise readiness with a missing or malformed adapter', async () => {
  const capabilities = ['ask', 'voice', 'tutor', 'practice', 'build'].map(capability =>
    ({ capability, state: 'ready', adapterVersion: 'local.1' }));
  const client = guideClient('reader', 'personal', () => 'reader', async () => ({
    version: 1, uid: 'reader', workspaceId: 'personal', items: [], nextCursor: null,
    intelligence: { version: 1, capabilities },
  }));
  for (const item of capabilities.slice(0, 2)) {
    for (const invalid of [undefined, '', '  ', 'unknown name', 'v'.repeat(101)]) {
      item.adapterVersion = invalid;
      await assert.rejects(client.list(), { status: 503 });
    }
    item.adapterVersion = 'v2';
    assert.equal((await client.list()).capabilities.length, 5);
  }
});

const thread = '62010498-ef01-40ee-a0fa-000000000001';
const runId = '62010498-ef01-40ee-a0fa-000000000002';
const nextId = '62010498-ef01-40ee-a0fa-000000000003';
const uncertain = 'Could not confirm cancellation.';

async function conversation(t, status, response = 503) {
  const root = screenRoot(t);
  const account = { uid: 'reader', workspaceId: 'personal', version: 1 };
  const updatedAt = '2026-12-28T08:00:00.000Z';
  const draft = { text: 'How many sides?', revision: 2, updatedAt, selectionStart: 0, selectionEnd: 0, scrollTop: 0 };
  const run = { id: runId, status, updatedAt, adapterVersion: '1', draftRevision: 2 };
  const hold = Promise.withResolvers();
  let tree, update, writes = 0;
  const client = guideClient(account.uid, account.workspaceId, () => account.uid, async (path, options) => {
    if (options.method === 'POST') {
      assert.equal(path, '/personal/guide/runs/' + runId + '/cancel');
      writes++;
      if (response === 'delayed') await hold.promise;
      if (response === 409) run.status = 'cancelled';
      throw Object.assign(Error('Cancellation response unavailable'), { status: response });
    }
    assert.equal(path, '/personal/guide/conversations/' + thread);
    return { ...account, draft, turns: [], before: null, context: null, run: { ...run },
      conversation: { id: thread, hasContext: false, archivedAt: null, createdAt: updatedAt, updatedAt } };
  });
  const initial = await client.detail(thread);
  function Capture() {
    const [detail, setDetail] = useState(initial);
    update = setDetail;
    tree = Composer({ client, detail, locale: 'en', t: text => text, ready: true, askVersion: null,
      onRead: fresh => { setDetail(fresh); return fresh; } });
    return null;
  }
  const router = createMemoryRouter([{ path: '*', element: createElement(Capture) }]);
  t.after(() => router.dispose());
  await act(async () => root.render(createElement(RouterProvider, { router })));
  const cancel = () => findElement(tree, el => el.props?.children === 'Cancel reply')?.props;
  const warning = () => findElement(tree, el => el.props?.role === 'alert')?.props.children;
  let pending;
  await act(async () => {
    pending = cancel().onClick();
    if (response !== 'delayed') await pending;
  });
  assert.equal(writes, 1);
  const poll = async (status, id = runId) => {
    Object.assign(run, { status, id });
    await act(async () => update(await client.detail(thread)));
    assert.equal(findElement(tree, el => el.type === 'textarea').props.value, draft.text);
    assert.equal(writes, 1);
  };
  return { cancel, warning, poll, release: () => act(async () => { hold.resolve(); await pending; }) };
}

for (const status of ['pending', 'running']) {
  test(status + ' cancellation warning clears only after the same run is confirmed cancelled', async t => {
    const page = await conversation(t, status);
    assert.equal(page.warning(), uncertain);
    await page.poll(status);
    assert.equal(page.warning(), uncertain);
    await page.poll('cancelled');
    assert.equal(page.warning(), undefined);
    assert.equal(page.cancel(), undefined);
    await page.poll('running', nextId);
    assert.equal(page.warning(), undefined);
    assert.equal(page.cancel().disabled, false);
  });
}

test('a conflict followed by confirmed cancellation does not leave an error', async t => {
  const page = await conversation(t, 'running', 409);
  assert.equal(page.cancel(), undefined);
  assert.equal(page.warning(), undefined);
});

test('a different cancelled run does not confirm the original request', async t => {
  const page = await conversation(t, 'running');
  await page.poll('cancelled', nextId);
  assert.equal(page.warning(), uncertain);
});

test('a late network error cannot revive a confirmed cancellation after a new run starts', async t => {
  const page = await conversation(t, 'running', 'delayed');
  assert.equal(page.warning(), undefined);
  await page.poll('cancelled');
  await page.poll('running', nextId);
  await page.release();
  assert.equal(page.warning(), undefined);
  assert.equal(page.cancel().disabled, false);
});
