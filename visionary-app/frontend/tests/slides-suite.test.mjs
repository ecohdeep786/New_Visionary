import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('Slides editor integrates the shared command registry, menus, search and shortcuts', () => {
  const slides = read('src/pages/dashboard/WorkspaceSlides.jsx');
  const commands = read('src/lib/slideCommands.js');
  assert.match(slides, /buildSlideCommands/);
  assert.match(slides, /buildSlideMenus/);
  assert.match(slides, /DocumentMenuBar/);
  assert.match(slides, /DocumentMenuSearch/);
  assert.match(slides, /shortcutHelpGroups/);
  assert.match(slides, /matchesShortcut/);
  assert.match(slides, /slide-context-menu/);
  assert.match(commands, /file\.download\.' \+ format/);
  assert.match(commands, /slide\.newLayout\./);
  assert.match(commands, /slide\.transition\./);
  assert.match(commands, /slide\.theme/);
  assert.match(commands, /format\.options/);
  assert.match(commands, /arrange\.align\./);
  assert.match(commands, /help\.menuSearch/);
});

test('Slides exposes layouts, transitions, animations, tables, presenter view and print-to-PDF', () => {
  const slides = read('src/pages/dashboard/WorkspaceSlides.jsx');
  for (const token of [
    'slide-layout-dialog', 'slide-layout-grid', 'slide-theme-grid', 'slide-table-dialog', 'slide-inline-text', 'slide-context-menu',
    'slide-print-deck', 'slide-presenter', 'slide-presenter-next', 'slide-present-blackout', 'slide-animation-list',
    'buildSlideHtmlExport', 'buildSlideOutline', 'buildSlidePptx', 'buildSlideOdp', 'buildSlidePdf', 'buildSlideSvgSlides', 'buildSlideTextExport',
    'formatElapsed', 'maxAnimationStep', 'visibleElementIdsForStep', 'slideShowsNumber', 'slide-media-dialog', 'slide-template-dialog',
    'createTableElement', 'insertTableRowAt', 'removeTableRowAt', 'insertTableColumnAt', 'removeTableColumnAt', 'mergeTableCells', 'unmergeTableCells',
    'applyTableCellStyle', 'clearTableCellStyles', 'distributeTableRows', 'distributeTableColumns',
    'applySlideLayout', 'createLayoutElements', 'slideNumbers', 'capturePointer',
    'slide-marquee', 'slide-comment-pin', 'slide-bottom-controls', 'commentsQuery', 'groupSelection', 'ungroupSelection', 'distributeSelected',
    'expandGroupSelection', 'alignElements', 'duplicateElements', 'orderElements', 'pasteElements', 'rotateElements', 'Multiple objects',
    'laserPointer', 'presentHelpOpen', 'TemplateGalleryDialog', 'recolorDeckForTheme', 'applyCustomTheme', 'autofitTextSize', 'SLIDE_TEMPLATES',
  ]) {
    if (token === 'capturePointer') { assert.ok(slides.includes('setPointerCapture'), 'pointer capture for dragging'); continue; }
    assert.ok(slides.includes(token), `Slides includes ${token}`);
  }
  const format = read('src/lib/slideFormat.js');
  for (const name of ['createLayoutElements', 'applySlideLayout', 'createTableElement', 'updateTableCell', 'addTableRow', 'addTableColumn', 'removeTableRow', 'removeTableColumn', 'insertTableRowAt', 'removeTableRowAt', 'insertTableColumnAt', 'removeTableColumnAt', 'mergeTableCells', 'unmergeTableCells', 'applyTableCellStyle', 'clearTableCellStyles', 'distributeTableRows', 'distributeTableColumns', 'visibleElementIdsForStep', 'maxAnimationStep', 'autoAdvanceForStep', 'buildSlideHtmlExport', 'buildSlideOutline', 'slideTransitionFor', 'normalizeAnimation', 'slideShowsNumber', 'createTemplateDeck', 'parseMediaEmbed', 'recolorDeckForTheme', 'normalizeCustomThemes', 'autofitTextSize', 'autofitElementHeight', 'reorderSlides', 'selectionBounds', 'elementsInMarquee', 'expandGroupSelection', 'alignElements', 'centerElementsOnPage', 'distributeElements', 'orderElements', 'groupElements', 'ungroupElements', 'duplicateElements', 'pasteElements', 'rotateElements']) {
    assert.match(format, new RegExp(`export function ${name}`), `${name} is implemented`);
  }
});

test('Slides gates new schema features by capability, wires collaboration and keeps honest fallbacks', () => {
  const slides = read('src/pages/dashboard/WorkspaceSlides.jsx');
  const authority = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.authority.ts'), 'utf8');
  const contract = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts'), 'utf8');
  assert.match(authority, /slideVersion: doc\.app === 'slides' \? 2 : undefined/);
  assert.match(slides, /capabilities\?\.slideVersion/);
  assert.match(slides, /supportsSlideV2/);
  assert.match(slides, /collabTicket/);
  assert.match(slides, /visionary\.docs\.collab\.v1/);
  assert.match(slides, /incoming\.type === 'document-changed'/);
  assert.match(slides, /commentLifecycle=\{query\.data\.capabilities\?\.commentLifecycle === true\}/);
  assert.match(slides, /commentReactions=\{query\.data\.capabilities\?\.commentReactions === true\}/);
  assert.match(slides, /commentAssignment=\{query\.data\.capabilities\?\.commentAssignment === true\}/);
  assert.match(contract, /slide\.transition/);
  assert.match(contract, /A table can have between 1 and 20 rows/);
  assert.match(contract, /Unsupported slide animation/);
  assert.match(contract, /Unsupported slide chart type/);
  assert.match(contract, /Unsupported slide shape/);
  assert.match(contract, /Check the slide object grouping/);
  assert.match(slides, /openCommentThreads\.length/);
  assert.match(slides, /slideCommentCounts/);
  assert.match(slides, /selectedCount > 1 \?/);
});

test('Slides print, forced-colors and reduced-motion styles cover the new surface', () => {
  const css = read('src/styles/workspace-apps.css');
  const editors = read('src/styles/workspace-editors.css');
  assert.match(css, /\.slide-print-page \{ width: 100%; margin: 0; break-after: page;/);
  assert.match(css, /body:has\(\.v-slides-page\) \.v-slides-page > \*:not\(\.slide-print-deck\)/);
  assert.match(css, /\.slide-presenter \{ display: grid; grid-template-columns: minmax\(0, 1fr\) minmax\(280px, 360px\)/);
  assert.match(css, /\.slide-present \.slide-el\[data-animate="rise"\]/);
  assert.match(css, /\.slide-present-frame\[data-transition="fade"\]/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(forced-colors: active\)[\s\S]*slide-context-menu/);
  assert.match(css, /@layer product-typography \{[\s\S]*\.slide-inline-text/);
  assert.match(editors, /:is\(\.v-doc-page,\.v-notes-page,\.v-slides-page\) \.apps-editor-head/);
});
