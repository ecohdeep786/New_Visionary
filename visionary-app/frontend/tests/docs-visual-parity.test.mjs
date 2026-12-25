import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('Docs visual parity CSS locks live-measured Google chrome, rail, ruler and page geometry', () => {
  const css = read('src/styles/document-suite.css');
  // Full-bleed flat #f8fafd editor surface, 60px top bar, 40px x 28px-radius toolbar pill.
  assert.match(css, /background: #f8fafd !important; color: #1f1f1f !important;/);
  assert.match(css, /height: 60px !important; min-height: 60px !important; max-height: 60px !important;/);
  assert.match(css, /height: 40px !important; min-height: 40px !important; max-height: 40px !important;/);
  assert.match(css, /margin: 5px 16px 0 !important; padding: 0 8px !important; gap: 2px !important;/);
  assert.match(css, /border-radius: 28px !important;/);
  assert.match(css, /width: 30px !important; min-width: 30px !important; height: 30px !important; min-height: 30px !important;/);
  assert.match(css, /width: 100px !important; min-width: 100px !important; height: 28px !important; min-height: 28px !important;/);
  // 14px/400 menubar, 322px dropdown with 32px Roboto rows.
  assert.match(css, /\.doc-menubar-button \{[\s\S]*?font-size: 14px !important; font-weight: 400 !important; line-height: 20px !important;/);
  assert.match(css, /min-width: 322px !important/);
  assert.match(css, /height: 32px !important; min-height: 32px !important; margin: 0 !important; padding: 6px 15px 6px 38px !important;/);
  // 280px flat overlay rail, 40px active pill, 36px single-line outline rows.
  assert.match(css, /display: block !important; width: 280px !important; max-width: 86vw !important; height: 100% !important;/);
  assert.match(css, /width: 248px !important; height: 40px !important; min-height: 40px !important;/);
  assert.match(css, /height: 36px !important; min-height: 36px !important;[\s\S]*?line-height: 36px !important;/);
  // 16px flat ruler, 16px page gap 10px, compact 20px list rows.
  assert.match(css, /height: 16px !important; min-height: 16px !important;/);
  assert.match(css, /padding: 16px 0 0 !important; gap: 16px !important;/);
  assert.match(css, /gap: 10px !important; margin: 0 auto !important;/);
  assert.match(css, /min-height: 20px !important; padding: 0 !important; margin: 0 !important;/);
});

test('Docs visual parity CSS styles Menus search, dialogs and mobile chrome like Google Docs', () => {
  const css = read('src/styles/document-suite.css');
  assert.match(css, /\.doc-menu-search-backdrop\.doc-menu-search-inline \{/);
  assert.match(css, /top: 99px !important; left: 24px !important;/);
  assert.match(css, /width: 350px !important; max-width: calc\(100vw - 24px\) !important;/);
  assert.match(css, /\[role="dialog"\]\.doc-word-count-dialog \{ width: 349px !important;/);
  assert.match(css, /\[role="dialog"\]\.doc-page-setup-dialog \{ width: 317px !important;/);
  assert.match(css, /\[role="dialog"\]\.files-dialog\.apps-share-dialog:has\(\.files-share\) \{[\s\S]*?width: 512px !important;/);
  assert.match(css, /height: 52px !important; min-height: 52px !important; margin: 0 !important; padding: 0 16px !important;/);
  assert.match(css, /height: 40px !important; min-height: 40px !important; margin: 0 !important; padding: 0 24px !important;/);
  assert.match(css, /flex-wrap: nowrap !important;/);
  assert.match(css, /padding: 0 14px !important; gap: 6px !important; font-size: 13px !important;/);
});

test('Docs editor uses gutter-anchored comment cards, inline Menus search and numbered ruler ticks', () => {
  const documents = read('src/pages/dashboard/WorkspaceDocuments.jsx');
  const menuBar = read('src/components/dashboard/DocumentMenuBar.jsx');
  assert.match(documents, /const pageRightLocal = pageRect\.right - canvasRect\.left;/);
  assert.match(documents, /const left = Math\.max\(8, Math\.round\(pageRightLocal \+ 12\)\);/);
  assert.match(documents, /const width = Math\.min\(280, Math\.floor\(available\)\);/);
  assert.match(documents, /<DocumentMenuSearch open=\{menuSearchOpen\} onClose=\{\(\) => setMenuSearchOpen\(false\)\} menus=\{menus\} t=\{t\} variant="docs" \/>/);
  assert.match(documents, /className="doc-ruler-tick"/);
  assert.match(menuBar, /export function DocumentMenuSearch\(\{ open, onClose, menus, t, variant = 'dialog' \}\)/);
  assert.match(menuBar, /doc-menu-search-inline-panel/);
  assert.match(menuBar, /doc-menu-search-inline/);
});
