import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chartTypeOptions, cloneSlideData, duplicateElementData, hasVisibleSlides, normalizeSlideDeck, parseChartElement, presentPosition, presentStartIndex,
  shapeClipPath, shapeOptions, slideBackgroundPalette, stepPresentIndex, themeFontFamily, visibleSlideIndexes,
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
  assert.deepEqual(presentPosition(slides, 2), { index: 2, total: 3 });
  assert.deepEqual(presentPosition(slides, 1), { index: 0, total: 3 });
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

test('shape, chart and background helpers cover the expanded palette', () => {
  assert.deepEqual(shapeOptions(), ['rect', 'pill', 'circle', 'line', 'triangle', 'star']);
  assert.match(shapeClipPath('triangle'), /polygon/);
  assert.match(shapeClipPath('star'), /polygon/);
  assert.equal(shapeClipPath('rect'), undefined);
  assert.deepEqual(chartTypeOptions(), ['bar', 'line', 'pie']);
  assert.deepEqual(parseChartElement({ labels: 'A, B, C', values: '12, oops, 24, 18' }), { labels: ['A', 'B', 'C'], values: [12, 24, 18] });
  assert.ok(slideBackgroundPalette.some(item => item.label === 'White' && item.value === '#ffffff'));
  assert.ok(slideBackgroundPalette.some(item => item.label === 'Dark'));
  assert.equal(themeFontFamily({ font: 'serif' }), 'Georgia, "Iowan Old Style", "Times New Roman", serif');
  assert.equal(themeFontFamily({ font: 'system' }), undefined);
});

test('slide decks normalize missing slides, notes, hidden flags and theme defaults', () => {
  const normalized = normalizeSlideDeck({ slides: [{ id: 'a', hidden: true, elements: [{ type: 'text', text: 'Title' }] }] }, 'Deck');
  assert.equal(normalized.title, 'Deck');
  assert.equal(normalized.slides[0].hidden, true);
  assert.equal(normalized.slides[0].notes, '');
  assert.equal(normalized.slides[0].background, '#ffffff');
  assert.ok(normalized.slides[0].elements[0].id);
  assert.equal(normalized.theme.id, 'light');
  const empty = normalizeSlideDeck(null, 'Fallback');
  assert.equal(empty.slides.length, 1);
  assert.equal(empty.title, 'Fallback');
});
