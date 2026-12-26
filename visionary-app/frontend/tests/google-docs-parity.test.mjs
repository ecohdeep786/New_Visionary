import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DOC_FONTS, LINE_NUMBER_INTERVALS, MARGIN_PX, PAGE_SIZES, applyLineNumbersToDocument, applyTableCellStyle, buildMarginCards, clearTableCellStyles,
  clusterLineRects, documentToHtml, editTableStructure, estimateMarginCardHeight, imageAdjustmentsOf, imageBlockStyle, imageCropFactors,
  imageCropInset, imageCropOf, imageDisplayWidth, imageDragOffset, imageFilterCss, imageHasCrop, imageRotationFromPointer, imageStageStyle,
  imageTransformCss, imageWrapOf, imageWrapStyle, lineNumberLabelLeft, lineNumbersScript, mergeTableSelection, normalizeDocumentContent,
  normalizeImageCrop, normalizeImageRotation, normalizeLineNumbers, normalizeTableCellStyles, normalizeTableColWidths, normalizeTableMerges,
  normalizeTableRowHeights, pageGeometry, resetTableColumnWidths, resetTableRowHeight, resizeTableColumn, rulerIndentPositions,
  sequenceLineNumbers, setTableRowHeight, sortTableBlock, stackMarginCards, tableCellInlineStyle, tableCellInputStyle, tableCellStyleAt,
  tableColWidths, tableMergeAt, tableRenderRows, tableRowHeights, tableStyleOf, toggleTableCellFlag, unmergeTableCell,
} from '../src/lib/documentFormat.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('Documents follows Google Docs paper sizes, margins and ruler-indent geometry', () => {
  assert.equal(PAGE_SIZES.Letter.width, 816);
  assert.equal(PAGE_SIZES.Letter.height, 1056);
  assert.equal(PAGE_SIZES.Legal.height, 1344);
  assert.equal(PAGE_SIZES.A3.width, 1123);
  assert.equal(PAGE_SIZES.A5.height, 794);
  assert.equal(MARGIN_PX.normal.left, 96);
  assert.equal(MARGIN_PX.narrow.left, 48);
  assert.equal(MARGIN_PX.wide.left, 144);
  assert.equal(normalizeDocumentContent({ paperSize: 'Tabloid', blocks: [] }).paperSize, 'Tabloid');
  assert.equal(normalizeDocumentContent({ paperSize: 'B0', blocks: [] }).paperSize, 'A4');
  const geometry = pageGeometry(normalizeDocumentContent({ paperSize: 'Letter', orientation: 'portrait', margins: 'normal', blocks: [] }));
  assert.equal(geometry.width, 816);
  assert.equal(geometry.contentWidth, 816 - 192);
  assert.equal(geometry.margins.top, 96);
  const positions = rulerIndentPositions(geometry, { left: 24, right: 16, first: -12 });
  assert.deepEqual([positions.left, positions.first, positions.right], [120, 108, 704]);
  assert.deepEqual(DOC_FONTS.slice(0, 2).map(([value]) => value), ['', 'Arial']);
  assert.ok(DOC_FONTS.some(([, label]) => label === 'Calibri'));
  assert.ok(DOC_FONTS.some(([, label]) => label === 'Roboto'));
  const imageStyle = imageBlockStyle({ width: 60, rotation: 15, borderWidth: 2, borderColor: '#1a73e8', opacity: 0.85 });
  assert.equal(imageStyle.width, '60%');
  assert.equal(imageStyle.transform, 'rotate(15deg)');
  assert.equal(imageStyle.border, '2px solid #1a73e8');
  assert.equal(imageStyle.opacity, 0.85);
  assert.deepEqual(imageBlockStyle({}), { width: '100%' });
  assert.equal(imageWrapOf({ wrap: 'left' }), 'left');
  assert.equal(imageWrapOf({ wrap: 'behind' }), 'inline');
  assert.deepEqual(imageWrapStyle({ width: 50, wrap: 'left' }), { width: '50%' });
  assert.deepEqual(imageWrapStyle({ width: 100, wrap: 'right' }), { width: '65%' });
  assert.deepEqual(imageWrapStyle({ width: 60 }), {});
  assert.deepEqual(imageAdjustmentsOf({ brightness: 500, contrast: -5, saturation: '120', offsetX: '17.6', offsetY: -999 }), {
    brightness: 200, contrast: 0, saturation: 120, offsetX: 18, offsetY: -200,
  });
  assert.deepEqual(imageAdjustmentsOf({}), { brightness: 100, contrast: 100, saturation: 100, offsetX: 0, offsetY: 0 });
  assert.equal(imageFilterCss({ brightness: 110, contrast: 100, saturation: 90 }), 'brightness(110%) saturate(90%)');
  assert.equal(imageFilterCss({}), '');
  assert.equal(imageTransformCss({ rotation: 15, offsetX: 10, offsetY: -5 }), 'rotate(15deg) translate(10px, -5px)');
  assert.equal(imageTransformCss({}), '');
  const adjusted = imageBlockStyle({ width: 60, rotation: 10, offsetX: 10, offsetY: -5, brightness: 110, contrast: 105, saturation: 90 }, { fill: true });
  assert.equal(adjusted.width, '100%');
  assert.equal(adjusted.filter, 'brightness(110%) contrast(105%) saturate(90%)');
  assert.equal(adjusted.transform, 'rotate(10deg) translate(10px, -5px)');
  const html = documentToHtml({ blocks: [{ id: 'img', type: 'image', src: 'https://example.test/a.png', alt: 'A', width: 50, wrap: 'left', brightness: 110, offsetX: 10 }] });
  assert.match(html, /float:left/);
  assert.match(html, /width:50%/);
  assert.match(html, /filter:brightness\(110%\)/);
  assert.match(html, /translate\(10px, 0px\)/);
  const tableHtml = documentToHtml({ blocks: [{
    id: 't1', type: 'table', headerRow: true, rows: [['A', 'B'], ['1', '2']], merges: [{ r: 0, c: 0, rs: 1, cs: 2 }],
    tableStyle: { borderColor: '#1a73e8', borderWidth: 2, cellBackground: '#ffffff', headerBackground: '#e8f0fe', headerColor: '#174ea6', cellPadding: 10, verticalAlign: 'middle' },
  }] });
  assert.match(tableHtml, /<table style="border-collapse:collapse;width:100%;border:2px solid #1a73e8">/);
  assert.match(tableHtml, /<th colspan="2" style="[^"]*background:#e8f0fe;color:#174ea6/);
  assert.match(tableHtml, /<td style="[^"]*padding:10px;vertical-align:middle;background:#ffffff/);
});

test('table helpers merge, unmerge, render merged grids and keep structure edits valid', () => {
  const base = { id: 't', type: 'table', headerRow: true, rows: [['A', 'B', 'C'], ['1', '2', '3'], ['4', '5', '6']] };
  const merged = mergeTableSelection(base, { r: 0, c: 0 }, { r: 0, c: 1 });
  assert.deepEqual(merged.merges, [{ r: 0, c: 0, rs: 1, cs: 2 }]);
  assert.equal(merged.rows[0][0], 'A B');
  assert.equal(merged.rows[0][1], '');
  const rendered = tableRenderRows(merged);
  assert.equal(rendered[0].length, 2);
  assert.equal(rendered[0][0].colSpan, 2);
  assert.equal(rendered[0][0].value, 'A B');
  assert.equal(rendered[0][1].c, 2);
  const rect = mergeTableSelection(base, { r: 1, c: 0 }, { r: 2, c: 1 });
  assert.deepEqual(rect.merges, [{ r: 1, c: 0, rs: 2, cs: 2 }]);
  assert.equal(rect.rows[1][0], '1 2 4 5');
  assert.equal(rect.rows[2][1], '');
  assert.equal(tableMergeAt(rect.merges, 2, 1)?.r, 1);
  const unmerged = unmergeTableCell(rect, 2, 1);
  assert.deepEqual(unmerged.merges, []);
  assert.equal(unmerged.rows[1][0], '1 2 4 5');
  assert.equal(mergeTableSelection(merged, { r: 0, c: 1 }, { r: 1, c: 1 }), merged, 'partial merges are refused');
  assert.deepEqual(normalizeTableMerges({ rows: base.rows, merges: [{ r: 0, c: 0, rs: 5, cs: 1 }, { r: 0, c: 0, rs: 1, cs: 2 }, { r: 0, c: 1, rs: 1, cs: 2 }] }), [{ r: 0, c: 0, rs: 1, cs: 2 }]);
  const added = editTableStructure(rect, 'rowAbove', 0, 0);
  assert.equal(added.block.rows.length, 4);
  assert.deepEqual(added.block.merges, [{ r: 2, c: 0, rs: 2, cs: 2 }]);
  assert.equal(added.cell.row, 0);
  const inserted = editTableStructure(base, 'rowBelow', 0, 1);
  assert.equal(inserted.cell.row, 1);
  const second = editTableStructure(merged, 'colRight', 0, 0);
  assert.equal(second.block.rows[0].length, 4);
  assert.equal(second.cell.col, 1);
  const removed = editTableStructure(merged, 'deleteRow', 0, 0);
  assert.deepEqual(removed.block.merges, []);
  assert.equal(removed.block.rows.length, 2);
  assert.equal(editTableStructure(base, 'deleteRow', 0, 0).block.rows.length, 2);
  assert.equal(editTableStructure({ rows: [['only']] }, 'deleteRow', 0, 0), null);
  const style = tableStyleOf({ tableStyle: { borderColor: '#1a73e8', borderWidth: 3, cellPadding: 12, verticalAlign: 'middle' } });
  assert.equal(style.borderColor, '#1a73e8');
  assert.equal(style.borderWidth, 3);
  assert.equal(style.cellPadding, 12);
  assert.equal(style.verticalAlign, 'middle');
  assert.equal(tableStyleOf({}).borderColor, '#c4c7c5');
});

test('Documents editor exposes Material 3 chrome, Google palette and the indentation ruler', () => {
  const documents = read('src/pages/dashboard/WorkspaceDocuments.jsx');
  const toolbar = read('src/components/dashboard/DocumentToolbar.jsx');
  const menuBar = read('src/components/dashboard/DocumentMenuBar.jsx');
  const css = read('src/styles/document-suite.css');
  assert.match(documents, /STYLE_FONT_SIZE = \{ normal: 15, title: 35, subtitle: 20, heading1: 27, heading2: 21, heading3: 19/);
  assert.match(documents, /rulerIndentPositions/);
  assert.match(documents, /doc-indent-handle/);
  assert.match(documents, /onIndentsChange/);
  assert.match(documents, /Object\.entries\(PAGE_SIZES\)/);
  assert.match(documents, /PAGE_SIZES, paginateDocumentBlocks/);
  assert.match(documents, /doc-at-menu/);
  assert.match(documents, /onAtTrigger=\{\(id, at\) =>/);
  assert.match(documents, /doc-image-options-grid/);
  assert.match(documents, /imageBlockStyle\(block, \{ fill:/);
  assert.match(documents, /imageWrapOf\(block\)/);
  assert.match(documents, /imageWrapStyle\(block\)/);
  assert.match(documents, /imageAdjustmentsOf\(activeImage\)/);
  assert.match(documents, /doc-image-wrap/);
  assert.match(documents, /doc-image-brightness/);
  assert.match(documents, /doc-image-contrast/);
  assert.match(documents, /doc-image-saturation/);
  assert.match(documents, /data-wrap=\{imageWrap\}/);
  assert.match(css, /\[data-wrap="left"\]/);
  assert.match(css, /shape-outside: margin-box/);
  assert.match(documents, /tableRenderRows\(block\)/);
  assert.match(documents, /mergeSelectedCells/);
  assert.match(documents, /unmergeSelectedCells/);
  assert.match(documents, /doc-table-properties-dialog/);
  const blockComponents = read('src/components/dashboard/DocumentBlocks.jsx');
  assert.match(blockComponents, /onAtTrigger\(block\.id, at\)/);
  assert.match(blockComponents, /export function sanitizePastedHtml/);
  assert.match(blockComponents, /tableRenderRows\(block\)/);
  assert.match(blockComponents, /tableCellStyleAt\(block, cell\.r, cell\.c\)/);
  assert.match(blockComponents, /<colgroup>\{widths\.map/);
  assert.match(blockComponents, /style=\{heights\[lineIndex\]/);
  assert.match(css, /\.doc-at-menu \{/);
  assert.match(toolbar, /COLOR_ROWS/);
  assert.match(toolbar, /ColorMenu/);
  assert.match(toolbar, /doc-color-palette-menu/);
  assert.match(toolbar, /Math\.round\(pt \/ 0\.75\)/);
  assert.doesNotMatch(toolbar, /format\.strike/);
  assert.equal(menuBar.includes("doc-menu-search-trigger\""), false, 'the Menus search pill lives at the start of the toolbar');
  assert.match(toolbar, /doc-menu-search-trigger/);
  assert.match(toolbar, /t\('Menus'\)/);
  assert.match(toolbar, /onOpenMenuSearch/);
  assert.ok(toolbar.indexOf('doc-menu-search-trigger') < toolbar.indexOf('edit.undo'), 'Menus search pill opens the toolbar');
  assert.match(css, /--docs-primary: #1a73e8/);
  assert.match(css, /--docs-surface-container: #f0f4f9/);
  assert.match(css, /\.v-doc-page \.doc-indent-handle/);
  assert.match(css, /font-size: var\(--doc-block-size, 11pt\) !important/);
  assert.match(css, /font-size: var\(--doc-block-size, 26pt\) !important/);
  assert.match(css, /\.v-doc-page \.doc-color-swatch/);
  assert.match(css, /background: var\(--docs-surface-container-high\)/);
});

test('Documents contract allows Google Docs paper sizes and reports the right document capabilities', () => {
  const contract = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts'), 'utf8');
  assert.match(contract, /\['Letter', 'Legal', 'Tabloid', 'Executive', 'A3', 'A4', 'A5', 'B5'\]\.includes\(value\.paperSize\)/);
  assert.match(contract, /Check the paper size/);
});

test('line numbers normalize, sequence continuously or per page and label at the requested interval', () => {
  assert.deepEqual(LINE_NUMBER_INTERVALS, [1, 2, 5, 10]);
  assert.deepEqual(normalizeLineNumbers(undefined), { enabled: false, every: 1, restart: 'continuous' });
  assert.deepEqual(normalizeLineNumbers({ enabled: true, every: 5, restart: 'page' }), { enabled: true, every: 5, restart: 'page' });
  assert.deepEqual(normalizeLineNumbers({ enabled: 'yes', every: 3, restart: 'weird' }), { enabled: false, every: 1, restart: 'continuous' });
  const continuous = sequenceLineNumbers([3, 2], { enabled: true, every: 2, restart: 'continuous' });
  assert.deepEqual(continuous.map(page => page.map(line => line.label)), [[null, '2', null], ['4', null]]);
  assert.deepEqual(continuous[1].map(line => line.line), [4, 5]);
  const perPage = sequenceLineNumbers([3, 2], { enabled: true, every: 1, restart: 'page' });
  assert.deepEqual(perPage.map(page => page.map(line => line.label)), [['1', '2', '3'], ['1', '2']]);
  const everyFive = sequenceLineNumbers([4, 7, 0], { enabled: true, every: 5, restart: 'continuous' });
  assert.deepEqual(everyFive[0].map(line => line.label), [null, null, null, null]);
  assert.deepEqual(everyFive[1].map(line => line.label), ['5', null, null, null, null, '10', null]);
  assert.deepEqual(everyFive[2], []);
  const disabled = sequenceLineNumbers([2, 1], { enabled: false, every: 1 });
  assert.deepEqual(disabled.map(page => page.map(line => line.label)), [[null, null], [null]]);
  assert.equal(lineNumberLabelLeft({ margins: { left: 96 } }), 58);
  assert.equal(lineNumberLabelLeft({ margins: { left: 48 } }), 10);
  assert.equal(lineNumberLabelLeft({ margins: { left: 10 } }), 2);
  const doc = normalizeDocumentContent({ blocks: [], lineNumbers: { enabled: true, every: 10, restart: 'page' } });
  assert.deepEqual(doc.lineNumbers, { enabled: true, every: 10, restart: 'page' });
  assert.deepEqual(normalizeDocumentContent({ blocks: [] }).lineNumbers, { enabled: false, every: 1, restart: 'continuous' });
});

test('clusterLineRects groups wrapped fragments into visual lines and ignores degenerate rects', () => {
  const rects = [
    { top: 0, bottom: 20, left: 0, right: 45, width: 45, height: 20 },
    { top: 1, bottom: 19, left: 45, right: 80, width: 35, height: 18 },
    { top: 2, bottom: 20, left: 80, right: 120, width: 40, height: 18 },
    { top: 22, bottom: 42, left: 0, right: 60, width: 60, height: 20 },
    { top: 45, bottom: 65, left: 0, right: 25, width: 25, height: 20 },
    { top: 100, bottom: 100, left: 0, right: 20, width: 20, height: 0 },
    null,
  ];
  const lines = clusterLineRects(rects);
  assert.equal(lines.length, 3);
  assert.equal(lines[0].top, 0);
  assert.equal(lines[0].bottom, 20);
  assert.equal(lines[0].left, 0);
  assert.equal(lines[0].right, 120);
  assert.equal(lines[1].left, 0);
  assert.equal(lines[2].top, 45);
  assert.equal(lines[2].height, 20);
  assert.deepEqual(clusterLineRects([]), []);
});

test('buildMarginCards shapes comment threads and inline suggestions with filters, authors and truncation', () => {
  const longBody = 'A very long comment body '.repeat(20);
  const comments = [
    { id: 'c1', authorUid: 'me', blockId: 'a1~b1~0~5~Hello', body: longBody, kind: 'comment', createdAt: '2026-12-20T10:00:00.000Z' },
    { id: 'r1', parentId: 'c1', authorUid: 'u2', body: 'A reply' },
    { id: 'r2', parentId: 'c1', authorUid: 'u3', body: 'Another reply' },
    { id: 'c2', authorUid: 'u2', blockId: 'b2', body: 'Resolved note', kind: 'comment', resolvedAt: '2026-12-21T10:00:00.000Z' },
    { id: 'c3', authorUid: 'u3', blockId: 'b3', body: 'Use this wording', kind: 'suggestion' },
  ];
  const inlineSuggestions = [{
    id: 's1', blockId: 'b4', originalRuns: [{ text: 'old' }], proposedRuns: [{ text: 'new wording' }],
    authorUid: 'u4', authorEmail: 'mira@example.test', createdAt: '2026-12-22T10:00:00.000Z',
  }];
  const describeBlock = id => ({ b1: 'Opening paragraph', b2: 'Second block', b3: 'Third block', b4: 'Fourth block' }[id] || '');
  const base = { comments, inlineSuggestions, currentUid: 'me', currentEmail: 'owner@example.test', describeBlock };
  const all = buildMarginCards({ ...base, filter: 'all', activeBlockId: 'b3' });
  assert.equal(all.length, 4);
  const first = all.find(card => card.id === 'comment:c1');
  assert.equal(first.source, 'comment');
  assert.equal(first.kind, 'comment');
  assert.equal(first.resolved, false);
  assert.equal(first.ranged, true);
  assert.equal(first.blockId, 'b1');
  assert.equal(first.quote, 'Hello');
  assert.equal(first.snippet, 'Opening paragraph');
  assert.equal(first.replyCount, 2);
  assert.equal(first.authorKey, 'you');
  assert.equal(first.authorLabelKey, 'You');
  assert.equal(first.authorInitial, 'Y');
  assert.ok(first.body.length <= 180);
  assert.ok(first.body.endsWith('…'));
  const resolved = all.find(card => card.id === 'comment:c2');
  assert.equal(resolved.resolved, true);
  assert.equal(resolved.collapsed, true);
  assert.equal(resolved.authorKey, 'collaborator');
  assert.equal(resolved.authorLabelKey, 'Collaborator');
  assert.equal(resolved.authorInitial, 'C');
  assert.equal(resolved.quote, 'Second block');
  const suggestion = all.find(card => card.id === 'comment:c3');
  assert.equal(suggestion.kind, 'suggestion');
  assert.equal(suggestion.activeBlock, true);
  const inline = all.find(card => card.id === 'inline:s1');
  assert.equal(inline.source, 'inline');
  assert.equal(inline.kind, 'suggestion');
  assert.equal(inline.suggestionId, 's1');
  assert.equal(inline.authorInitial, 'M');
  assert.equal(inline.quote, 'Fourth block');
  assert.equal(inline.original, 'old');
  assert.equal(inline.body, 'new wording');
  assert.equal(inline.replyCount, 0);
  const me = buildMarginCards({ ...base, comments: [{ id: 'x', authorUid: 'u9', authorEmail: 'OWNER@example.test', blockId: 'b1', body: 'Mine' }] });
  assert.equal(me[0].authorKey, 'you');
  assert.equal(me[0].authorInitial, 'O');
  const open = buildMarginCards({ ...base, filter: 'open' });
  assert.deepEqual(open.map(card => card.id), ['comment:c1', 'comment:c3', 'inline:s1']);
  const suggestions = buildMarginCards({ ...base, filter: 'suggestions' });
  assert.deepEqual(suggestions.map(card => card.id), ['comment:c3', 'inline:s1']);
  const resolvedOnly = buildMarginCards({ ...base, filter: 'resolved' });
  assert.deepEqual(resolvedOnly.map(card => card.id), ['comment:c2']);
  assert.equal(estimateMarginCardHeight(first, 220) > estimateMarginCardHeight(resolved, 220), true);
  assert.equal(estimateMarginCardHeight({}, 220) > 0, true);
});

test('stackMarginCards pushes overlapping cards down the margin while preserving order', () => {
  const stack = stackMarginCards([
    { id: 'late', top: 180, height: 40 },
    { id: 'a', top: 10, height: 60 },
    { id: 'b', top: 30, height: 50 },
    { id: 'c', top: 40, height: 30 },
  ], { gap: 8, minTop: 44 });
  assert.deepEqual(stack.placed, [
    { id: 'a', top: 44, height: 60, anchorTop: 10 },
    { id: 'b', top: 112, height: 50, anchorTop: 30 },
    { id: 'c', top: 170, height: 30, anchorTop: 40 },
    { id: 'late', top: 208, height: 40, anchorTop: 180 },
  ]);
  assert.equal(stack.bottom, 248);
  assert.equal(stack.height, 204);
  for (let index = 1; index < stack.placed.length; index += 1) {
    const previous = stack.placed[index - 1];
    assert.ok(stack.placed[index].top >= previous.top + previous.height + 8, 'cards never overlap');
  }
  assert.deepEqual(stackMarginCards([], { minTop: 20 }), { placed: [], bottom: 20, height: 0 });
  assert.deepEqual(stackMarginCards([{ id: 'zero', top: 'bad', height: 0 }], { gap: 0, minTop: 0 }).placed[0], { id: 'zero', top: 0, height: 1, anchorTop: 0 });
});

test('documentToHtml renders line-number scaffolding only in pages mode with valid embedded script', () => {
  const enabled = normalizeDocumentContent({
    title: 'Numbered', blocks: [{ id: 'p1', type: 'paragraph', runs: [{ text: 'One line' }] }, { id: 'p2', type: 'paragraph', runs: [{ text: 'Second block' }] }],
    lineNumbers: { enabled: true, every: 2, restart: 'page' },
  });
  const html = documentToHtml(enabled, 'Numbered');
  assert.match(html, /class="line-numbers"/);
  assert.match(html, /\.line-numbers\{position:absolute/);
  assert.match(html, /\.line-number\{position:absolute/);
  const script = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(script, 'embedded line-number measuring script is present');
  assert.match(script[1], /function applyLineNumbersToDocument/);
  assert.doesNotThrow(() => new Function(script[1]), 'embedded script parses as JavaScript');
  const disabled = documentToHtml(normalizeDocumentContent({ blocks: [{ id: 'p1', type: 'paragraph', runs: [{ text: 'No numbers' }] }] }), 'Plain');
  assert.doesNotMatch(disabled, /class="line-numbers"/);
  assert.doesNotMatch(disabled, /<script>/);
  const pageless = documentToHtml(normalizeDocumentContent({
    pageless: true, blocks: [{ id: 'p1', type: 'paragraph', runs: [{ text: 'Pageless' }] }], lineNumbers: { enabled: true, every: 1 },
  }), 'Pageless');
  assert.doesNotMatch(pageless, /class="line-numbers"/);
  assert.doesNotMatch(pageless, /<script>/);
  const scriptText = lineNumbersScript({ enabled: true, every: 5, restart: 'page' });
  assert.match(scriptText, /"every":5/);
  assert.match(scriptText, /"restart":"page"/);
  assert.equal(lineNumbersScript({ enabled: false }), '');
  const injectionHtml = documentToHtml(normalizeDocumentContent({
    blocks: [{ id: 'p1', type: 'paragraph', runs: [{ text: 'Hello <script>' }] }], lineNumbers: { enabled: true, every: 1 },
  }), 'Safe');
  assert.match(injectionHtml, /<p>Hello &lt;script&gt;<\/p>/);
  assert.doesNotMatch(injectionHtml, /<script>alert/);
});

test('applyLineNumbersToDocument injects DOM-measured labels, restarts per page and honours every-N', () => {
  const spans = [];
  const container = {
    _text: '',
    children: [],
    get textContent() { return this._text; },
    set textContent(value) { this._text = value; if (value === '') this.children = []; },
    appendChild(node) { this.children.push(node); spans.push(node); },
  };
  const makeText = (text, rects) => ({ nodeValue: text, rects });
  const lineRect = (top, height = 18) => ({ top, bottom: top + height, left: 40, right: 300, width: 260, height });
  const makeBlock = (tagName, lines) => ({
    tagName,
    classList: { contains: () => false },
    getAttribute: () => null,
    closest: () => null,
    getBoundingClientRect: () => ({ top: lines[0].top, bottom: lines[lines.length - 1].bottom, height: lines[lines.length - 1].bottom - lines[0].top }),
    _nodes: lines.map(line => makeText('text', [line])),
  });
  const p1 = makeBlock('P', [lineRect(10)]);
  const p2 = makeBlock('P', [lineRect(30), lineRect(50)]);
  const p3 = makeBlock('P', [lineRect(80)]);
  const pageBreak = {
    tagName: 'DIV',
    classList: { contains: name => name === 'page-break' },
    getAttribute: name => name === 'data-break' ? 'page' : null,
    closest: () => null,
    getBoundingClientRect: () => ({ top: 90, bottom: 90, height: 0 }),
  };
  const elements = [p1, p2, pageBreak, p3];
  for (const block of [p1, p2, p3]) block._nodes.forEach(node => { node.parentElement = null; });
  const main = {
    getBoundingClientRect: () => ({ top: 0, bottom: 600, left: 0, right: 500, width: 500, height: 600 }),
    querySelectorAll: () => elements,
  };
  const doc = {
    body: main,
    defaultView: { getComputedStyle: () => ({ paddingLeft: '96px', paddingTop: '48px' }) },
    querySelector: selector => selector === '.line-numbers' ? container : selector === 'main' ? main : null,
    querySelectorAll: () => [],
    createTreeWalker: () => { let index = 0; const nodes = main._activeNodes || []; return { nextNode: () => nodes[index++] || null }; },
    createRange: () => {
      let node = null;
      return { selectNodeContents(value) { node = value; }, getClientRects: () => node?.rects || [] };
    },
    createElement: () => ({ className: '', textContent: '', style: {} }),
  };
  // Route each block's text nodes through the tree walker by swapping the active list.
  const originalQueryAll = main.querySelectorAll;
  main.querySelectorAll = () => elements;
  const originalTreeWalker = doc.createTreeWalker;
  doc.createTreeWalker = element => {
    let index = 0;
    const nodes = element._nodes || [];
    return { nextNode: () => nodes[index++] || null };
  };
  assert.equal(applyLineNumbersToDocument(doc, { enabled: true, every: 1, restart: 'page' }), 4);
  assert.deepEqual(spans.map(span => span.textContent), ['1', '2', '3', '1']);
  assert.equal(spans[0].style.top, '19px');
  assert.equal(spans[0].style.left, '58px');
  assert.equal(spans[0].style.width, '30px');
  spans.length = 0;
  container.children = [];
  assert.equal(applyLineNumbersToDocument(doc, { enabled: true, every: 2, restart: 'continuous' }), 2);
  assert.deepEqual(spans.map(span => span.textContent), ['2', '4']);
  spans.length = 0;
  container.children = [];
  assert.equal(applyLineNumbersToDocument(doc, { enabled: false }), 0);
  assert.equal(spans.length, 0);
  main.querySelectorAll = originalQueryAll;
  doc.createTreeWalker = originalTreeWalker;
});

test('Documents editor wires measured margin comment cards, line numbers and page-setup options to real APIs', () => {
  const documents = read('src/pages/dashboard/WorkspaceDocuments.jsx');
  const css = read('src/styles/document-suite.css');
  assert.match(documents, /applyLineNumbersToDocument/);
  assert.match(documents, /buildMarginCards\(/);
  assert.match(documents, /stackMarginCards\(/);
  assert.match(documents, /clusterLineRects/);
  assert.match(documents, /sequenceLineNumbers/);
  assert.match(documents, /normalizeLineNumbers\(content\?\.lineNumbers\)/);
  assert.match(documents, /function measureMarginRail\(\)/);
  assert.match(documents, /function measureEditorLineNumbers\(/);
  assert.match(documents, /new ResizeObserver\(schedule\)/);
  assert.match(documents, /new ResizeObserver\(recompute\)/);
  assert.match(documents, /getClientRects\(\)/);
  assert.match(documents, /rangeFromOffsets\(editor, card\.anchorStart, card\.anchorEnd\)/);
  assert.match(documents, /data-margin-hover=/);
  assert.match(documents, /className="doc-margin-rail"/);
  assert.match(documents, /data-card-id=\{card\.id\}/);
  assert.doesNotMatch(documents, /doc-margin-rail-head|doc-margin-rail-filters|doc-margin-rail-toggle|setMarginFilter|setMarginRailCollapsed/, 'Google shows margin cards without a floating filter/collapse bar');
  assert.match(documents, /filter: 'all'/);
  assert.doesNotMatch(css, /\.doc-margin-rail-head|\.doc-margin-rail-filters|\.doc-margin-rail-toggle/);
  assert.match(documents, /function openMarginThread\(card\)/);
  assert.match(documents, /setPanel\('comments'\)/);
  assert.match(documents, /client\.resolveComment\(card\.commentId, !card\.resolved\)/);
  assert.match(documents, /await acceptSuggestion\(comment\)/);
  assert.match(documents, /await rejectSuggestion\(comment\)/);
  assert.match(documents, /await acceptInlineSuggestion\(suggestion\)/);
  assert.match(documents, /await rejectInlineSuggestion\(suggestion\)/);
  assert.match(documents, /MARGIN_RAIL_MIN_WIDTH/);
  assert.match(documents, /available < MARGIN_RAIL_MIN_WIDTH/);
  assert.match(documents, /panel === 'comments'/);
  assert.match(documents, /className="doc-line-numbers"/);
  assert.match(documents, /className="doc-line-number"/);
  assert.match(documents, /data-line-numbers=\{showLineNumbers \? 'true' : undefined\}/);
  assert.match(documents, /id="doc-line-number-every"/);
  assert.match(documents, /id="doc-line-number-restart"/);
  assert.match(documents, /LINE_NUMBER_INTERVALS\.map/);
  assert.match(documents, /lineNumbers: normalizeLineNumbers\(pageDraft\.lineNumbers\)/);
  assert.match(documents, /lineNumbers: normalizeLineNumbers\(current\.lineNumbers\)/);
  assert.match(documents, /injectLineNumbers/);
  assert.match(documents, /lineNumbers=\{printPreview\?\.lineNumbers \|\| null\}/);
  assert.match(css, /\.v-doc-page \.doc-margin-rail \{/);
  assert.match(css, /\.v-doc-page \.doc-margin-card \{/);
  assert.match(css, /\.v-doc-page \.doc-margin-card\[data-resolved\]/);
  assert.match(css, /\.v-doc-page \.doc-line-numbers \{/);
  assert.match(css, /\.v-doc-page \.doc-line-number \{/);
  assert.match(css, /body:has\(\.v-doc-page\) \.doc-margin-rail,/);
  assert.match(css, /@media \(max-width: 640px\) \{\s*\.v-doc-page \.doc-line-numbers \{ display: none; \}/);
});

test('table column widths and row heights normalize, resize within bounds and round-trip through HTML', () => {
  const base = { id: 't', type: 'table', headerRow: true, rows: [['A', 'B', 'C'], ['1', '2', '3'], ['4', '5', '6']] };
  assert.deepEqual(normalizeTableColWidths([]), []);
  assert.deepEqual(tableColWidths(base), [33.4, 33.3, 33.3]);
  const equalSum = tableColWidths(base).reduce((sum, value) => sum + value, 0);
  assert.equal(Math.round(equalSum * 10) / 10, 100);
  assert.deepEqual(normalizeTableColWidths([1, 3]), [25, 75]);
  assert.deepEqual(normalizeTableColWidths([0, 2, -1]), [33.4, 33.3, 33.3]);
  assert.deepEqual(normalizeTableColWidths([20, 30], 3), [26.7, 40, 33.3]);
  assert.deepEqual(normalizeTableColWidths([1, 10000]), [0.1, 99.9]);
  const weighted = { ...base, colWidths: [20, 30, 50] };
  assert.deepEqual(tableColWidths(weighted), [20, 30, 50]);
  const resized = resizeTableColumn(weighted, 0, 10);
  assert.deepEqual(resized.colWidths, [30, 20, 50]);
  assert.deepEqual(resizeTableColumn(weighted, 0, 200).colWidths, [45, 5, 50]);
  assert.deepEqual(resizeTableColumn(weighted, 0, -200).colWidths, [5, 45, 50]);
  assert.equal(resizeTableColumn(weighted, 2, 10), weighted, 'no border after the last column');
  assert.equal(resizeTableColumn(weighted, 0, Number.NaN), weighted);
  assert.equal(resetTableColumnWidths(resized).colWidths, undefined);
  assert.deepEqual(tableRowHeights(base), [0, 0, 0]);
  assert.deepEqual(normalizeTableRowHeights([0, 100, 'bad', 9999], 4), [0, 100, 0, 1200]);
  assert.deepEqual(normalizeTableRowHeights([-20, 10, 80], 3), [0, 40, 80]);
  const tall = setTableRowHeight(base, 1, 120);
  assert.deepEqual(tall.rowHeights, [0, 120, 0]);
  assert.equal(setTableRowHeight(tall, 1, 0).rowHeights, undefined);
  assert.equal(resetTableRowHeight(tall, 1).rowHeights, undefined);
  assert.equal(setTableRowHeight(base, 9, 100).rowHeights, undefined);
  const html = documentToHtml({
    blocks: [{
      id: 't', type: 'table', rows: [['A', 'B'], ['C', 'D']], colWidths: [30, 70], rowHeights: [0, 90],
      cellStyles: {
        '0:0': { backgroundColor: '#fff59d', textColor: '#174ea6', bold: true, italic: true, align: 'center', verticalAlign: 'middle', borderColor: '#1a73e8', borderWidth: 2 },
      },
    }],
  });
  assert.match(html, /<table style="border-collapse:collapse;width:100%;border:1px solid #c4c7c5;table-layout:fixed">/);
  assert.match(html, /<col style="width:30%" \/><col style="width:70%" \/>/);
  assert.match(html, /<tr style="height:90px">/);
  assert.match(html, /<td style="border:2px solid #1a73e8;padding:8px;vertical-align:middle;background:#fff59d;color:#174ea6;font-weight:700;font-style:italic;text-align:center">A<\/td>/);
  assert.match(html, /<td>C<\/td>/);
});

test('table structure edits shift or drop cell styles, widths, heights and sorting carries row styles', () => {
  const base = { id: 't', type: 'table', headerRow: true, rows: [['A', 'B', 'C'], ['1', '2', '3'], ['4', '5', '6']] };
  const styled = {
    ...base,
    colWidths: [20, 30, 50],
    rowHeights: [0, 120, 0],
    cellStyles: {
      '0:0': { backgroundColor: '#ffff00', bold: true },
      '1:1': { textColor: '#ff0000', align: 'center' },
      '2:2': { italic: true, verticalAlign: 'bottom' },
    },
  };
  const insertedCol = editTableStructure(styled, 'colLeft', 0, 1);
  assert.equal(insertedCol.block.rows[0].length, 4);
  assert.equal(insertedCol.block.colWidths.length, 4);
  assert.equal(Math.round(insertedCol.block.colWidths.reduce((sum, value) => sum + value, 0) * 10) / 10, 100);
  assert.ok(insertedCol.block.colWidths[3] > insertedCol.block.colWidths[0], 'relative widths are preserved');
  assert.equal(insertedCol.block.cellStyles['0:0'].backgroundColor, '#ffff00');
  assert.equal(insertedCol.block.cellStyles['1:2'].textColor, '#ff0000');
  assert.equal(insertedCol.block.cellStyles['2:3'].italic, true);
  assert.equal(insertedCol.block.cellStyles['1:1'], undefined);
  assert.deepEqual(insertedCol.block.rowHeights, [0, 120, 0]);
  const deletedCol = editTableStructure(styled, 'deleteCol', 0, 1);
  assert.deepEqual(deletedCol.block.colWidths, [28.6, 71.4]);
  assert.equal(deletedCol.block.cellStyles['1:1'], undefined);
  assert.equal(deletedCol.block.cellStyles['2:1'].italic, true);
  assert.equal(deletedCol.block.cellStyles['0:0'].bold, true);
  const insertedRow = editTableStructure(styled, 'rowBelow', 0, 1);
  assert.equal(insertedRow.block.rows.length, 4);
  assert.deepEqual(insertedRow.block.rowHeights, [0, 0, 120, 0]);
  assert.equal(insertedRow.block.cellStyles['2:1'].textColor, '#ff0000');
  assert.equal(insertedRow.block.cellStyles['3:2'].italic, true);
  assert.equal(insertedRow.block.cellStyles['1:1'], undefined);
  const deletedRow = editTableStructure(styled, 'deleteRow', 1, 0);
  assert.equal(deletedRow.block.rows.length, 2);
  assert.equal(deletedRow.block.rowHeights, undefined, 'auto-only row heights collapse back to the compact form');
  assert.equal(deletedRow.block.cellStyles['1:1'], undefined);
  assert.equal(deletedRow.block.cellStyles['1:2'].italic, true);
  assert.equal(deletedRow.block.cellStyles['0:0'].bold, true);
  assert.ok(deletedRow.block.colWidths, 'column widths stay normalized after a row edit');

  const sortable = {
    id: 's', type: 'table', headerRow: true, rows: [['Name', 'Score'], ['B', '2'], ['A', '10'], ['C', '1']],
    merges: [{ r: 1, c: 0, rs: 1, cs: 2 }], colWidths: [60, 40], rowHeights: [0, 60, 80, 0],
    cellStyles: { '0:0': { bold: true }, '2:1': { backgroundColor: '#ffff00' }, '3:0': { italic: true } },
  };
  const sorted = sortTableBlock(sortable, 1, 'asc');
  assert.deepEqual(sorted.rows, [['Name', 'Score'], ['C', '1'], ['B', '2'], ['A', '10']]);
  assert.equal(sorted.merges, undefined);
  assert.deepEqual(sorted.colWidths, [60, 40]);
  assert.deepEqual(sorted.rowHeights, [0, 0, 60, 80]);
  assert.deepEqual(sorted.cellStyles['0:0'], { bold: true });
  assert.deepEqual(sorted.cellStyles['3:1'], { backgroundColor: '#ffff00' });
  assert.deepEqual(sorted.cellStyles['1:0'], { italic: true });
  assert.deepEqual(sortTableBlock(sortable, 1, 'desc').rows[1], ['A', '10']);
});

test('per-cell styles normalize around merges, toggle overrides and survive merge, unmerge and structural edits', () => {
  const normalized = normalizeTableCellStyles({
    rows: [['a', 'b'], ['c', 'd']],
    cellStyles: {
      '0:0': { backgroundColor: '#ABC', textColor: 'bad', bold: true, italic: 'yes', align: 'justify', verticalAlign: 'middle', borderColor: '#123456', borderWidth: 99, extra: 1 },
      '5:5': { bold: true }, bad: { bold: true }, '0:1': {},
    },
  });
  assert.deepEqual(normalized, { '0:0': { backgroundColor: '#aabbcc', bold: true, verticalAlign: 'middle', borderColor: '#123456', borderWidth: 12 } });
  assert.deepEqual(tableCellInlineStyle({ backgroundColor: '#ffee00', textColor: '#112233', bold: false, italic: true, align: 'right', verticalAlign: 'bottom', borderColor: '#ff0000', borderWidth: 2 }), {
    backgroundColor: '#ffee00', color: '#112233', fontWeight: 400, fontStyle: 'italic', textAlign: 'right', verticalAlign: 'bottom', border: '2px solid #ff0000',
  });
  assert.deepEqual(tableCellInputStyle({ textColor: '#112233', bold: true, italic: false, align: 'center', backgroundColor: '#ffffff' }), {
    color: '#112233', fontWeight: 700, fontStyle: 'normal', textAlign: 'center',
  });
  const mergeBase = {
    id: 'm', type: 'table', rows: [['A', 'B'], ['C', 'D']],
    cellStyles: { '0:0': { backgroundColor: '#ff0000', bold: true }, '0:1': { backgroundColor: '#00ff00', italic: true } },
  };
  const merged = mergeTableSelection(mergeBase, { r: 0, c: 0 }, { r: 0, c: 1 });
  assert.deepEqual(merged.cellStyles, { '0:0': { backgroundColor: '#ff0000', bold: true, italic: true } });
  assert.equal(merged.cellStyles['0:1'], undefined);
  assert.deepEqual(normalizeTableCellStyles({ ...merged, cellStyles: { '0:0': { bold: true }, '0:1': { textColor: '#0000ff' } } }), {
    '0:0': { bold: true, textColor: '#0000ff' },
  });
  const coveredOnly = applyTableCellStyle(merged, { r1: 0, c1: 1, r2: 0, c2: 1 }, { textColor: '#123456' });
  assert.equal(coveredOnly.cellStyles['0:0'].textColor, '#123456');
  assert.equal(coveredOnly.cellStyles['0:1'], undefined);
  const applied = applyTableCellStyle(merged, { r1: 0, c1: 0, r2: 1, c2: 1 }, { align: 'center', borderWidth: 2 });
  assert.equal(applied.cellStyles['0:0'].align, 'center');
  assert.equal(applied.cellStyles['0:0'].borderWidth, 2);
  assert.equal(applied.cellStyles['1:0'].align, 'center');
  assert.equal(applied.cellStyles['1:1'].align, 'center');
  assert.equal(tableCellStyleAt(applied, 0, 1).align, 'center');
  assert.equal(tableCellStyleAt(mergeBase, 9, 9).bold, undefined);
  const clearedField = applyTableCellStyle(applied, { r1: 1, c1: 0, r2: 1, c2: 0 }, { align: null });
  assert.equal(clearedField.cellStyles['1:0'].align, undefined);
  assert.equal(clearedField.cellStyles['1:0'].borderWidth, 2);
  const toggled = toggleTableCellFlag(merged, { r1: 0, c1: 1, r2: 0, c2: 1 }, 'bold');
  assert.equal(toggled.cellStyles['0:0'].bold, false, 'merged covered cells resolve to the anchor style');
  const cleared = clearTableCellStyles(merged, { r1: 0, c1: 0, r2: 0, c2: 1 });
  assert.equal(cleared.cellStyles, undefined);
  const unmerged = unmergeTableCell(merged, 0, 0);
  assert.deepEqual(unmerged.merges, []);
  assert.deepEqual(unmerged.cellStyles['0:1'], { backgroundColor: '#ff0000', bold: true, italic: true });
  const headerTable = { rows: [['H', 'X']], headerRow: true };
  const headerToggled = toggleTableCellFlag(headerTable, { r1: 0, r2: 0, c1: 0, c2: 0 }, 'bold');
  assert.equal(headerToggled.cellStyles['0:0'].bold, false, 'header bold can be overridden');
  assert.equal(toggleTableCellFlag(headerTable, { r1: 0, r2: 0, c1: 0, c2: 0 }, 'italic').cellStyles['0:0'].italic, true);
  const widthStyle = tableCellInlineStyle({}, { borderWidth: 3, borderColor: '#1a73e8' });
  assert.deepEqual(widthStyle, {});
  assert.deepEqual(tableCellInlineStyle({ borderWidth: 0 }, { borderWidth: 3, borderColor: '#1a73e8' }), { border: '0' });
});

test('image crop, display sizing, rotation and drag helpers stay clamped and keep crop in HTML export', () => {
  assert.deepEqual(normalizeImageCrop(undefined), { top: 0, right: 0, bottom: 0, left: 0 });
  assert.deepEqual(normalizeImageCrop({ top: 120, right: -5, bottom: '10', left: 'abc' }), { top: 45, right: 0, bottom: 10, left: 0 });
  assert.deepEqual(normalizeImageCrop({ top: 45, bottom: 45, left: 45, right: 45 }), { top: 44, right: 44, bottom: 44, left: 44 });
  const forced = normalizeImageCrop({ top: 45, bottom: 44 });
  assert.ok(forced.top + forced.bottom <= 88, 'opposite crop sides never exceed 88%');
  const cropped = { width: 80, crop: { left: 10, right: 10, top: 25, bottom: 5 } };
  assert.deepEqual(imageCropOf(cropped), { top: 25, right: 10, bottom: 5, left: 10 });
  assert.equal(imageHasCrop(cropped), true);
  assert.equal(imageHasCrop({ width: 50 }), false);
  assert.equal(imageCropInset(cropped), 'inset(25% 10% 5% 10%)');
  assert.equal(imageCropInset({ width: 50 }), '');
  assert.deepEqual(imageCropFactors(cropped), { x: 0.8, y: 0.7 });
  assert.equal(imageDisplayWidth(cropped), 64);
  assert.equal(imageDisplayWidth(cropped, { fill: true }), 80);
  assert.deepEqual(imageStageStyle(cropped), { width: '64%' });
  const croppedStyle = imageBlockStyle({ width: 80, crop: { left: 10, right: 10 } });
  assert.equal(croppedStyle.width, '64%');
  assert.equal(croppedStyle.objectViewBox, 'inset(0% 10% 0% 10%)');
  assert.deepEqual(imageBlockStyle({ width: 80 }), { width: '80%' });
  assert.deepEqual(imageBlockStyle({ width: 80, wrap: 'left', crop: { left: 10, right: 10 } }, { fill: true }), {
    width: '80%', objectViewBox: 'inset(0% 10% 0% 10%)',
  });
  const cropHtml = documentToHtml({ blocks: [{ id: 'i', type: 'image', src: 'https://example.test/a.png', width: 80, crop: { left: 10, right: 10 } }] });
  assert.match(cropHtml, /<figure style="width:64%">/);
  assert.match(cropHtml, /<img alt="Image" src="https:\/\/example\.test\/a\.png" style="display:block;width:100%;height:auto;object-view-box:inset\(0% 10% 0% 10%\)" \/>/);
  const wrapCropHtml = documentToHtml({ blocks: [{ id: 'i2', type: 'image', src: 'https://example.test/b.png', width: 50, wrap: 'left', crop: { top: 10, bottom: 10 } }] });
  assert.match(wrapCropHtml, /float:left/);
  assert.match(wrapCropHtml, /<figure style="width:50%;float:left;margin:4px 20px 14px 0">/);
  assert.match(wrapCropHtml, /object-view-box:inset\(10% 0% 10% 0%\)/);
  assert.equal(normalizeImageRotation(200), 180);
  assert.equal(normalizeImageRotation(-999), -180);
  assert.equal(normalizeImageRotation('bad'), 0);
  assert.deepEqual(imageDragOffset({ offsetX: 10, offsetY: -5 }, 12.4, 200), { offsetX: 22, offsetY: 195 });
  assert.deepEqual(imageDragOffset({ offsetX: 190, offsetY: -190 }, 100, -100), { offsetX: 200, offsetY: -200 });
  assert.equal(imageRotationFromPointer(10, 170, -170), 30);
  assert.equal(imageRotationFromPointer(175, 0, 20), 180);
  assert.equal(imageRotationFromPointer('bad', 0, 45), 45);
});

test('Documents editor wires table resize handles, per-cell styling, crop controls and direct image handles to persisted content', () => {
  const documents = read('src/pages/dashboard/WorkspaceDocuments.jsx');
  const format = read('src/lib/documentFormat.js');
  const css = read('src/styles/document-suite.css');
  assert.match(documents, /normalizeTableColWidths/);
  assert.match(documents, /normalizeTableRowHeights/);
  assert.match(documents, /resizeTableColumn\(/);
  assert.match(documents, /setTableRowHeight\(/);
  assert.match(documents, /sortTableBlock\(/);
  assert.match(documents, /beginTableColResize/);
  assert.match(documents, /beginTableRowResize/);
  assert.match(documents, /moveTableResize/);
  assert.match(documents, /finishTableResize/);
  assert.match(documents, /pushUndoSnapshot\(\);\s*\n\s*updateBlock\(drag\.blockId, \{ colWidths: drag\.preview \}, false\)/);
  assert.match(documents, /doc-col-resize/);
  assert.match(documents, /doc-row-resize/);
  assert.match(documents, /colgroup/);
  assert.match(documents, /tableLayout: hasColWidths \? 'fixed' : undefined/);
  assert.match(documents, /doc-table-cell-tools/);
  assert.match(documents, /applySelectedCellStyle/);
  assert.match(documents, /toggleSelectedCellFlag/);
  assert.match(documents, /clearSelectedCellStyles/);
  assert.match(documents, /tableCellInlineStyle/);
  assert.match(documents, /tableCellInputStyle/);
  assert.match(documents, /Column widths \(%\)/);
  assert.match(documents, /Row heights \(px\)/);
  assert.match(documents, /Reset column and row sizes/);
  assert.match(documents, /openImageOptions[\s\S]*crop: normalizeImageCrop\(activeImage\.crop\)/);
  assert.match(documents, /crop: normalizeImageCrop\(imageDraft\.crop\)/);
  assert.match(documents, /doc-image-crop-grid/);
  assert.match(documents, /Reset crop/);
  assert.match(documents, /imageStageStyle\(block, \{ fill:/);
  assert.match(documents, /doc-image-stage/);
  assert.match(documents, /doc-image-move-handle/);
  assert.match(documents, /doc-image-rotate-handle/);
  assert.match(documents, /beginImageMove/);
  assert.match(documents, /beginImageRotate/);
  assert.match(documents, /moveImageDrag/);
  assert.match(documents, /finishImageDrag/);
  assert.match(documents, /imageRotationFromPointer/);
  assert.match(documents, /imageDragOffset/);
  assert.match(documents, /updateBlock\(drag\.blockId, \{ offsetX: drag\.preview\.offsetX, offsetY: drag\.preview\.offsetY \}, false\)/);
  assert.match(format, /style\.objectViewBox = imageCropInset\(block\)/);
  assert.match(css, /\.v-doc-page \.doc-col-resize/);
  assert.match(css, /\.v-doc-page \.doc-row-resize/);
  assert.match(css, /\.v-doc-page \.doc-contextual-bar \.doc-table-cell-tools/);
  assert.doesNotMatch(documents, /doc-table-actions/, 'no permanent table action bar beneath every table');
  assert.doesNotMatch(css, /\.doc-table-actions\b/, 'old permanent table action styles are removed');
  assert.match(css, /\.doc-table-size-fieldset/);
  assert.match(css, /\.doc-image-crop-fieldset/);
  assert.match(css, /\.v-doc-page \.doc-image-stage/);
  assert.match(css, /\.v-doc-page \.doc-image-move-handle/);
  assert.match(css, /\.v-doc-page \.doc-image-rotate-handle/);
  assert.match(css, /body:has\(\.v-doc-page\) \.doc-col-resize/);
});

test('Documents toolbar, tabs tree and contextual toolbars match Google Docs structure and order', () => {
  const documents = read('src/pages/dashboard/WorkspaceDocuments.jsx');
  const toolbar = read('src/components/dashboard/DocumentToolbar.jsx');
  const css = read('src/styles/document-suite.css');
  const ordered = tokens => {
    let previous = -1;
    for (const token of tokens) {
      const index = toolbar.indexOf(token);
      assert.ok(index > previous, `${token} appears in Google Docs toolbar order`);
      previous = index;
    }
  };
  ordered([
    'doc-menu-search-trigger', 'edit.undo', 'edit.redo', 'file.print', 'tools.spellcheck', 'edit.paintFormat',
    'doc-zoom-select', 'doc-style-select', 'doc-font-select', '<FontSizeControl value', 'format.bold', 'format.italic', 'format.underline',
    'Text colour', 'Highlight colour', 'insert.link', 'insert.comment', 'Insert image', 'Align and indent',
    'Line & paragraph spacing', 'LIST_CONTROLS.map', '<ToolButton id="format.outdent"', '<ToolButton id="format.indent"', '<ToolButton id="format.clear"', 'doc-mode-button', 'view.collapseMenus',
  ]);
  assert.match(toolbar, /label="Spelling and grammar check"/);
  assert.match(toolbar, /title=\{t\('Search the menus'\)\} aria-label=\{t\('Menus'\)\}/);
  assert.match(toolbar, /t\('Styles'\)/);
  assert.match(toolbar, /t\('Decrease font size'\)/);
  assert.match(toolbar, /t\('Increase font size'\)/);
  assert.match(toolbar, /t\('Align and indent'\)/);
  assert.match(toolbar, /ALIGN_MENU = \[\['format\.align\.left', 'Left'\], \['format\.align\.center', 'Center'\], \['format\.align\.right', 'Right'\], \['format\.align\.justify', 'Justify'\]\]/);
  assert.match(toolbar, /ALIGN_MENU\.map\(\(\[id, label\]\) => menuItem\(id, label\)\)/);
  assert.doesNotMatch(toolbar, /<ToolButton id="format\.align\./);
  assert.match(toolbar, /t\('Line & paragraph spacing'\)/);
  assert.match(toolbar, /const LIST_CONTROLS = \[\['checklist', 'Checklist', 'Checklist menu'\], \['bullets', 'Bulleted list', 'Bulleted list menu'\], \['numbers', 'Numbered list', 'Numbered list menu'\]\];/);
  assert.match(toolbar, /className="doc-toolbar-split"/);
  assert.match(toolbar, /className="doc-split-arrow"/);
  assert.doesNotMatch(toolbar, /Bullets and numbering/, 'lists are three separate split controls, not one dropdown');
  assert.doesNotMatch(toolbar, /More document tools|doc-toolbar-overflow-trigger|Ellipsis/, 'no invented overflow kebab on the toolbar');
  assert.doesNotMatch(toolbar, /id="view\.rail"/, 'tabs sidebar toggle lives in View and the rail, not the toolbar');
  assert.ok(toolbar.indexOf('doc-mode-button') < toolbar.indexOf('view.collapseMenus'), 'Editing mode sits before the collapse-menus chevron');
  assert.match(documents, /<DocumentToolbar registry=\{registry\} ctx=\{toolbarCtx\} t=\{t\} onOpenMenuSearch=\{openMenuSearch\} \/>/);
  assert.match(css, /\.v-doc-page \.doc-google-toolbar \.doc-menu-search-trigger\.doc-toolbar-menus/);
  assert.match(css, /\.v-doc-page \.doc-split-arrow/);

  // Header: title, then star/Move/cloud; right side history, comments count, present, Share.
  const headerStart = documents.indexOf('<EditorHeader');
  const headerEnd = documents.indexOf('</EditorHeader>', headerStart);
  const header = documents.slice(headerStart, headerEnd);
  assert.equal(header.includes('doc-app-logo'), false, 'shared shell owns the product brand');
  assert.match(header, /className="doc-title-actions"/);
  assert.match(header, /t\(starred \? 'Starred' : 'Star'\)/);
  assert.match(header, /title=\{t\('Move'\)\}/);
  assert.match(header, /className="doc-save-status"/);
  assert.ok(header.indexOf("doc-title-actions") < header.indexOf('doc-head-history'));
  assert.ok(header.indexOf("doc-head-history") < header.indexOf('doc-head-comments'));
  assert.ok(header.indexOf("doc-head-comments") < header.indexOf('doc-head-present'));
  assert.ok(header.indexOf("doc-head-present") < header.indexOf('doc-presence-stack'));
  assert.match(header, /onShare=\{canShare \? openShare : undefined\}/);
  assert.doesNotMatch(header, /onHistory=|onComments=/, 'header actions are ordered explicitly instead of using the shared default order');
  assert.match(css, /\.v-doc-page \.apps-editor-head \.apps-back \{ display: none; \}/);
  assert.match(css, /\.v-doc-page \.apps-editor-head-actions \.v-product-action-quiet:has\(\.apps-head-count\)/);
  assert.doesNotMatch(documents, /Gemini|Upgrade/, 'unsupported Gemini/Upgrade controls are not faked');

  // Tabs tree with outline nested beneath the active tab; no separate OUTLINE heading or empty block.
  const railStart = documents.indexOf('doc-tabs-rail');
  const railEnd = documents.indexOf('doc-canvas-wrap', railStart);
  const rail = documents.slice(railStart, railEnd);
  assert.match(documents, /className="doc-tabs-toggle" onClick=\{toggleRail\}/);
  assert.match(rail, /<strong>\{t\('Document tabs'\)\}<\/strong>/);
  assert.match(rail, /aria-label=\{t\('Add tab'\)\}/);
  assert.match(rail, /role="tree"/);
  assert.match(rail, /className="doc-tab-group"/);
  assert.match(rail, /\{active && showOutline && outline\.length > 0 && <div className="doc-outline" role="group" aria-label=\{t\('Outline'\)\}>/);
  assert.doesNotMatch(rail, /<strong>\{t\('Outline'\)\}<\/strong>/, 'no separate OUTLINE heading');
  assert.match(rail, /\{active && showOutline && outline\.length === 0 && <p className="doc-outline-empty">\{t\('Headings that you add to the document will appear here\.'\)\}<\/p>\}/, 'blank tabs show Google’s muted outline hint directly under the active tab only when no headings exist');
  assert.match(rail, /\{orderedTabs\.map\(\(\{ tab, depth \}\) =>/);
  assert.match(rail, /t\('Add subtab'\)/);
  assert.match(rail, /t\(showOutline \? 'Hide outline' : 'Show outline'\)/);
  assert.match(rail, /t\('Choose emoji'\)/);
  assert.doesNotMatch(rail, /className="doc-margin-rail-head"/);
  assert.doesNotMatch(rail, /doc-rail-open|doc-rail-back/, "the toggle stays in the menu row, clear of the page");
  assert.match(css, /\.v-doc-page \.doc-outline \{[\s\S]*border-inline-start: 1px solid/);
  assert.match(css, /\.v-doc-page \.doc-outline-empty \{/);

  // Contextual table toolbar only when a table cell is active, with Google-like backed labels and cell tools.
  const tableBarStart = documents.indexOf('doc-contextual-bar doc-table-bar');
  const tableBar = documents.slice(tableBarStart, documents.indexOf('doc-contextual-bar doc-image-bar', tableBarStart));
  assert.match(documents, /\{editingAllowed && activeTableBlock && <div className="doc-contextual-bar doc-table-bar"/);
  for (const label of ['Border colour', 'Border width', 'Background colour', 'Table options', 'Selected cell formatting', 'doc-table-cell-tools']) {
    assert.ok(tableBar.includes(label), `contextual table toolbar exposes ${label}`);
  }
  assert.match(documents, /activeCellRect && <div className="doc-table-cell-tools"/);
  assert.doesNotMatch(documents, /doc-table-actions/);

  // Context menu table actions use existing commands.
  const contextStart = documents.indexOf('className="doc-context-menu"');
  const contextMenu = documents.slice(contextStart, documents.indexOf('DocumentMenuSearch', contextStart));
  for (const id of [
    'format.tableRowAbove', 'format.tableRowBelow', 'format.tableDeleteRow', 'format.tableColLeft', 'format.tableColRight',
    'format.tableDeleteCol', 'format.tableMerge', 'format.tableUnmerge', 'format.tableDistributeRows', 'format.tableDistributeCols',
    'format.tableOptions', 'format.tableSortAsc', 'format.tableSortDesc', 'format.tableHeader',
  ]) assert.ok(contextMenu.includes(`contextCommand('${id}')`), `table context menu includes ${id}`);

  // Image contextual toolbar follows Google labels/order and wires real crop/reset/replace behaviour.
  const imageBarStart = documents.indexOf('doc-contextual-bar doc-image-bar');
  const imageBar = documents.slice(imageBarStart, documents.indexOf('panel === \'history\'', imageBarStart));
  const imageLabels = ["t('Crop image')", "t('Reset image')", "t('Image options')", "t('Replace image')", "t('More')"];
  let previous = -1;
  for (const label of imageLabels) {
    const index = imageBar.indexOf(label);
    assert.ok(index > previous, `${label} appears in Google Docs image toolbar order`);
    previous = index;
  }
  assert.match(imageBar, /onClick=\{openImageCrop\}/);
  assert.match(imageBar, /onClick=\{resetActiveImage\}/);
  assert.match(imageBar, /onClick=\{openImageOptions\}/);
  for (const label of ['Upload from computer', 'Choose from Files', 'By URL', 'Delete image']) assert.ok(imageBar.includes(`t('${label}')`), `image toolbar menu exposes ${label}`);
  assert.match(read('src/components/dashboard/DocumentBlocks.jsx'), /plainOnly = event\.shiftKey === true/);
  assert.match(documents, /function openImageCrop\(\)/);
  assert.match(documents, /function applyImageCrop\(event\)/);
  assert.match(documents, /function resetActiveImage\(\)/);
  assert.match(documents, /crop: normalizeImageCrop\(\{\}\), rotation: 0, offsetX: 0, offsetY: 0,/);
  assert.match(documents, /brightness: 100, contrast: 100, saturation: 100,/);
  assert.match(documents, /borderWidth: 0, borderStyle: 'solid', borderColor: '#dadce0', opacity: 1, recolor: 'none',/);
  assert.match(documents, /function replaceImageUpload\(\)/);
  assert.match(documents, /function replaceImageFiles\(\)/);
  assert.match(documents, /function replaceImageUrl\(\)/);
  assert.match(documents, /imageUrlDraft\.target === 'replace'/);
  assert.match(documents, /doc-image-crop-dialog/);
  assert.doesNotMatch(documents, /Upload image<\/ProductAction>|Choose image from Files<\/ProductAction>/, 'no permanent upload buttons beneath every image');

  // Image options dialog uses Google section names, including persisted recolour presets and border style.
  const imageDialogStart = documents.indexOf('<Dialog open={imageOptionsOpen}');
  const imageDialog = documents.slice(imageDialogStart, documents.indexOf('<Dialog open={imageCropOpen}', imageDialogStart));
  let sectionPrevious = -1;
  for (const heading of ['Size & rotation', 'Text wrapping', 'Position', 'Recolour', 'Adjustments', 'Alt text']) {
    const index = imageDialog.indexOf(`<h3>{t('${heading}')}</h3>`);
    assert.ok(index > sectionPrevious, `Image options section ${heading} appears in Google order`);
    sectionPrevious = index;
  }
  assert.match(imageDialog, /IMAGE_RECOLOR_PRESETS\.map/);
  assert.match(imageDialog, /doc-recolor-swatch/);
  assert.match(imageDialog, /id="doc-image-border-style"/);
  assert.match(imageDialog, /data-section="size-rotation"/);
  assert.match(imageDialog, /data-section="text-wrapping"/);
  assert.match(imageDialog, /data-section="position"/);
  assert.match(imageDialog, /data-section="recolour"/);
  assert.match(imageDialog, /data-section="adjustments"/);
  assert.match(imageDialog, /data-section="alt-text"/);
  assert.match(css, /\.doc-options-section/);
  assert.match(css, /\.doc-outline-empty/);

  // Word count matches live Google Docs: Pages, Words, Characters, Characters excluding spaces + Cancel/OK.
  const wordCountStart = documents.indexOf('<Dialog open={wordCountOpen}');
  const wordCountDialog = documents.slice(wordCountStart, documents.indexOf('<Dialog open={preferencesOpen}', wordCountStart));
  for (const label of ['Pages', 'Words', 'Characters', 'Characters excluding spaces', 'Display word count while typing']) {
    assert.ok(wordCountDialog.includes(`t('${label}')`), `word count exposes ${label}`);
  }
  assert.doesNotMatch(wordCountDialog, /Blocks|Read time/);
  assert.match(wordCountDialog, /onClick=\{applyWordCount\}/);
  assert.match(wordCountDialog, />\{t\('OK'\)\}</);
  assert.match(wordCountDialog, />\{t\('Cancel'\)\}</);
  assert.match(documents, /function openWordCount\(\) \{[\s\S]*setWordCountDraft\(whileTypingCount\);[\s\S]*setWordCountOpen\(true\);/);
  assert.match(documents, /function applyWordCount\(\) \{[\s\S]*setWhileTypingCount\(wordCountDraft\);[\s\S]*setWordCountOpen\(false\);/);
});
