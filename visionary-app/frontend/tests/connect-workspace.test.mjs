import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { libraryItems } from '../src/lib/workspaceLibrary.js';

const read = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
const page = name => read('pages/dashboard/Workspace' + name + '.jsx');

test('library search and ordering leave the shared query cache intact', () => {
  const rows = Object.freeze([
    { name: 'Quiz 10', updatedAt: '2026-01-01' },
    { name: 'Quiz 2', updatedAt: '2026-01-03' },
    { name: 'Assignment', updatedAt: '2026-01-02' },
    { name: 'Archived', updatedAt: null },
  ]);
  assert.deepEqual(libraryItems(rows), [rows[1], rows[2], rows[0], rows[3]]);
  assert.deepEqual(libraryItems(rows, { sort: 'name', search: '  qUIZ ' }), [rows[1], rows[0]]);
  assert.deepEqual(libraryItems(rows, { search: 'missing' }), []);
  assert.deepEqual(libraryItems(null), []);
});

test('connect frames own their scrolling and keep feedback available', () => {
  const css = read('styles/connect-workspace.css');
  assert.match(css, /#main > \.workspace-surface > \.v-page:is\(\.v-apps-page, \.v-files-page\) \{[^}]*height: 100%;/);
  assert.doesNotMatch(css, /\b100(?:d?vh|vw)\b/);
  assert.match(read('components/dashboard/ConnectedWorkspaceLayout.jsx'), /<FeedbackPrompt launcher=\{appMenu\}/);
  assert.match(read('components/dashboard/DashboardTopbar.jsx'), /appFeedback\.current/);
  assert.match(read('styles/slides-google-material3.css'), /\.v-slides-page:not\(\[data-fullscreen="true"\]\) \{ position: relative; \}/);
});

test('Calendar opens Tasks while calendar filters stay independent', () => {
  assert.match(page('Calendar'), /navigate\('\/dashboard\/tasks'\)/);
  assert.match(page('Calendar'), /toggleCalendar\('tasks'\)/);
});

test('Documents uses the active locale with cached Sheets data and one recent collection', () => {
  const source = page('Documents');
  assert.match(source, /<FromSheetsDialog locale=\{locale\}/);
  assert.doesNotMatch(source, /formatWhen\([^,]+, t\('Just now'\)/);
  assert.match(source, /'home', 'Recent documents', Clock/);
  assert.doesNotMatch(source, /<main className="docs-hub-main"/);
});

test('template selection reaches the creation dialog and the shared view controls reach each library', () => {
  const shared = read('components/dashboard/WorkspaceAppsShared.jsx');
  assert.match(shared, /onClick=\{event => openCreate\(event, template\)\}/);
  assert.match(shared, /starter\.current = event\.currentTarget/);
  assert.match(shared, /onCloseAutoFocus=[\s\S]*?starter\.current\.focus\(\)/);
  assert.match(shared, /setTemplateId\(template\.id\)/);
  for (const library of [shared, page('Slides')]) {
    assert.match(library, /<LibraryControls /);
    assert.match(library, /data-layout=\{layout\}/);
    assert.match(library, /libraryItems\(/);
  }
});
