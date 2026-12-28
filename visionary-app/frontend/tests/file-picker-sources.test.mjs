import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { assignmentSources, filePickerSources } from '../src/lib/filePickerSources.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';

const scope = { personId: 'teacher', workspaceId: 'mine', role: 'teacher' };
const text = {
  id: 'c3ac8fdb-a60b-41af-a204-092985e0dcba', kind: 'file', name: 'Reading.md', revision: 1,
  workspaceId: 'mine', ownerUid: 'teacher', createdBy: 'teacher', capability: 'owner',
  shared: false, trashedAt: null, originKind: null, originId: null, previewKind: 'text',
  mimeType: 'text/markdown', sizeBytes: 530, digest: '3'.repeat(64),
};
const pdf = { ...text, id: 'cc5ccb96-42d9-497f-a016-8b93f63d7717', name: 'Project.pdf', previewKind: 'pdf', mimeType: 'application/pdf' };
const cloud = { items: [text, pdf] };
const local = { ...cloud, storageLocation: 'computer', canShareLocally: true };
const sources = (page, options = {}) => filePickerSources({
  page, workspaceId: scope.workspaceId, accountId: scope.personId, ...options,
}, new AbortController().signal);

test('Classroom keeps hosted originals and restricts computer files to eligible text copies', () => {
  assert.deepEqual(assignmentSources([cloud], scope), { mode: 'original', files: [text, pdf] });
  const page = { ...local, items: [text, pdf, { ...text, sizeBytes: 12001 }, { ...text, workspaceId: 'other' },
    { ...text, createdBy: 'other' }, { ...text, trashedAt: '2026-01-01' }, { ...text, shared: true }] };
  assert.deepEqual(assignmentSources([page], scope), { mode: 'copy', files: [text] });
  assert.deepEqual(assignmentSources([page], { ...scope, role: 'student' }).files, []);
  assert.deepEqual(assignmentSources([page], { ...scope, personId: 'other' }).files, []);
});

test('disabled sharing, a missing capability or a changed source offers device import only', () => {
  for (const pages of [[cloud, local], [local, cloud], [{ ...local, canShareLocally: false }],
    [{ ...local, canShareLocally: undefined }], [local, { ...local, canShareLocally: false }]]) {
    assert.deepEqual(assignmentSources(pages, scope), { mode: 'device', files: [] });
  }
  assert.deepEqual(assignmentSources(undefined, scope), { mode: 'pending', files: [] });
});

test('references cannot return a computer ID, even when local sharing is allowed', async () => {
  assert.deepEqual(await sources(local), { mode: 'device', items: [] });
  assert.deepEqual(await sources({ ...local, canShareLocally: false }), { mode: 'device', items: [] });
  assert.deepEqual(await sources(cloud), { mode: 'original', items: cloud.items });
  assert.deepEqual(await sources(cloud, { acceptsNative: true }), { mode: 'original', items: cloud.items });
});

test('only an explicit text import can receive a computer file owned by this account', async () => {
  const items = [text, pdf, { ...text, ownerUid: 'other' }, { ...text, workspaceId: 'other' },
    { ...text, shared: true }, { ...text, capability: 'viewer' }, { ...text, kind: 'shortcut' },
    { ...text, trashedAt: '2026-01-01' }, { ...text, mimeType: 'application/zip' }];
  assert.deepEqual(await sources({ ...local, items }, { importText: true }), { mode: 'copy', items: [text] });
  const read = path => readFileSync(new URL('../src/pages/dashboard/' + path + '.jsx', import.meta.url), 'utf8');
  for (const page of ['WorkspaceDocuments', 'WorkspaceSheets']) {
    const source = read(page);
    assert.equal(source.match(/<FilesPickerDialog importText/g)?.length, 1);
    assert.match(source, /<FilesPickerDialog importText open=\{importOpen\}/);
  }
});

test('mixed pickers source editable work from the authorized app libraries alone', async () => {
  const document = { id: '84dcac30-c1ae-41eb-bb3d-a6283c65d10a', name: 'Notes', app: 'documents',
    kind: 'document', updatedAt: '2026-12-21T09:00:00Z', shared: false };
  const apps = { appList: async app => {
    if (app === 'forms') throw new Error('Temporarily unavailable');
    return { app, items: app === 'documents' ? [document, text,
      { ...document, shared: true, id: '8adf98d5-c2f2-4139-9166-a3da86aa2d3a' }] : [] };
  } };
  assert.deepEqual(await sources(local, { acceptsNative: true, apps }), { mode: 'native', items: [document], partial: true });
  const denied = { appList: async () => { throw Object.assign(new Error('Account changed'), { status: 409 }); } };
  await assert.rejects(sources(local, { acceptsNative: true, apps: denied }), { status: 409 });
  await assert.rejects(filePickerSources({ page: local, importText: true }, AbortSignal.abort()), { name: 'AbortError' });
});

test('computer storage and copy consent use the active workspace language', () => {
  const source = readFileSync(new URL('../src/components/dashboard/WorkspaceAppsShared.jsx', import.meta.url), 'utf8');
  const keys = [...source.matchAll(/\bt\('([^']*(?:this computer|Import copy|Some workspace items)[^']*)'/g)].map(match => match[1]);
  assert.equal(keys.length, 5);
  for (const key of keys) {
    assert.equal(workspaceAppsCopy('en')(key), key);
    assert.match(workspaceAppsCopy('hi')(key), /\p{Script=Devanagari}/u);
    assert.match(workspaceAppsCopy('bn')(key), /\p{Script=Bengali}/u);
  }
});

test('same-database pickers keep authorized workspace rows, never combine computer and online cursors', async () => {
  const { pickerPageResults } = await import('../src/lib/filePickerSources.js');
  const unified = { ...local, workspaceApps: true, items: [text, pdf, { ...text, workspaceId: 'other' },
    { ...text, trashedAt: '2026-01-01' }, { ...pdf, shared: true }] };
  const result = await sources(unified, { computerMode: true, acceptsNative: true });
  assert.deepEqual(result, { mode: 'workspace', items: [text, pdf] });
  assert.equal(pickerPageResults([result, await sources(cloud)]), null);
  assert.deepEqual(assignmentSources([unified], scope), { mode: 'copy', files: [text] });
  await assert.rejects(sources(unified));
  for (const page of [cloud, local, { ...local, workspaceApps: false }, { ...cloud, storageLocation: 'unknown' }]) {
    await assert.rejects(sources(page, { computerMode: true }));
  }
  await assert.rejects(sources({ ...cloud, storageLocation: 'unknown' }));
});
