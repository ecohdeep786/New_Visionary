import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, ProjectFiles;
before(async () => {
  server = await screenServer({});
  ({ default: ProjectFiles } = await server.ssrLoadModule('/src/components/dashboard/PrivateProjectFiles.jsx'));
});
after(() => server?.close());

function scanning(uploadId) {
  return { uploadId, name: uploadId + '.txt', state: 'checking' };
}

async function mount(t, rows, progress, locale = 'en') {
  const root = screenRoot(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = { hidden: false };
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete globalThis.document;
  });
  const files = { list: async () => ({ items: rows, next: null }), progress };
  let tree;
  function Capture() {
    tree = ProjectFiles({ files, id: 'project', locale, selection: [] });
    return null;
  }
  await act(async () => root.render(createElement(Capture)));
  return {
    html: () => renderToStaticMarkup(tree),
    row: index => renderToStaticMarkup(findElement(tree, child => child.type === 'ul').props.children[index]),
    tick: () => act(async () => { t.mock.timers.tick(8000); }),
  };
}

const warning = 'File status could not be refreshed.';
test('a failed scan check belongs only to its file and clears once that file recovers', async t => {
  const calls = [];
  const view = await mount(t, [scanning('paper'), scanning('summary')], async (_, id) => {
    calls.push(id);
    if (calls.length === 1) throw new Error('Interrupted');
    return { ...scanning(id), state: 'ready' };
  });
  await view.tick();
  assert.ok(view.row(0).includes(warning));
  assert.ok(!view.row(1).includes(warning));
  await view.tick();
  assert.ok(view.row(0).includes(warning));
  assert.match(view.row(1), /Ready/);
  await view.tick();
  assert.deepEqual(calls, ['paper', 'summary', 'paper']);
  assert.match(view.row(0), /Ready/);
  assert.ok(!view.html().includes(warning));
});

test('a new verified scan replaces an old network warning even when processing is still underway', async t => {
  let attempts = 0;
  const view = await mount(t, [scanning('notes')], async () => {
    if (++attempts === 1) throw new Error('Interrupted');
    return scanning('notes');
  });
  await view.tick();
  assert.ok(view.html().includes(warning));
  await view.tick();
  assert.match(view.html(), /Checking file/);
  assert.ok(!view.html().includes(warning));
});

test('losing access while rechecking a scan removes the project file list and stops polling', async t => {
  let checks = 0;
  const view = await mount(t, [scanning('private')], async () => {
    checks++;
    throw Object.assign(new Error('Forbidden'), { status: 403 });
  });
  await view.tick();
  assert.doesNotMatch(view.html(), /private\.txt/);
  assert.match(view.html(), /Files could not be loaded/);
  await view.tick();
  assert.equal(checks, 1);
});
