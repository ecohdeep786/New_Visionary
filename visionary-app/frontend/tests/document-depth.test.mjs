import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  IMAGE_RECOLOR_PRESETS, applyBlockDirection, applyTableCellStyle, blockDirectionOf, blockPlainText, cloneBlock,
  distributeTableColumns, distributeTableRows, documentStats, documentToHtml, findDocumentText, imageBlockStyle,
  imageBorderCss, imageFilterCss, normalizeDocumentContent, normalizeImageBorderStyle, normalizeImageRecolor,
  newBlock, normalizeTableCellStyles, tableCellBorderStyle, tableCellInlineStyle, tableCellStyleAt, tableStyleOf,
} from '../src/lib/documentFormat.js';
import {
  chartMarkdown, chartPlainText, chartSvg, drawingPlainText, drawingSvg, moveDrawingElement, newChartBlock, newDrawingBlock,
  normalizeChart, normalizeDrawing, resizeDrawingElement, newDrawingElement,
} from '../src/lib/documentVisuals.js';
import {
  documentToDocx, documentToEpub, documentToHtmlZip, documentToOdt, documentToRtf,
} from '../src/lib/documentExport.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const paragraph = (id, text, extra = {}) => ({ id, type: 'paragraph', runs: [{ text }], align: 'left', ...extra });

function readZipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map();
  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    assert.equal(method, 0, 'stored ZIP entry');
    const name = decoder.decode(bytes.slice(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extraLength;
    entries.set(name, decoder.decode(bytes.slice(start, start + size)));
    offset = start + size;
  }
  return entries;
}

test('text and paragraph direction work across format helpers, HTML and all export formats', () => {
  const rtl = applyBlockDirection(paragraph('p1', 'مرحبا'), 'rtl');
  assert.equal(rtl.direction, 'rtl');
  assert.equal(rtl.align, 'right');
  assert.equal(blockDirectionOf(rtl), 'rtl');
  assert.equal(applyBlockDirection(rtl, 'ltr').align, 'left');
  const doc = normalizeDocumentContent({
    title: 'Direction', blocks: [rtl, {
      id: 'p2', type: 'paragraph', direction: 'rtl', align: 'right',
      runs: [{ text: 'Hello ', direction: 'ltr' }, { text: 'שלום', direction: 'rtl', bold: true }],
    }],
  });
  const html = documentToHtml(doc, 'Direction');
  assert.match(html, /<p dir="rtl" style="direction:rtl;text-align:right">مرحبا<\/p>/);
  assert.match(html, /direction:ltr;unicode-bidi:isolate/);
  assert.match(html, /direction:rtl;unicode-bidi:isolate/);
  const docx = readZipEntries(documentToDocx(doc, 'Direction')).get('word/document.xml');
  assert.match(docx, /<w:bidi\/>/);
  assert.match(docx, /<w:rtl\/>/);
  const odt = readZipEntries(documentToOdt(doc, 'Direction')).get('content.xml');
  assert.match(odt, /style:writing-mode="rl-tb"/);
  const rtf = documentToRtf(doc, 'Direction');
  assert.match(rtf, /\\rtlpar/);
  assert.match(rtf, /\\rtlch/);
  const epub = readZipEntries(documentToEpub(doc, 'Direction')).get('OEBPS/chapter.xhtml');
  assert.match(epub, /dir="rtl"/);
});

test('table border style, per-side borders and row/column distribution persist and render in exports', () => {
  const block = {
    id: 't', type: 'table', headerRow: true, rows: [['A', 'B'], ['C', 'D']], colWidths: [30, 70], rowHeights: [60, 120],
    tableStyle: {
      borderColor: '#1a73e8', borderWidth: 2, borderStyle: 'dashed',
      borders: { top: { width: 4, style: 'double', color: '#ea4335' }, insideV: { width: 0, style: 'solid', color: '#c4c7c5' } },
    },
    cellStyles: { '0:0': { borderStyle: 'dotted', borderColor: '#34a853', borderWidth: 3, borderSides: { left: { width: 5, style: 'solid', color: '#000000' } } } },
  };
  const style = tableStyleOf(block);
  assert.equal(style.borderStyle, 'dashed');
  assert.deepEqual(style.borders.top, { width: 4, style: 'double', color: '#ea4335' });
  assert.equal(style.borders.insideV.width, 0);
  const normalized = normalizeTableCellStyles(block);
  assert.equal(normalized['0:0'].borderStyle, 'dotted');
  assert.deepEqual(normalized['0:0'].borderSides.left, { width: 5, style: 'solid', color: '#000000' });
  assert.equal(tableCellStyleAt(block, 0, 0).borderStyle, 'dotted');
  const border = tableCellBorderStyle(block, { r: 0, c: 0, rowSpan: 1, colSpan: 1 }, style, normalized['0:0']);
  assert.equal(border.borderTop, '3px dotted #34a853');
  assert.equal(border.borderLeft, '5px solid #000000');
  assert.equal(border.borderRight, '3px dotted #34a853');
  assert.equal(border.borderBottom, '3px dotted #34a853');
  const tableBorder = tableCellBorderStyle(block, { r: 0, c: 1, rowSpan: 1, colSpan: 1 }, style, {});
  assert.equal(tableBorder.borderTop, '4px double #ea4335');
  assert.equal(tableBorder.borderLeft, '0');
  assert.equal(tableBorder.borderRight, '2px dashed #1a73e8');
  assert.equal(tableBorder.borderBottom, '2px dashed #1a73e8');
  const applied = applyTableCellStyle(block, { r1: 1, c1: 1, r2: 1, c2: 1 }, { borderStyle: 'double', borderSides: { bottom: { width: 2, style: 'dashed', color: '#123456' } } });
  assert.equal(applied.cellStyles['1:1'].borderStyle, 'double');
  assert.equal(applied.cellStyles['1:1'].borderSides.bottom.style, 'dashed');
  assert.equal(tableCellInlineStyle({ borderStyle: 'dotted', borderWidth: 2, borderColor: '#112233' }).border, '2px dotted #112233');
  const equalCols = distributeTableColumns(block);
  assert.deepEqual(equalCols.colWidths, [50, 50]);
  const rangedCols = distributeTableColumns({ rows: [['a', 'b', 'c']], colWidths: [20, 30, 50] }, { c1: 0, c2: 1 });
  assert.deepEqual(rangedCols.colWidths, [25, 25, 50]);
  const equalRows = distributeTableRows(block);
  assert.deepEqual(equalRows.rowHeights, [90, 90]);
  const rangedRows = distributeTableRows({ rows: [['a'], ['b'], ['c']], rowHeights: [0, 60, 80] }, { r1: 1, r2: 2 });
  assert.deepEqual(rangedRows.rowHeights, [0, 70, 70]);

  const content = normalizeDocumentContent({ blocks: [block] });
  const html = documentToHtml(content, 'Borders');
  assert.match(html, /border:2px dashed #1a73e8/);
  assert.match(html, /border-top:4px double #ea4335/);
  assert.match(html, /border-left:5px solid #000000/);
  const docx = readZipEntries(documentToDocx(content, 'Borders')).get('word/document.xml');
  assert.match(docx, /w:tblBorders/);
  assert.match(docx, /w:top w:val="double" w:sz="24"[^>]*w:color="EA4335"/);
  assert.match(docx, /w:insideV w:val="nil"/);
  assert.match(docx, /w:left w:val="single" w:sz="30"[^>]*w:color="000000"/);
  assert.match(docx, /w:tblLayout w:type="fixed"/);
  const odt = readZipEntries(documentToOdt(content, 'Borders')).get('content.xml');
  assert.match(odt, /fo:border-top="3\.00pt double #ea4335"/);
  assert.match(odt, /fo:border-left="3\.75pt solid #000000"/);
  const rtf = documentToRtf(content, 'Borders');
  assert.match(rtf, /\\clbrdrt\\brdrdb/);
  assert.match(rtf, /\\clbrdrl\\brdrs/);
});

test('image recolour presets and border styles persist, render, and export in HTML and documents', () => {
  assert.equal(IMAGE_RECOLOR_PRESETS.length, 7);
  assert.equal(normalizeImageRecolor('light2'), 'light2');
  assert.equal(normalizeImageRecolor('bad'), 'none');
  assert.equal(normalizeImageBorderStyle('dashed'), 'dashed');
  assert.equal(normalizeImageBorderStyle('bad'), 'solid');
  assert.match(imageFilterCss({ recolor: 'dark1', brightness: 110 }), /brightness\(110%\)/);
  assert.match(imageFilterCss({ recolor: 'dark1' }), /brightness\(0\.86\)/);
  assert.equal(imageBorderCss({ borderWidth: 3, borderStyle: 'dotted', borderColor: '#112233' }), '3px dotted #112233');
  const style = imageBlockStyle({ width: 60, borderWidth: 2, borderStyle: 'dashed', borderColor: '#1a73e8', recolor: 'light1' });
  assert.equal(style.border, '2px dashed #1a73e8');
  assert.match(style.filter, /brightness\(1\.12\)/);
  const doc = normalizeDocumentContent({
    blocks: [{ id: 'img', type: 'image', src: 'https://example.test/a.png', alt: 'A', caption: 'Caption', width: 60, borderWidth: 2, borderStyle: 'dotted', borderColor: '#1a73e8', recolor: 'dark2' }],
  });
  const html = documentToHtml(doc, 'Image');
  assert.match(html, /border:2px dotted #1a73e8/);
  assert.match(html, /filter:brightness\(0\.7\)/);
  const docx = readZipEntries(documentToDocx(doc, 'Image')).get('word/document.xml');
  assert.match(docx, /2px dotted #1a73e8/);
  assert.match(docx, /dark2/);
});

test('find and replace supports diacritics, tab scope and regex replacement tokens', () => {
  const content = normalizeDocumentContent({
    tabs: [
      { id: 'a', title: 'One', blocks: [paragraph('p1', 'Café CAFE cafe'), paragraph('p2', '2026-12-24')] },
      { id: 'b', title: 'Two', blocks: [paragraph('q1', 'Café in second tab')] },
    ],
    activeTabId: 'a',
  });
  const all = findDocumentText(content, 'cafe', 'tea', { ignoreDiacritics: true });
  assert.equal(all.count, 4);
  assert.equal(all.content.tabs[0].blocks[0].runs[0].text, 'tea tea tea');
  assert.equal(all.content.tabs[1].blocks[0].runs[0].text, 'tea in second tab');
  const current = findDocumentText(content, 'cafe', 'tea', { ignoreDiacritics: true, scope: 'current' });
  assert.equal(current.count, 3);
  assert.equal(current.content.tabs[1].blocks[0].runs[0].text, 'Café in second tab');
  const regex = findDocumentText(content, '(\\d{4})-(\\d{2})-(\\d{2})', '$3/$2/$1', { regex: true, scope: 'current' });
  assert.equal(regex.count, 1);
  assert.equal(regex.content.tabs[0].blocks[1].runs[0].text, '24/12/2026');
  assert.equal(findDocumentText(content, '[', 'x', { regex: true }).count, 0);
});

test('drawing and chart blocks normalize, render SVG, clone and export across formats', () => {
  assert.equal(IMAGE_RECOLOR_PRESETS.some(preset => preset.id === 'none'), true);
  const drawing = normalizeDrawing({
    background: '#fff8e7',
    elements: [
      newDrawingElement('rect', { x: 10, y: 20, w: 120, h: 80, fill: '#ff0000', stroke: '#000000', strokeWidth: 2 }),
      newDrawingElement('ellipse', { x: 200, y: 60, w: 140, h: 90 }),
      newDrawingElement('triangle', { x: 40, y: 160, w: 100, h: 90 }),
      newDrawingElement('diamond', { x: 260, y: 170, w: 100, h: 90 }),
      newDrawingElement('line', { x1: 20, y1: 300, x2: 200, y2: 330 }),
      newDrawingElement('arrow', { x1: 240, y1: 300, x2: 420, y2: 310 }),
      newDrawingElement('path', { points: [[10, 10], [20, 20], [30, 10]] }),
      newDrawingElement('text', { x: 100, y: 230, text: 'Hello drawing', fontSize: 28 }),
    ],
  });
  assert.equal(drawing.background, '#fff8e7');
  assert.equal(drawing.elements.length, 8);
  const svg = drawingSvg({ ...newDrawingBlock(), ...drawing, id: 'draw1' }, { title: 'My drawing' });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /viewBox="0 0 800 450"/);
  assert.match(svg, /<rect[^>]*fill="#ff0000"/);
  assert.match(svg, /<ellipse/);
  assert.match(svg, /<line[^>]*marker-end="url\(#doc-arrow-draw1\)"/);
  assert.match(svg, /Hello drawing/);
  assert.equal(drawingPlainText(drawing), 'Hello drawing');
  const moved = moveDrawingElement(drawing.elements[0], 20, 30);
  assert.equal(moved.x, 30);
  assert.equal(moved.y, 50);
  const resized = resizeDrawingElement(moved, 200, 150);
  assert.equal(resized.w, 200);
  assert.equal(resized.h, 150);
  const cloned = cloneBlock({ id: 'b', type: 'drawing', ...drawing });
  assert.notEqual(cloned.elements[0].id, drawing.elements[0].id);
  assert.equal(blockPlainText({ id: 'b', type: 'drawing', ...drawing }), 'Hello drawing');

  const chart = normalizeChart({
    chartType: 'column', title: 'Sales', labels: ['Q1', 'Q2', 'Q3'], values: [12, 20, 8],
    color: '#34a853', showLegend: true, showValues: true,
  });
  assert.equal(chart.labels.length, 3);
  assert.equal(chart.color, '#34a853');
  const chartBlocks = [
    { ...newChartBlock('column'), title: 'Sales', labels: ['Q1', 'Q2'], values: [12, 20], showValues: true },
    { ...newChartBlock('bar'), title: 'Bars', labels: ['A', 'B'], values: [3, 7] },
    { ...newChartBlock('line'), title: 'Line', labels: ['A', 'B'], values: [-3, 7] },
    { ...newChartBlock('pie'), title: 'Pie', labels: ['A', 'B'], values: [3, 7], showValues: true },
  ];
  for (const block of chartBlocks) {
    const markup = chartSvg(block);
    assert.match(markup, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(markup, /viewBox="0 0 640 360"/);
    assert.match(markup, /<rect|<path|<polyline|<circle/);
  }
  assert.match(chartMarkdown(chartBlocks[0]), /\| Q1 \| Q2 \|/);
  assert.match(chartPlainText(chartBlocks[0]), /Q1: 12/);
  assert.match(chartSvg(normalizeChart({ chartType: 'pie', values: [0, 0], labels: ['A', 'B'] })), /No data/);

  const content = normalizeDocumentContent({
    title: 'Visuals', blocks: [
      paragraph('p', 'Intro'),
      { ...newBlock('drawing'), elements: drawing.elements, background: drawing.background },
      newChartBlock('pie'),
      { id: 't', type: 'table', rows: [['1', '2'], ['3', '4']] },
    ],
  });
  const stats = documentStats(content);
  assert.ok(stats.words > 0);
  const html = documentToHtml(content, 'Visuals');
  assert.match(html, /<figure class="drawing"[^>]*><svg/);
  assert.match(html, /<figure class="chart"[^>]*><svg/);
  const docxEntries = readZipEntries(documentToDocx(content, 'Visuals'));
  assert.ok(docxEntries.has('word/media/visual1.svg'));
  assert.ok(docxEntries.has('word/media/visual2.svg'));
  assert.match(docxEntries.get('word/document.xml'), /<w:drawing>/);
  assert.match(docxEntries.get('[Content_Types].xml'), /Extension="svg"/);
  const odtEntries = readZipEntries(documentToOdt(content, 'Visuals'));
  assert.ok(odtEntries.has('Pictures/visual1.svg'));
  assert.ok(odtEntries.has('Pictures/visual2.svg'));
  assert.match(odtEntries.get('META-INF/manifest.xml'), /Pictures\/visual1\.svg/);
  assert.match(odtEntries.get('content.xml'), /draw:image xlink:href="Pictures\/visual1\.svg"/);
  const epub = readZipEntries(documentToEpub(content, 'Visuals')).get('OEBPS/chapter.xhtml');
  assert.match(epub, /<svg/);
  const rtf = documentToRtf(content, 'Visuals');
  assert.match(rtf, /\[Drawing\]/);
  assert.match(rtf, /\[Chart\]/);
  const zipEntries = readZipEntries(documentToHtmlZip(content, 'Visuals', 'My Doc'));
  assert.ok(zipEntries.has('My Doc.html'));
  assert.match(zipEntries.get('My Doc.html'), /<figure class="drawing"/);
});

test('new block types and nested tabs normalize without dropping fields', () => {
  const content = normalizeDocumentContent({
    tabs: [
      { id: 'root', title: 'Root', blocks: [paragraph('a', 'Root')], icon: '📝' },
      { id: 'child', title: 'Child', parentId: 'root', showOutline: false, blocks: [{ ...newBlock('drawing'), elements: [] }] },
      { id: 'orphan', title: 'Orphan', parentId: 'missing', blocks: [newBlock('chart')] },
    ],
    activeTabId: 'child',
  });
  assert.equal(content.tabs[0].icon, '📝');
  assert.equal(content.tabs[1].parentId, 'root');
  assert.equal(content.tabs[1].showOutline, false);
  assert.equal(content.tabs[2].parentId, undefined);
  assert.equal(content.tabs[1].blocks[0].type, 'drawing');
  assert.equal(content.tabs[2].blocks[0].type, 'chart');
});

test('Documents editor source wires remaining parity flows to real lifecycle and editor helpers', () => {
  const documents = read('src/pages/dashboard/WorkspaceDocuments.jsx');
  const commands = read('src/lib/documentCommands.js');
  const css = read('src/styles/document-suite.css');
  assert.match(documents, /client\.appList\('documents', trashView \? \{ trash: 1 \} : \{\}, signal\)/);
  assert.match(documents, /client\.renameItem\(/);
  assert.match(documents, /client\.trashItem\(/);
  assert.match(documents, /client\.restoreItem\(/);
  assert.match(documents, /client\.deleteItemForever\(/);
  assert.match(documents, /client\.emptyTrash\('documents'\)/);
  assert.match(documents, /client\.renameItem\(itemId, next\)/);
  assert.match(documents, /client\.trashItem\(itemId\)/);
  assert.match(documents, /IMAGE_RECOLOR_PRESETS\.map/);
  assert.match(documents, /normalizeImageRecolor/);
  assert.match(documents, /normalizeImageBorderStyle/);
  assert.match(documents, /TABLE_BORDER_SIDES\.map/);
  assert.match(documents, /Distribute rows/);
  assert.match(documents, /Distribute columns/);
  assert.match(documents, /ignoreDiacritics/);
  assert.match(documents, /All tabs/);
  assert.match(documents, /Current tab/);
  assert.match(documents, /DrawingBlock/);
  assert.match(documents, /ChartBlock/);
  assert.match(documents, /newBlock\('drawing'\)/);
  assert.match(documents, /applyBlockDirection/);
  assert.match(commands, /Left-to-right text/);
  assert.match(commands, /Right-to-left text/);
  assert.match(commands, /Copy as Markdown/);
  assert.match(commands, /Paste from Markdown/);
  assert.match(commands, /'Markdown \(\.md\)'/);
  assert.match(css, /\.v-doc-page \.doc-drawing-canvas/);
  assert.match(css, /\.doc-recolor-grid/);
  assert.match(css, /\.doc-table-borders-grid/);
});
