// Cross-app helpers for Visionary Slides: Files media references, embedded
// media loading and linked charts backed by a Visionary Sheets workbook.
// Pure helpers stay importable from Node tests; browser APIs are only used
// when the caller invokes the async loaders.
import { cellKey, expandNamedRangesInSheets, parseRange } from './sheetFormat.js';

export function isFilesMediaElement(el) {
  return Boolean(el && el.type === 'image' && ['video', 'audio'].includes(el.mediaKind) && typeof el.itemId === 'string' && el.itemId);
}

export function mediaKindForMime(mimeType) {
  const type = String(mimeType || '').toLowerCase();
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  return null;
}

export function mediaKindForFile(file) {
  const byMime = mediaKindForMime(file?.mimeType || file?.type);
  if (byMime) return byMime;
  const name = String(file?.name || '').toLowerCase();
  if (/\.(mp4|webm)$/.test(name)) return 'video';
  if (/\.(mp3|wav)$/.test(name)) return 'audio';
  return null;
}

// Try the item-scoped embedded-media endpoint first (so viewers of a shared
// presentation can play/render media referenced by the deck) and fall back to
// the Files content endpoint when the client or server does not support it.
export async function loadEmbeddedMediaBlob({ client, filesClient, deckItemId, itemId } = {}) {
  if (typeof itemId !== 'string' || !itemId) throw Object.assign(new Error('Media unavailable.'), { code: 'media_unavailable' });
  let primaryError = null;
  if (client && typeof client.embeddedMedia === 'function' && typeof deckItemId === 'string' && deckItemId) {
    try {
      const result = await client.embeddedMedia(deckItemId, itemId);
      if (result?.blob instanceof Blob) return result.blob;
      primaryError = Object.assign(new Error('Media unavailable.'), { code: 'media_unavailable' });
    } catch (error) { primaryError = error; }
  }
  if (filesClient && typeof filesClient.content === 'function') {
    try {
      const result = await filesClient.content(itemId);
      if (result?.blob instanceof Blob) return result.blob;
    } catch (error) { if (!primaryError) primaryError = error; }
  }
  throw primaryError || Object.assign(new Error('Media unavailable.'), { code: 'media_unavailable' });
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') { reject(new Error('Media could not be encoded.')); return; }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Media could not be encoded.'));
    reader.readAsDataURL(blob);
  });
}

export const SHEET_CHART_TYPE_MAP = {
  column: 'bar', bar: 'horizontalBar', line: 'line', area: 'area', pie: 'pie', doughnut: 'doughnut',
};

export function sheetChartTypeToSlide(type, supportsSlideV2 = true) {
  const mapped = SHEET_CHART_TYPE_MAP[String(type || '').toLowerCase()] || 'bar';
  if (supportsSlideV2) return mapped;
  if (mapped === 'doughnut') return 'pie';
  if (mapped === 'area') return 'line';
  if (mapped === 'horizontalBar') return 'bar';
  return ['bar', 'line', 'pie'].includes(mapped) ? mapped : 'bar';
}

export function normalizeSheetContent(content) {
  if (!content || typeof content !== 'object') return null;
  const sheets = (Array.isArray(content.sheets) ? content.sheets : [])
    .filter(sheet => sheet && typeof sheet === 'object' && typeof sheet.id === 'string' && sheet.id)
    .map(sheet => ({
      ...sheet,
      id: sheet.id,
      name: typeof sheet.name === 'string' ? sheet.name : '',
      cells: sheet.cells && typeof sheet.cells === 'object' ? sheet.cells : {},
      charts: Array.isArray(sheet.charts) ? sheet.charts.filter(chart => chart && typeof chart === 'object') : [],
    }));
  if (!sheets.length) return null;
  const activeSheetId = typeof content.activeSheetId === 'string' && sheets.some(sheet => sheet.id === content.activeSheetId)
    ? content.activeSheetId : sheets[0].id;
  return { ...content, sheets, activeSheetId };
}

export function sheetChartOptions(content) {
  const workbook = normalizeSheetContent(content);
  if (!workbook) return [];
  const options = [];
  for (const sheet of workbook.sheets) {
    sheet.charts.forEach((chart, chartIndex) => {
      if (typeof chart.range !== 'string' || !parseRange(chart.range)) return;
      options.push({
        key: `${sheet.id}:${chartIndex}`,
        sheetId: sheet.id,
        sheetName: sheet.name,
        chartIndex,
        chartId: typeof chart.id === 'string' ? chart.id : String(chartIndex),
        title: typeof chart.title === 'string' ? chart.title : '',
        type: typeof chart.type === 'string' ? chart.type : 'column',
        range: chart.range.toUpperCase(),
        showLegend: chart.showLegend !== false,
      });
    });
  }
  return options;
}

export function sheetRangeSnapshot(sheet, range, values = {}) {
  const box = parseRange(range);
  if (!sheet || !box) return null;
  const labels = [], numbers = [];
  const cells = sheet.cells && typeof sheet.cells === 'object' ? sheet.cells : {};
  const lookup = values && typeof values === 'object' ? values : {};
  const lastRow = Math.min(box.r2, box.r1 + 40);
  for (let r = box.r1; r <= lastRow; r++) {
    const labelKey = cellKey(r, box.c1), valueKey = cellKey(r, box.c1 + 1);
    const labelRaw = Object.prototype.hasOwnProperty.call(lookup, labelKey) ? lookup[labelKey] : cells[labelKey]?.v;
    const valueRaw = Object.prototype.hasOwnProperty.call(lookup, valueKey) ? lookup[valueKey] : cells[valueKey]?.v;
    const numeric = typeof valueRaw === 'number' ? valueRaw : Number(valueRaw);
    if (valueRaw !== null && valueRaw !== undefined && valueRaw !== '' && Number.isFinite(numeric)) {
      labels.push(String(labelRaw ?? r + 1).replace(/,/g, ' ').slice(0, 60));
      numbers.push(numeric);
    }
  }
  if (!numbers.length) return null;
  return { labels: labels.join(',').slice(0, 1000), values: numbers.join(',').slice(0, 1000) };
}

export async function loadSheetWorkbook(client, sheetId, signal) {
  if (!client || typeof client.detail !== 'function') throw Object.assign(new Error('Spreadsheet unavailable.'), { code: 'sheet_unavailable' });
  let detail;
  try { detail = await client.detail(sheetId, signal); }
  catch (error) { throw Object.assign(new Error('Spreadsheet unavailable.'), { code: 'sheet_unavailable', cause: error }); }
  const content = normalizeSheetContent(detail?.content);
  if (!content) throw Object.assign(new Error('Spreadsheet unavailable.'), { code: 'sheet_unavailable' });
  let values = {};
  if (typeof client.evaluateSheets === 'function') {
    try {
      const reply = await client.evaluateSheets(expandNamedRangesInSheets(content.sheets, content.namedRanges), signal);
      if (reply?.values && typeof reply.values === 'object') values = reply.values;
    } catch { /* Literal cell values remain readable when evaluation is unavailable. */ }
  }
  return { detail, content, values };
}

// Resolve a linked chart source into the snapshot stored on the slide element.
// Throws errors with stable codes so the editor can report the real reason.
export async function resolveLinkedSheetChart(client, source, { supportsSlideV2 = true } = {}, signal) {
  const sourceSheetId = typeof source?.sourceSheetId === 'string' ? source.sourceSheetId : '';
  if (!sourceSheetId) throw Object.assign(new Error('Choose a spreadsheet first.'), { code: 'sheet_unavailable' });
  const { content, values } = await loadSheetWorkbook(client, sourceSheetId, signal);
  const workbook = normalizeSheetContent(content);
  const hasChartIndex = Number.isInteger(source.chartIndex) && source.chartIndex >= 0;
  let tab = source.sourceTabId ? workbook.sheets.find(row => row.id === source.sourceTabId) || null : null;
  let chart = null;
  if (hasChartIndex) {
    if (tab) chart = tab.charts[source.chartIndex] || null;
    if (!tab) {
      for (const candidate of workbook.sheets) {
        if (candidate.charts[source.chartIndex]) { tab = candidate; chart = candidate.charts[source.chartIndex]; break; }
      }
    }
    if (!chart) throw Object.assign(new Error('Linked chart removed.'), { code: 'chart_removed' });
  }
  if (!tab) tab = workbook.sheets.find(row => row.id === workbook.activeSheetId) || workbook.sheets[0];
  if (!tab) throw Object.assign(new Error('Spreadsheet unavailable.'), { code: 'sheet_unavailable' });
  const requestedRange = typeof source.sourceRange === 'string' ? source.sourceRange.trim() : '';
  const range = parseRange(requestedRange) ? requestedRange : (chart && typeof chart.range === 'string' ? chart.range : '');
  if (!parseRange(range)) throw Object.assign(new Error('Check the chart range.'), { code: 'chart_range_invalid' });
  const snapshot = sheetRangeSnapshot(tab, range, values[tab.id] || {});
  if (!snapshot) throw Object.assign(new Error('No chart data.'), { code: 'chart_no_data' });
  const sheetChart = chart ? {
    type: typeof chart.type === 'string' ? chart.type : 'column',
    title: typeof chart.title === 'string' ? chart.title : '',
    showLegend: chart.showLegend !== false,
  } : null;
  return {
    sourceSheetId,
    sourceTabId: tab.id,
    sourceRange: range.toUpperCase(),
    chartIndex: hasChartIndex ? source.chartIndex : null,
    chartType: sheetChart ? sheetChartTypeToSlide(sheetChart.type, supportsSlideV2) : undefined,
    title: sheetChart ? sheetChart.title : undefined,
    showLegend: sheetChart ? sheetChart.showLegend : undefined,
    labels: snapshot.labels,
    values: snapshot.values,
    sheetName: tab.name,
  };
}

export function linkedChartPatch(resolved) {
  return {
    labels: resolved.labels,
    values: resolved.values,
    ...(resolved.chartType ? { chartType: resolved.chartType } : {}),
    ...(resolved.title ? { title: resolved.title } : {}),
    ...(resolved.showLegend !== undefined ? { showLegend: resolved.showLegend } : {}),
    sourceSheetId: resolved.sourceSheetId,
    sourceTabId: resolved.sourceTabId,
    sourceRange: resolved.sourceRange,
    chartIndex: resolved.chartIndex,
  };
}
