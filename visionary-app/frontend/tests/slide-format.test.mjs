import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addTableColumn, addTableRow, alignElements, applySlideLayout, applyTableCellStyle, autoAdvanceForStep, autofitElementHeight, autofitTextSize,
  buildSlideHtmlExport, buildSlideOutline, centerElementsOnPage, chartTypeOptions, clearTableCellStyles, cloneSlideData, createLayoutElements,
  createTableElement, createTemplateDeck, customThemeFrom, decorateListText, distributeElements, distributeTableColumns, distributeTableRows,
  duplicateDeckContent, duplicateElementData, duplicateElements, effectiveShapeId, elementExportMarkup, elementsInMarquee, expandGroupSelection,
  formatElapsed, groupElements, hasEntranceAnimations, hasVisibleSlides, insertTableColumnAt, insertTableRowAt, layoutFor, lineGeometry,
  maxAnimationStep, mediaEmbedForElement, mediaLabelFor, mergeTableCells, nextVisibleSlideIndex, normalizeAnimation, normalizeAnimationTrigger, normalizeArrow,
  normalizeAutofit, normalizeBaseline, normalizeCellRange, normalizeCustomThemes, normalizeLinePath, normalizeListStyle, normalizeSlideDeck,
  normalizeTable, normalizeTransition, orderElements, parseChartElement, parseMediaEmbed, pasteElements, presentPosition, presentStartIndex,
  recolorDeckForTheme, removeTableColumn, removeTableColumnAt, removeTableRow, removeTableRowAt, reorderSlides, rotateElements, selectionBounds,
  shapeClipPath, shapeElementPatch, shapeFillRule, shapeOptions, shapeSvgMarkup, shapeSvgPath, shapeSvgPoints, slideBackgroundPalette,
  slideSearchText, slideShowsNumber, slideSummaryTitle, slideTransitionFor, SLIDE_ANIMATION_TRIGGERS, SLIDE_TEMPLATES, stepPresentIndex,
  tableCellStyleFor, tableCoveredCells, tableMergeAt, tableRangeCells, tableRowsOf, themeFontFamily, themeFor, ungroupElements, unmergeTableCells,
  updateTableCell, visibleElementIdsForStep, visibleSlideIndexes, animationStepFor, animationTriggerFor,
} from '../src/lib/slideFormat.js';

const slides = [
  { id: 's1', elements: [] },
  { id: 's2', hidden: true, elements: [] },
  { id: 's3', elements: [] },
  { id: 's4', hidden: true, elements: [] },
  { id: 's5', elements: [] },
];

test('hidden slides are skipped when starting and stepping through a presentation', () => {
  assert.deepEqual(visibleSlideIndexes(slides), [0, 2, 4]);
  assert.equal(hasVisibleSlides(slides), true);
  assert.equal(hasVisibleSlides(slides.map(slide => ({ ...slide, hidden: true }))), false);
  assert.equal(presentStartIndex(slides, 0), 0);
  assert.equal(presentStartIndex(slides, 1), 0);
  assert.equal(presentStartIndex(slides, 2), 2);
  assert.equal(presentStartIndex(slides.map(slide => ({ ...slide, hidden: true })), 0), null);
  assert.equal(stepPresentIndex(slides, 0, 1), 2);
  assert.equal(stepPresentIndex(slides, 2, 1), 4);
  assert.equal(stepPresentIndex(slides, 4, 1), 4);
  assert.equal(stepPresentIndex(slides, 4, -1), 2);
  assert.equal(stepPresentIndex(slides, 2, -1), 0);
  assert.equal(stepPresentIndex(slides, 0, -1), 0);
  assert.equal(nextVisibleSlideIndex(slides, 0), 2);
  assert.equal(nextVisibleSlideIndex(slides, 2), 4);
  assert.equal(nextVisibleSlideIndex(slides, 4), 4);
  assert.deepEqual(presentPosition(slides, 2), { index: 2, total: 3 });
  assert.deepEqual(presentPosition(slides, 1), { index: 0, total: 3 });
  assert.equal(formatElapsed(0), '00:00');
  assert.equal(formatElapsed(65), '01:05');
  assert.equal(formatElapsed(3599), '59:59');
});

test('slide and element duplication produce fresh ids and clamp offsets to the stage', () => {
  const original = { id: 'slide-1', hidden: true, notes: 'Keep me', elements: [{ id: 'el-1', type: 'text', x: 10, y: 20, w: 100, h: 40, text: 'Hello' }] };
  const copy = cloneSlideData(original);
  assert.notEqual(copy.id, original.id);
  assert.equal(copy.hidden, true);
  assert.equal(copy.notes, 'Keep me');
  assert.notEqual(copy.elements[0].id, original.elements[0].id);
  assert.equal(copy.elements[0].text, 'Hello');
  assert.equal(original.elements[0].id, 'el-1');
  const moved = duplicateElementData(original.elements[0]);
  assert.notEqual(moved.id, original.elements[0].id);
  assert.equal(moved.x, 34);
  assert.equal(moved.y, 44);
  const clamped = duplicateElementData({ id: 'e', x: 1260, y: 710 }, 40, 1280, 720);
  assert.equal(clamped.x, 1240);
  assert.equal(clamped.y, 690);
});

test('shape, chart, theme and background helpers cover the expanded palette', () => {
  const shapes = shapeOptions();
  for (const shape of ['rect', 'pill', 'circle', 'line', 'triangle', 'star', 'diamond', 'hexagon', 'arrowRight', 'heart', 'speech']) assert.ok(shapes.includes(shape));
  assert.ok(shapes.length >= 16);
  assert.match(shapeClipPath('triangle'), /polygon/);
  assert.match(shapeClipPath('star'), /polygon/);
  assert.match(shapeClipPath('hexagon'), /polygon/);
  assert.equal(shapeClipPath('rect'), undefined);
  const chartTypes = chartTypeOptions();
  for (const type of ['bar', 'line', 'pie', 'doughnut', 'area', 'horizontalBar']) assert.ok(chartTypes.includes(type));
  assert.deepEqual(parseChartElement({ labels: 'A, B, C', values: '12, oops, 24, 18' }), { labels: ['A', 'B', 'C'], values: [12, 24, 18] });
  assert.ok(slideBackgroundPalette.some(item => item.label === 'White' && item.value === '#ffffff'));
  assert.ok(slideBackgroundPalette.some(item => item.label === 'Dark'));
  assert.equal(themeFontFamily({ font: 'serif' }), 'Georgia, "Iowan Old Style", "Times New Roman", serif');
  assert.equal(themeFontFamily({ font: 'system' }), undefined);
  assert.match(themeFontFamily({ font: 'rounded' }), /rounded/i);
  assert.match(themeFontFamily({ font: 'mono' }), /mono/i);
  assert.equal(themeFor({ id: 'dark' }).background, '#111113');
  assert.equal(themeFor({ id: 'custom', background: '#123456' }).background, '#123456');
  assert.equal(decorateListText('One\nTwo', 'bullet'), '• One\n• Two');
  assert.equal(decorateListText('One\n\nTwo', 'number'), '1. One\n\n3. Two');
  assert.equal(decorateListText('Plain', 'none'), 'Plain');
});

test('layouts create editable placeholders while preserving custom objects', () => {
  assert.equal(layoutFor('missing').id, 'blank');
  const blank = createLayoutElements('blank', themeFor({ id: 'light' }));
  assert.equal(blank.length, 0);
  const created = createLayoutElements('title-content', themeFor({ id: 'dark' }), { title: 'Quarterly review' }, { body: 'Key points' });
  assert.equal(created.length, 2);
  assert.equal(created[0].placeholder, 'title');
  assert.equal(created[0].text, 'Quarterly review');
  assert.equal(created[1].placeholder, 'body');
  assert.equal(created[1].text, 'Key points');
  assert.equal(created[0].color, '#f5f5f7');
  const caption = createLayoutElements('caption', themeFor({ id: 'light' }), {}, { caption: 'Figure 1' });
  assert.equal(caption[0].type, 'image');
  assert.equal(caption[0].placeholder, 'image');
  assert.equal(caption[1].text, 'Figure 1');
  const slide = { id: 's1', layout: 'blank', elements: [created[0], { id: 'custom', type: 'shape', shape: 'circle', x: 0, y: 0, w: 80, h: 80 }] };
  const relaid = applySlideLayout(slide, 'two-column', themeFor({ id: 'light' }), {}, {});
  assert.equal(relaid.layout, 'two-column');
  assert.equal(relaid.elements.length, 4);
  assert.equal(relaid.elements[0].placeholder, 'title');
  assert.equal(relaid.elements[0].text, 'Quarterly review');
  assert.equal(relaid.elements[3].id, 'custom');
  assert.equal(slide.elements.length, 2);
});

test('slide transitions and element animation steps normalize within bounds', () => {
  assert.deepEqual(normalizeTransition(undefined), { type: 'none', direction: 'left', duration: 400 });
  assert.deepEqual(normalizeTransition({ type: 'fade', duration: 99999, direction: 'up' }), { type: 'fade', direction: 'up', duration: 3000 });
  assert.deepEqual(normalizeTransition({ type: 'spin' }).type, 'none');
  assert.equal(slideTransitionFor({ transition: { type: 'zoom', duration: 600 } }).type, 'zoom');
  assert.deepEqual(normalizeAnimation({ effect: 'bounce', order: 99, duration: 10, delay: -4 }), { effect: 'none', order: 20, duration: 100, delay: 0 });
  const slide = { id: 's', elements: [
    { id: 'a', type: 'text', text: 'Always' },
    { id: 'b', type: 'text', text: 'Second', animation: { effect: 'fade', order: 2 } },
    { id: 'c', type: 'shape', animation: { effect: 'rise', order: 1 } },
  ] };
  assert.equal(hasEntranceAnimations(slide), true);
  assert.equal(maxAnimationStep(slide), 2);
  assert.deepEqual([...visibleElementIdsForStep(slide, 0)], ['a']);
  assert.deepEqual([...visibleElementIdsForStep(slide, 1)].sort(), ['a', 'c']);
  assert.deepEqual([...visibleElementIdsForStep(slide, 2)].sort(), ['a', 'b', 'c']);
  assert.equal(hasEntranceAnimations({ elements: [{ id: 'x', animation: { effect: 'none' } }] }), false);
});

test('table helpers add, remove and update cells with bounded rows and columns', () => {
  let table = createTableElement({ rows: 2, cols: 2, header: true });
  assert.equal(table.rows, 2); assert.equal(table.cols, 2); assert.equal(table.cells.length, 4);
  table = updateTableCell(table, 0, 0, 'Name');
  table = updateTableCell(table, 1, 1, 'Done');
  assert.deepEqual(tableRowsOf(table), [['Name', ''], ['', 'Done']]);
  table = addTableColumn(table);
  assert.equal(table.cols, 3);
  assert.deepEqual(tableRowsOf(table), [['Name', '', ''], ['', 'Done', '']]);
  table = updateTableCell(table, 1, 2, 'Owner');
  table = addTableRow(table);
  assert.equal(table.rows, 3);
  assert.equal(table.cells.length, 9);
  table = removeTableColumn(table);
  assert.equal(table.cols, 2);
  assert.deepEqual(tableRowsOf(table), [['Name', ''], ['', 'Done'], ['', '']]);
  table = removeTableRow(table);
  assert.equal(table.rows, 2);
  const single = removeTableColumn(removeTableRow(createTableElement({ rows: 1, cols: 1 })));
  assert.equal(single.rows, 1); assert.equal(single.cols, 1);
  const oversized = normalizeTable({ rows: 99, cols: 99, cells: ['A'] });
  assert.equal(oversized.rows, 20); assert.equal(oversized.cols, 10); assert.equal(oversized.cells[0], 'A'); assert.equal(oversized.cells.length, 200);
  assert.equal(updateTableCell(table, -1, 0, 'x').cells[0], 'Name');
});

test('multi-selection helpers align, distribute, reorder, group, duplicate and marquee-hit objects', () => {
  const elements = [
    { id: 'a', x: 100, y: 200, w: 80, h: 60, groupId: 'g1', rot: 170 },
    { id: 'b', x: 400, y: 100, w: 120, h: 40, groupId: 'g1', rot: 0 },
    { id: 'c', x: 260, y: 400, w: 60, h: 60 },
    { id: 'd', x: 700, y: 300, w: 100, h: 80, rot: -170 },
  ];
  const bounds = selectionBounds(elements);
  assert.deepEqual(bounds, { left: 100, top: 100, right: 800, bottom: 460, width: 700, height: 360, centerX: 450, centerY: 280 });
  assert.equal(selectionBounds([]), null);
  assert.deepEqual(elementsInMarquee(elements, { x: 50, y: 150, w: 300, h: 320 }), ['a', 'c']);
  assert.deepEqual(elementsInMarquee(elements, { x: 500, y: 500, w: 10, h: 10 }), []);
  assert.deepEqual(expandGroupSelection(elements, 'a'), ['a', 'b']);
  assert.deepEqual(expandGroupSelection(elements, 'c'), ['c']);
  assert.deepEqual(expandGroupSelection(elements, 'missing'), []);
  const alignedLeft = alignElements(elements, ['a', 'b', 'c'], 'left');
  assert.deepEqual(alignedLeft.filter(el => ['a', 'b', 'c'].includes(el.id)).map(el => el.x), [100, 100, 100]);
  const alignedRight = alignElements(elements, ['a', 'b', 'c'], 'right');
  assert.deepEqual(alignedRight.filter(el => ['a', 'b', 'c'].includes(el.id)).map(el => el.x + el.w), [520, 520, 520]);
  const singleAligned = alignElements(elements, ['c'], 'center');
  assert.equal(singleAligned.find(el => el.id === 'c').x, 610);
  const distributed = distributeElements(elements, ['a', 'c', 'd'], 'horizontal');
  const xs = ['a', 'c', 'd'].map(id => distributed.find(el => el.id === id));
  assert.equal(xs[0].x, 100);
  assert.equal(xs[1].x, 410);
  assert.equal(xs[2].x, 700);
  assert.equal(xs[1].x - (xs[0].x + xs[0].w), xs[2].x - (xs[1].x + xs[1].w));
  assert.deepEqual(distributeElements(elements, ['a', 'c'], 'horizontal'), elements);
  const vertical = distributeElements(elements, ['a', 'c', 'd'], 'vertical');
  assert.equal(vertical.find(el => el.id === 'a').y, 200);
  assert.equal(vertical.find(el => el.id === 'd').y, 290);
  assert.equal(vertical.find(el => el.id === 'c').y, 400);
  const centeredX = centerElementsOnPage(elements, ['c'], 'horizontal');
  assert.equal(centeredX.find(el => el.id === 'c').x, 610);
  const centeredY = centerElementsOnPage(elements, ['c'], 'vertical');
  assert.equal(centeredY.find(el => el.id === 'c').y, 330);
  const centeredPair = centerElementsOnPage(elements, ['a', 'c'], 'horizontal');
  assert.equal(centeredPair.find(el => el.id === 'a').x, 530);
  assert.equal(centeredPair.find(el => el.id === 'c').x, 690);
  const ids = ['a', 'c'];
  assert.deepEqual(orderElements(elements, ['a'], 'front').map(el => el.id), ['b', 'c', 'd', 'a']);
  assert.deepEqual(orderElements(elements, ['a', 'c'], 'front').map(el => el.id), ['b', 'd', 'a', 'c']);
  assert.deepEqual(orderElements(elements, ['c'], 'back').map(el => el.id), ['c', 'a', 'b', 'd']);
  assert.deepEqual(orderElements(elements, ['a', 'b'], 'forward').map(el => el.id), ['c', 'a', 'b', 'd']);
  assert.deepEqual(orderElements(elements, ['c', 'd'], 'backward').map(el => el.id), ['a', 'c', 'd', 'b']);
  const grouped = groupElements(elements, ids, 'g2');
  assert.equal(grouped.filter(el => ids.includes(el.id)).every(el => el.groupId === 'g2'), true);
  assert.equal(groupElements(elements, ['a'], 'g3'), elements);
  const ungrouped = ungroupElements(grouped, ['a', 'c']);
  assert.equal(ungrouped.find(el => el.id === 'a').groupId, undefined);
  assert.equal(ungrouped.find(el => el.id === 'c').groupId, undefined);
  assert.equal(ungrouped.find(el => el.id === 'b').groupId, 'g1');
  const duplicated = duplicateElements(elements, ['a', 'b'], 30);
  assert.equal(duplicated.copies.length, 2);
  assert.equal(new Set([...duplicated.ids, 'a', 'b']).size, 4);
  assert.equal(duplicated.copies[0].x, 130);
  assert.equal(duplicated.copies[0].groupId, duplicated.copies[1].groupId);
  assert.notEqual(duplicated.copies[0].groupId, 'g1');
  const pasted = pasteElements(duplicated.copies, 10);
  assert.notEqual(pasted[0].id, duplicated.copies[0].id);
  assert.equal(pasted[0].groupId, pasted[1].groupId);
  assert.equal(pasted[0].x, 140);
  const rotated = rotateElements(elements, ['a', 'd'], 30);
  assert.equal(rotated.find(el => el.id === 'a').rot, -160);
  assert.equal(rotated.find(el => el.id === 'd').rot, -140);
});

test('slide reordering, summaries and search text are deterministic', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(reorderSlides(list, 0, 2).map(row => row.id), ['b', 'c', 'a']);
  assert.deepEqual(reorderSlides(list, 2, 0).map(row => row.id), ['c', 'a', 'b']);
  assert.deepEqual(reorderSlides(list, 1, 9).map(row => row.id), ['a', 'b', 'c']);
  const slide = { notes: 'Remember the demo', elements: [
    { id: '1', type: 'text', placeholder: 'title', text: 'Launch plan\nQ4' },
    { id: '2', type: 'text', text: 'Details' },
    { id: '3', type: 'table', rows: 1, cols: 2, cells: ['Alpha', 'Beta'] },
    { id: '4', type: 'chart', title: 'Growth' },
  ] };
  assert.equal(slideSummaryTitle(slide), 'Launch plan');
  const haystack = slideSearchText(slide);
  assert.match(haystack, /launch plan/);
  assert.match(haystack, /alpha/);
  assert.match(haystack, /remember the demo/);
  assert.equal(slideSummaryTitle({ elements: [] }), '');
});

test('slide decks normalize missing slides, notes, hidden flags and theme defaults', () => {
  const normalized = normalizeSlideDeck({ slides: [{ id: 'a', hidden: true, elements: [{ type: 'text', text: 'Title' }] }] }, 'Deck');
  assert.equal(normalized.title, 'Deck');
  assert.equal(normalized.slides[0].hidden, true);
  assert.equal(normalized.slides[0].notes, '');
  assert.equal(normalized.slides[0].background, '#ffffff');
  assert.ok(normalized.slides[0].elements[0].id);
  assert.equal(normalized.theme.id, 'light');
  const rich = normalizeSlideDeck({ theme: { id: 'forest' }, slides: [{ layout: 'comparison', transition: { type: 'push', duration: 500 }, elements: [{ id: 't', type: 'table', rows: 1, cols: 1, cells: ['Cell'], animation: { effect: 'fade' } }] }] }, 'Deck');
  assert.equal(rich.theme.id, 'forest');
  assert.equal(rich.theme.font, 'rounded');
  assert.equal(rich.slides[0].layout, 'comparison');
  assert.equal(rich.slides[0].transition.type, 'push');
  assert.equal(rich.slides[0].elements[0].animation.effect, 'fade');
  const empty = normalizeSlideDeck(null, 'Fallback');
  assert.equal(empty.slides.length, 1);
  assert.equal(empty.title, 'Fallback');
});

test('HTML, Markdown and outline exports escape content and include every visible slide', () => {
  const deck = {
    title: 'Roadmap <2026>',
    theme: { id: 'light' },
    slideNumbers: true,
    slides: [
      { id: 'a', background: '#ffffff', notes: 'Speaker <b>notes</b>', elements: [
        { id: '1', type: 'text', x: 80, y: 80, w: 900, h: 120, text: 'Hello <script>alert(1)</script>', size: 44, weight: 600, color: '#1d1d1f' },
        { id: '2', type: 'shape', shape: 'star', x: 100, y: 300, w: 200, h: 200, fill: '#0071e3' },
        { id: '3', type: 'chart', chartType: 'doughnut', x: 400, y: 260, w: 500, h: 320, labels: 'A,B', values: '3,7', title: 'Split', showLegend: true },
        { id: '4', type: 'table', rows: 2, cols: 2, cells: ['Topic', 'Owner', 'Design', 'Ada'], header: true, x: 80, y: 420, w: 500, h: 200 },
      ] },
      { id: 'b', hidden: true, elements: [{ id: '5', type: 'text', text: 'Hidden slide' }] },
      { id: 'c', notes: 'Closing notes', elements: [{ id: '6', type: 'text', text: 'Thank you' }] },
    ],
  };
  const html = buildSlideHtmlExport(deck, { title: 'Export', notesLabel: 'Notes' });
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /Roadmap &lt;2026&gt;/);
  assert.match(html, /Hello &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert\(1\)/);
  assert.doesNotMatch(html, /Hidden slide/);
  assert.match(html, /Thank you/);
  assert.match(html, /Speaker &lt;b&gt;notes&lt;\/b&gt;/);
  assert.match(html, /<svg[^>]*class="chart"/);
  assert.match(html, /<table class="el-table"/);
  assert.match(html, /shape|el-shape/);
  assert.match(html, /<span class="slide-number" aria-hidden="true">1<\/span>/);
  assert.match(html, /<span class="slide-number" aria-hidden="true">3<\/span>/);
  assert.match(html, /addEventListener\('keydown'/);
  const outline = buildSlideOutline(deck);
  assert.match(outline, /^# Roadmap <2026>/);
  assert.match(outline, /## Slide 1/);
  assert.match(outline, /\(hidden\)/);
  assert.match(outline, /\*\*Speaker notes\*\*/);
  assert.match(outline, /\| Topic \| Owner \|/);
  assert.match(outline, /Thank you/);
});

test('expanded shapes persist with allowed base shapes plus variants, arrowheads and line paths', () => {
  const shapes = shapeOptions();
  for (const id of ['cloud', 'octagon', 'star4', 'star6', 'star8', 'star12', 'arrowDouble', 'arrowUp', 'arrowDown', 'arrowBent', 'arrowUTurn', 'calloutRound', 'calloutOval', 'calloutCloud', 'lightning', 'sun', 'moon', 'donut', 'teardrop', 'frame']) assert.ok(shapes.includes(id), `${id} available`);
  assert.deepEqual(shapeElementPatch('cloud'), { shape: 'rect', shapeVariant: 'cloud' });
  assert.deepEqual(shapeElementPatch('heart'), { shape: 'heart', shapeVariant: undefined });
  assert.equal(effectiveShapeId({ shape: 'rect', shapeVariant: 'cloud' }), 'cloud');
  assert.equal(effectiveShapeId({ shape: 'heart' }), 'heart');
  assert.ok(shapeSvgPoints('star8').length > 10);
  assert.match(shapeSvgPath('cloud'), /^M/);
  assert.equal(shapeFillRule('donut'), 'evenodd');
  assert.equal(shapeFillRule('cloud'), undefined);
  const line = lineGeometry('elbow');
  assert.notEqual(line.d, lineGeometry('straight').d);
  assert.notEqual(lineGeometry('curved').d, line.d);
  assert.equal(normalizeLinePath('bogus'), 'straight');
  assert.equal(normalizeArrow('bogus'), 'none');
  const markup = shapeSvgMarkup({ shape: 'cloud', fill: '#123456', stroke: '#000000', strokeWidth: 2 });
  assert.match(markup, /<path[^>]*fill="#123456"/);
  const arrowLine = shapeSvgMarkup({ shape: 'line', fill: '#111111', borderWidth: 3, startArrow: 'circle', endArrow: 'triangle', linePath: 'elbow' });
  assert.match(arrowLine, /<path d="M 2 50 H 50 V 14 H 98"/);
  assert.match(arrowLine, /<polygon points=/);
  assert.equal(shapeClipPath('cloud').startsWith('path('), true);
});

test('table depth covers insert/delete at cells, merges, cell styles and distribution', () => {
  let table = createTableElement({ rows: 3, cols: 3 });
  table = updateTableCell(table, 0, 0, 'A'); table = updateTableCell(table, 1, 1, 'B'); table = updateTableCell(table, 2, 2, 'C');
  table = applyTableCellStyle(table, { r: 0, c: 0, r2: 1, c2: 1 }, { bold: true, fill: '#ff0000', align: 'center' });
  assert.equal(tableCellStyleFor(table, 0, 0).bold, true);
  assert.equal(tableCellStyleFor(table, 1, 1).fill, '#ff0000');
  assert.equal(tableCellStyleFor(table, 2, 2).bold, undefined);
  table = mergeTableCells(table, { r: 0, c: 0, r2: 1, c2: 1 });
  assert.deepEqual(table.merges, [{ r: 0, c: 0, rs: 2, cs: 2 }]);
  assert.equal(tableMergeAt(table, 1, 1).rs, 2);
  assert.equal(tableCoveredCells(table).has('0:1'), true);
  assert.equal(tableCoveredCells(table).has('0:0'), false);
  const beforeInsert = table;
  table = insertTableRowAt(table, 1);
  assert.equal(table.rows, 4);
  assert.equal(table.merges[0].rs, 3);
  assert.equal(table.cells[table.cols * 1], '');
  assert.equal(updateTableCell(table, 0, 0, 'A').cells[0], 'A');
  assert.equal(beforeInsert.rows, 3);
  table = insertTableColumnAt(table, 1);
  assert.equal(table.cols, 4);
  assert.equal(table.merges[0].cs, 3);
  table = removeTableColumnAt(table, 1);
  assert.equal(table.cols, 3);
  assert.equal(table.merges[0].cs, 2);
  table = unmergeTableCells(table, 0, 0);
  assert.equal(table.merges.length, 0);
  table = clearTableCellStyles(table, { r: 0, c: 0, r2: table.rows - 1, c2: table.cols - 1 });
  assert.equal(Object.keys(table.cellStyles).length, 0);
  table = distributeTableRows(table);
  table = distributeTableColumns(table);
  assert.ok(table.rowHeights.every(value => Math.abs(value - 100 / table.rows) < 0.02));
  assert.ok(table.colWidths.every(value => Math.abs(value - 100 / table.cols) < 0.02));
  assert.deepEqual(normalizeCellRange({ r: 9, c: -3, r2: 1, c2: 9 }, table), { r: 1, c: 0, r2: table.rows - 1, c2: table.cols - 1 });
  assert.equal(tableRangeCells({ r: 0, c: 0, r2: 1, c2: 1 }, table).length, 4);
  const sanitized = normalizeTable({ rows: 2, cols: 2, merges: [{ r: 0, c: 0, rs: 5, cs: 1 }, { r: 1, c: 1, rs: 1, cs: 1 }], cellStyles: { '0:0': { fill: 'bad', bold: 'yes' }, '9:9': { bold: true } } });
  assert.deepEqual(sanitized.merges, []);
  assert.deepEqual(sanitized.cellStyles, {});
});

test('text layout covers super/subscript, list styles, autofit and per-slide numbers', () => {
  assert.equal(normalizeBaseline('super'), 'super');
  assert.equal(normalizeBaseline('sub'), 'sub');
  assert.equal(normalizeBaseline('x'), 'normal');
  assert.equal(normalizeAutofit('shrink'), 'shrink');
  assert.equal(normalizeAutofit('resize'), 'resize');
  assert.equal(normalizeAutofit('other'), 'none');
  assert.equal(decorateListText('One\nTwo', 'bullet', 'square'), '▪ One\n▪ Two');
  assert.equal(decorateListText('One\nTwo', 'bullet', 'circle'), '◦ One\n◦ Two');
  assert.equal(decorateListText('One\nTwo', 'number', 'lowerAlpha', 2), 'b. One\nc. Two');
  assert.equal(decorateListText('One\nTwo', 'number', 'upperAlpha'), 'A. One\nB. Two');
  assert.equal(decorateListText('One\nTwo', 'number', 'lowerRoman'), 'i. One\nii. Two');
  assert.equal(decorateListText('One\nTwo', 'number', 'upperRoman', 4), 'IV. One\nV. Two');
  assert.equal(normalizeListStyle('bullet', 'bogus'), 'disc');
  assert.equal(normalizeListStyle('number', 'bogus'), 'decimal');
  const short = { text: 'Short', size: 40, w: 600, h: 200, autofit: 'shrink' };
  const long = { text: 'Long text '.repeat(120), size: 40, w: 300, h: 120, autofit: 'shrink' };
  assert.equal(autofitTextSize(short), 40);
  assert.ok(autofitTextSize(long) < 40);
  const resized = autofitElementHeight({ text: 'One\nTwo\nThree\nFour', size: 32, w: 200, h: 40, autofit: 'resize' });
  assert.ok(resized > 40);
  assert.equal(autofitElementHeight({ text: 'x', size: 32, w: 200, h: 40, autofit: 'none' }), 40);
  const deck = { slideNumbers: false, slides: [
    { id: 'a', elements: [] }, { id: 'b', slideNumber: true, elements: [] }, { id: 'c', elements: [] },
  ] };
  assert.equal(slideShowsNumber(deck, deck.slides[0]), false);
  assert.equal(slideShowsNumber(deck, deck.slides[1]), true);
  assert.equal(slideShowsNumber({ slideNumbers: true, slides: [] }, { id: 'x', slideNumber: false }), false);
  assert.equal(slideShowsNumber({ slideNumbers: true, slides: [] }, { id: 'x' }), true);
});

test('media URL parsing supports safe YouTube, Vimeo and direct video/audio embeds only', () => {
  for (const url of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ']) {
    const media = parseMediaEmbed(url);
    assert.equal(media.kind, 'video');
    assert.equal(media.provider, 'youtube');
    assert.equal(media.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  }
  const vimeo = parseMediaEmbed('https://vimeo.com/123456789');
  assert.equal(vimeo.provider, 'vimeo');
  assert.equal(vimeo.embedUrl, 'https://player.vimeo.com/video/123456789');
  assert.equal(parseMediaEmbed('https://cdn.example.com/clip.mp4').kind, 'video');
  assert.equal(parseMediaEmbed('https://cdn.example.com/clip.webm').provider, 'file');
  assert.equal(parseMediaEmbed('https://cdn.example.com/song.mp3').kind, 'audio');
  assert.equal(parseMediaEmbed('https://cdn.example.com/song.wav').kind, 'audio');
  for (const bad of ['javascript:alert(1)', 'data:video/mp4;base64,AAAA', 'https://user:pass@youtube.com/watch?v=dQw4w9WgXcQ', 'https://example.com/page', 'ftp://example.com/a.mp4', '', 'https://youtu.be/x']) assert.equal(parseMediaEmbed(bad), null, `${bad} rejected`);
  const videoEl = { type: 'image', mediaKind: 'video', src: 'https://youtu.be/dQw4w9WgXcQ' };
  assert.equal(mediaEmbedForElement(videoEl).provider, 'youtube');
  assert.equal(mediaEmbedForElement({ ...videoEl, mediaKind: 'audio' }), null);
  assert.equal(mediaEmbedForElement({ ...videoEl, src: 'javascript:alert(1)' }), null);
  const filesVideo = { type: 'image', mediaKind: 'video', itemId: '11111111-1111-4111-8111-111111111111', name: 'Clip.mp4', alt: 'Clip' };
  assert.deepEqual(mediaEmbedForElement(filesVideo), { kind: 'video', provider: 'files', src: null, embedUrl: null, itemId: filesVideo.itemId, title: 'Clip.mp4' });
  assert.equal(mediaLabelFor(filesVideo), 'Clip.mp4');
  assert.equal(mediaLabelFor({ type: 'image', mediaKind: 'audio', itemId: filesVideo.itemId }, 'Audio'), 'Audio');
  const filesHtml = buildSlideHtmlExport({ title: 'Files', slides: [{ id: 's', elements: [{ ...filesVideo, id: 'v', x: 0, y: 0, w: 300, h: 180 }] }] });
  assert.match(filesHtml, /el-media-poster/);
  assert.match(filesHtml, /Clip\.mp4/);
  assert.match(buildSlideHtmlExport({ title: 'Resolved', slides: [{ id: 's', elements: [{ ...filesVideo, id: 'v', x: 0, y: 0, w: 300, h: 180 }] }] }, { mediaUrls: { v: 'blob:media' } }), /<video class="el-media"[^>]*src="blob:media"/);
});

test('templates, custom themes, duplicate decks and animation triggers behave correctly', () => {
  assert.ok(SLIDE_TEMPLATES.length >= 6);
  assert.equal(new Set(SLIDE_TEMPLATES.map(template => template.id)).size, SLIDE_TEMPLATES.length);
  for (const template of SLIDE_TEMPLATES) {
    assert.ok(template.label && template.category && template.description);
    const deck = createTemplateDeck(template.id, template.label);
    assert.equal(deck.title, template.label);
    assert.ok(deck.slides.length >= 2);
    assert.ok(deck.slides.every(slide => slide.elements && slide.elements.length > 0));
    assert.ok(deck.slides.some(slide => slide.elements.some(el => el.type === 'text')));
    assert.ok(deck.theme.background && deck.theme.foreground && deck.theme.accent);
  }
  assert.equal(createTemplateDeck('missing', 'Fallback').slides.length, 1);
  const custom = customThemeFrom({ id: 'custom-a', label: 'Brand', background: '#101010', foreground: '#ffffff', accent: '#ff0000', surface: '#222222', font: 'serif' });
  assert.deepEqual(custom, { id: 'custom-a', label: 'Brand', background: '#101010', foreground: '#ffffff', accent: '#ff0000', surface: '#222222', font: 'serif' });
  assert.equal(customThemeFrom({ background: 'invalid' }, { id: 'light' }).background, '#ffffff');
  assert.equal(normalizeCustomThemes([custom, custom, { id: 'custom-b' }]).length, 2);
  const baseDeck = normalizeSlideDeck({ title: 'Base', theme: { id: 'light' }, slides: [{ id: 's', elements: [{ id: 't', type: 'text', text: 'Hi', color: '#1d1d1f' }, { id: 'sh', type: 'shape', shape: 'rect', fill: '#0071e3' }] }] });
  const recolored = recolorDeckForTheme(baseDeck, { id: 'dark' });
  assert.equal(recolored.slides[0].background, '#111113');
  assert.equal(recolored.slides[0].elements[0].color, '#f5f5f7');
  assert.equal(recolored.slides[0].elements[1].fill, '#64a8ff');
  const copy = duplicateDeckContent(baseDeck, 'Copy');
  assert.equal(copy.title, 'Copy');
  assert.notEqual(copy.slides[0].id, 's');
  assert.notEqual(copy.slides[0].elements[0].id, 't');
  assert.equal(copy.slides[0].elements[0].text, 'Hi');
  const withCustom = normalizeSlideDeck({ ...baseDeck, customThemes: [custom] });
  assert.equal(withCustom.customThemes.length, 1);
  assert.deepEqual(SLIDE_ANIMATION_TRIGGERS.map(row => row.id), ['onClick', 'withPrevious', 'afterPrevious']);
  assert.equal(normalizeAnimationTrigger('afterPrevious'), 'afterPrevious');
  assert.equal(normalizeAnimationTrigger('bad'), 'onClick');
  const triggered = { id: 's', elements: [
    { id: 'a', type: 'text', text: 'A' },
    { id: 'b', type: 'text', animation: { effect: 'fade', order: 2, trigger: 'withPrevious' } },
    { id: 'c', type: 'text', animation: { effect: 'rise', order: 3, trigger: 'afterPrevious', delay: 250 } },
    { id: 'd', type: 'text', animation: { effect: 'zoom', order: 4, trigger: 'onClick' } },
  ] };
  assert.equal(animationTriggerFor(triggered.elements[1]), 'withPrevious');
  assert.equal(animationStepFor(triggered.elements[1]), 1);
  assert.equal(visibleElementIdsForStep(triggered, 0).has('a'), true);
  assert.equal(visibleElementIdsForStep(triggered, 1).has('b'), true);
  assert.deepEqual(autoAdvanceForStep(triggered, 0), { auto: true, delay: 0 });
  assert.deepEqual(autoAdvanceForStep(triggered, 1), { auto: true, delay: 250 });
  assert.equal(autoAdvanceForStep(triggered, 2).auto, true);
  assert.equal(autoAdvanceForStep(triggered, 3).auto, false);
  const autoSlide = { id: 's2', elements: [
    { id: 'a', type: 'text', text: 'A' },
    { id: 'b', type: 'text', animation: { effect: 'fade', order: 1, trigger: 'afterPrevious', delay: 300 } },
  ] };
  assert.deepEqual(autoAdvanceForStep(autoSlide, 0), { auto: true, delay: 300 });
  const html = buildSlideHtmlExport({ title: 'T', slides: [
    { id: 'a', elements: [
      { id: 'm', type: 'image', mediaKind: 'video', src: 'https://youtu.be/dQw4w9WgXcQ', x: 10, y: 10, w: 400, h: 220 },
      { id: 's', type: 'shape', shape: 'rect', shapeVariant: 'cloud', x: 10, y: 10, w: 100, h: 100, fill: '#0071e3' },
      { id: 't', type: 'table', rows: 1, cols: 2, cells: ['A', 'B'], cellStyles: { '0:0': { bold: true, fill: '#ff0000' } }, x: 10, y: 10, w: 200, h: 80 },
    ] },
  ] });
  assert.match(html, /<iframe class="el-media"/);
  assert.match(html, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  assert.match(html, /<path d="M 25 75/);
  assert.match(html, /font-weight:700/);
  assert.equal(elementExportMarkup({ id: 'x', type: 'image', mediaKind: 'audio', src: 'https://cdn.example.com/a.mp3', x: 0, y: 0, w: 100, h: 40 }, themeFor({ id: 'light' })).includes('<audio'), true);
});
