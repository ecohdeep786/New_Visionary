import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createServer } from 'vite';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';
import { appForKind, nativeLabels, recentAppWork } from '../src/lib/recentAppWork.js';

const items = Object.entries(appForKind).map(([kind, app], i) => ({
  kind, app, id: String(i), name: 'Lesson ' + i, updatedAt: '2026-01-20T12:00:00Z',
}));
items.push({ ...items[0], id: 'shared', name: 'Lesson 10', shared: true });
const recovery = { isSuccess: true, data: { items, partial: false } };

test('Library bounds are opt-in and count the full response before ownership filtering', async () => {
  const counts = { documents: 120, notes: 119, sheets: 121 };
  const signal = new AbortController().signal;
  const client = { async appList(app, params, requestSignal) {
    assert.deepEqual(params, {});
    assert.equal(requestSignal, signal);
    const kind = Object.keys(appForKind).find(key => appForKind[key] === app);
    const rows = Array.from({ length: counts[app] || 0 }, (_, i) => ({
      ...items.find(row => row.kind === kind), shared: true,
      id: '00000000-0000-4000-8000-' + String(counts[app] * 1000 + i).padStart(12, '0'),
    }));
    return { app, items: rows };
  } };
  const ordinary = await recentAppWork(client, signal);
  assert.deepEqual(Object.keys(ordinary).sort(), ['items', 'partial']);
  assert.equal(ordinary.items.length, 360);
  const { searchLimits, ...finder } = await recentAppWork(client, signal, { reportLimits: true });
  assert.deepEqual(finder, ordinary);
  assert.deepEqual(searchLimits, { document: 120, sheet: 121 });
});

test('Find in apps keeps app libraries separate from ordinary computer file browsing', async t => {
  const server = await createServer({
    configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    esbuild: { jsx: 'automatic' },
    ssr: { external: ['lucide-react'], resolve: { externalConditions: ['node', 'module-sync'] } },
    plugins: [{
      name: 'test-file-finder', enforce: 'pre',
      transform(source, id) {
        if (id.endsWith('/WorkspaceFiles.jsx')) return source + '\nexport { FileAppFinder, AppFinderSearch, AppFinderMatches };';
      },
    }],
  });
  t.after(() => server.close());
  const { FileAppFinder, AppFinderSearch, AppFinderMatches } = await server.ssrLoadModule('/src/pages/dashboard/WorkspaceFiles.jsx');
  for (const locale of ['en', 'hi-IN', 'bn-IN']) {
    const client = new QueryClient();
    const copy = workspaceFilesCopy(locale);
    const render = (component, props = {}) => renderToStaticMarkup(createElement(StaticRouter, { location: '/dashboard/files' },
      createElement(QueryClientProvider, { client }, createElement(component, {
        queryRoot: ['file', 'account', 'workspace', 'student', 'home'], ownedOnly: false, t: copy, locale, ...props,
      }))));
    const closed = render(FileAppFinder);
    assert.match(closed, /aria-expanded="false"/);
    assert.match(closed, /aria-controls="files-app-finder"/);
    assert.ok(closed.includes(copy('Find in apps')));
    assert.doesNotMatch(closed, /type="search"|files-work-list/);
    const open = render(AppFinderSearch);
    assert.match(open, /type="search"/);
    assert.match(open, /autoComplete="off"/i);
    assert.ok(open.includes(copy('Search by title or app')));
    assert.equal(client.getQueryCache().getAll().length, 0);
    for (const kind of Object.keys(appForKind)) assert.ok(open.includes(copy(nativeLabels[kind])));
    if (locale !== 'en') for (const key of ['Find in apps', 'App', 'Results ({count})']) assert.notEqual(copy(key), key);

    const fallback = render(FileAppFinder, { recovery });
    assert.match(fallback, /type="search"/);
    assert.ok(fallback.includes(copy('Try again')));
    assert.doesNotMatch(fallback, /Lesson|files-work-list/);
    const empty = render(FileAppFinder, { recovery: { isSuccess: true, data: { items: [] } } });
    assert.ok(empty.includes(copy('Open Documents')));
    assert.match(empty, /href="\/dashboard\/documents"/);

    const matches = (props = {}) => render(AppFinderMatches, { term: 'lesson', recovery, ...props });
    const home = matches();
    assert.ok(home.includes(copy('Shared with me')));
    assert.ok(home.includes(copy('Date modified')));
    assert.equal(home.match(/<time /g)?.length, items.length);
    assert.doesNotMatch(matches({ ownedOnly: true }), /Lesson 10/);
    assert.doesNotMatch(matches({ term: '' }), /Lesson|files-work-list/);
    const limited = { isSuccess: true, data: { items, searchLimits: { document: 120, sheet: 120 } } };
    const count = new Intl.NumberFormat(locale).format(120);
    const single = 'Search covers the latest {count} items in {apps}.';
    const multiple = 'Search covers the latest {count} items per app in {apps}.';
    const guarded = 'No matches in the items checked.';
    const apps = new Intl.ListFormat(locale).format([copy('Documents'), copy('Sheets')]);
    if (locale !== 'en') for (const key of [single, multiple, guarded]) assert.notEqual(copy(key), key);
    assert.ok(matches({ recovery: limited }).includes(copy(multiple, { count, apps })));
    assert.ok(matches({ recovery: limited, kind: 'document' }).includes(copy(single, { count, apps: copy('Documents') })));
    assert.ok(!matches({ recovery: limited, kind: 'note' }).includes(count));
    assert.ok(!matches({ recovery: limited, term: '' }).includes(count));
    const miss = matches({ recovery: limited, term: 'missing' });
    assert.ok(miss.includes(copy(guarded)) && miss.includes(count));
    assert.ok(!miss.includes(copy('No matching items.')));
    assert.ok(matches({ term: 'missing' }).includes(copy('No matching items.')));
    assert.ok(matches({ recovery: { isSuccess: true, data: { items, partial: true } }, term: 'missing' }).includes(copy(guarded)));
    for (const [index, kind] of Object.keys(appForKind).entries()) {
      const appName = copy(nativeLabels[kind]).normalize('NFKC').toLocaleLowerCase(locale);
      const result = matches({ kind, term: appName, ownedOnly: true });
      assert.match(result, /<img /);
      assert.equal(result.match(/Lesson \d+/g)?.join(''), 'Lesson ' + index);
      assert.ok(matches({ term: appName }).includes('Lesson ' + index));
    }
    const restricted = { ...recovery, isSuccess: false, isError: true, error: { status: 403 } };
    for (const stale of [restricted, { ...recovery, isFetching: true }, { ...recovery, isPaused: true }]) {
      assert.doesNotMatch(matches({ recovery: stale }), /Lesson|files-work-list/);
    }
    client.clear();
    render(AppFinderMatches, { term: 'sensitive search' });
    render(AppFinderMatches, { term: 'different search' });
    const queries = client.getQueryCache().getAll();
    assert.equal(queries.length, 1);
    assert.doesNotMatch(JSON.stringify(queries[0].queryKey), /sensitive search|different search/);
    client.clear();
  }
});
