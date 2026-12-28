import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { privateProjectUploads } from '../src/services/privateProjectUploads.js';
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

async function mount(t, rows, progress, savedFiles = []) {
  const root = screenRoot(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = { hidden: false };
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete globalThis.document;
  });
  const { transfer } = privateProjectUploads(() => assert.fail('Unexpected upload'), () => assert.fail('Unexpected request'));
  const files = { list: async () => ({ items: rows, next: null }), progress, transfer };
  let tree;
  function Capture() {
    tree = ProjectFiles({ files, id: 'project', locale: 'en', selection: [], savedFiles });
    return null;
  }
  await act(async () => root.render(createElement(Capture)));
  return {
    html: () => renderToStaticMarkup(tree),
    row: index => renderToStaticMarkup(findElement(tree, child => child.type === 'ul').props.children[index]),
    tick: () => act(async () => { t.mock.timers.tick(8000); }),
    retry: () => act(async () => {
      await findElement(tree, child => child.props?.children === 'Retry').props.onClick();
    }),
    choose: file => act(async () => {
      findElement(tree, child => child.props?.type === 'file').props.onChange({ currentTarget: { files: [file] } });
    }),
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

for (const status of [401, 403, 404, 409]) {
  test('saved files stay hidden after ' + status + ' until an authorized list returns', async t => {
    let checks = 0;
    const view = await mount(t, [scanning('report')], async () => {
      if (++checks === 1) throw new Error('Temporary failure');
      throw Object.assign(new Error('Unavailable'), { status });
    }, [{ uploadId: 'other', name: 'saved-copy.txt' }]);
    assert.match(view.html(), /saved-copy.txt/);
    await view.tick();
    assert.ok(view.html().includes(warning));
    await view.tick();
    assert.doesNotMatch(view.html(), /saved-copy.txt|report.txt|Include in version/);
    await view.retry();
    assert.match(view.html(), /saved-copy.txt/);
    assert.match(view.html(), /report.txt/);
  });
}

test('an immediately rejected upload leaves earlier scan checks running and preserves its own guidance', async t => {
  let checks = 0;
  const view = await mount(t, [scanning('paper')], async (_, id, signal) => {
    signal.throwIfAborted();
    if (++checks === 1) throw new Error('Interrupted');
    return { ...scanning(id), state: 'ready' };
  });
  await view.tick();
  assert.ok(view.html().includes(warning));
  await view.choose(new File([], 'empty.txt', { type: 'text/plain' }));
  await view.tick();
  assert.equal(checks, 2);
  assert.match(view.row(0), /Ready/);
  assert.match(view.html(), /Choose a supported file up to 25 MB/);
  assert.ok(!view.html().includes(warning));
});
