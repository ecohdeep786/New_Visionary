import test from 'node:test';
import assert from 'node:assert/strict';
import { fileSearch } from '../src/lib/fileSearch.js';
import { createDirectoryWriter, droppedFiles, matchingUpload, pickedFiles } from '../src/lib/fileTransfers.js';
import { collectFolderArchive } from '../src/lib/workspaceFilesZip.js';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';

test('matching names are scoped by exact parent and a second match across pages prevents silent replacement', async () => {
  const name = 'Practice.txt';
  const item = { name, parentId: 'a', id: 'first', kind: 'file' };
  const client = { list: async ({ after }) => after
    ? { items: [{ ...item, id: 'second' }], nextCursor: null }
    : { items: [item, { ...item, id: 'unrelated', parentId: 'b', shared: true }], nextCursor: 'next' } };
  assert.deepEqual(await matchingUpload(client, 'a', name), { ambiguous: true });
  assert.equal(await matchingUpload(client, 'b', name), null);
  assert.equal(await matchingUpload(client, 'a', 'Similar.txt'), null);
});

test('a failed folder receipt retries with the same command ID, reuses ancestors, and rejects traversal', async () => {
  const writes = [];
  const ensure = createDirectoryWriter({ createFolder: async command => {
    writes.push(command);
    if (writes.length === 1) throw Error('Lost reply');
    return { item: { id: 'id-' + command.name, kind: 'folder' } };
  } }, null);
  await assert.rejects(ensure(['Class 9', 'Science']));
  assert.equal(await ensure(['Class 9', 'Science']), 'id-Science');
  assert.equal(writes[0].commandId, writes[1].commandId);
  assert.equal(writes[2].parentId, 'id-Class 9');
  await ensure(['Class 9']);
  assert.equal(writes.length, 3);
  for (const bad of ['..', '.', '/', 'a/b', '   ']) await assert.rejects(ensure([bad]));
  assert.equal(writes.length, 3);
});

test('a dropped folder preserves empty directories and consumes all reader batches', async () => {
  const parts = [[{ isFile: true, file: done => done({ name: 'one' }) }], [{ isFile: true, file: done => done({ name: 'two' }) }], []];
  const data = await droppedFiles({ items: [{ kind: 'file', webkitGetAsEntry: () => ({
    name: 'Class', isDirectory: true, createReader: () => ({ readEntries: done => done(parts.shift()) }),
  }) }] });
  assert.deepEqual(data.map(item => item.file?.name ?? null), [null, 'one', 'two']);
  assert.deepEqual(data[2].parents, ['Class']);
  assert.deepEqual(pickedFiles([{ webkitRelativePath: 'Class/Science/file' }])[0].parents, ['Class', 'Science']);
});

test('folder ZIP includes each path only once, protects unsafe names and retains separate duplicate downloads', async () => {
  const result = await collectFolderArchive({ id: 'room', name: 'Class', kind: 'folder' }, {
    children: async () => ({ items: ['report.txt', 'REPORT.txt', '../bad.txt', 'CON'].map((name, id) => ({ id, name, kind: 'file' })) }),
    content: async id => ({ blob: new Blob([String(id)]) }),
  });
  const zip = Buffer.from(await result.blob.arrayBuffer());
  const names = [];
  let index = 0;
  while (zip.readUInt32LE(index) === 0x04034b50) {
    const start = index + 30, end = start + zip.readUInt16LE(index + 26);
    names.push(zip.toString('utf8', start, end));
    index = end + zip.readUInt16LE(index + 28) + zip.readUInt32LE(index + 18);
  }
  assert.deepEqual(names, ['Class/', 'Class/report.txt', 'Class/REPORT (2).txt', 'Class/..-bad.txt', 'Class/_CON']);
  assert.equal(result.files, 4);
  assert.equal(result.bytes, 4);
});

test('client retries lost begin and completion responses without creating a new item or resending accepted bytes', async () => {
  const file = new File(['Proof'], 'Practice.txt', { type: 'text/plain' });
  const uploadId = crypto.randomUUID();
  const item = { id: crypto.randomUUID(), kind: 'file', name: file.name };
  const ids = { begin: [], complete: [] };
  const transfer = {};
  let puts = 0, gets = 0;
  const client = createWorkspaceFilesClient({ getAccountId: () => 'teacher', workspaceId: 'school',
    request: async (path, options) => {
      if (path.endsWith('/uploads')) {
        ids.begin.push(options.body.commandId);
        if (ids.begin.length === 1) throw Error('Lost begin');
        return { uploadId };
      }
      if (path.endsWith('/complete')) {
        ids.complete.push(options.body.commandId);
        if (ids.complete.length === 1) throw Error('Lost completion');
        return { item };
      }
      if (options.method === 'PUT') { puts++; return { bytesReceived: file.size, state: 'complete' }; }
      gets++;
      return { uploadId, bytesReceived: 0, state: 'uploading' };
    } });
  await assert.rejects(client.upload(file, { transfer }), /Lost begin/);
  await assert.rejects(client.upload(file, { transfer }), /Lost completion/);
  assert.deepEqual(await client.upload(file, { transfer }), { item });
  assert.equal(puts, 1);
  assert.equal(gets, 1);
  assert.equal(ids.begin[0], ids.begin[1]);
  assert.equal(ids.complete[0], ids.complete[1]);
  assert.notEqual(ids.begin[0], ids.complete[0]);
});

test('search operators keep filename literals and combine types, owners and calendar dates', () => {
  assert.deepEqual(fileSearch('type:pdf owner:me after:2026-05-01 before:2026-06-01 lesson', ['pdf']), {
    type: 'pdf', owner: 'me', date: 'custom', from: '2026-05-01', to: '2026-05-31', q: 'lesson',
  });
  assert.deepEqual(fileSearch('is:starred "owner:me"', []), { view: 'starred', folder: null, q: 'owner:me' });
  assert.deepEqual(fileSearch('IN:shared', []), { view: 'shared', folder: null, q: null });
  const literal = 'type:nope owner:me.txt before:2026-02-29';
  assert.deepEqual(fileSearch(literal, []), { q: literal });
  const reversed = 'after:2026-07-01 before:2026-06-30';
  assert.deepEqual(fileSearch(reversed, []), { q: reversed });
});
