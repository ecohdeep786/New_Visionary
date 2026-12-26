import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SLIDE_VIEW_MODES, normalizeSlideViewMode, stepSlideZoom,
} from '../src/lib/slideFormat.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';
import { SLIDE_EXPORTS, SLIDE_VISIONARY_EXPORTS, SLIDE_INSERT_CHART_IDS } from '../src/lib/slideCommands.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');

test('Slides normalizes its persisted view mode and steps zoom within bounds', () => {
  assert.deepEqual(SLIDE_VIEW_MODES, ['filmstrip', 'grid']);
  assert.equal(normalizeSlideViewMode('grid'), 'grid');
  assert.equal(normalizeSlideViewMode('filmstrip'), 'filmstrip');
  assert.equal(normalizeSlideViewMode('mystery'), 'filmstrip');
  assert.equal(normalizeSlideViewMode(null), 'filmstrip');
  assert.equal(normalizeSlideViewMode(undefined), 'filmstrip');
  const levels = ['fit', 50, 75, 100, 125, 150];
  assert.equal(stepSlideZoom('fit', 1, levels), 50);
  assert.equal(stepSlideZoom('fit', -1, levels), 'fit');
  assert.equal(stepSlideZoom(50, -1, levels), 'fit');
  assert.equal(stepSlideZoom(50, 1, levels), 75);
  assert.equal(stepSlideZoom(100, 1, levels), 125);
  assert.equal(stepSlideZoom(100, 'out', levels), 75);
  assert.equal(stepSlideZoom(100, 'in', levels), 125);
  assert.equal(stepSlideZoom(150, 1, levels), 150);
  assert.equal(stepSlideZoom('fit', 'out', levels), 'fit');
  assert.equal(stepSlideZoom(75, 0, levels), 75);
  assert.equal(stepSlideZoom('custom', 1, levels), 'custom');
  assert.equal(stepSlideZoom(50, 1), 75);
  assert.equal(stepSlideZoom('fit', -1), 'fit');
  assert.equal(stepSlideZoom('fit', 1, []), 'fit');
  assert.equal(stepSlideZoom(100, 1, []), 100);
});

test('Slides uses flat Google tokens: #F8FAFD shell, #F0F4F9 pill toolbar, #0B57D0 active outline and transparent filmstrip rows', () => {
  const css = read('src/styles/slides-google-material3.css');
  const page = read('src/pages/dashboard/WorkspaceSlides.jsx');
  const appsIndex = page.indexOf("import '@/styles/workspace-apps.css';");
  const suiteIndex = page.indexOf("import '@/styles/document-suite.css';");
  const slidesIndex = page.indexOf("import '@/styles/slides-google-material3.css';");
  assert.ok(appsIndex >= 0 && suiteIndex > appsIndex && slidesIndex > suiteIndex);
  assert.match(css, /--slides-primary: #1a73e8/);
  assert.match(css, /--slides-primary-strong: #0b57d0/);
  assert.match(css, /--slides-accent: #0b57d0/);
  assert.match(css, /--slides-accent-container: #e8f0fe/);
  assert.match(css, /--slides-surface-container-low: #f8fafd/);
  assert.match(css, /--slides-surface-container: #f8fafd/);
  assert.match(css, /--slides-surface-container-high: #f0f4f9/);
  assert.match(css, /--slides-surface-container-highest: #e8f0fe/);
  assert.match(css, /--slides-canvas-bg: #f8fafd/);
  assert.match(css, /--slides-on-surface: #1f1f1f/);
  assert.match(css, /--slides-on-secondary-container: #004a77/);
  assert.match(css, /--slides-accent: light-dark\(#0b57d0, #a8c7fa\)/);
  assert.match(css, /--slides-canvas-bg: light-dark\(#f8fafd, #141518\)/);
  assert.doesNotMatch(css, /#f4b400|#e9eef6|#fef7e0|#e8a600/);
  assert.match(css, /gap: 0 !important;[\s\S]*height: 100dvh !important;/);
  assert.match(css, /\.v-slides-page \.slide-thumb\[aria-current="true"\] \{\n  border: 0 !important;\n  background: transparent !important;\n  box-shadow: none !important;\n\}/);
  assert.match(css, /\.v-slides-page \.slide-thumb\[aria-current="true"\] \.slide-thumb-canvas \{\n  border-color: var\(--slides-accent\) !important;\n  box-shadow: none !important;\n  outline: 2px solid var\(--slides-accent\);\n  outline-offset: 3px;\n\}/);
  assert.match(css, /\.v-slides-page\.v-apps-editor-page \.slide-google-toolbar\.editor-tools,[\s\S]*height: 41px !important;[\s\S]*border-radius: 28px !important;[\s\S]*background: var\(--slides-surface-container-high\) !important;/);
  assert.match(css, /\.v-slides-page \.slide-stage-wrap \{[\s\S]*border-radius: 0 !important;[\s\S]*background: var\(--slides-surface-container-low\) !important;/);
});

test('Slides matches measured live presentation chrome and filmstrip geometry', () => {
  const css = read('src/styles/slides-google-material3.css');
  const page = read('src/pages/dashboard/WorkspaceSlides.jsx');
  // 40px title row + 24px menubar = the 64px chrome band measured live.
  assert.match(css, /\.v-slides-page \.slide-editor-head \{[\s\S]*height: 40px !important;[\s\S]*min-height: 40px !important;/);
  assert.match(css, /\.v-slides-page \.doc-menubar-row \{[\s\S]*height: 24px !important;[\s\S]*padding: 0 16px 0 54px !important;/);
  assert.match(css, /\.v-slides-page \.doc-menubar-button \{[\s\S]*height: 24px !important;[\s\S]*padding: 2px 7px !important;[\s\S]*border-radius: 4px !important;/);
  // Rounded 41px toolbar, 30px tools, 100×28 Menus pill.
  assert.match(css, /height: 41px !important;[\s\S]*margin: 1px 16px 8px !important;[\s\S]*padding: 0 8px !important;[\s\S]*border-radius: 28px !important;/);
  assert.match(css, /\.v-slides-page \.slide-google-toolbar \.apps-tool \{[\s\S]*width: 30px !important;[\s\S]*height: 30px !important;[\s\S]*border-radius: 4px !important;/);
  assert.match(css, /\.v-slides-page \.slide-menus-pill \{[\s\S]*height: 28px !important;[\s\S]*min-width: 100px !important;[\s\S]*background: var\(--slides-surface\) !important;/);
  // 40px Slideshow/Share pills with the measured secondary-container pairing.
  assert.match(css, /\.v-slides-page \.slide-slideshow-main \{[\s\S]*height: 40px !important;/);
  assert.match(css, /\.v-slides-page \.slide-slideshow-caret \{[\s\S]*width: 36px !important;[\s\S]*height: 40px !important;/);
  assert.match(css, /\.v-slides-page \.slide-share-btn \{[\s\S]*height: 40px !important;[\s\S]*background: var\(--slides-secondary-container\) !important;/);
  // 220px filmstrip with 146×82 thumbnails at 102px pitch and 14px numbers.
  assert.match(css, /grid-template-columns: clamp\(188px, 10\.1vw, 220px\) minmax\(0, 1fr\) !important;/);
  assert.match(css, /\.v-slides-page \.slide-thumb \{[\s\S]*grid-template-columns: 24px minmax\(0, 1fr\) !important;[\s\S]*padding: 9px 4px !important;/);
  assert.match(css, /\.v-slides-page \.slide-thumb-number,[\s\S]*font-size: 14px !important;[\s\S]*font-weight: 500 !important;/);
  assert.match(css, /\.v-slides-page \.slide-thumbs \{[\s\S]*gap: 2px !important;/);
  // 18/16px stage gutters, 1934px stage shell, centered vertically.
  assert.match(css, /padding: 0 15px 24px 17px !important;/);
  assert.match(css, /\.v-slides-page \.slide-canvas-scroll \{[\s\S]*display: flex;[\s\S]*align-items: center;/);
  // 40px bottom-left filmstrip controls in live order.
  assert.match(css, /\.v-slides-page \.slide-bottom-controls \{[\s\S]*position: absolute !important;[\s\S]*width: clamp\(188px, 10\.1vw, 220px\) !important;[\s\S]*height: 72px !important;/);
  assert.match(css, /\.v-slides-page \.slide-bottom-btn \{[\s\S]*width: 40px !important;[\s\S]*height: 40px !important;/);
  // Home: 64px header, 22/400 title, 16/400 section heading, 171px template cards.
  assert.match(css, /\.v-slides-home \.slide-home-title h1 \{ font-family: 'Roboto', 'Segoe UI', Arial, sans-serif !important; font-size: 22px !important; font-weight: 400 !important;/);
  assert.match(css, /\.v-slides-home \.slide-home-section-head h2 \{ font-family: 'Roboto', 'Segoe UI', Arial, sans-serif !important; font-size: 16px !important; font-weight: 400 !important;/);
  assert.match(css, /\.v-slides-home \.slide-home-template-strip \{[\s\S]*display: flex !important;[\s\S]*gap: 24px 19px !important;/);
  assert.match(css, /\.v-slides-home \.slide-home-blank \{[\s\S]*width: 171px !important;/);
  // Shared student/typography !important rules are beaten inside public-type-roles.
  assert.match(css, /@layer public-type-roles \{[\s\S]*\.v-slides-page \.doc-menubar-button \{ font-size: 14px !important; font-weight: 400 !important;/);
  assert.match(css, /@layer public-type-roles \{[\s\S]*\.v-slides-page \.slide-google-toolbar \.slide-toolbar-zoom \.v-field,/);
  // New-slide controls live after the thumbnails like the web filmstrip.
  assert.match(page, /<\/ol>\s*\{editable && <div className="slide-new-controls">/);
  assert.match(page, /viewMode === 'grid'[\s\S]*t\('Filmstrip view'\)[\s\S]*t\('Grid view'\)/);
});

test('Material 3 legacy card/Inspector/status architecture is removed from the Slides editor source', () => {
  const page = read('src/pages/dashboard/WorkspaceSlides.jsx');
  const css = read('src/styles/slides-google-material3.css');
  for (const token of ['slide-status-bar', 'slide-canvas-meta', 'slide-rail-actions', 'slide-view-toggle', 'slide-thumb-move', 'slide-thumb-comments', 'slide-thumb-notes', 'slide-thumb-presence', 'slide-notes-count', 't(\'Inspector\')', 'aria-label={t(\'Inspector\')}', 'setInspectorOpen', 'EditorHeader', 'NativeAppLibrary', 't(\'List view\')', 't(\'Fit to width\')', 't(\'Slide rail\')']) {
    assert.equal(page.includes(token), false, `WorkspaceSlides no longer contains ${token}`);
  }
  assert.match(page, /contextPanelVisible/);
  assert.match(page, /slide-context-panel/);
  assert.match(page, /slide-bottom-controls/);
  assert.match(page, /slide-notes-panel/);
  assert.match(page, /slide-context-panel[\s\S]*Format options/);
  assert.match(css, /\.v-slides-page \.slide-bottom-controls \{/);
  assert.match(css, /\.v-slides-page \.slide-context-panel \{/);
  assert.match(css, /\.v-slides-page \.slide-notes-panel \{/);
});

test('Google header order, Slideshow split menu and view-only/editable chrome contracts', () => {
  const page = read('src/pages/dashboard/WorkspaceSlides.jsx');
  const commands = read('src/lib/slideCommands.js');
  const headerStart = page.indexOf('<header className="apps-editor-head slide-editor-head">');
  const headerEnd = page.indexOf('</header>', headerStart);
  const header = page.slice(headerStart, headerEnd);
  assert.ok(headerStart > 0 && headerEnd > headerStart);
  assert.ok(header.indexOf('slide-header-icon') < header.indexOf('slide-header-comments'));
  assert.ok(header.indexOf('slide-header-comments') < header.indexOf('slide-slideshow-split'));
  assert.ok(header.indexOf('slide-slideshow-split') < header.indexOf('slide-share-btn'));
  assert.match(header, /t\('Slideshow'\)/);
  assert.match(header, /t\('Presenter view'\)/);
  assert.match(header, /t\('Present from beginning'\)/);
  assert.match(header, /t\('Start slideshow'\)/);
  assert.match(header, /t\('Share'\)/);
  assert.doesNotMatch(header, /t\('Present'\)|t\('Presenter view'\)\} onClick=|<ProductAction/);
  assert.match(header, /className="apps-back" onClick=\{goBack\} aria-label=\{t\('Back to list'\)\}/);
  assert.ok(header.indexOf('apps-back') < header.indexOf('apps-editor-title'));
  assert.match(page, /search\.trim\(\) \|\| homeTab !== 'recent'/);
  assert.doesNotMatch(header, />Saved|saveState/);
  assert.match(page, /const editable = editCapability && effectiveMode === 'editing';/);
  assert.match(page, /data-mode=\{effectiveMode\}/);
  assert.match(commands, /if \(ctx\.canEdit === false\) return \[fileMenu, editMenu, viewMenu, toolsMenu, helpMenu\];/);
  assert.match(commands, /const fileMenu = \{ id: 'file'/);
  assert.match(commands, /return \[fileMenu, editMenu, viewMenu, insertMenu, formatMenu, slideMenu, arrangeMenu, toolsMenu, helpMenu\];/);
  assert.ok(commands.indexOf("id: 'slide', label: 'Slide'") > commands.indexOf("id: 'format', label: 'Format'"));
  assert.ok(commands.indexOf("id: 'arrange', label: 'Arrange'") > commands.indexOf("id: 'slide', label: 'Slide'"));
});

test('filmstrip, notes, contextual panels, table picker and home follow Google structure', () => {
  const page = read('src/pages/dashboard/WorkspaceSlides.jsx');
  const commands = read('src/lib/slideCommands.js');
  for (const token of [
    'slide-new-controls', 'slide-new-button', 'slide-new-caret', 'slide-new-menu', "t('New slide')", "t('New slide with layout')",
    'slide-bottom-controls', "t('Filmstrip view')", "t('Grid view')", "t('Hide filmstrip')", "t('Show filmstrip')",
    'slide-thumb-number', "t('Click to add speaker notes')", "t('Hide speaker notes')",
    'slide-slideshow-main', 'slide-slideshow-caret', 'slide-more-menu', "t('Visionary exports')",
    'slide-table-picker', 'slide-table-picker-cell', 'slide-slide-numbers-dialog', 'slide-preferences-dialog', 'slide-save-dialog',
    'Slide transition', 'Object animations', 'Add animation', 'Change theme', 'Change background', 'Format options',
    'Snap objects to slide center',
  ]) {
    assert.ok(page.includes(token), `WorkspaceSlides includes ${token}`);
  }
  assert.match(page, /t\('Start a new presentation'\)/);
  assert.match(page, /t\('Recent'\)/);
  assert.match(page, /t\('Blank presentation'\)/);
  assert.match(page, /t\('Search in Slides'\)/);
  assert.match(page, /client\.appCreate\('slides', t\('Untitled presentation'\), null\)/);
  assert.doesNotMatch(page, /Lesson deck|Project pitch|Book report|Science lab|Name it and choose a starting point|Presentations with layouts/);
  assert.match(page, /defaultKind="comment"/);
  assert.match(page, /initialFilter="all"/);
  assert.match(commands, /Mod\+Alt\+Shift\+S/);
  assert.match(commands, /add\('view\.notes', 'Show speaker notes'/);
  assert.match(page, /event\.key === 'F5'/);
  assert.match(page, /presentJumpRef/);
  assert.match(page, /lower === 's'/);
  assert.match(page, /lower === 'b' \|\| key === '\.'/);
  assert.match(page, /lower === 'w' \|\| key === ','/);
  assert.doesNotMatch(page, /lower === 'n'|lower === 'p'/);
  assert.doesNotMatch(page, /t\('Black screen'\)<\/button>|t\('Exit'\)<\/button>/);
  assert.match(page, /slide-present-picker/);
  assert.match(page, /slide-present-options/);
  assert.match(page, /slide-present-menu/);
  assert.doesNotMatch(page, /t\('Presenter view'\)\} aria-pressed/);
  assert.match(commands, /add\('slide\.hidden', 'Skip slide'/);
  assert.doesNotMatch(commands, /Hide slide|Inspector|Slide rail|Fit to width|Text colour|Fill colour|Highlight colour|Align centre|Apply background to all slides|Apply transition to all slides/);
});

test('live e2e regressions keep feedback, slide number apply/cancel, fallback titles and blackout switching honest', () => {
  const page = read('src/pages/dashboard/WorkspaceSlides.jsx');
  const commands = read('src/lib/slideCommands.js');
  const css = read('src/styles/slides-google-material3.css');
  assert.match(page, /\{message && presenting === null && <div className="slide-toast" role="status" aria-live="polite">\{message\}<\/div>\}/);
  assert.match(css, /\.v-slides-page \.slide-toast \{/);
  assert.match(css, /body:has\(\.v-slides-page\) \.v-slides-page \.slide-toast \{ display: none !important; \}/);
  assert.match(page, /setSlideNumbersDraft\(deckRef\.current\?\.slideNumbers === true\)/);
  assert.match(page, /checked=\{slideNumbersDraft\}/);
  assert.match(page, /setSlideNumbersDraft\(event\.target\.checked\)/);
  assert.match(page, /if \(slideNumbersDraft !== Boolean\(deckRef\.current\?\.slideNumbers\)\) toggleSlideNumbers\(\);/);
  assert.match(page, /function deckDisplayTitle\(/);
  assert.match(page, /setTitleDraft\(deckDisplayTitle\(next, result\.item\?\.name, ''\)\)/);
  assert.match(page, /setTitleDraft\(deckDisplayTitle\(next, query\.data\.item\?\.name, ''\)\)/);
  assert.match(page, /title: deckDisplayTitle\(deck, query\.data\.item\.name\)/);
  assert.match(page, /setBlankScreen\(blankScreen === 'black' \? null : 'black'\)/);
  assert.match(page, /setBlankScreen\(blankScreen === 'white' \? null : 'white'\)/);
  assert.match(commands, /ctx\.canHistory === true \? \[sub\('file\.versionHistory'/);
  assert.match(commands, /ctx\.canComment === true \? \[sub\('view\.commentsMenu'/);
});

test('download menu exposes Google native formats with real files while Visionary exports stay in a clearly Visionary overflow', () => {
  assert.deepEqual(SLIDE_EXPORTS.map(([format, label]) => [format, label]), [
    ['pptx', 'Microsoft PowerPoint (.pptx)'], ['odp', 'OpenDocument Presentation (.odp)'], ['pdf', 'PDF Document (.pdf)'],
    ['jpeg', 'JPEG image (.jpg)'], ['png', 'PNG image (.png)'], ['svg', 'Scalable Vector Graphics (.svg)'], ['txt', 'Plain Text (.txt)'],
  ]);
  assert.deepEqual(SLIDE_VISIONARY_EXPORTS.map(([format]) => format), ['html', 'md', 'json']);
  assert.deepEqual(SLIDE_INSERT_CHART_IDS, ['bar', 'horizontalBar', 'line', 'pie']);
  const page = read('src/pages/dashboard/WorkspaceSlides.jsx');
  assert.match(page, /t\('Visionary exports'\)/);
  assert.match(page, /SLIDE_VISIONARY_EXPORTS\.map/);
  for (const token of ['buildSlidePptx', 'buildSlideOdp', 'buildSlidePdf', 'buildSlideSvgSlides', 'buildSlideTextExport', 'renderSlideDeckRaster', 'createStoredZip']) assert.ok(page.includes(token), `WorkspaceSlides wires ${token}`);
  assert.match(page, /format === 'pptx'/);
  assert.match(page, /format === 'odp'/);
  assert.match(page, /format === 'png' \|\| format === 'jpeg'/);
});

test('Slides depth features are wired end-to-end: templates, bin lifecycle, tables, shapes, media, presenter laser/help and custom themes', () => {
  const page = read('src/pages/dashboard/WorkspaceSlides.jsx');
  const format = read('src/lib/slideFormat.js');
  const commands = read('src/lib/slideCommands.js');
  const css = read('src/styles/slides-google-material3.css');
  const tokens = [
    'TemplateGalleryDialog', 'SLIDE_TEMPLATES', 'createTemplateDeck', 'Template gallery', 'slide-home-tabs', 'slide-home-card-menu',
    'trashItem', 'restoreItem', 'deleteItemForever', 'renameItem', "trash: 1", 'canTrash', 'makeCopy', 'printDeck',
    'MediaEmbedView', 'mediaKind', 'parseMediaEmbed', 'applyMediaUrl', 'slide-media-dialog', 'slide-media-embed',
    'submitMediaDialog', 'Insert video', 'Insert audio',
    'mergeTableCells', 'unmergeTableCells', 'applyTableCellStyle', 'clearTableCellStyles', 'insertTableRowAt', 'removeTableRowAt',
    'insertTableColumnAt', 'removeTableColumnAt', 'distributeTableRows', 'distributeTableColumns', 'tableSelection', 'editingTableCell',
    'Merge cells', 'Unmerge', 'Distribute rows', 'Distribute columns', 'Cell formatting', 'slide-table-inline-input',
    'SLIDE_SHAPE_OPTIONS', 'shapeVariant', 'SLIDE_LINE_PATHS', 'SLIDE_ARROWS', 'linePath', 'startArrow', 'endArrow',
    'SLIDE_BASELINES', 'SLIDE_AUTOFIT_OPTIONS', 'normalizeBaseline', 'autofitTextSize', 'autofitElementHeight', 'listStyle',
    'slideShowsNumber', 'slideNumbersScope', 'All slides', 'This slide',
    'recolorDeckForTheme', 'applyCustomTheme', 'saveCustomTheme', 'deleteCustomTheme', 'customThemes', 'slide-custom-theme-colors',
    'SLIDE_ANIMATION_TRIGGERS', 'trigger', 'autoAdvanceForStep', 'animationTriggerFor', 'animationStepFor',
    'laserPointer', 'laserPos', 'slide-present-laser', 'presentHelpOpen', 'slide-present-help', 'Laser pointer', 'Pause timer', 'Reset timer',
  ];
  for (const token of tokens) assert.ok(page.includes(token), `WorkspaceSlides includes ${token}`);
  assert.match(format, /export const SLIDE_TEMPLATES = \[/);
  for (const name of ['createTemplateDeck', 'shapeSvgMarkup', 'lineGeometry', 'arrowheadPoints', 'mergeTableCells', 'unmergeTableCells', 'applyTableCellStyle', 'insertTableRowAt', 'removeTableRowAt', 'insertTableColumnAt', 'removeTableColumnAt', 'distributeTableRows', 'distributeTableColumns', 'slideShowsNumber', 'parseMediaEmbed', 'recolorDeckForTheme', 'normalizeCustomThemes', 'autoAdvanceForStep', 'animationTriggerFor', 'animationStepFor', 'autofitTextSize', 'autofitElementHeight', 'decorateListText']) {
    assert.match(format, new RegExp(`export function ${name}`), `${name} is implemented`);
  }
  assert.match(commands, /insert\.video/);
  assert.match(commands, /insert\.audio/);
  assert.match(commands, /format\.superscript/);
  assert.match(commands, /format\.autofit\./);
  assert.match(commands, /SLIDE_AUTOFIT_OPTIONS/);
  for (const token of ['slide-present-laser', 'slide-present-help', 'slide-template-gallery', 'slide-template-card', 'slide-home-card-menu', 'slide-table-inline-input', 'slide-media-embed', 'slide-table-cell-section']) assert.ok(css.includes(token), `Slides CSS includes ${token}`);
  assert.match(page, /t\('Laser pointer'\)/);
  assert.match(page, /t\('Move to bin'\)/);
  assert.match(page, /t\('Template gallery'\)/);
  const copyKeys = read('../research/workspace-apps-80/slides-copy-keys.txt');
  for (const key of ['Microsoft PowerPoint (.pptx)', 'OpenDocument Presentation (.odp)', 'JPEG image (.jpg)', 'PNG image (.png)', 'Scalable Vector Graphics (.svg)', 'Plain Text (.txt)', 'Laser pointer', 'Cell formatting', 'Insert video', 'Insert audio', 'Theme saved.']) {
    assert.ok(copyKeys.split('\n').map(line => line.trim()).includes(key), `slides-copy-keys lists ${key}`);
  }
});

test('Material 3 styling keeps dark, motion, forced-colors and print contracts', () => {
  const css = read('src/styles/slides-google-material3.css');
  assert.match(css, /color-scheme: light dark/);
  assert.match(css, /\[data-appearance="light"\]/);
  assert.match(css, /\[data-appearance="dark"\]/);
  assert.match(css, /@supports \(color: light-dark\(white, black\)\)/);
  assert.match(css, /@supports not \(color: light-dark\(white, black\)\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /@media print/);
  assert.match(css, /\.v-slides-page \.slide-print-deck \{ display: block !important; \}/);
  assert.match(css, /body:has\(\.v-slides-page\) \.v-slides-page > \*:not\(\.slide-print-deck\) \{ display: none !important; \}/);
  assert.match(css, /body:has\(\.v-slides-page\) \.files-dialog \{ border-radius: 8px !important; \}/);
  assert.match(css, /\.v-slides-page \.apps-comments \.apps-comment-filters button:nth-child\(3\) \{ display: none; \}/);
});

test('Slides parity routes updated copy through t() and does not add third-party trademarks', () => {
  const page = read('src/pages/dashboard/WorkspaceSlides.jsx');
  const css = read('src/styles/slides-google-material3.css');
  const en = workspaceAppsCopy('en');
  const hi = workspaceAppsCopy('hi');
  const bn = workspaceAppsCopy('bn');

  const reused = [
    'Slides', 'Slide {number} of {total}', 'Hidden slide', '{count} selected', 'Zoom', 'Fit',
    'Zoom out', 'Zoom in', 'View', 'Speaker notes', 'Show speaker notes', 'Present', 'Next slide', 'Previous slide',
    'Black screen', 'Presenter view', 'Full screen', 'Exit', 'Editing', 'Keyboard shortcuts', 'Save now', 'Search the menus',
  ];
  for (const key of reused) {
    assert.equal(en(key), key, `${key} resolves in English`);
    assert.notEqual(hi(key), key, `${key} has Hindi copy`);
    assert.notEqual(bn(key), key, `${key} has Bengali copy`);
  }
  const newKeys = [
    'Start a new presentation', 'Blank presentation', 'Recent', 'Search in Slides', 'Menus', 'Slideshow', 'Slideshow options',
    'Present from beginning', 'Start slideshow', 'Filmstrip view', 'Hide filmstrip', 'Show filmstrip', 'New slide',
    'New slide with layout', 'Click to add speaker notes', 'Format options', 'Change theme', 'Change background', 'Motion',
    'Slide transition', 'Object animations', 'Add animation', 'No animations yet.', 'Select an object to animate.',
    'Select an object on the slide.', 'Apply', 'Show slide numbers on all slides', 'Slide numbers currently apply to every slide.',
    'Apply slide numbers to this presentation.', 'Preferences', 'Presentation editing preferences.', 'Snap objects to slide center',
    'Visionary exports', 'White screen', 'Go to slide', 'Screen white. Press W to resume.', 'Options', 'Slides', 'Done', 'Select',
    'Text box', 'Paint format', 'Add comment', 'Text color', 'Highlight color', 'Fill color', 'Border color', 'Line', 'Shape', 'Image', 'Chart',
    'Upload from computer', 'Choose from Files', 'Insert table', 'Apply to all slides', 'Presenter view', 'Slide {number}',
  ];
  for (const key of newKeys) {
    assert.equal(en(key), key, `${key} resolves in English`);
    assert.ok(page.includes(`t('${key}'`) || page.includes(`t('${key}')`) || page.includes(`'${key}'`), `${key} is referenced in Slides copy`);
  }
  const rawAriaLabels = [...page.matchAll(/aria-label="([^"{]+)"/g)].map(match => match[1]);
  const intentionalNonCopy = new Set(['X', 'Y', 'W', 'H']);
  for (const raw of rawAriaLabels) assert.ok(intentionalNonCopy.has(raw), `aria-label ${raw} goes through t()`);
  assert.doesNotMatch(page, /Google (Slides|Workspace|LLC)|slides\.google\.com/i);
  assert.doesNotMatch(css, /Google (Slides|Workspace|LLC)|slides\.google\.com|drive\.google\.com|https?:\/\//i);
});
