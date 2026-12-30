// Exercise the real editor, local storage, router and query cache in separate
// independent Chromium profiles. The default fixture is entirely in memory.
// --computer uses the real loopback File/Apps adapter. Set NODE_ENV=test and
// DATA_TEST_DATABASE_URL for a disposable PostgreSQL test cluster only.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import puppeteer from 'puppeteer';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const computerMode = process.argv.includes('--computer');
if (computerMode) assert.ok(process.env.NODE_ENV === 'test' && process.env.DATA_TEST_DATABASE_URL,
  'Set NODE_ENV=test and DATA_TEST_DATABASE_URL for a disposable test cluster.');
const fixture = {
  'qa-entry': `
    import { createElement } from 'react';
    import { createRoot } from 'react-dom/client';
    import { createBrowserRouter, RouterProvider } from 'react-router-dom';
    import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
    import Documents from '@/pages/dashboard/WorkspaceDocuments.jsx';
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300000, refetchOnWindowFocus: false } } });
    const router = createBrowserRouter([{ path: '*', element: createElement(Documents) }]);
    createRoot(document.querySelector('.workspace-surface')).render(
      createElement(QueryClientProvider, { client }, createElement(RouterProvider, { router }))
    );`,
  'qa-auth': "export const useAuth = () => ({ account: window.qa?.account || { id: 'qa' } });",
  'qa-workspace': `
    const ctx = { personId: 'qa', workspaceId: 'test', role: 'teacher', locale: 'en' };
    export const useWorkspace = () => ({ ctx: window.qa?.ctx || ctx });`,
  'qa-files': 'export const createWorkspaceFilesClient = () => ({ folders: async () => [] });',
  'qa-apps': `
    export const createWorkspaceAppsClient = () => ({
      async detail(id) {
        if (!navigator.onLine) throw Error('Offline');
        const value = await window.provider('detail', id);
        if (value.status) throw value;
        return value;
      },
      async save(id, content, revision) {
        if (!navigator.onLine) throw Error('Offline');
        return window.provider('save', id, content, revision);
      },
      appList: async () => ({ items: [] }),
      comments: async () => ({ comments: [] }),
    });`,
};
const bundle = await build({
  root, configFile: false, envFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
  resolve: { alias: {
    '@/lib/AuthContext': 'qa-auth', '@/hooks/useWorkspace': 'qa-workspace',
    ...(!computerMode && { '@/services/workspaceFilesClient': 'qa-files', '@/services/workspaceAppsClient': 'qa-apps' }),
    '@': resolve(root, 'src'),
  } },
  plugins: [{
    name: 'documents-browser-test',
    enforce: 'pre',
    transform(source, id) {
      if (!computerMode || !id.endsWith('/lib/workspaceProvider.js')) return;
      // Only this in-memory bundle recognizes the test's ephemeral loopback
      // host. Keep the real preference, routing headers and client transport.
      const configured = source.replace(/const development = import\.meta\.env\?\.DEV[^;]+;/,
        'const development = window.location.host === window.qa.host;');
      assert.notEqual(configured, source);
      return configured;
    },
    resolveId(id) { if (Object.hasOwn(fixture, id)) return '\0' + id; },
    load(id) { if (id.startsWith('\0qa-')) return fixture[id.slice(1)]; },
  }],
  build: { write: false, cssCodeSplit: false, rollupOptions: {
    input: 'qa-entry', output: { inlineDynamicImports: true },
  } },
});
const script = bundle.output.find(item => item.type === 'chunk').code;
const style = bundle.output.find(item => item.fileName.endsWith('.css')).source;
const html = '<!doctype html><meta charset="utf-8"><style>' + style + '</style>' +
  '<div class="visionary-workspace workspace-shell" data-role="teacher"><main id="main">' +
  '<div class="workspace-surface"></div></main></div><script type="module" src="/fixture.js"></script>';

const id = '10000000-0000-4000-a000-123456780000';
const blocks = [{ id: 'first-block', type: 'paragraph', runs: [{ text: 'Initial text' }] }];
let stored = {
  revision: 1, app: 'documents',
  content: { title: 'Test notebook', blocks, tabs: [{ id: 'first', title: 'Page', blocks }], activeTabId: 'first' },
  item: {
    id, name: 'Test notebook', revision: 1, ownerUid: 'qa', workspaceId: 'test',
    app: 'documents', kind: 'document', capability: 'owner', shared: false, trashedAt: null,
  },
  capabilities: { edit: true, history: false, share: false, collab: false },
};
const writes = [], errors = [];
let denied = false;
let computer;

const executablePath = await Promise.resolve().then(() => puppeteer.executablePath()).catch(() => null);
const browser = await chromium.launch({
  headless: true, ...(executablePath ? { executablePath } : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' }),
});
async function device(name, width, expected = 'Initial text') {
  const page = await browser.newPage({ viewport: { width, height: 820 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  const origin = computer?.origin || 'http://127.0.0.1';
  const url = origin + '/dashboard/documents?item=' + (computer?.id || id);
  if (computer) await computer.bind(page, name);
  else await page.exposeFunction('provider', async (operation, documentId, content, revision) => {
    assert.equal(documentId, id);
    if (operation === 'detail') return denied ? { status: 403 } : stored;
    assert.equal(operation, 'save');
    assert.equal(denied, false);
    assert.equal(revision, stored.revision);
    writes.push([name, revision]);
    stored = { ...stored, content, revision: revision + 1, item: { ...stored.item, revision: revision + 1 } };
    return stored;
  });
  await page.route('**/*', route => {
    const requested = route.request().url();
    if (computer) return requested.startsWith(origin + '/') ? route.continue() : route.abort();
    if (requested === url) return route.fulfill({ contentType: 'text/html', body: html });
    if (requested === origin + '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    return route.abort();
  });
  await page.goto(url);
  await waitText(page, expected);
  return page;
}

function waitText(page, value) {
  return page.waitForFunction(text => document.querySelector('.doc-rich')?.textContent === text, value);
}
function waitStatus(page, value) {
  return page.waitForFunction(status => document.querySelector('.doc-save-status')?.dataset.state === status, value);
}
async function edit(page, value, offline = false) {
  await page.locator('.doc-rich').first().fill(value);
  if (!offline) await waitStatus(page, 'dirty');
  await waitStatus(page, offline ? 'offline_queued' : 'saved');
}
async function disconnect(page) {
  await page.context().setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  computer?.disconnectOwner();
}
const resume = page => page.evaluate(() => window.dispatchEvent(new Event('pageshow')));

try {
  if (computerMode) {
    const { startDocumentComputer } = await import('./qa-document-computer.mjs');
    computer = await startDocumentComputer(stored.content, { html, script });
  }
  const desktop = await device('desktop', 1280);
  const phone = await device('phone', 391);
  if (computer) {
    for (const page of [desktop, phone]) await page.locator('.doc-presence-avatar').nth(1).waitFor({ state: 'attached' });
    computer.verifyConnections();
    await phone.getByRole('menuitem', { name: 'File', exact: true }).click();
    await phone.getByRole('menu', { name: 'File', exact: true }).waitFor();
    assert.equal(await phone.getByRole('menuitem', { name: 'Make available offline', exact: true }).count(), 0);
    await phone.keyboard.press('Escape');
  }
  await desktop.getByRole('menuitem', { name: 'File', exact: true }).click();
  await desktop.getByRole('menuitem', { name: 'Make available offline', exact: true }).click();

  await edit(desktop, 'Edited on laptop');
  if (!computer) await resume(phone);
  await waitText(phone, 'Edited on laptop');
  await edit(phone, 'Edited on phone');
  if (!computer) await resume(desktop);
  await waitText(desktop, 'Edited on phone');

  await disconnect(desktop);
  await edit(desktop, 'Offline laptop draft', true);
  await desktop.locator('.apps-back').click();
  await desktop.locator('.docs-card-open').click();
  await waitText(desktop, 'Offline laptop draft');
  await desktop.context().setOffline(false);
  await waitStatus(desktop, 'saved');
  if (!computer) await resume(phone);
  await waitText(phone, 'Offline laptop draft');
  if (computer) await desktop.locator('.doc-presence-avatar').nth(1).waitFor({ state: 'attached' });

  await disconnect(desktop);
  await edit(desktop, 'Conflicting laptop draft', true);
  await edit(phone, 'Simultaneous phone edit');
  await desktop.context().setOffline(false);
  await waitStatus(desktop, 'conflict');
  await waitText(desktop, 'Conflicting laptop draft');
  if (computer) {
    await computer.verifyConflict();
    await desktop.getByRole('button', { name: 'Save a copy', exact: true }).click();
    await desktop.waitForURL(url => url.searchParams.get('item') !== computer.id);
    await waitText(desktop, 'Conflicting laptop draft');
    await computer.verifyPrivateCopy(new URL(desktop.url()).searchParams.get('item'));
    // A fresh session on the teacher's second browser has no local draft.
    // It must read the student's last commit and keep the recovery copy private.
    const handoff = await device('handoff', 391, 'Simultaneous phone edit');
    await handoff.locator('.doc-presence-avatar').nth(1).waitFor({ state: 'attached' });
    await edit(handoff, 'Edited on second teacher device');
    await waitText(phone, 'Edited on second teacher device');
    await phone.reload();
    await waitText(phone, 'Edited on second teacher device');
    await phone.locator('.doc-presence-avatar').first().waitFor({ state: 'attached' });
    await computer.revoke();
    await phone.getByText('Document unavailable', { exact: true }).waitFor();
    assert.equal(await phone.locator('.doc-rich').count(), 0);
    await phone.reload();
    await phone.getByText('Document unavailable', { exact: true }).waitFor();
    assert.equal(await phone.locator('.doc-rich').count(), 0);
    await computer.verifyHandoff();
  } else {
    assert.equal(stored.content.blocks[0].runs[0].text, 'Simultaneous phone edit');
    assert.deepEqual(writes, [['desktop', 1], ['phone', 2], ['desktop', 3], ['phone', 4]]);
    denied = true;
    await resume(desktop);
    await desktop.getByText('Document unavailable', { exact: true }).waitFor();
    assert.equal(await desktop.locator('.doc-rich').count(), 0);
    await disconnect(desktop);
    await desktop.getByRole('button', { name: 'Back to list' }).click();
    await desktop.getByRole('heading', { name: 'Available offline on this device' }).waitFor();
    assert.equal(await desktop.locator('.docs-card-open').count(), 0);
  }
  assert.deepEqual(errors, []);
  console.log(computer
    ? 'Documents passed in three Teacher and Student profiles with PostgreSQL, HTTP and WebSocket. Five edits, socket reconnect, private conflict copy, second teacher session, reload and revocation.'
    : 'Documents passed in two isolated profiles with a synthetic provider. Four revisions, one protected conflict and one denied reopen.');
} finally {
  try { await browser.close(); } finally { await computer?.close(); }
}
