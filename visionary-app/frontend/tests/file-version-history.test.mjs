import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createServer } from 'vite';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';
import { versionReview, checkedVersionHistory } from '../src/lib/fileVersionHistory.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';

const id = crypto.randomUUID();
const version = (revision, head) => ({
  id: crypto.randomUUID(), revision, name: 'Lecture notes.txt', sizeBytes: 960,
  createdAt: '2026-12-22T09:12:00.000Z', current: revision === head, blocked: revision === head ? 'current' : null,
  protected: false, generation: 0, savings: revision === head ? 0 : 960,
});
const head = version(8, 8), previous = version(5, 8);
const page = { itemId: id, head: 8, versions: [head, previous], before: 5 };
const files = request => createWorkspaceFilesClient({ getAccountId: () => 'student', workspaceId: 'course', request });

test('File version history accepts gaps but rejects stale references and invalid server controls', async () => {
  assert.equal(checkedVersionHistory(page, id, null), page);
  const older = { ...page, versions: [version(4, 8)], before: null };
  const received = await files(path => {
    assert.equal(path, '/workspaces/course/files/items/' + id + '/versions?before=5');
    return older;
  }).versionHistory(id, 5);
  assert.equal(received, older);
  for (const patch of [{ itemId: crypto.randomUUID() }, { head: 9 }, { before: 4 }, { versions: [] },
    { versions: [head, head] }, { versions: [head, { ...previous, savings: 900 }] },
    { versions: [head, { ...previous, generation: 1 }] }, { versions: [head, { ...previous, current: true }] }]) {
    assert.throws(() => checkedVersionHistory({ ...page, ...patch }, id, null));
  }
  assert.throws(() => checkedVersionHistory(page, id, 5));
  for (const blocked of ['comment', 'referenced', 'unavailable']) {
    assert.throws(() => versionReview(id, 8, { ...previous, blocked }, 'delete'));
  }
  assert.throws(() => versionReview(id, 8, head, 'delete'));
  assert.throws(() => versionReview(id, 8, previous, 'release'));
  const kept = { ...previous, protected: true, generation: 3, blocked: 'protected' };
  assert.throws(() => versionReview(id, 8, kept, 'delete'));
  assert.throws(() => versionReview(id, 8, kept, 'protect'));
  assert.equal(versionReview(id, 8, kept, 'release').command.expectedGeneration, 3);
});

test('version change confirmation keeps the exact reviewed identity, head, storage savings and idempotency key', async () => {
  const review = versionReview(id, 8, previous, 'delete');
  assert.ok(Object.isFrozen(review) && Object.isFrozen(review.command));
  const calls = [];
  const receipt = { itemId: id, revision: 5, revisionId: previous.id, action: 'delete', generation: 0 };
  const client = files((path, options) => { calls.push({ path, ...options }); return receipt; });
  await client.manageVersion(review);
  await client.manageVersion(review);
  assert.equal(calls[0].path, '/workspaces/course/files/items/' + id + '/versions/5/manage');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].accountId, 'student');
  assert.deepEqual(calls[0].body, { version: 1, commandId: review.command.commandId, action: 'delete',
    revisionId: previous.id, reviewed: true, expectedGeneration: 0, expectedSavings: 960, expectedHead: 8 });
  assert.deepEqual(calls[1].body, calls[0].body);
  for (const patch of [{ itemId: crypto.randomUUID() }, { action: 'protect' }, { revision: 4 }, { generation: 1 }]) {
    await assert.rejects(files(() => ({ ...receipt, ...patch })).manageVersion(review), { code: 'history_changed' });
  }
});

test('owner review, consequence and protection labels are localized', () => {
  for (const language of ['hi', 'bn']) {
    const t = workspaceFilesCopy(language);
    for (const key of ['Protect version', 'Remove protection', 'Delete version', 'Version deleted', 'Protected',
      'Show earlier versions', 'A pinned comment needs this version.', 'Version history changed. Review the latest versions.',
      'Restore this item and remove version protection before deleting it forever.']) assert.notEqual(t(key), key);
    assert.match(t('Delete version {number} forever?', { number: 7 }), /7/);
    assert.match(t('Frees {size} of workspace storage.', { size: '12 MB' }), /12 MB/);
  }
});

test('rendered history presents the eligible controls to owners only, retaining editor downloads and restore', async context => {
  const server = await createServer({
    configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    esbuild: { jsx: 'automatic' },
    ssr: { external: ['lucide-react', '@tanstack/react-query'], resolve: { externalConditions: ['node', 'module-sync'] } },
  });
  context.after(() => server.close());
  const { default: History } = await server.ssrLoadModule('/src/components/dashboard/FileVersionHistory.jsx');
  const queryRoot = ['account', 'owner', 'workspace-files', 'personal'];
  const client = new QueryClient();
  const versions = [head, previous, { ...version(4, 8), protected: true, generation: 1, blocked: 'protected' },
    { ...version(2, 8), blocked: 'comment' }];
  client.setQueryData([...queryRoot, 'versions', id], { pages: [{ ...page, versions, before: null }], pageParams: [null] });
  const draw = (capability, manageVersions) => renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(History, {
      queryRoot, t: workspaceFilesCopy('en'), date: String, bytes: String,
      detail: { item: { id, kind: 'file', capability }, capabilities: { edit: true, manageVersions }, versions },
    })));
  const owner = draw('owner', true);
  assert.match(owner, /Protect version · Version 8/);
  assert.match(owner, /Delete version · Version 5/);
  assert.match(owner, /Remove protection · Version 4/);
  assert.match(owner, /A pinned comment needs this version/);
  assert.doesNotMatch(owner, /Delete version · Version (8|4|2)/);
  for (const other of [draw('editor', true), draw('owner', undefined)]) {
    assert.doesNotMatch(other, /Delete version|Protect version|Remove protection/);
    assert.match(other, /Download version 8/);
    assert.match(other, /Restore/);
  }
  client.clear();
});
