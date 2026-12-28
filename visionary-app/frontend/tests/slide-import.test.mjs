import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSlideOdp, buildSlidePptx, createStoredZip } from '../src/lib/slideExport.js';
import { isImportableSlideFile, parseSlideDeck, slideImportFormat, SlideImportError, SLIDE_IMPORT_LIMITS } from '../src/lib/slideImport.js';
import { normalizeSlideDeck, tableCellStyleFor } from '../src/lib/slideFormat.js';

const blobOf = bytes => new Blob([bytes]);
const closeTo = (actual, expected, tolerance, label) => {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance, `${label}: ${actual} is within ${tolerance} of ${expected}`);
};

function sampleDeck() {
  return {
    title: 'Import round trip',
    theme: 'light',
    slides: [
      {
        id: 'slide-1', background: '#101418', hidden: true, notes: 'Speaker one\nSpeaker two',
        transition: { type: 'push', direction: 'right' },
        elements: [
          { id: 'el-text', type: 'text', x: 90, y: 60, w: 640, h: 120, text: 'Title text', size: 44, weight: 700, italic: true, underline: true, strike: true, color: '#f5c542', align: 'center', font: 'serif', padding: 12, lineHeight: 1.5, verticalAlign: 'middle', autofit: 'shrink' },
          { id: 'el-shape', type: 'shape', shape: 'star', shapeVariant: 'star4', x: 760, y: 80, w: 220, h: 220, fill: '#0071e3', borderColor: '#1d1d1f', borderWidth: 3, lineStyle: 'dashed', shadow: true, text: 'Shape label', size: 24, weight: 700, color: '#ffffff', align: 'center' },
          { id: 'el-line', type: 'shape', shape: 'line', x: 120, y: 400, w: 520, h: 220, fill: '#e11d48', borderColor: '#e11d48', borderWidth: 4, lineStyle: 'dotted', startArrow: 'circle', endArrow: 'diamond' },
          { id: 'el-table', type: 'table', x: 700, y: 380, w: 480, h: 260, rows: 2, cols: 3, header: true, cells: ['A', 'B', '', 'D', 'E', 'F'], merges: [{ r: 0, c: 1, rs: 1, cs: 2 }], cellStyles: { '0:0': { fill: '#111113', color: '#ffffff', bold: true, size: 18, align: 'center' } }, colWidths: [33.33, 33.33, 33.34], rowHeights: [50, 50] },
        ],
      },
      {
        id: 'slide-2', background: '#ffffff', notes: '',
        elements: [
          { id: 'el-second', type: 'text', x: 100, y: 100, w: 800, h: 200, text: 'Second slide', size: 32, rot: 30 },
          { id: 'el-heart', type: 'shape', shape: 'heart', x: 500, y: 350, w: 200, h: 200, fill: '#ec4899' },
          { id: 'el-rect', type: 'shape', shape: 'rect', x: 200, y: 400, w: 200, h: 120, fill: '#34a853', radius: '16' },
          { id: 'el-image', type: 'image', src: 'https://example.com/a.png', x: 300, y: 170, w: 240, h: 160, alt: 'A' },
          { id: 'el-chart', type: 'chart', chartType: 'bar', x: 600, y: 120, w: 400, h: 240, labels: 'A,B', values: '1,2', title: 'Chart' },
        ],
      },
    ],
  };
}

// Imported elements carry fresh UUIDs, so map them back to the sample deck's
// stable ids by their original z-order position within each slide.
function importedByPosition(deck) {
  const original = sampleDeck();
  const map = new Map();
  deck.slides.forEach((slide, index) => {
    const source = original.slides[index];
    const shapes = slide.elements.filter(el => el.type !== 'image' && el.type !== 'chart');
    const expected = source.elements.filter(el => el.type !== 'image' && el.type !== 'chart');
    expected.forEach((el, position) => map.set(el.id, shapes[position] || null));
  });
  return map;
}

const HEX = /^#[0-9a-f]{6}$/i;
function assertContract(deck) {
  assert.ok(deck.slides.length >= 1 && deck.slides.length <= SLIDE_IMPORT_LIMITS.slides);
  assert.ok(new TextEncoder().encode(JSON.stringify(deck)).length <= SLIDE_IMPORT_LIMITS.contentBytes);
  for (const slide of deck.slides) {
    assert.ok(slide.elements.length <= SLIDE_IMPORT_LIMITS.elementsPerSlide);
    if (slide.background !== undefined) assert.match(slide.background, HEX);
    if (slide.notes !== undefined) assert.ok(slide.notes.length <= SLIDE_IMPORT_LIMITS.notes);
    if (slide.transition !== undefined) {
      assert.ok(['none', 'fade', 'slide', 'push', 'zoom'].includes(slide.transition.type));
      if (slide.transition.direction !== undefined) assert.ok(['left', 'right', 'up', 'down'].includes(slide.transition.direction));
    }
    for (const el of slide.elements) {
      assert.ok(['text', 'shape', 'image', 'line', 'chart', 'table'].includes(el.type));
      if (el.text !== undefined) assert.ok(el.text.length <= SLIDE_IMPORT_LIMITS.text);
      for (const key of ['x', 'y', 'w', 'h']) if (el[key] !== undefined) assert.ok(Number.isFinite(el[key]) && el[key] >= -5000 && el[key] <= 5000, `${key} ${el[key]}`);
      for (const key of ['color', 'fill', 'borderColor', 'highlight', 'headerFill']) if (el[key] !== undefined) assert.match(el[key], HEX, `${key} ${el[key]}`);
      if (el.size !== undefined) assert.ok(el.size >= 8 && el.size <= 240);
      if (el.weight !== undefined) assert.ok(el.weight >= 100 && el.weight <= 900);
      if (el.align !== undefined) assert.ok(['left', 'center', 'right'].includes(el.align));
      if (el.rot !== undefined) assert.ok(el.rot >= -180 && el.rot <= 180);
      if (el.opacity !== undefined) assert.ok(el.opacity >= 0.05 && el.opacity <= 1);
      if (el.borderWidth !== undefined) assert.ok(el.borderWidth >= 0 && el.borderWidth <= 24);
      if (el.lineStyle !== undefined) assert.ok(['solid', 'dashed', 'dotted'].includes(el.lineStyle));
      if (el.padding !== undefined) assert.ok(el.padding >= 0 && el.padding <= 80);
      if (el.lineHeight !== undefined) assert.ok(el.lineHeight >= 0.8 && el.lineHeight <= 3);
      if (el.letterSpacing !== undefined) assert.ok(el.letterSpacing >= -2 && el.letterSpacing <= 30);
      if (el.verticalAlign !== undefined) assert.ok(['top', 'middle', 'bottom'].includes(el.verticalAlign));
      if (el.font !== undefined) assert.ok(['system', 'serif', 'rounded', 'mono'].includes(el.font));
      if (el.autofit !== undefined) assert.ok(['none', 'shrink', 'resize'].includes(el.autofit));
      if (el.baseline !== undefined) assert.ok(['normal', 'super', 'sub'].includes(el.baseline));
      if (el.startArrow !== undefined) assert.ok(['none', 'triangle', 'open', 'circle', 'diamond', 'square'].includes(el.startArrow));
      if (el.endArrow !== undefined) assert.ok(['none', 'triangle', 'open', 'circle', 'diamond', 'square'].includes(el.endArrow));
      if (el.radius !== undefined) assert.ok(typeof el.radius === 'string' && el.radius.length <= 12);
      if (el.type === 'table') {
        assert.ok(Number.isInteger(el.rows) && el.rows >= 1 && el.rows <= SLIDE_IMPORT_LIMITS.tableRows);
        assert.ok(Number.isInteger(el.cols) && el.cols >= 1 && el.cols <= SLIDE_IMPORT_LIMITS.tableCols);
        assert.ok(el.cells.length <= SLIDE_IMPORT_LIMITS.tableCells);
        assert.ok(el.cells.every(cell => typeof cell === 'string' && cell.length <= SLIDE_IMPORT_LIMITS.cellText));
        assert.equal(el.colWidths.length, el.cols);
        assert.ok(el.colWidths.every(width => width > 0 && width <= 100));
        if (el.rowHeights) {
          assert.equal(el.rowHeights.length, el.rows);
          assert.ok(el.rowHeights.every(height => height > 0 && height <= 100));
        }
        for (const merge of el.merges || []) {
          assert.ok(Number.isInteger(merge.r) && merge.r >= 0 && merge.c >= 0 && merge.rs >= 1 && merge.cs >= 1);
          assert.ok(merge.r + merge.rs <= el.rows && merge.c + merge.cs <= el.cols);
        }
        for (const [key, style] of Object.entries(el.cellStyles || {})) {
          const [row, col] = key.split(':').map(Number);
          assert.ok(row < el.rows && col < el.cols, `cell style ${key}`);
          for (const colorKey of ['fill', 'color', 'borderColor']) if (style[colorKey] !== undefined) assert.match(style[colorKey], HEX);
          if (style.size !== undefined) assert.ok(style.size >= 8 && style.size <= 80);
          if (style.borderWidth !== undefined) assert.ok(style.borderWidth >= 0 && style.borderWidth <= 24);
        }
      }
    }
  }
}

test('slide import format detection recognizes only PPTX and ODP presentations', () => {
  assert.equal(slideImportFormat('deck.pptx'), 'pptx');
  assert.equal(slideImportFormat('DECK.PPTX'), 'pptx');
  assert.equal(slideImportFormat('deck.odp'), 'odp');
  assert.equal(slideImportFormat('no-extension', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'), 'pptx');
  assert.equal(slideImportFormat('no-extension', 'application/vnd.oasis.opendocument.presentation'), 'odp');
  assert.equal(slideImportFormat('deck.pdf'), 'unknown');
  assert.equal(slideImportFormat('deck.txt'), 'unknown');
  assert.equal(slideImportFormat('deck.xlsx'), 'unknown');
  assert.equal(isImportableSlideFile({ name: 'a.pptx' }), true);
  assert.equal(isImportableSlideFile({ name: 'a.odp', mimeType: 'application/vnd.oasis.opendocument.presentation' }), true);
  assert.equal(isImportableSlideFile({ name: 'a.pdf' }), false);
  assert.equal(isImportableSlideFile(null), false);
});

test('a Visionary PPTX export round-trips through import with contract-safe geometry', async () => {
  const { deck, format, skipped } = await parseSlideDeck(blobOf(buildSlidePptx(sampleDeck())), { name: 'Import round trip.pptx' });
  assert.equal(format, 'pptx');
  assert.equal(skipped.media, 2, 'the exported image and chart are honestly skipped');
  assert.equal(deck.slides.length, 2);
  assertContract(deck);
  assert.doesNotThrow(() => normalizeSlideDeck(deck, 'Import round trip'));
  const map = importedByPosition(deck);

  const first = deck.slides[0];
  assert.equal(first.background, '#101418');
  assert.equal(first.hidden, true);
  assert.equal(first.notes, 'Speaker one\nSpeaker two');
  assert.deepEqual(first.transition, { type: 'push', direction: 'right' });
  assert.equal(first.elements.length, 4);

  const text = map.get('el-text');
  assert.equal(text.type, 'text');
  assert.equal(text.x, 90); assert.equal(text.y, 60); assert.equal(text.w, 640); assert.equal(text.h, 120);
  assert.equal(text.text, 'Title text');
  assert.equal(text.size, 44); assert.equal(text.weight, 700);
  assert.equal(text.italic, true); assert.equal(text.underline, true); assert.equal(text.strike, true);
  assert.equal(text.color, '#f5c542'); assert.equal(text.align, 'center'); assert.equal(text.font, 'serif');
  assert.equal(text.padding, 12); assert.equal(text.lineHeight, 1.5);
  assert.equal(text.verticalAlign, 'middle'); assert.equal(text.autofit, 'shrink');

  const shape = map.get('el-shape');
  assert.equal(shape.type, 'shape');
  assert.equal(shape.shape, 'star'); assert.equal(shape.shapeVariant, 'star4');
  assert.equal(shape.x, 760); assert.equal(shape.y, 80); assert.equal(shape.w, 220); assert.equal(shape.h, 220);
  assert.equal(shape.fill, '#0071e3'); assert.equal(shape.borderColor, '#1d1d1f');
  assert.equal(shape.borderWidth, 3); assert.equal(shape.lineStyle, 'dashed'); assert.equal(shape.shadow, true);
  assert.equal(shape.text, 'Shape label'); assert.equal(shape.size, 24); assert.equal(shape.weight, 700);
  assert.equal(shape.color, '#ffffff'); assert.equal(shape.align, 'center');

  const line = map.get('el-line');
  assert.equal(line.type, 'shape'); assert.equal(line.shape, 'line');
  assert.equal(line.x, 120); assert.equal(line.y, 400); assert.equal(line.w, 520); assert.equal(line.h, 220);
  assert.equal(line.borderColor, '#e11d48'); assert.equal(line.fill, '#e11d48');
  assert.equal(line.borderWidth, 4); assert.equal(line.lineStyle, 'dotted');
  assert.equal(line.startArrow, 'circle'); assert.equal(line.endArrow, 'diamond');
  assert.equal(line.linePath, 'straight');

  const table = map.get('el-table');
  assert.equal(table.type, 'table');
  assert.equal(table.x, 700); assert.equal(table.y, 380); assert.equal(table.w, 480); assert.equal(table.h, 260);
  assert.equal(table.rows, 2); assert.equal(table.cols, 3); assert.equal(table.header, true);
  assert.deepEqual(table.cells, ['A', 'B', '', 'D', 'E', 'F']);
  assert.deepEqual(table.merges, [{ r: 0, c: 1, rs: 1, cs: 2 }]);
  table.colWidths.forEach((width, index) => closeTo(width, [33.33, 33.33, 33.34][index], 0.05, 'colWidth'));
  table.rowHeights.forEach((height, index) => closeTo(height, 50, 0.05, 'rowHeight'));
  const cellStyle = tableCellStyleFor(table, 0, 0);
  assert.equal(cellStyle.fill, '#111113'); assert.equal(cellStyle.color, '#ffffff');
  assert.equal(cellStyle.bold, true); assert.equal(cellStyle.size, 18); assert.equal(cellStyle.align, 'center');

  const second = deck.slides[1];
  assert.equal(second.background, '#ffffff');
  assert.equal(second.hidden, undefined);
  assert.equal((second.notes || ''), '');
  assert.equal(second.elements.length, 3, 'images and charts are skipped, not faked');
  const rotated = map.get('el-second');
  assert.equal(rotated.text, 'Second slide'); assert.equal(rotated.size, 32); assert.equal(rotated.rot, 30);
  const heart = map.get('el-heart');
  assert.equal(heart.shape, 'heart'); assert.equal(heart.fill, '#ec4899');
  const rect = map.get('el-rect');
  assert.equal(rect.shape, 'rect'); assert.equal(rect.fill, '#34a853');
});

test('a Visionary ODP export round-trips through import with contract-safe geometry', async () => {
  const { deck, format, skipped } = await parseSlideDeck(blobOf(buildSlideOdp(sampleDeck())), { name: 'Import round trip.odp' });
  assert.equal(format, 'odp');
  assert.equal(skipped.media, 2, 'the exported image and chart are honestly skipped');
  assert.equal(deck.slides.length, 2);
  assertContract(deck);
  assert.doesNotThrow(() => normalizeSlideDeck(deck, 'Import round trip'));
  const map = importedByPosition(deck);

  const first = deck.slides[0];
  assert.equal(first.background, '#101418');
  assert.equal(first.hidden, true);
  assert.equal(first.notes, 'Speaker one\nSpeaker two');
  assert.equal(first.transition, undefined, 'ODP carries no transition in the export');
  assert.equal(first.elements.length, 4, 'shape text stays merged into its shape');

  const text = map.get('el-text');
  assert.equal(text.type, 'text');
  closeTo(text.x, 90, 0.5, 'x'); closeTo(text.y, 60, 0.5, 'y'); closeTo(text.w, 640, 0.5, 'w'); closeTo(text.h, 120, 0.5, 'h');
  assert.equal(text.text, 'Title text');
  assert.equal(text.size, 44); assert.equal(text.weight, 700);
  assert.equal(text.italic, true); assert.equal(text.underline, true); assert.equal(text.strike, true);
  assert.equal(text.color, '#f5c542'); assert.equal(text.align, 'center');
  closeTo(text.padding, 12, 0.5, 'padding'); assert.equal(text.lineHeight, 1.5);

  const shape = map.get('el-shape');
  assert.equal(shape.type, 'shape');
  assert.equal(shape.shape, 'star'); assert.equal(shape.shapeVariant, 'star4');
  closeTo(shape.x, 760, 0.5, 'x'); closeTo(shape.y, 80, 0.5, 'y'); closeTo(shape.w, 220, 0.5, 'w'); closeTo(shape.h, 220, 0.5, 'h');
  assert.equal(shape.fill, '#0071e3'); assert.equal(shape.borderColor, '#1d1d1f');
  closeTo(shape.borderWidth, 3, 0.5, 'borderWidth'); assert.equal(shape.lineStyle, 'dashed');
  assert.equal(shape.text, 'Shape label'); assert.equal(shape.size, 24); assert.equal(shape.weight, 700);
  assert.equal(shape.color, '#ffffff'); assert.equal(shape.align, 'center');

  const line = map.get('el-line');
  assert.equal(line.type, 'shape'); assert.equal(line.shape, 'line');
  closeTo(line.x, 120, 0.5, 'x'); closeTo(line.y, 400, 0.5, 'y'); closeTo(line.w, 520, 0.5, 'w');
  assert.equal(line.h, 220, 'the native grab box height is reused');
  assert.equal(line.borderColor, '#e11d48');
  closeTo(line.borderWidth, 4, 0.5, 'borderWidth'); assert.equal(line.lineStyle, 'dotted');
  assert.equal(line.startArrow, 'triangle', 'ODP markers keep presence, not the arrow style');
  assert.equal(line.endArrow, 'triangle');

  const table = map.get('el-table');
  assert.equal(table.type, 'table');
  closeTo(table.x, 700, 0.5, 'x'); closeTo(table.y, 380, 0.5, 'y'); closeTo(table.w, 480, 0.5, 'w'); closeTo(table.h, 260, 0.5, 'h');
  assert.equal(table.rows, 2); assert.equal(table.cols, 3);
  assert.deepEqual(table.cells, ['A', 'B', '', 'D', 'E', 'F']);
  assert.deepEqual(table.merges, [{ r: 0, c: 1, rs: 1, cs: 2 }]);
  table.colWidths.forEach((width, index) => closeTo(width, [33.33, 33.33, 33.34][index], 0.05, 'colWidth'));
  const cellStyle = tableCellStyleFor(table, 0, 0);
  assert.equal(cellStyle.fill, '#111113'); assert.equal(cellStyle.color, '#ffffff'); assert.equal(cellStyle.bold, true);

  const second = deck.slides[1];
  assert.equal(second.background, '#ffffff');
  assert.equal(second.elements.length, 3);
  const rotated = map.get('el-second');
  assert.equal(rotated.text, 'Second slide'); assert.equal(rotated.size, 32); assert.equal(rotated.rot, 30);
  const heart = map.get('el-heart');
  assert.equal(heart.shape, 'heart'); assert.equal(heart.fill, '#ec4899');
  const rect = map.get('el-rect');
  assert.equal(rect.shape, 'rect'); assert.equal(rect.fill, '#34a853');
  assert.equal(rect.radius, '16', 'the cm-rounded corner snaps back to whole pixels');
});

test('import rejects unsupported, corrupt, empty, unsafe, oversized and undecodable packages', async () => {
  await assert.rejects(() => parseSlideDeck(blobOf(buildSlidePptx(sampleDeck())), { name: 'deck.pdf' }), error => error instanceof SlideImportError && error.code === 'unsupported');
  await assert.rejects(() => parseSlideDeck(blobOf(new Uint8Array([1, 2, 3, 4])), { name: 'deck.pptx' }), error => error instanceof SlideImportError && error.code === 'corrupt');
  const truncated = buildSlidePptx(sampleDeck()).slice(0, -64);
  await assert.rejects(() => parseSlideDeck(blobOf(truncated), { name: 'deck.pptx' }), error => error instanceof SlideImportError && error.code === 'corrupt');

  const presentation = '<?xml version="1.0" encoding="UTF-8"?>\n<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>';
  const rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>';
  const slideShell = body => `<?xml version="1.0" encoding="UTF-8"?>\n<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${body}</p:sld>`;

  await assert.rejects(() => parseSlideDeck(blobOf(createStoredZip([
    { name: 'ppt/presentation.xml', data: presentation.replace('<p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>', '<p:sldIdLst/>') },
    { name: 'ppt/_rels/presentation.xml.rels', data: rels },
  ])), { name: 'deck.pptx' }), error => error instanceof SlideImportError && error.code === 'empty');

  await assert.rejects(() => parseSlideDeck(blobOf(createStoredZip([
    { name: 'ppt/presentation.xml', data: presentation },
    { name: 'ppt/_rels/presentation.xml.rels', data: rels },
    { name: 'ppt/slides/slide1.xml', data: slideShell('<!DOCTYPE p:sld><p:cSld><p:spTree/></p:cSld>') },
  ])), { name: 'deck.pptx' }), error => error instanceof SlideImportError && error.code === 'unsafe');

  const encoder = new TextEncoder();
  const utf8Prefix = encoder.encode(slideShell('<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>abc').replace('</p:sld>', ''));
  const utf8Suffix = encoder.encode('</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>');
  const invalidUtf8 = new Uint8Array(utf8Prefix.length + 2 + utf8Suffix.length);
  invalidUtf8.set(utf8Prefix, 0);
  invalidUtf8.set([0xc3, 0x28], utf8Prefix.length);
  invalidUtf8.set(utf8Suffix, utf8Prefix.length + 2);
  await assert.rejects(() => parseSlideDeck(blobOf(createStoredZip([
    { name: 'ppt/presentation.xml', data: presentation },
    { name: 'ppt/_rels/presentation.xml.rels', data: rels },
    { name: 'ppt/slides/slide1.xml', data: invalidUtf8 },
  ])), { name: 'deck.pptx' }), error => error instanceof SlideImportError && error.code === 'encoding');

  const manySlides = { title: 'Huge', slides: Array.from({ length: 121 }, (_, index) => ({ id: 's' + index, elements: [] })) };
  await assert.rejects(() => parseSlideDeck(blobOf(buildSlidePptx(manySlides)), { name: 'deck.pptx' }), error => error instanceof SlideImportError && error.code === 'limit');

  const heavyText = 'x'.repeat(SLIDE_IMPORT_LIMITS.text);
  const heavyDeck = {
    title: 'Heavy',
    slides: Array.from({ length: 3 }, (_, slideIndex) => ({
      id: 's' + slideIndex,
      elements: Array.from({ length: 90 }, (_, elementIndex) => ({ id: `e${slideIndex}-${elementIndex}`, type: 'text', x: 10, y: 10, w: 200, h: 60, text: heavyText, size: 20 })),
    })),
  };
  await assert.rejects(() => parseSlideDeck(blobOf(buildSlidePptx(heavyDeck)), { name: 'deck.pptx' }), error => error instanceof SlideImportError && error.code === 'limit');
});

test('import clamps object counts and keeps the deck usable at the contract edge', async () => {
  const crowded = {
    title: 'Crowded',
    slides: [{
      id: 's1',
      elements: Array.from({ length: 125 }, (_, index) => ({ id: 'e' + index, type: 'text', x: 10, y: 10 + index, w: 200, h: 30, text: 'Line ' + index, size: 16 })),
    }],
  };
  const { deck, skipped } = await parseSlideDeck(blobOf(buildSlidePptx(crowded)), { name: 'crowded.pptx' });
  assert.equal(deck.slides.length, 1);
  assert.equal(deck.slides[0].elements.length, SLIDE_IMPORT_LIMITS.elementsPerSlide);
  assert.equal(skipped.elements, 5);
  assertContract(deck);

  const wide = {
    title: 'Wide table',
    slides: [{
      id: 's1',
      elements: [{
        id: 't1', type: 'table', x: 100, y: 100, w: 800, h: 400, rows: 3, cols: 4, header: true,
        cells: Array.from({ length: 12 }, (_, index) => 'C' + index), merges: [], cellStyles: {},
        colWidths: [25, 25, 25, 25], rowHeights: [33.33, 33.33, 33.34],
      }],
    }],
  };
  const tableResult = await parseSlideDeck(blobOf(buildSlidePptx(wide)), { name: 'table.pptx' });
  const table = tableResult.deck.slides[0].elements[0];
  assert.equal(table.rows, 3); assert.equal(table.cols, 4);
  assert.equal(table.cells.length, 12);
  assertContract(tableResult.deck);
});