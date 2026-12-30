import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileHomeContinuation } from '../src/lib/fileHomeContinuation.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';
import { fileTypeFor } from '../src/services/workspaceFilesClient.js';

const now = Date.parse('2026-12-22T15:00:00.000Z');
const file = {
  id: 'worksheet', name: 'Motion.pdf', workspaceId: 'class', capability: 'owner', shared: false,
  kind: 'file', previewKind: 'pdf', mimeType: 'application/pdf', openedAt: '2026-12-21T14:00:00Z',
};
const folder = { ...file, id: 'unit', name: 'Physics', kind: 'folder', openedAt: '2026-12-22T14:00:00Z' };
const choose = items => fileHomeContinuation(items, 'class', now);

test('the most recent personal open wins irrespective of folder order, stars or edits', () => {
  const edited = { ...file, updatedAt: '2026-12-22T14:30:00Z', starred: true };
  assert.equal(choose([edited, folder]), folder);
  assert.equal(choose([folder, edited]), folder);
  assert.equal(choose([edited]), edited);
  assert.equal(choose([]), null);
  for (const openedAt of [null, undefined, '', 'unknown', '2026-12-23', '2026-11-01']) {
    assert.equal(choose([{ ...edited, openedAt }]), null);
  }
});

test('an accessible shared worksheet can resume, a stale or mismatched grant cannot', () => {
  const shared = { ...file, shared: true, workspaceId: 'teacher', capability: 'viewer' };
  for (const capability of ['viewer', 'commenter', 'editor']) {
    const granted = { ...shared, capability };
    assert.equal(choose([granted]), granted);
  }
  for (const patch of [
    { shared: false }, { workspaceId: 'class' }, { capability: null }, { capability: 'blocked' },
    { trashedAt: '2026-12-22' }, { id: '' }, { name: '' }, { workspaceId: null },
  ]) assert.equal(choose([{ ...shared, ...patch }]), null);
  assert.equal(fileHomeContinuation([file], 'different-workspace', now), null);
  assert.equal(fileHomeContinuation([shared], null, now), null);
});

test('only folders and supported reading or worksheet previews qualify', () => {
  for (const suffix of ['docx', 'xlsx', 'txt', 'csv', 'md']) {
    const name = 'Exercises.' + suffix;
    const mimeType = fileTypeFor(name);
    const item = { ...file, name, sizeBytes: 3100, mimeType, previewKind: mimeType.startsWith('text/') ? 'text' : 'none' };
    assert.equal(choose([item]), item);
  }
  for (const patch of [
    { kind: 'shortcut' }, { kind: 'document' }, { mimeType: 'video/mp4', previewKind: 'video' },
    { mimeType: 'application/json', previewKind: 'text' }, { previewKind: 'none' },
    { name: 'Wrong.xlsx', mimeType: fileTypeFor('Wrong.docx'), sizeBytes: 500 },
    { name: 'Huge.xlsx', mimeType: fileTypeFor('Huge.xlsx'), sizeBytes: 26 * 1024 * 1024 },
  ]) assert.equal(choose([{ ...file, ...patch }]), null);
});

test('File Home presents localized role-specific actions without exposing private parent locations', async t => {
  const server = await createServer({
    configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    esbuild: { jsx: 'automatic' },
    ssr: { external: ['lucide-react'], resolve: { externalConditions: ['node', 'module-sync'] } },
  });
  t.after(() => server.close());
  const { FileHomeStart, FileHomeContinuation } = await server.ssrLoadModule('/src/components/dashboard/FileHome.jsx');
  const openedAt = new Date(Date.now() - 60000).toISOString();
  for (const locale of ['en', 'hi-IN', 'bn-IN']) {
    const copy = workspaceFilesCopy(locale);
    const render = (component, props) => renderToStaticMarkup(createElement(component, {
      t: copy, locale, workspaceId: 'class', Glyph: () => null, ...props,
    }));
    const recent = (item, role = 'student') => render(FileHomeContinuation, { items: [{ ...item, openedAt }], role });
    const privateParent = { ...file, name: '<Lesson>.pdf', shared: true, workspaceId: 'teacher', capability: 'viewer', parentId: null };
    assert.equal(render(FileHomeContinuation, { items: [] }), '');
    assert.ok(recent(privateParent).includes('&lt;Lesson&gt;.pdf'));
    assert.ok(recent(privateParent).includes(copy('Shared with you')));
    assert.ok(!recent(privateParent).includes(copy('Show file location')));
    assert.ok(recent({ ...privateParent, parentId: 'visible' }).includes(copy('Show file location')));
    assert.ok(recent(file).includes(copy('Preview')));
    assert.ok(recent(folder).includes(copy('Open folder')));
    assert.ok(!recent(folder).includes(copy('Show file location')));
    for (const role of ['teacher', 'student']) {
      const start = render(FileHomeStart, { role, uploading: true });
      const teacher = role === 'teacher';
      const heading = teacher ? 'Return to your materials' : 'Continue your work';
      const title = teacher ? 'Organize your teaching materials' : 'Keep your classwork together';
      const hint = teacher ? 'Drag and drop a file here or create a folder for a class.' : 'Drag and drop a file here or create a folder for a subject.';
      assert.ok(recent(file, role).includes(copy(heading)));
      assert.ok(start.includes(copy(title)) && start.includes(copy(hint)));
      assert.ok(start.includes(copy('Choose a file')) && start.includes(copy('New folder')));
      assert.equal(start.match(/ disabled=/g)?.length, 1);
      if (locale !== 'en') for (const key of [heading, title, hint, 'Opened {date}']) assert.notEqual(copy(key), key);
    }
  }
});
