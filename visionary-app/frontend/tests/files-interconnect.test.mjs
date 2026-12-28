import { QueryClient } from '@tanstack/react-query';
import { forgetRenamedItem } from '../src/lib/editorWrites.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NATIVE_APP_BY_KIND, NATIVE_ROUTES, canAttachInChat, chatShareBody, copyNativeItemWith,
  isNativeAppKind, isNativeCopyKind, itemLinkPath, itemShareLink, nativeAppForKind,
  nativeCopyContent, nativeCopyName,
} from '../src/lib/fileCrossApp.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const t = workspaceFilesCopy('en');

test('Files native copy map covers Drive app kinds and excludes shortcuts and task lists', () => {
  assert.deepEqual(NATIVE_APP_BY_KIND, {
    document: 'documents', sheet: 'sheets', slide: 'slides', form: 'forms',
    note: 'notes', canvas: 'canvas', project: 'projects',
  });
  for (const [kind, app] of Object.entries(NATIVE_APP_BY_KIND)) {
    assert.equal(nativeAppForKind(kind), app);
    assert.equal(isNativeCopyKind(kind), true);
    assert.equal(isNativeAppKind(kind), true);
    assert.ok(NATIVE_ROUTES[kind]);
  }
  for (const kind of ['file', 'folder', 'shortcut', 'tasklist', '', null, undefined]) {
    assert.equal(isNativeCopyKind(kind), false);
  }
  assert.equal(NATIVE_ROUTES.tasklist, '/dashboard/tasks');
  assert.equal(isNativeAppKind('tasklist'), false);
});

test('native copy names use the Copy of prefix, locale formatting and the 180 character limit', () => {
  assert.equal(nativeCopyName('Physics Notes'), 'Copy of Physics Notes');
  assert.equal(nativeCopyName('  Physics Notes  '), 'Copy of Physics Notes');
  assert.equal(nativeCopyName(''), 'Copy of Untitled');
  const long = nativeCopyName('x'.repeat(300));
  assert.equal(long.length, 180);
  assert.match(long, /^Copy of x+$/);
  for (const locale of ['en', 'hi', 'bn']) {
    const copy = workspaceFilesCopy(locale);
    const name = nativeCopyName('Physics', copy);
    assert.equal(name, copy('Copy of {name}', { name: 'Physics' }));
    assert.ok(name.includes('Physics'));
    assert.ok(name.length <= 180);
  }
  assert.equal(nativeCopyName('लैब', workspaceFilesCopy('hi')), 'लैब की प्रति');
});

test('native copy content clones every app kind and resets app-specific copy state', () => {
  assert.throws(() => nativeCopyContent('shortcut', { title: 'x' }, 'Copy'), /cannot be copied/);
  assert.throws(() => nativeCopyContent('tasklist', { title: 'x' }, 'Copy'), /cannot be copied/);
  assert.equal(nativeCopyContent('document', null, 'Copy'), null);

  const document = {
    title: 'Plan', activeTabId: 'tab-1',
    tabs: [
      { id: 'tab-1', title: 'One', blocks: [{ id: 'b1', type: 'paragraph', runs: [{ text: 'one' }] }] },
      { id: 'tab-2', title: 'Two', blocks: [{ id: 'b2', type: 'paragraph', runs: [{ text: 'two' }] }] },
    ],
  };
  const documentCopy = nativeCopyContent('document', document, 'Copy of Plan');
  assert.equal(documentCopy.title, 'Copy of Plan');
  assert.equal(documentCopy.activeTabId, 'tab-1');
  assert.equal(documentCopy.blocks[0].runs[0].text, 'one');
  assert.equal(document.title, 'Plan');

  const sheet = { title: 'Grades', activeSheetId: 'sheet-1', sheets: [{ id: 'sheet-1', name: 'Sheet 1', rowCount: 20, colCount: 10, cells: { A1: { raw: '92' } }, charts: [] }] };
  const sheetCopy = nativeCopyContent('sheet', sheet, 'Copy of Grades');
  assert.equal(sheetCopy.title, 'Copy of Grades');
  assert.equal(sheetCopy.sheets[0].cells.A1.raw, '92');
  assert.equal(sheet.title, 'Grades');
  assert.notEqual(sheetCopy, sheet);

  const slide = { title: 'Deck', slides: [{ id: 's1', elements: [{ id: 'e1', type: 'text', text: 'Hello' }] }] };
  const slideCopy = nativeCopyContent('slide', slide, 'Copy of Deck');
  assert.equal(slideCopy.title, 'Copy of Deck');
  assert.equal(slideCopy.slides[0].elements[0].text, 'Hello');
  assert.notEqual(slideCopy.slides[0].id, slide.slides[0].id);
  assert.notEqual(slideCopy.slides[0].elements[0].id, slide.slides[0].elements[0].id);
  assert.equal(slide.slides[0].id, 's1');

  const form = {
    title: 'Quiz', questions: [{ id: 'q1', type: 'short_text', title: 'Name' }],
    published: true, acceptingResponses: false, linkedSheetId: '22222222-2222-4222-8222-222222222222',
  };
  const formCopy = nativeCopyContent('form', form, 'Copy of Quiz');
  assert.equal(formCopy.title, 'Copy of Quiz');
  assert.equal(formCopy.published, false);
  assert.equal(formCopy.acceptingResponses, true);
  assert.equal(formCopy.linkedSheetId, '');
  assert.equal(formCopy.questions[0].title, 'Name');
  assert.equal(form.published, true);

  const note = {
    title: 'Ideas', blocks: [{ id: 'b1', type: 'paragraph', runs: [{ text: 'Idea' }] }],
    checklist: [{ id: 'c1', text: 'Do it', done: false }], pinned: true, archived: true, order: 10,
  };
  const noteCopy = nativeCopyContent('note', note, 'Copy of Ideas');
  assert.equal(noteCopy.title, 'Copy of Ideas');
  assert.equal(noteCopy.pinned, false);
  assert.equal(noteCopy.archived, false);
  assert.equal(noteCopy.order, null);
  assert.equal(noteCopy.checklist[0].text, 'Do it');
  assert.equal(note.pinned, true);

  const canvas = { title: 'Board', nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } };
  const canvasCopy = nativeCopyContent('canvas', canvas, 'Copy of Board');
  assert.equal(canvasCopy.title, 'Copy of Board');
  assert.deepEqual(canvasCopy.nodes, []);

  const project = {
    title: 'Launch', summary: 'Ship it', status: 'active', milestones: [{ id: 'm1', title: 'Beta', due: '', done: false }],
    links: [], artifacts: [], updates: [], artifactIds: [], notes: '',
  };
  const projectCopy = nativeCopyContent('project', project, 'Copy of Launch');
  assert.equal(projectCopy.title, 'Copy of Launch');
  assert.equal(projectCopy.summary, 'Ship it');
  assert.equal(projectCopy.milestones[0].title, 'Beta');
});

test('copyNativeItemWith fetches detail, creates through the mapped app with the cloned content and parent', async () => {
  const sourceId = crypto.randomUUID(), copyId = crypto.randomUUID(), folderId = crypto.randomUUID();
  const calls = [];
  const source = {
    id: sourceId, kind: 'note', name: 'Physics', parentId: folderId,
    detail: {
      app: 'notes',
      item: { id: sourceId, kind: 'note', name: 'Physics', parentId: folderId },
      content: { title: 'Physics', blocks: [{ id: 'b1', type: 'paragraph', runs: [{ text: 'Force' }] }], pinned: true },
      capabilities: { edit: true }, revision: 1,
    },
  };
  const client = {
    async detail(id) { calls.push(['detail', id]); return source.detail; },
    async appCreate(app, name, content, signal, parentId) {
      calls.push(['appCreate', app, name, content, signal, parentId]);
      return {
        app, item: { id: copyId, kind: 'note', name, parentId: parentId || null }, content,
        capabilities: { edit: true }, revision: 1,
      };
    },
  };
  const created = await copyNativeItemWith(client, { id: sourceId, kind: 'note', name: 'Physics' }, folderId, t);
  assert.equal(created.item.id, copyId);
  assert.equal(created.item.name, 'Copy of Physics');
  assert.deepEqual(calls.map(call => call[0]), ['detail', 'appCreate']);
  assert.deepEqual(calls[0], ['detail', sourceId]);
  const [, app, name, content, signal, parentId] = calls[1];
  assert.equal(app, 'notes');
  assert.equal(name, 'Copy of Physics');
  assert.equal(content.title, 'Copy of Physics');
  assert.equal(content.pinned, false);
  assert.equal(content.blocks[0].runs[0].text, 'Force');
  assert.equal(signal, undefined);
  assert.equal(parentId, folderId);
  assert.equal(source.detail.content.pinned, true);

  // Shared item copies go to the caller's root and missing content lets the server apply defaults.
  const rootCalls = [];
  const rootClient = {
    async detail() { return { app: 'sheets', item: { id: sourceId, name: 'Sheet' }, content: null }; },
    async appCreate(app, copyName, content, signal, parentId) {
      rootCalls.push({ app, copyName, content, parentId });
      return { app, item: { id: copyId, kind: 'sheet', name: copyName, parentId: null }, content: null, capabilities: {}, revision: 1 };
    },
  };
  await copyNativeItemWith(rootClient, { id: sourceId, kind: 'sheet', name: 'Sheet' }, null, t);
  assert.deepEqual(rootCalls, [{ app: 'sheets', copyName: 'Copy of Sheet', content: null, parentId: null }]);

  const missingClient = {
    detail: async () => ({ app: 'notes', item: null, content: {} }),
    appCreate: async () => { throw Error('should not create'); },
  };
  await assert.rejects(copyNativeItemWith(missingClient, { id: sourceId, kind: 'note', name: 'X' }, null), /no longer available/);
  const failingClient = { detail: async () => { throw Error('gone'); }, appCreate: async () => null };
  await assert.rejects(copyNativeItemWith(failingClient, { id: sourceId, kind: 'note', name: 'X' }, null), /gone/);
  await assert.rejects(copyNativeItemWith(client, { id: sourceId, kind: 'shortcut', name: 'X' }, null), /cannot be copied/);
});

test('native links, chat body and Chat attachment eligibility follow item kind and trash state', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  assert.equal(itemLinkPath({ id, kind: 'document' }), `/dashboard/documents?item=${id}`);
  assert.equal(itemLinkPath({ id, kind: 'form' }), `/dashboard/forms?item=${id}`);
  assert.equal(itemLinkPath({ id, kind: 'file' }), `/dashboard/files?item=${id}`);
  assert.equal(itemLinkPath({ id, kind: 'folder' }), `/dashboard/files?item=${id}`);
  assert.equal(itemShareLink({ id, kind: 'note' }, 'https://visionary.test'), `https://visionary.test/dashboard/notes?item=${id}`);
  for (const kind of ['file', ...Object.keys(NATIVE_APP_BY_KIND)]) {
    assert.equal(canAttachInChat({ id, kind, trashedAt: null }), true, kind);
    assert.equal(canAttachInChat({ id, kind, trashedAt: '2026-12-24T00:00:00.000Z' }), false, kind);
  }
  for (const kind of ['folder', 'shortcut']) assert.equal(canAttachInChat({ id, kind }), false, kind);
  assert.equal(chatShareBody({ name: 'Physics Notes' }, 'https://visionary.test/dashboard/files?item=x'), 'Physics Notes\nhttps://visionary.test/dashboard/files?item=x');
  assert.equal(chatShareBody({ name: '' }, 'https://visionary.test/x'), 'Shared item\nhttps://visionary.test/x');
});

test('Files page wires native copy, native preview metadata, and Share in Chat with copy-link fallback', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const css = read('src/styles/files-google-material3.css');
  // Native Make a copy from row menu, details and multi-select copy.
  assert.match(page, /import \{ nativeAppForKind, NATIVE_ROUTES, canAttachInChat, chatShareBody, copyNativeItemWith, isNativeAppKind, isNativeCopyKind, itemShareLink \} from '@\/lib\/fileCrossApp';/);
  assert.match(page, /const canCopy = !trashed && \(\['file', 'folder'\]\.includes\(item\.kind\) \|\| isNativeCopyKind\(item\.kind\)\) && \(canEdit \|\| item\.shared\);/);
  assert.match(page, /const canCopyItem = Boolean\(detail\?\.capabilities\?\.duplicate/);
  assert.match(page, /copyNativeItemWith\(appsClient, item, parentId, t\)/);
  assert.match(page, /updateParams\(\{ item: created\.item\.id \}\);/);
  assert.match(page, /selectedItems\.every\(item => \['file', 'folder'\]\.includes\(item\.kind\) \|\| isNativeCopyKind\(item\.kind\)\)/);
  assert.match(page, /if \(isNativeCopyKind\(item\.kind\)\) \{/);
  assert.match(page, /t\('Make a copy'\)/);
  // Native preview card and overlay without redirecting preview to the app.
  assert.match(page, /function NativePreviewCard/);
  assert.match(page, /className=\{`files-native-preview\$\{viewer \? ' files-native-preview-viewer' : ''\}`\}/);
  assert.match(page, /t\('App file'\)/);
  assert.match(page, /t\('This app file opens in \{app\}\. Preview its details here, then open the app to view or edit it\.'/);
  assert.match(page, /<dt>\{t\('Owner'\)\}<\/dt>/);
  assert.match(page, /<dt>\{t\('Modified'\)\}<\/dt>/);
  assert.match(page, /<dt>\{t\('Size'\)\}<\/dt>/);
  assert.match(page, /<dt>\{t\('Location'\)\}<\/dt>/);
  assert.match(page, /t\('Open in \{app\}', \{ app: t\(nativeLabels\[item\.kind\] \|\| 'Open'\) \}\)/);
  assert.match(page, /function NativePreviewViewer/);
  assert.match(page, /function openPreview\(item\) \{\s*if \(item\.kind !== 'file' && !isNativeAppKind\(item\.kind\)\) \{ void openItem\(item\); return; \}/);
  assert.match(page, /viewerOpen && selectedId && detail && isNativeAppKind\(detail\.kind\)/);
  assert.match(page, /!trashed && \(item\.kind === 'file' \|\| isNativeAppKind\(item\.kind\)\) && <DropdownMenuItem onSelect=\{\(\) => openPreview\(item\)\}>/);
  assert.match(page, /isNativeAppKind\(item\.kind\) && !item\.trashedAt && <ProductAction className="files-preview-open" variant="secondary"/);
  // Share in Chat picker, sendMessage attachment and fallback copy link.
  assert.match(page, /import \{ conversationName \} from '@\/lib\/messageFormat';/);
  assert.match(page, /const conversationsQuery = useQuery\(\{/);
  assert.match(page, /queryFn: \(\{ signal \}\) => appsClient\.conversations\(signal\)/);
  assert.match(page, /async function copyChatLink\(\)/);
  assert.match(page, /async function sendToChat\(\)/);
  assert.match(page, /const payload = \{ body: chatShareBody\(chatItem, link\) \};/);
  assert.match(page, /if \(canAttachInChat\(chatItem\)\) payload\.attachmentItemIds = \[chatItem\.id\];/);
  assert.match(page, /await appsClient\.sendMessage\(conversation\.id, payload\)/);
  assert.match(page, /Could not share in Chat\. Try again\./);
  assert.match(page, /files-chat-link-input/);
  assert.match(page, /files-chat-option/);
  assert.match(page, /chatAllowed && !trashed && online && <DropdownMenuItem onSelect=\{\(\) => openDialog\(\{ type: 'chat', item \}\)\}>/);
  assert.match(page, /onShareChat=\{chatAllowed \? item => openDialog\(\{ type: 'chat', item \}\) : undefined\}/);
  assert.match(page, /dialog\?\.type === 'chat' && <>/);
  // CSS for the new Files-owned surfaces.
  assert.match(css, /\.v-files-page \.files-native-preview \{/);
  assert.match(css, /\.v-files-page \.files-native-preview-meta \{/);
  assert.match(css, /\.v-files-page \.files-viewer \.files-native-preview-viewer \{/);
  assert.match(css, /body:has\(\.v-files-page\) \.files-dialog \.files-chat-option \{/);
  assert.match(css, /body:has\(\.v-files-page\) \.files-dialog \.files-restricted-actions \{/);
});

test('new interconnect copy keys carry English, Hindi and Bengali copy in the Files artifact', () => {
  const keys = [
    'Copy of {name}', 'Share in Chat', 'Choose a conversation', 'Conversations',
    'No conversations yet. Start a chat in Messages first.', 'Conversations could not be loaded.',
    'Shared in Chat', 'Could not share in Chat. Try again.',
    'Folders and shortcuts are shared as a link without an attachment.', 'Direct message', 'Group conversation',
    'Send this item to a conversation in Messages.', 'App file',
    'This app file opens in {app}. Preview its details here, then open the app to view or edit it.',
    'Another workspace member', 'This item or conversation is no longer available.',
  ];
  const artifact = join(root, '../research/workspace-apps-80/files-copy-keys.txt');
  assert.ok(existsSync(artifact));
  const artifactKeys = readFileSync(artifact, 'utf8').split(/\r?\n/).filter(Boolean);
  for (const key of keys) {
    assert.equal(t(key), key, `English keeps ${key}`);
    assert.ok(artifactKeys.includes(key), `${key} is recorded in files-copy-keys.txt`);
    for (const locale of ['hi', 'bn']) {
      const translated = workspaceFilesCopy(locale)(key);
      assert.ok(translated.trim() && translated !== key, `${key} has ${locale} copy`);
    }
  }
  assert.equal(t('Copy of {name}', { name: 'Plan' }), 'Copy of Plan');
  assert.equal(workspaceFilesCopy('hi')('Copy of {name}', { name: 'Plan' }), 'Plan की प्रति');
});

test('Files shared-requests artifact records the cross-app integration gaps', () => {
  const artifact = join(root, '../research/workspace-apps-80/interconnect-files-shared-requests.md');
  assert.ok(existsSync(artifact));
  const requests = readFileSync(artifact, 'utf8');
  assert.match(requests, /Share in Chat|sendFileLinkToConversation/);
  assert.match(requests, /Bin|retention|30 days|7 days/);
  assert.match(requests, /owner/i);
});

test('File rename clears inactive editor snapshots and refreshes only the scoped library', () => {
  const cache = new QueryClient();
  const root = ['account', 'a', 'workspace-apps', 'w', 'apps'];
  const item = [...root, 'item', 'p'];
  const other = ['account', 'b', ...item.slice(2)];
  const list = [...root, 'projects', 'list', 'active'];
  for (const key of [item, other, list]) cache.setQueryData(key, 'before');
  forgetRenamedItem(cache, 'a', 'w', 'p', 'projects');
  assert.equal(cache.getQueryData(item), undefined);
  assert.equal(cache.getQueryData(other), 'before');
  assert.equal(cache.getQueryState(list).isInvalidated, true);
  cache.clear();
});
