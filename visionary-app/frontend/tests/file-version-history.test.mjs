import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createServer } from 'vite';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';
import { createWorkspaceAppsClient } from '../src/services/workspaceAppsClient.js';
import { versionReview, checkedVersionHistory } from '../src/lib/fileVersionHistory.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';

const id = crypto.randomUUID();
const version = (revision, head) => ({
  id: crypto.randomUUID(), revision, name: 'Lecture notes.txt', sizeBytes: 960,
  createdAt: '2026-12-22T09:12:00.000Z', current: revision === head, blocked: revision === head ? 'current' : null,
  protected: false, generation: 0, savings: revision === head ? 0 : 960,
});
const head = version(8, 8), previous = version(5, 8);
const page = { itemId: id, head: 8, versions: [head, previous], before: 5 };
const files = request => createWorkspaceFilesClient({ getAccountId: () => 'student', workspaceId: 'course', request });
const apps = request => createWorkspaceAppsClient({ getAccountId: () => 'student', workspaceId: 'course', request });

for (const [makeClient, restore, endpoint] of [
  [files, 'restoreVersion', '/files/items/' + id + '/versions/5/restore'],
  [apps, 'restoreRevision', '/apps/items/' + id + '/revisions/5/restore'],
]) {
  test(restore + ' requires the reviewed head and retries an uncertain request with the original command ID', async () => {
    const sent = [];
    const client = makeClient(async (path, options) => {
      sent.push({ path, ...options });
      if (sent.length === 1) throw Error('Lost response');
      return { item: { id, revision: 9 }, revision: 9, content: {} };
    });
    await assert.rejects(client[restore](id, 5), { code: 'history_changed' });
    assert.equal(sent.length, 0);
    await assert.rejects(client[restore](id, 5, 8), /Lost response/);
    await client[restore](id, 5, 8);
    assert.equal(sent[0].method, 'POST');
    assert.equal(sent[0].path, '/workspaces/course' + endpoint);
    assert.match(sent[0].body.commandId, /^[a-f0-9-]{36}$/i);
    assert.deepEqual(sent[0].body, { version: 1, expectedHead: 8, commandId: sent[0].body.commandId });
    assert.deepEqual(sent[1].body, sent[0].body);
    for (const invalid of [undefined, null, 0, '8', 4, 5, new AbortController().signal]) await assert.rejects(client[restore](id, 5, invalid));
    assert.equal(sent.length, 2);
  });
}

test('the document client follows comment pages and keeps replies with earlier parents', async () => {
  const root = { id: crypto.randomUUID(), body: 'Original' };
  const reply = { id: crypto.randomUUID(), parentId: root.id, body: 'Reply' };
  const client = apps(async path => {
    if (path.endsWith('/comments')) return { itemId: id, comments: [root], after: root.id };
    assert.equal(path, '/workspaces/course/apps/items/' + id + '/comments?after=' + root.id);
    return { itemId: id, comments: [reply], after: null };
  });
  assert.deepEqual((await client.comments(id)).comments, [root, reply]);
});

test('the document client rejects repeating cursors and a page from another document', async () => {
  const root = { id: crypto.randomUUID(), body: 'Original' };
  for (const itemId of [id, crypto.randomUUID()]) {
    let reads = 0;
    const client = apps(async () => {
      if (++reads > 2) throw Error('looped');
      return { itemId, comments: [root], after: root.id };
    });
    await assert.rejects(client.comments(id), /Invalid app response/);
  }
});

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

test('a File restore review freezes the selected version and the current revision for owners and editors', () => {
  const detailRow = { id: previous.id, revision: 5, current: false, name: previous.name, sizeBytes: 960, createdAt: previous.createdAt };
  for (const row of [previous, detailRow]) {
    const review = versionReview(id, 8, row, 'restore');
    assert.equal(review.itemId, id);
    assert.equal(review.command.expectedHead, 8);
    assert.equal(review.revision, 5);
    assert.ok(Object.isFrozen(review) && Object.isFrozen(review.command));
  }
  assert.throws(() => versionReview(id, 8, head, 'restore'));
  assert.throws(() => versionReview(id, 4, previous, 'restore'));
});

test('File restoration submits the reviewed head and refreshes a stale review before retry', async () => {
  const page = readFileSync(new URL('../src/pages/dashboard/WorkspaceFiles.jsx', import.meta.url), 'utf8');
  const handler = page.slice(page.indexOf('  async function restoreVersion('), page.indexOf('  function openDialog('));
  const events = [];
  const restore = runInNewContext(handler + '\nrestoreVersion', {
    t: key => key, setDialogBusy() {}, setDialogError(text) { if (text) events.push(text); },
    announce: key => events.push(key), refresh: async itemId => events.push(itemId),
    client: { restoreVersion: async (...args) => { events.push(args); throw { code: 'history_changed' }; } },
  });
  await restore({ id, revision: 7 }, previous, 8);
  assert.deepEqual(events[0], [id, 5, 8]);
  assert.ok(events.includes(id));
  assert.ok(events.includes('Version history changed. Review the latest versions.'));
});

test('owner review, consequence and protection labels are localized', () => {
  for (const language of ['hi', 'bn']) {
    const t = workspaceFilesCopy(language);
    const app = workspaceAppsCopy(language);
    const prompt = 'Save your changes or resolve the conflict before restoring a version.';
    assert.notEqual(app(prompt), prompt);
    assert.match(t('Restore version {number}?', { number: 5 }), /5/);
    assert.notEqual(t('Restore version {number}?'), 'Restore version {number}?');
    for (const key of ['Protect version', 'Remove protection', 'Delete version', 'Version deleted', 'Protected',
      'Show earlier versions', 'A pinned comment needs this version.', 'Version history changed. Review the latest versions.',
      'Restore this item and remove version protection before deleting it forever.']) assert.notEqual(t(key), key);
    assert.match(t('Delete version {number} forever?', { number: 7 }), /7/);
    assert.match(t('Frees {size} of workspace storage.', { size: '12 MB' }), /12 MB/);
  }
});

async function renderer(context) {
  const server = await createServer({
    configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    esbuild: { jsx: 'automatic' },
    ssr: { external: ['lucide-react', '@tanstack/react-query'], resolve: { externalConditions: ['node', 'module-sync'] } },
  });
  context.after(() => server.close());
  return server;
}

test('Documents renders an older named version and a reply fetched after comment 400 in its original thread', async context => {
  const server = await renderer(context);
  const { CommentsPanel, VersionHistoryPanel } = await server.ssrLoadModule('/src/components/dashboard/WorkspaceAppsShared.jsx');
  const queryRoot = ['account', 'student', 'workspace', 'course'];
  const cache = new QueryClient();
  context.after(() => cache.clear());
  const comments = Array.from({ length: 400 }, (_, i) => ({ id: crypto.randomUUID(), body: 'Question ' + (i + 1) }));
  const reply = { id: crypto.randomUUID(), body: 'A later reply', parentId: comments[0].id };
  const content = { tabs: [{ id: 'tab', title: 'Report', blocks: [] }], namedVersions: { 1: 'Reviewed draft' } };
  const versions = Array.from({ length: 80 }, (_, i) => ({ revision: 82 - i, current: !i, content }));
  versions.push({ revision: 1, current: false, content });
  const client = apps(async path => {
    if (path.endsWith('/revisions')) return { itemId: id, versions };
    return path.endsWith('/comments') ? { itemId: id, comments, after: comments.at(-1).id } : { itemId: id, comments: [reply] };
  });
  cache.setQueryData([...queryRoot, 'apps', 'comments', id], await client.comments(id));
  cache.setQueryData(['apps-revisions', id], await client.revisions(id));
  const render = (Panel, options) => renderToStaticMarkup(createElement(QueryClientProvider, { client: cache },
    createElement(Panel, { queryRoot, client, itemId: id, t: workspaceAppsCopy('en'), locale: 'en', ...options })));
  const discussion = render(CommentsPanel, { canComment: false });
  assert.match(discussion, /Question 1<[^]*A later reply[^]*Question 2</);
  assert.match(discussion, /Question 400</);
  const queryKey = [...queryRoot, 'apps', 'comments', id];
  await assert.rejects(cache.fetchQuery({ queryKey, retry: false,
    queryFn: async () => { throw Object.assign(Error('Access changed'), { status: 403 }); },
  }));
  assert.equal(cache.getQueryData(queryKey).comments.length, 401);
  const denied = render(CommentsPanel, { canComment: true, onAcceptAllSuggestions() {},
    inlineSuggestions: [{ id: 'old', body: 'Previously visible' }] });
  assert.doesNotMatch(denied, /Question 400|A later reply|Accept all|Add a comment|Previously visible/);
  assert.match(denied, /Try again/);
  const history = render(VersionHistoryPanel, { canRestore: true, currentRevision: 82, content, restoreBlocked: true });
  assert.match(history, /Reviewed draft/);
  assert.match(history, /Save your changes or resolve the conflict/);
  assert.match(history, /Version 82/);
});

test('rendered history presents the eligible controls to owners only, retaining editor downloads and restore', async context => {
  const server = await renderer(context);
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
