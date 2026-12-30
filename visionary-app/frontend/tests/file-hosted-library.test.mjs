import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { screenServer } from './helpers/reactScreen.mjs';
import { recentAppWork, canReadAppWork, appForKind } from '../src/lib/recentAppWork.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';

const missing = { status: 404, code: 'files_unavailable' };
const options = { online: true, view: 'home' };
const items = Object.entries(appForKind).map(([kind, app], index) => ({
  kind, app, id: '00000000-0000-4000-8000-' + String(index).padStart(12, '0'),
  name: index === 0 ? 'Ｆorce & motion' : 'Class ' + index, shared: index === 1,
  updatedAt: '2026-12-21T08:15:00Z', to: 'https://example.invalid/unsafe', content: 'Private answer',
}));
let server, Library;
before(async () => { server = await screenServer({}); });
after(() => server.close());
async function render({ locale = 'en', query = { isSuccess: true, data: { items } }, ...props } = {}) {
  Library ??= (await server.ssrLoadModule('/src/components/dashboard/SavedAppLibrary.jsx')).LibraryView;
  return renderToStaticMarkup(createElement(StaticRouter, { location: '/dashboard/files' },
    createElement(Library, { locale, t: workspaceFilesCopy(locale), query, view: 'home', ...props })));
}

test('failed share navigation clears the secret and stays separate from the saved library until explicitly left', async () => {
  const { failedFileLink, isFailedFileLink } = await import('../src/lib/recentAppWork.js');
  assert.equal(failedFileLink(missing), '/dashboard/files?linkError=storage');
  assert.equal(failedFileLink({ ...missing, status: 503 }), '/dashboard/files?linkError=unavailable');
  for (const error of [null, missing, { status: 403 }, { status: 503 }]) {
    const destination = failedFileLink(error);
    const url = new URL(destination, 'https://example.invalid/dashboard/files?link=private&item=old');
    assert.equal(url.pathname, '/dashboard/files');
    assert.equal(url.searchParams.has('link'), false);
    assert.equal(url.searchParams.has('item'), false);
    assert.ok(isFailedFileLink(url.searchParams));
    assert.ok(!canReadAppWork(missing, { ...options, params: url.searchParams }));
  }
  assert.equal(isFailedFileLink(new URLSearchParams('')), false);
});

test('plain title searches are eligible while filters and unsupported views cannot silently broaden', () => {
  for (const search of ['view=my', 'q=waves', 'view=recent', 'scope=name&q=a']) {
    const params = new URLSearchParams(search);
    assert.ok(canReadAppWork(missing, { ...options, params }));
  }
  for (const search of ['people=a', 'title=x', 'folder=f', 'item=i', 'link=x', 'depth=tree', 'star=1', 'type=file',
    'view=unknown', 'owner=me', 'owner=others', 'date=today', 'from=2026-01-01', 'view=home&view=trash', 'q=a&q=b']) {
    assert.equal(canReadAppWork(missing, { ...options, params: new URLSearchParams(search) }), false, search);
  }
});

test('My files requires explicit workspace evidence, including on a legacy response', async () => {
  const sources = [false, true, undefined, null, 'false'].map((shared, i) => ({ ...items[0], id: items[i].id, shared }));
  const result = await recentAppWork({ async appList(app) {
    return { app, items: app === 'documents' ? sources : [] };
  } }, new AbortController().signal, { ownedOnly: true });
  assert.deepEqual(result.items.map(item => item.id), [items[0].id]);
});

test('a workspace revocation invalidates all seven lists, even after one of them has succeeded', async () => {
  const denied = { code: 'workspace_unavailable', status: 404 };
  await assert.rejects(recentAppWork({ async appList(app) {
    if (app === 'projects') throw denied;
    return { app, items: items.filter(item => item.app === app) };
  } }, new AbortController().signal), error => error === denied);
});

test('File links all seven validated app types directly to their editors, never to a supplied path', async () => {
  const page = await render();
  for (const item of items) assert.ok(page.includes('/dashboard/' + item.app + '?item=' + item.id));
  assert.doesNotMatch(page, /unsafe|Private answer|Upload a file|New folder/);
  assert.match(page, /class="v-page v-apps-page saved-library"/);
  assert.match(page, /Uploads and folders are unavailable/);
  assert.match(page, /type="search"/);
  for (const view of ['my', 'recent']) {
    const markup = await render({ view });
    assert.equal(markup.includes(items[1].id), view !== 'my');
  }
});

test('search normalizes titles, respects name-only scope and finds localized editor names', async () => {
  const title = await render({ search: '  force   &    Motion ' });
  assert.match(title, /motion/);
  assert.doesNotMatch(title, /Class 2/);
  assert.ok((await render({ search: 'sHEets' })).includes(items[2].id));
  assert.ok(!(await render({ search: 'sheets', namesOnly: true })).includes(items[2].id));
  for (const locale of ['hi', 'bn']) {
    const page = await render({ search: workspaceFilesCopy(locale)('Documents'), locale });
    assert.ok(page.includes(items[0].id));
    assert.doesNotMatch(page, /Uploads and folders|Search by title|Recent app work/);
  }
});

test('empty, limited, partial, loading, revoked, and paused states keep only usable controls', async () => {
  for (const state of [{ isError: true, error: { status: 403 } }, { isPaused: true }, { isPending: true }]) {
    const page = await render({ query: { ...state, data: { items } } });
    assert.doesNotMatch(page, /motion|Class 2|No matching|Open Documents/);
  }
  const partial = await render({ search: 'zz', query: { isSuccess: true,
    data: { items, partial: true, searchLimits: { document: 120 } } } });
  assert.match(partial, /Some apps could not be checked/);
  assert.match(partial, /120/);
  assert.match(partial, /No matches in the items checked/);
  assert.doesNotMatch(partial, /Open Documents/);
  const empty = await render({ query: { isSuccess: true, data: { items: [] } } });
  assert.match(empty, /Work you save/);
  assert.match(empty, /href="\/dashboard\/documents"/);
});
