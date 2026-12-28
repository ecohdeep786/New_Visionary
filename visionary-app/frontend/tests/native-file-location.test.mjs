import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';

const id = 'e16a79b7-7c31-43fd-aabe-c796fcd9d357';
const hosted = { items: [], usage: {} };
const computer = { ...hosted, storageLocation: 'computer', canShareLocally: true };
const probe = '/workspaces/course/files?view=my&type=document';
const client = (request, options) => createWorkspaceFilesClient({
  getAccountId: () => 'teacher', workspaceId: 'course', request, onlineOnly: true, ...options,
});

test('online app requests never disclose cloud IDs, people, searches or upload data to computer File', async () => {
  const calls = [];
  const files = client(async (path, options) => { calls.push([path, options.body]); return computer; });
  const results = await Promise.allSettled([
    files.shares(id), files.links(id), files.trash(id), files.rename(id, 'lesson'), files.star(id, true),
    files.list({ q: 'my class' }), files.folders(), files.content(id),
  ]);
  assert.ok(results.every(r => r.status === 'rejected' && r.reason.code === 'online_files_required'));
  assert.deepEqual(calls, [[probe, undefined]]);
  await assert.rejects(files.upload(new File(['contents'], 'lesson.txt', { type: 'text/plain' }), {}), { code: 'online_files_required' });
  assert.deepEqual(calls.at(-1), [probe, undefined]);
});

test('older connected File services work, but a change of provider is rechecked before a later mutation', async () => {
  const calls = [];
  let storage = hosted;
  const files = client(async (path, options) => {
    calls.push(path);
    if (path === probe) return storage;
    assert.equal(options.accountId, 'teacher');
    assert.equal(options.body.name, 'Lesson');
    return { saved: true };
  });
  assert.deepEqual(await files.rename(id, 'Lesson'), { saved: true });
  storage = computer;
  await assert.rejects(files.rename(id, 'Revised'), { code: 'online_files_required' });
  assert.deepEqual(calls, [probe, '/workspaces/course/files/items/' + id + '/rename', probe]);
});

test('unresolved storage, account changes and explicit denial fail closed before a native mutation', async () => {
  let account = 'teacher';
  const requests = [];
  for (const scope of [{ ...hosted, storageLocation: 'unknown' }, null, 'deny', 'switch']) {
    const files = client(async path => {
      requests.push(path);
      if (scope === 'deny') throw Object.assign(Error('Unavailable'), { status: 403 });
      if (scope === 'switch') { account = 'student'; return hosted; }
      return scope;
    }, { getAccountId: () => account });
    await assert.rejects(files.trash(id));
  }
  assert.deepEqual(requests, [probe, probe, probe, probe]);
});

test('ordinary File operations preserve the selected provider and explicit import behavior', async () => {
  const calls = [];
  const files = client(async path => { calls.push(path); return computer; }, { onlineOnly: false });
  assert.equal((await files.list()).storageLocation, 'computer');
  assert.deepEqual(calls, ['/workspaces/course/files']);
});

test('old servers ignoring the Trash filter cannot present active documents as permanently deletable', async () => {
  const { checkedDocumentTrash } = await import('../src/lib/documentCompatibility.js');
  const deleted = { id, trashedAt: '2026-12-26T02:30:10.000Z' };
  assert.deepEqual(checkedDocumentTrash({ items: [deleted] }).items, [deleted]);
  for (const invalid of [null, { id }, { id, trashedAt: null }, { id, trashedAt: 'invalid' }, { ...deleted, shared: true }]) {
    assert.throws(() => checkedDocumentTrash({ items: [deleted, invalid] }));
  }
});

test('computer Apps requires explicit server scope and local sharing, rechecked for each operation', async () => {
  const calls = [];
  let mode = true;
  let location = { ...computer, workspaceApps: true };
  const files = client(async path => {
    calls.push(path);
    return path === probe ? location : { saved: true };
  }, { getComputerMode: () => mode });
  assert.deepEqual(await files.rename(id, 'Lesson'), { saved: true });
  assert.deepEqual(await files.shares(id), { saved: true });
  location = { ...location, canShareLocally: false };
  await assert.rejects(files.addShare(id, 'example@example.org', 'viewer'), { status: 403 });
  await assert.rejects(files.links(id), { status: 403 });
  await assert.rejects(files.requestAccess(id, 'viewer'), { status: 403 });
  for (location of [computer, hosted, { ...computer, workspaceApps: false }]) {
    await assert.rejects(files.trash(id));
  }
  mode = false;
  await assert.rejects(files.star(id, true), { status: 409 });
  assert.deepEqual(calls.filter(path => path !== probe), ['/workspaces/course/files/items/' + id + '/rename',
    '/workspaces/course/files/items/' + id + '/shares']);
});

test('a classroom lookup never sends a computer File ID to hosted Classes', async () => {
  for (const computerMode of [true, false]) {
    const calls = [];
    const files = client(async path => { calls.push(path); return computer; }, {
      onlineOnly: false, getComputerMode: () => computerMode,
    });
    await assert.rejects(files.fileAssignments(id), { status: 403, code: 'online_files_required' });
    assert.deepEqual(calls, computerMode ? [] : [probe]);
  }
});

test('unified uploads preserve the folder and stop before sending bytes if the provider changes', async () => {
  const file = new File(['Lesson'], 'Practice.txt', { type: 'text/plain' });
  const uploadId = crypto.randomUUID();
  const item = { id: crypto.randomUUID(), name: file.name, kind: 'file', parentId: id };
  for (const switchAfterStart of [false, true]) {
    let location = { ...computer, workspaceApps: true };
    const writes = [];
    const files = client(async (path, options) => {
      if (path === probe) return location;
      writes.push(options.method);
      if (path.endsWith('/uploads')) {
        assert.equal(options.body.parentId, id);
        if (switchAfterStart) location = hosted;
        return { uploadId, bytesReceived: 0, state: 'uploading' };
      }
      if (options.method === 'PUT') return { bytesReceived: file.size, state: 'complete' };
      assert.ok(path.endsWith('/complete'));
      return { item };
    }, { onlineOnly: false, getComputerMode: () => true });
    const upload = files.upload(file, { parentId: id });
    if (switchAfterStart) {
      await assert.rejects(upload, /Invalid file response/);
      assert.deepEqual(writes, ['POST']);
    } else {
      assert.deepEqual(await upload, { item });
      assert.deepEqual(writes, ['POST', 'PUT', 'POST']);
    }
  }
});

test('fixed library pages verify location once and never substitute a search or cursor for a probe', async () => {
  const calls = [];
  let page = { ...computer, workspaceApps: true };
  const files = client(async path => { calls.push(path); return page; }, { getComputerMode: () => true });
  const scope = { view: 'my', type: 'document', sort: 'updated' };
  await Promise.all([files.list(scope), files.list(scope)]);
  assert.deepEqual(calls, [probe + '&sort=updated']);
  calls.length = 0;
  page = hosted;
  await assert.rejects(files.list(scope));
  for (const filter of [{ q: 'private' }, { after: 'cursor' }, { parentId: id }, { view: 'private' }]) {
    await assert.rejects(files.list({ ...scope, ...filter }));
  }
  assert.deepEqual(calls, [probe + '&sort=updated', probe, probe, probe, probe]);
});
