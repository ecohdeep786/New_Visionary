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

async function mount(t, rows, progress, { savedFiles = [], locale = 'en', transfer: transferOverride } = {}) {
  const root = screenRoot(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = { hidden: false };
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete globalThis.document;
  });
  const send = t.mock.fn();
  const { transfer } = privateProjectUploads(() => '/project', send);
  t.after(() => assert.equal(send.mock.callCount(), 0, 'Rejected files must stay local'));
  const files = { list: async () => ({ items: rows, next: null }), progress, transfer: transferOverride ?? transfer };
  let tree;
  function Capture() {
    tree = ProjectFiles({ files, id: 'project', locale, selection: [], savedFiles });
    return null;
  }
  await act(async () => root.render(createElement(Capture)));
  return {
    html: () => renderToStaticMarkup(tree),
    status: () => findElement(tree, child => child.props?.role === 'status')?.props.children,
    addFile: () => findElement(tree, child => child.type === 'button'),
    resume: () => act(async () => {
      await findElement(tree, child => child.type === 'button' && child.props.children === 'Resume').props.onClick();
    }),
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
test('resuming a displayed row and retrying a part both keep the reviewed server file', async t => {
  const row = { uploadId: 'paper', name: 'Original.txt', state: 'uploading', declaredSize: 5, bytesReceived: 1 };
  const calls = [];
  const view = await mount(t, [row], undefined, { transfer: async (_, file, attempt) => {
    calls.push([file.name, attempt.resumeId, attempt.reviewed?.name]);
    attempt.onProgress({ ...row, bytesReceived: 2 });
    throw Error('Interrupted');
  } });
  await view.resume();
  await view.choose(new File(['notes'], 'Local.txt', { type: 'text/plain' }));
  await view.resume();
  assert.deepEqual(calls, Array(2).fill(['Local.txt', 'paper', 'Original.txt']));
  assert.match(view.row(0), /Original\.txt/);
});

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
    }, { savedFiles: [{ uploadId: 'other', name: 'saved-copy.txt' }] });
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

for (const [locale, empty, large, unsupported] of [
  ['en', /empty.*choose/i, /too large.*25 MB/i, /unsupported.*PDF.*JPEG/i],
  ['hi', /खाली.*चुनें/, /बड़ी.*25 MB/, /समर्थित नहीं.*PDF.*JPEG/],
  ['bn', /খালি.*বেছে নিন/, /বড়.*২৫ এমবি/, /সমর্থিত নয়.*PDF.*JPEG/],
]) {
  for (const [reason, file, guidance] of [
    ['empty', new File([], 'private.txt', { type: 'text/plain' }), empty],
    ['oversized', { name: 'private.pdf', type: 'application/pdf', size: 25 * 1024 * 1024 + 1 }, large],
    ['unsupported', new File(['data'], 'private.csv', { type: 'text/csv' }), unsupported],
  ]) {
    test(reason + ' file gets private, local recovery guidance in ' + locale, async t => {
      const view = await mount(t, [], undefined, { locale });
      await view.choose(file);
      assert.match(view.status(), guidance);
      assert.doesNotMatch(view.html(), /private\./);
      assert.equal(view.addFile().props.disabled, false);
    });
  }
}

test('an immediately rejected upload preserves ready files, pending scans and its own guidance', async t => {
  let checks = 0;
  const ready = { uploadId: 'saved', name: 'saved.txt', state: 'ready' };
  const view = await mount(t, [scanning('paper'), ready], async (_, id, signal) => {
    signal.throwIfAborted();
    if (++checks === 1) throw new Error('Interrupted');
    return { ...scanning(id), state: 'ready' };
  });
  await view.tick();
  assert.ok(view.html().includes(warning));
  await view.choose(new File([], 'empty.txt', { type: 'text/plain' }));
  assert.match(view.row(1), /saved\.txt.*Ready.*Include in version/);
  await view.tick();
  assert.equal(checks, 2);
  assert.match(view.row(0), /Ready/);
  assert.match(view.html(), /file is empty/i);
  assert.ok(!view.html().includes(warning));
});
