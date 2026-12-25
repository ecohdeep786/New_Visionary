import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  blobToDataUrl, linkedChartPatch, loadEmbeddedMediaBlob, mediaKindForFile, resolveLinkedSheetChart,
  sheetChartOptions, sheetChartTypeToSlide, sheetRangeSnapshot,
} from '../src/lib/slideInterconnect.js';
import {
  SLIDE_HEIGHT, SLIDE_WIDTH, buildSlideHtmlExport, elementExportMarkup, mediaEmbedForElement, mediaLabelFor,
  parseMediaEmbed, themeFor,
} from '../src/lib/slideFormat.js';
import { buildSlideOdp, buildSlidePptx, buildSlideSvgSlides, buildSlideTextExport } from '../src/lib/slideExport.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const theme = themeFor({ id: 'light' });
const itemId = '11111111-1111-4111-8111-111111111111';
const deckItemId = '22222222-2222-4222-8222-222222222222';
const sheetItemId = '33333333-3333-4333-8333-333333333333';

const workbook = {
  title: 'Budget', activeSheetId: 'sheet-1',
  sheets: [
    {
      id: 'sheet-1', name: 'Budget',
      cells: {
        A1: { v: 'Category' }, B1: { v: 'Amount' },
        A2: { v: 'Books' }, B2: { v: 1200 },
        A3: { v: 'Transport' }, B3: { f: '=SUM(B2:B2)' },
      },
      charts: [{ id: 'chart-a', type: 'bar', range: 'A2:B3', title: 'Spending', showLegend: true }],
    },
    { id: 'sheet-2', name: 'Notes', cells: {}, charts: [] },
  ],
};

function sheetClient(overrides = {}) {
  const calls = [];
  return {
    calls,
    detail: async id => { calls.push(['detail', id]); return { item: { id, name: 'Budget' }, content: workbook }; },
    evaluateSheets: async sheets => { calls.push(['evaluateSheets', sheets]); return { values: { 'sheet-1': { B3: 800 } } }; },
    ...overrides,
  };
}

test('embedded media loader prefers the item-scoped endpoint and falls back to Files content', async () => {
  const blobA = new Blob(['media-a'], { type: 'video/mp4' });
  const blobB = new Blob(['media-b'], { type: 'video/mp4' });
  const calls = [];
  const client = { embeddedMedia: async (parentId, fileId) => { calls.push(['embedded', parentId, fileId]); return { blob: blobA }; } };
  const filesClient = { content: async id => { calls.push(['content', id]); return { blob: blobB }; } };
  assert.equal(await loadEmbeddedMediaBlob({ client, filesClient, deckItemId, itemId }), blobA);
  assert.deepEqual(calls, [['embedded', deckItemId, itemId]]);

  const fallbackCalls = [];
  const fallbackFiles = { content: async id => { fallbackCalls.push(id); return { blob: blobB }; } };
  assert.equal(await loadEmbeddedMediaBlob({ client: {}, filesClient: fallbackFiles, deckItemId, itemId }), blobB);
  assert.deepEqual(fallbackCalls, [itemId]);

  const retryCalls = [];
  const failingClient = { embeddedMedia: async () => { retryCalls.push('embedded'); throw Object.assign(new Error('missing'), { status: 404 }); } };
  const retryFiles = { content: async () => { retryCalls.push('content'); return { blob: blobB }; } };
  assert.equal(await loadEmbeddedMediaBlob({ client: failingClient, filesClient: retryFiles, deckItemId, itemId }), blobB);
  assert.deepEqual(retryCalls, ['embedded', 'content']);

  const failures = [];
  await assert.rejects(() => loadEmbeddedMediaBlob({
    client: { embeddedMedia: async () => { failures.push('embedded'); throw new Error('denied'); } },
    filesClient: { content: async () => { failures.push('content'); throw new Error('denied'); } },
    deckItemId, itemId,
  }), /denied/);
  assert.deepEqual(failures, ['embedded', 'content']);
  await assert.rejects(() => loadEmbeddedMediaBlob({ client: {}, filesClient: {}, deckItemId, itemId: '' }), /Media unavailable/);
  assert.equal(mediaKindForFile({ name: 'clip.mp4', type: '' }), 'video');
  assert.equal(mediaKindForFile({ name: 'tone.mp3', type: '' }), 'audio');
  assert.equal(mediaKindForFile({ name: 'notes.txt', type: 'text/plain' }), null);
  if (typeof FileReader !== 'undefined') assert.equal(typeof blobToDataUrl, 'function');
});

test('media elements support Files itemId references for editor, HTML and static exports', async () => {
  const video = {
    id: 'v-file', type: 'image', mediaKind: 'video', itemId, name: 'Demo clip.mp4', alt: 'Demo clip',
    x: 10, y: 10, w: 400, h: 220,
  };
  const audio = {
    id: 'a-file', type: 'image', mediaKind: 'audio', itemId, name: 'Narration.mp3', alt: 'Narration',
    x: 10, y: 300, w: 400, h: 80,
  };
  assert.equal(mediaLabelFor(video), 'Demo clip.mp4');
  assert.equal(mediaLabelFor(audio), 'Narration.mp3');
  assert.deepEqual(mediaEmbedForElement(video), { kind: 'video', provider: 'files', src: null, embedUrl: null, itemId, title: 'Demo clip.mp4' });
  assert.equal(mediaEmbedForElement({ ...video, mediaKind: 'audio' }).provider, 'files');
  assert.equal(mediaEmbedForElement({ type: 'image', mediaKind: 'video', src: 'https://youtu.be/dQw4w9WgXcQ' }).provider, 'youtube');
  assert.equal(parseMediaEmbed('https://cdn.example.com/clip.mp4').provider, 'file');

  const poster = elementExportMarkup(video, theme);
  assert.match(poster, /el-media-poster/);
  assert.match(poster, /Demo clip\.mp4/);
  assert.equal(poster.includes('<video'), false);

  const deck = {
    title: 'Files media', slides: [{ id: 's1', elements: [video, audio] }],
  };
  const withoutUrls = buildSlideHtmlExport(deck);
  assert.match(withoutUrls, /Demo clip\.mp4/);
  assert.match(withoutUrls, /Narration\.mp3/);
  assert.equal(withoutUrls.includes('<video class="el-media"'), false);
  const withUrls = buildSlideHtmlExport(deck, { mediaUrls: { 'v-file': 'blob:video-url', 'a-file': 'blob:audio-url' } });
  assert.match(withUrls, /<video class="el-media"[^>]*src="blob:video-url"/);
  assert.match(withUrls, /<audio class="el-media"[^>]*src="blob:audio-url"/);
  const byItemId = buildSlideHtmlExport(deck, { mediaUrls: { [itemId]: 'blob:shared-url' } });
  assert.match(byItemId, /src="blob:shared-url"/);

  const svg = buildSlideSvgSlides(deck)[0].svg;
  assert.match(svg, />Video</);
  assert.match(svg, /Demo clip\.mp4/);
  assert.match(svg, /Narration\.mp3/);
  const text = buildSlideTextExport(deck);
  assert.match(text, /Video: Demo clip\.mp4/);
  assert.match(text, /Audio: Narration\.mp3/);
  const odp = new TextDecoder().decode(buildSlideOdp(deck));
  assert.match(odp, /Demo clip\.mp4/);
  assert.match(odp, /Narration\.mp3/);
  const pptx = new TextDecoder().decode(buildSlidePptx(deck));
  assert.match(pptx, /Demo clip\.mp4/);
  const themeForVideo = { ...video, x: 0, y: 0, w: SLIDE_WIDTH / 2, h: SLIDE_HEIGHT / 2 };
  assert.match(elementExportMarkup(themeForVideo, theme), /aria-label="Demo clip\.mp4"/);
});

test('linked chart helpers read workbook charts, evaluate ranges and report honest source errors', async () => {
  assert.equal(sheetChartTypeToSlide('column', true), 'bar');
  assert.equal(sheetChartTypeToSlide('bar', true), 'horizontalBar');
  assert.equal(sheetChartTypeToSlide('doughnut', true), 'doughnut');
  assert.equal(sheetChartTypeToSlide('doughnut', false), 'pie');
  assert.equal(sheetChartTypeToSlide('area', false), 'line');
  assert.equal(sheetChartTypeToSlide('bar', false), 'bar');

  const options = sheetChartOptions(workbook);
  assert.equal(options.length, 1);
  assert.deepEqual({
    sheetId: options[0].sheetId, sheetName: options[0].sheetName, chartIndex: options[0].chartIndex,
    title: options[0].title, type: options[0].type, range: options[0].range,
  }, { sheetId: 'sheet-1', sheetName: 'Budget', chartIndex: 0, title: 'Spending', type: 'bar', range: 'A2:B3' });
  assert.deepEqual(sheetChartOptions(null), []);
  assert.deepEqual(sheetRangeSnapshot(workbook.sheets[0], 'A2:B3', { B3: 800 }), { labels: 'Books,Transport', values: '1200,800' });
  assert.equal(sheetRangeSnapshot(workbook.sheets[0], 'A1:B1', {}), null);

  const client = sheetClient();
  const resolved = await resolveLinkedSheetChart(client, { sourceSheetId: sheetItemId, sourceTabId: 'sheet-1', sourceRange: 'A2:B3', chartIndex: 0 }, { supportsSlideV2: true });
  assert.equal(resolved.sourceSheetId, sheetItemId);
  assert.equal(resolved.sourceTabId, 'sheet-1');
  assert.equal(resolved.sourceRange, 'A2:B3');
  assert.equal(resolved.chartIndex, 0);
  assert.equal(resolved.chartType, 'horizontalBar');
  assert.equal(resolved.title, 'Spending');
  assert.equal(resolved.labels, 'Books,Transport');
  assert.equal(resolved.values, '1200,800');
  assert.equal(resolved.sheetName, 'Budget');
  assert.ok(client.calls.some(call => call[0] === 'detail' && call[1] === sheetItemId));
  assert.ok(client.calls.some(call => call[0] === 'evaluateSheets'));
  const legacy = await resolveLinkedSheetChart(client, { sourceSheetId: sheetItemId, sourceTabId: 'sheet-1', sourceRange: 'A2:B3', chartIndex: 0 }, { supportsSlideV2: false });
  assert.equal(legacy.chartType, 'bar');

  const custom = await resolveLinkedSheetChart(client, { sourceSheetId: sheetItemId, sourceTabId: 'sheet-1', sourceRange: 'A2:B2', chartIndex: null });
  assert.equal(custom.chartIndex, null);
  assert.equal(custom.chartType, undefined);
  assert.equal(custom.labels, 'Books');
  assert.equal(custom.values, '1200');

  const patch = linkedChartPatch(resolved);
  assert.equal(patch.sourceSheetId, sheetItemId);
  assert.equal(patch.chartType, 'horizontalBar');
  assert.equal(patch.labels, 'Books,Transport');

  const evaluated = await resolveLinkedSheetChart(sheetClient({ evaluateSheets: async () => { throw new Error('offline'); } }), { sourceSheetId: sheetItemId, sourceTabId: 'sheet-1', sourceRange: 'A2:B2', chartIndex: null });
  assert.equal(evaluated.values, '1200');

  await assert.rejects(
    () => resolveLinkedSheetChart(sheetClient({ detail: async () => { throw Object.assign(new Error('Not found'), { status: 404 }); } }), { sourceSheetId: sheetItemId, sourceTabId: 'sheet-1', sourceRange: 'A2:B3', chartIndex: 0 }),
    error => error.code === 'sheet_unavailable',
  );
  await assert.rejects(
    () => resolveLinkedSheetChart(client, { sourceSheetId: sheetItemId, sourceTabId: 'sheet-1', sourceRange: 'A2:B3', chartIndex: 5 }),
    error => error.code === 'chart_removed',
  );
  await assert.rejects(
    () => resolveLinkedSheetChart(client, { sourceSheetId: sheetItemId, sourceTabId: 'sheet-1', sourceRange: 'A1:B1', chartIndex: null }),
    error => error.code === 'chart_no_data',
  );
  await assert.rejects(
    () => resolveLinkedSheetChart(client, { sourceSheetId: sheetItemId, sourceTabId: 'sheet-1', sourceRange: 'bad', chartIndex: null }),
    error => error.code === 'chart_range_invalid',
  );
});

test('Slides media picker, cross-workspace image loading, Drive move/shortcut and linked charts are wired honestly', () => {
  const page = read('src/pages/dashboard/WorkspaceSlides.jsx');
  const format = read('src/lib/slideFormat.js');
  const commands = read('src/lib/slideCommands.js');
  const exporter = read('src/lib/slideExport.js');
  const css = read('src/styles/slides-google-material3.css');

  // 1. Files video/audio insertion + playback
  for (const token of [
    'mediaPickerOpen', 'mediaPickerKind', 'mediaPickerMode', 'onMediaFile', 'MEDIA_UPLOAD_ACCEPT',
    'Choose from Files', 'Upload from computer', 'mediaKindForFile(file) === mediaPickerKind',
    'loadEmbeddedMediaBlob', 'URL.createObjectURL', 'URL.revokeObjectURL', 'Media unavailable',
    'Using media from Files.', 'Choose an audio file from Files', 'Choose a video file from Files',
  ]) assert.ok(page.includes(token), `WorkspaceSlides includes ${token}`);
  assert.match(page, /mediaKind: kind, itemId: file\.id, name: String\(file\.name/);
  assert.match(page, /loadEmbeddedMediaBlob\(\{ client, filesClient, deckItemId, itemId: fileItemId \}\)/);
  assert.match(page, /buildSlideHtmlExport\(current, \{ title: name, lang: locale, notesLabel: t\('Speaker notes'\), mediaUrls \}\)/);
  assert.match(format, /function mediaExportMarkup\(el, options = \{\}\)[\s\S]*options\.mediaUrls\?\.\[el\.id\] \|\| options\.mediaUrls\?\.\[el\.itemId\]/);
  assert.match(format, /export function mediaLabelFor/);
  assert.match(format, /export function mediaEmbedForElement/);
  assert.match(exporter, /mediaLabelFor/);
  assert.match(css, /\.v-slides-page \.slide-media-actions/);

  // 2. Embedded images cross-workspace + deck item id threading
  assert.match(page, /function SlideFileImage\(\{ itemId, src, filesClient, client, deckItemId/);
  assert.match(page, /function MediaEmbedView\(\{ el, t, interactive = false, posterOnly = false, filesClient = null, client = null, deckItemId = null \}\)/);
  assert.match(page, /function SlideView\(\{ slide, theme, filesClient, client = null, deckItemId = null/);
  assert.ok((page.match(/client=\{client\} deckItemId=\{itemId\}/g) || []).length >= 6, 'deck item id threads through thumbnails, stage, print and presenter');
  assert.ok(!page.includes('filesClient.content(itemId)'), 'image loads use the shared embedded media loader');

  // 3. File > Move / Add shortcut and parentId preservation
  assert.match(page, /function SlideDestinationDialog/);
  assert.ok(page.includes('filesClient.reviewMove(item.id, folderId || null)'));
  assert.ok(page.includes('filesClient.move(item.id, folderId || null'));
  assert.ok(page.includes('filesClient.shortcut(item.id, folderId || null)'));
  assert.equal(page.includes('client.reviewMove'), false);
  assert.match(commands, /add\('file\.move', 'Move'/);
  assert.match(commands, /add\('file\.shortcut', 'Add a shortcut to Drive'/);
  assert.match(page, /client\.appCreate\('slides', t\('Untitled presentation'\), null, undefined, query\.data\?\.item\?\.parentId \|\| null\)/);
  assert.match(page, /client\.appCreate\('slides', copyTitle, duplicateDeckContent\(current, copyTitle\), undefined, query\.data\?\.item\?\.parentId \|\| null\)/);
  assert.match(page, /client\.appCreate\('slides', label, createTemplateDeck\(templateId, label\), undefined, query\.data\?\.item\?\.parentId \|\| null\)/);
  assert.match(page, /item: \{ \.\.\.previous\.item, parentId: folderId \|\| null \}/);

  // 4. Linked charts from Sheets + Update/error handling
  for (const token of [
    'SheetChartDialog', "client.appList('sheets'", 'resolveLinkedSheetChart', 'sourceSheetId', 'sourceRange',
    'chartIndex', 'sourceTabId', 'From Sheets', 'Update', 'Open spreadsheet', 'Linked to Sheets',
    'The linked spreadsheet is no longer available.', 'The linked chart was removed from the spreadsheet.',
    'Choose a range with labels and numbers, for example A1:B5.',
  ]) assert.ok(page.includes(token), `WorkspaceSlides linked chart wiring includes ${token}`);
  assert.match(page, /chartBusy/);
  assert.match(page, /updateLinkedChart[\s\S]*updateElement\(el\.id, linkedChartPatch\(resolved\)\)/);
  assert.match(commands, /add\('insert\.chart\.sheets', 'From Sheets'/);

  // 6. Share in Chat (optional local dialog using existing Messages client methods)
  for (const token of ['ShareChatDialog', 'client.conversations(signal)', 'client.sendMessage(conversationId, { body, attachmentItemId: item?.id || null })', 'Share in Chat']) {
    assert.ok(page.includes(token), `WorkspaceSlides Chat share includes ${token}`);
  }
  assert.match(commands, /add\('file\.shareChat', 'Share in Chat'/);
});
