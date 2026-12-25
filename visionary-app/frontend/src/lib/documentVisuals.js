// Pure helpers for persisted Docs drawing and chart blocks. Nothing here
// depends on the DOM so editor, export and regression tests share one model.
import { parseRange, cellKey } from './sheetFormat.js';

const uid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));

export const DRAWING_WIDTH = 800;
export const DRAWING_HEIGHT = 450;
export const DRAWING_KINDS = ['rect', 'roundRect', 'ellipse', 'triangle', 'diamond', 'line', 'arrow', 'text', 'path'];
export const DRAWING_MAX_ELEMENTS = 200;
export const DRAWING_MAX_POINTS = 400;

const DRAWING_HEX = /^#[0-9a-f]{6}$/i;
const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const clamp = (value, min, max, fallback = min) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
};
const rounded = (value, digits = 1) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};
function drawingHex(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const input = value.trim();
  return DRAWING_HEX.test(input) ? input.toLowerCase() : fallback;
}
function safeId(value) {
  const clean = String(value || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || 'doc';
}

export function normalizeDrawing(input) {
  const source = input && typeof input === 'object' ? input : {};
  const elements = [];
  const seen = new Set();
  for (const raw of (Array.isArray(source.elements) ? source.elements : []).slice(0, DRAWING_MAX_ELEMENTS)) {
    const element = normalizeDrawingElement(raw);
    if (!element) continue;
    if (seen.has(element.id)) element.id = uid();
    seen.add(element.id);
    elements.push(element);
  }
  return {
    width: DRAWING_WIDTH,
    height: DRAWING_HEIGHT,
    background: drawingHex(source.background, '#ffffff'),
    elements,
  };
}

export function normalizeDrawingElement(input) {
  if (!input || typeof input !== 'object') return null;
  const kind = DRAWING_KINDS.includes(input.kind) ? input.kind : 'rect';
  const id = typeof input.id === 'string' && input.id.trim() && input.id.length <= 80 ? input.id.trim() : uid();
  const stroke = drawingHex(input.stroke, kind === 'text' ? '' : '#1a73e8');
  const strokeWidth = rounded(clamp(input.strokeWidth, 0, 24, kind === 'line' || kind === 'arrow' || kind === 'path' ? 2 : 1), 1);
  const fill = drawingHex(input.fill, kind === 'text' ? '#1f1f1f' : kind === 'line' || kind === 'arrow' || kind === 'path' ? '' : '#e8f0fe');
  if (kind === 'line' || kind === 'arrow') {
    return {
      id, kind,
      x1: rounded(clamp(input.x1, 0, DRAWING_WIDTH, 80), 2),
      y1: rounded(clamp(input.y1, 0, DRAWING_HEIGHT, 100), 2),
      x2: rounded(clamp(input.x2, 0, DRAWING_WIDTH, 320), 2),
      y2: rounded(clamp(input.y2, 0, DRAWING_HEIGHT, 180), 2),
      stroke: stroke || '#1a73e8', strokeWidth,
    };
  }
  if (kind === 'path') {
    const points = [];
    for (const point of (Array.isArray(input.points) ? input.points : []).slice(0, DRAWING_MAX_POINTS)) {
      if (!Array.isArray(point) || point.length !== 2) continue;
      points.push([rounded(clamp(point[0], 0, DRAWING_WIDTH, 0), 2), rounded(clamp(point[1], 0, DRAWING_HEIGHT, 0), 2)]);
    }
    if (points.length < 2) return null;
    return { id, kind, points, stroke: stroke || '#1a73e8', strokeWidth: Math.max(1, strokeWidth) };
  }
  const x = rounded(clamp(input.x, 0, DRAWING_WIDTH, 60), 2);
  const y = rounded(clamp(input.y, 0, DRAWING_HEIGHT, 60), 2);
  const width = rounded(clamp(input.w, 4, DRAWING_WIDTH - x, kind === 'text' ? 240 : 180), 2);
  const height = rounded(clamp(input.h, 4, DRAWING_HEIGHT - y, kind === 'text' ? 56 : 110), 2);
  if (kind === 'text') {
    const text = String(input.text ?? '').slice(0, 500);
    const fontSize = rounded(clamp(input.fontSize, 8, 96, 24), 1);
    const align = ['left', 'center', 'right'].includes(input.textAlign) ? input.textAlign : 'left';
    return {
      id, kind, x, y, w: width, h: height,
      text, fontSize, textAlign: align,
      fill: drawingHex(input.fill, '#1f1f1f'),
      fontWeight: input.fontWeight === 'bold' ? 'bold' : 'normal',
      fontFamily: typeof input.fontFamily === 'string' && /^[a-zA-Z0-9 ,"'\-\s]{1,80}$/.test(input.fontFamily) ? input.fontFamily : 'Arial',
    };
  }
  return { id, kind, x, y, w: width, h: height, fill, stroke: stroke || '', strokeWidth, opacity: rounded(clamp(input.opacity, 0.05, 1, 1), 2) };
}

export function newDrawingElement(kind = 'rect', extra = {}) {
  const normalizedKind = DRAWING_KINDS.includes(kind) ? kind : 'rect';
  const base = normalizedKind === 'line' || normalizedKind === 'arrow'
    ? { kind: normalizedKind, x1: 140, y1: 150, x2: 360, y2: 240 }
    : normalizedKind === 'path'
      ? { kind: 'path', points: [[120, 180], [180, 140], [240, 200], [300, 160]] }
      : normalizedKind === 'text'
        ? { kind: 'text', x: 140, y: 160, w: 300, h: 56, text: 'Text', fontSize: 26, fill: '#1f1f1f' }
        : { kind: normalizedKind, x: 180, y: 130, w: 200, h: 130 };
  return normalizeDrawingElement({ id: uid(), ...base, ...extra });
}

export function newDrawingBlock() {
  return {
    id: uid(), type: 'drawing', width: DRAWING_WIDTH, height: DRAWING_HEIGHT, background: '#ffffff',
    elements: [],
  };
}

export function drawingElementBounds(element) {
  if (!element) return null;
  if (element.kind === 'line' || element.kind === 'arrow') {
    return {
      x: Math.min(element.x1, element.x2), y: Math.min(element.y1, element.y2),
      w: Math.abs(element.x2 - element.x1), h: Math.abs(element.y2 - element.y1),
      x1: element.x1, y1: element.y1, x2: element.x2, y2: element.y2,
    };
  }
  if (element.kind === 'path') {
    const xs = (element.points || []).map(point => point[0]);
    const ys = (element.points || []).map(point => point[1]);
    if (!xs.length) return null;
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(1, Math.max(...xs) - x), h: Math.max(1, Math.max(...ys) - y) };
  }
  return { x: element.x, y: element.y, w: element.w, h: element.h };
}

export function moveDrawingElement(element, dx, dy) {
  if (!element) return element;
  const normalized = normalizeDrawingElement(element);
  if (!normalized) return element;
  const deltaX = Number(dx) || 0, deltaY = Number(dy) || 0;
  if (normalized.kind === 'line' || normalized.kind === 'arrow') {
    const bounds = drawingElementBounds(normalized);
    const clampedX = Math.max(-bounds.x, Math.min(DRAWING_WIDTH - bounds.x - bounds.w, deltaX));
    const clampedY = Math.max(-bounds.y, Math.min(DRAWING_HEIGHT - bounds.y - bounds.h, deltaY));
    return { ...normalized, x1: rounded(normalized.x1 + clampedX, 2), y1: rounded(normalized.y1 + clampedY, 2), x2: rounded(normalized.x2 + clampedX, 2), y2: rounded(normalized.y2 + clampedY, 2) };
  }
  if (normalized.kind === 'path') {
    const bounds = drawingElementBounds(normalized);
    const clampedX = Math.max(-bounds.x, Math.min(DRAWING_WIDTH - bounds.x - bounds.w, deltaX));
    const clampedY = Math.max(-bounds.y, Math.min(DRAWING_HEIGHT - bounds.y - bounds.h, deltaY));
    return { ...normalized, points: normalized.points.map(point => [rounded(point[0] + clampedX, 2), rounded(point[1] + clampedY, 2)]) };
  }
  const x = Math.max(0, Math.min(DRAWING_WIDTH - normalized.w, normalized.x + deltaX));
  const y = Math.max(0, Math.min(DRAWING_HEIGHT - normalized.h, normalized.y + deltaY));
  return { ...normalized, x: rounded(x, 2), y: rounded(y, 2) };
}

export function resizeDrawingElement(element, width, height) {
  if (!element) return element;
  const normalized = normalizeDrawingElement(element);
  if (!normalized) return element;
  const nextW = clamp(width, 4, DRAWING_WIDTH, normalized.kind === 'path' ? 10 : 20);
  const nextH = clamp(height, 4, DRAWING_HEIGHT, normalized.kind === 'path' ? 10 : 20);
  if (normalized.kind === 'line' || normalized.kind === 'arrow') {
    return { ...normalized, x2: rounded(Math.max(0, Math.min(DRAWING_WIDTH, normalized.x1 + nextW)), 2), y2: rounded(Math.max(0, Math.min(DRAWING_HEIGHT, normalized.y1 + nextH)), 2) };
  }
  if (normalized.kind === 'path') {
    const bounds = drawingElementBounds(normalized);
    if (!bounds) return normalized;
    const scaleX = nextW / Math.max(1, bounds.w), scaleY = nextH / Math.max(1, bounds.h);
    return {
      ...normalized,
      points: normalized.points.map(point => [
        rounded(Math.max(0, Math.min(DRAWING_WIDTH, bounds.x + (point[0] - bounds.x) * scaleX)), 2),
        rounded(Math.max(0, Math.min(DRAWING_HEIGHT, bounds.y + (point[1] - bounds.y) * scaleY)), 2),
      ]),
    };
  }
  return { ...normalized, w: rounded(Math.min(nextW, DRAWING_WIDTH - normalized.x), 2), h: rounded(Math.min(nextH, DRAWING_HEIGHT - normalized.y), 2) };
}

function arrowMarkerId(block) {
  return 'doc-arrow-' + safeId(block?.id || 'marker');
}

export function drawingSvgInner(input, options = {}) {
  const drawing = normalizeDrawing(input);
  const markerId = arrowMarkerId(options.block || input);
  const showIds = options.editable === true;
  const out = [];
  out.push(`<rect x="0" y="0" width="${DRAWING_WIDTH}" height="${DRAWING_HEIGHT}" fill="${esc(drawing.background)}" />`);
  for (const element of drawing.elements) {
    const idAttr = showIds ? ` data-drawing-element="${esc(element.id)}"` : '';
    const common = `fill="${esc(element.fill || 'none')}" stroke="${esc(element.stroke || 'none')}" stroke-width="${element.strokeWidth || 0}"`;
    if (element.kind === 'rect') out.push(`<rect${idAttr} x="${element.x}" y="${element.y}" width="${element.w}" height="${element.h}" ${common} opacity="${element.opacity ?? 1}" />`);
    else if (element.kind === 'roundRect') out.push(`<rect${idAttr} x="${element.x}" y="${element.y}" width="${element.w}" height="${element.h}" rx="${rounded(Math.min(element.w, element.h) * 0.18, 2)}" ${common} opacity="${element.opacity ?? 1}" />`);
    else if (element.kind === 'ellipse') out.push(`<ellipse${idAttr} cx="${rounded(element.x + element.w / 2, 2)}" cy="${rounded(element.y + element.h / 2, 2)}" rx="${rounded(element.w / 2, 2)}" ry="${rounded(element.h / 2, 2)}" ${common} opacity="${element.opacity ?? 1}" />`);
    else if (element.kind === 'triangle') out.push(`<path${idAttr} d="M ${rounded(element.x + element.w / 2, 2)} ${element.y} L ${rounded(element.x + element.w, 2)} ${rounded(element.y + element.h, 2)} L ${element.x} ${rounded(element.y + element.h, 2)} Z" ${common} opacity="${element.opacity ?? 1}" />`);
    else if (element.kind === 'diamond') out.push(`<path${idAttr} d="M ${rounded(element.x + element.w / 2, 2)} ${element.y} L ${rounded(element.x + element.w, 2)} ${rounded(element.y + element.h / 2, 2)} L ${rounded(element.x + element.w / 2, 2)} ${rounded(element.y + element.h, 2)} L ${element.x} ${rounded(element.y + element.h / 2, 2)} Z" ${common} opacity="${element.opacity ?? 1}" />`);
    else if (element.kind === 'line' || element.kind === 'arrow') {
      const marker = element.kind === 'arrow' ? ` marker-end="url(#${markerId})"` : '';
      out.push(`<line${idAttr} x1="${element.x1}" y1="${element.y1}" x2="${element.x2}" y2="${element.y2}" stroke="${esc(element.stroke || '#1a73e8')}" stroke-width="${element.strokeWidth || 2}" stroke-linecap="round"${marker} />`);
    } else if (element.kind === 'path') {
      const points = element.points.map(point => `${point[0]},${point[1]}`).join(' ');
      out.push(`<polyline${idAttr} points="${points}" fill="none" stroke="${esc(element.stroke || '#1a73e8')}" stroke-width="${element.strokeWidth || 2}" stroke-linecap="round" stroke-linejoin="round" />`);
    } else if (element.kind === 'text') {
      const anchor = element.textAlign === 'center' ? 'middle' : element.textAlign === 'right' ? 'end' : 'start';
      const anchorX = element.textAlign === 'center' ? element.x + element.w / 2 : element.textAlign === 'right' ? element.x + element.w : element.x;
      const lines = String(element.text || '').split('\n').slice(0, 12);
      const lineHeight = element.fontSize * 1.2;
      const spans = lines.map((line, index) => `<tspan x="${rounded(anchorX, 2)}" dy="${index === 0 ? element.fontSize : lineHeight}">${line ? esc(line) : '&#160;'}</tspan>`).join('');
      out.push(`<text${idAttr} x="${rounded(anchorX, 2)}" y="${rounded(element.y, 2)}" fill="${esc(element.fill || '#1f1f1f')}" font-family="${esc(element.fontFamily || 'Arial')}" font-size="${element.fontSize}" font-weight="${element.fontWeight || 'normal'}" text-anchor="${anchor}">${spans}</text>`);
    }
  }
  return {
    marker: `<defs><marker id="${markerId}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#1a73e8" /></marker></defs>`,
    content: out.join(''),
  };
}

export function drawingSvg(input, options = {}) {
  const drawing = normalizeDrawing(input);
  const inner = drawingSvgInner({ ...drawing, id: options.blockId || input?.id }, options);
  const title = options.title || 'Drawing';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${DRAWING_WIDTH} ${DRAWING_HEIGHT}" role="img" aria-label="${esc(title)}" preserveAspectRatio="xMidYMid meet">${inner.marker}${inner.content}</svg>`;
}

export function drawingPlainText(input) {
  return normalizeDrawing(input).elements.filter(element => element.kind === 'text').map(element => element.text || '').filter(Boolean).join(' ');
}

// ---- Charts ----
export const CHART_TYPES = ['bar', 'column', 'line', 'pie'];
export const CHART_MAX_POINTS = 12;
export const CHART_PALETTE = ['#1a73e8', '#34a853', '#fbbc04', '#ea4335', '#9334e6', '#00acc1', '#ff6d01', '#9aa0a6'];

function chartHex(value, fallback = '#1a73e8') {
  const color = drawingHex(value, fallback);
  return color || fallback;
}

export function normalizeChart(input) {
  const source = input && typeof input === 'object' ? input : {};
  const chartType = CHART_TYPES.includes(source.chartType) ? source.chartType : 'column';
  const rawLabels = Array.isArray(source.labels)
    ? source.labels
    : (typeof source.labels === 'string' ? source.labels.split(/\r?\n|,/) : []);
  const rawValues = Array.isArray(source.values)
    ? source.values
    : (typeof source.values === 'string' ? source.values.split(/\r?\n|,/) : []);
  const hasData = rawLabels.length > 0 || rawValues.length > 0;
  const count = Math.max(1, Math.min(CHART_MAX_POINTS, Math.max(rawLabels.length, rawValues.length)));
  const labels = [];
  const values = [];
  for (let index = 0; index < count; index += 1) {
    const label = rawLabels[index] === undefined || rawLabels[index] === null ? '' : String(rawLabels[index]).slice(0, 80);
    const raw = rawValues[index];
    const number = Number(raw);
    labels.push(hasData ? label : ['Item 1', 'Item 2', 'Item 3'][index] || '');
    values.push(hasData ? (Number.isFinite(number) ? Math.max(-1e9, Math.min(1e9, rounded(number, 2))) : 0) : [12, 8, 5][index] ?? 0);
  }
  return {
    ...source,
    chartType,
    title: String(source.title || '').slice(0, 120),
    labels,
    values,
    color: chartHex(source.color, '#1a73e8'),
    showLegend: source.showLegend !== false,
    showValues: source.showValues === true,
    gridlines: source.gridlines !== false,
  };
}

export function newChartBlock(chartType = 'column') {
  return {
    id: uid(), type: 'chart', chartType: CHART_TYPES.includes(chartType) ? chartType : 'column',
    title: 'Untitled chart', labels: ['Item 1', 'Item 2', 'Item 3'], values: [12, 8, 5],
    color: '#1a73e8', showLegend: true, showValues: false, gridlines: true,
  };
}

// ---- Sheets-linked charts ----
const SHEET_CHART_DOC_TYPES = { bar: 'bar', column: 'column', line: 'line', area: 'line', pie: 'pie', doughnut: 'pie' };

export function docChartTypeFromSheet(type) {
  return SHEET_CHART_DOC_TYPES[String(type || '').toLowerCase()] || 'column';
}

export function sheetCharts(workbook) {
  const entries = [];
  for (const sheet of Array.isArray(workbook?.sheets) ? workbook.sheets : []) {
    for (const chart of Array.isArray(sheet?.charts) ? sheet.charts : []) {
      if (!chart || typeof chart !== 'object' || !chart.id) continue;
      entries.push({
        sourceTabId: String(sheet.id || ''),
        sourceSheetName: String(sheet.name || '').slice(0, 120),
        sourceChartId: String(chart.id).slice(0, 100),
        title: String(chart.title || '').slice(0, 120) || 'Untitled chart',
        type: String(chart.type || 'bar'),
        range: String(chart.range || '').trim().toUpperCase().slice(0, 40),
        showLegend: chart.showLegend !== false,
      });
    }
  }
  return entries.slice(0, 100);
}

export function sheetChartRows(sheet, values = {}, range = '') {
  const box = parseRange(range);
  if (!box) return [];
  const cellValues = values && typeof values === 'object' ? values : {};
  const rows = [];
  for (let row = box.r1; row <= Math.min(box.r2, box.r1 + 199); row += 1) {
    const firstKey = cellKey(row, box.c1);
    const secondKey = cellKey(row, box.c1 + 1);
    const first = cellValues[firstKey] ?? sheet?.cells?.[firstKey]?.v ?? sheet?.cells?.[firstKey]?.f ?? '';
    const second = cellValues[secondKey] ?? sheet?.cells?.[secondKey]?.v;
    const numeric = typeof second === 'number' ? second : Number(second);
    if (second !== null && second !== undefined && second !== '' && Number.isFinite(numeric)) {
      rows.push({ label: String(first ?? row + 1), value: numeric });
    }
  }
  return rows;
}

export function resolveSheetChartSnapshot(workbook, selection = {}, values = {}) {
  const sheets = Array.isArray(workbook?.sheets) ? workbook.sheets : [];
  if (!sheets.length) return { error: 'workbook_unavailable' };
  const sheet = sheets.find(row => row?.id === selection.sourceTabId) || null;
  if (!sheet) return { error: 'tab_missing' };
  let chart = null;
  if (selection.sourceChartId) {
    chart = (Array.isArray(sheet.charts) ? sheet.charts : []).find(row => row?.id === selection.sourceChartId) || null;
    if (!chart) return { error: 'chart_missing' };
  }
  const range = String(chart?.range || selection.sourceRange || '').trim().toUpperCase();
  if (!range || range.length > 40 || !parseRange(range)) return { error: 'range_invalid' };
  const perSheet = values && typeof values === 'object' && values[sheet.id] && typeof values[sheet.id] === 'object'
    ? values[sheet.id]
    : values;
  const rows = sheetChartRows(sheet, perSheet, range);
  if (!rows.length) return { error: 'no_data' };
  const data = rows.slice(0, CHART_MAX_POINTS);
  const labels = data.map(row => String(row.label || '').slice(0, 80));
  const numbers = data.map(row => Math.max(-1e9, Math.min(1e9, Math.round((Number(row.value) || 0) * 100) / 100)));
  const title = String(chart?.title || selection.title || sheet.name || 'Chart').trim().slice(0, 120) || 'Chart';
  return {
    chartType: docChartTypeFromSheet(chart?.type || selection.chartType || 'column'),
    title,
    labels,
    values: numbers,
    showLegend: chart?.showLegend !== false && selection.showLegend !== false,
    sourceTabId: String(sheet.id || ''),
    sourceSheetName: String(sheet.name || '').slice(0, 120),
    sourceRange: range,
    sourceChartId: chart?.id || null,
  };
}

export function linkedChartPatch(snapshot) {
  const safe = snapshot && !snapshot.error ? snapshot : {};
  const chart = normalizeChart({
    chartType: safe.chartType,
    title: safe.title,
    labels: safe.labels,
    values: safe.values,
    showLegend: safe.showLegend,
  });
  return {
    chartType: chart.chartType,
    title: chart.title.slice(0, 120),
    labels: chart.labels,
    values: chart.values,
    showLegend: chart.showLegend,
    sourceTabId: String(safe.sourceTabId || '').slice(0, 80),
    sourceSheetName: String(safe.sourceSheetName || '').slice(0, 120),
    sourceRange: String(safe.sourceRange || '').slice(0, 40),
    sourceChartId: safe.sourceChartId || null,
    sourceError: '',
  };
}

export function chartSvg(input, options = {}) {
  const chart = normalizeChart(input);
  const width = 640, height = 360;
  const colors = [chart.color, ...CHART_PALETTE.filter(color => color !== chart.color)];
  const titleText = chart.title || options.title || '';
  const xs = [];
  const ys = [];
  const top = titleText ? 48 : 24;
  const legendHeight = chart.showLegend ? 30 : 0;
  const plot = { x: chart.chartType === 'bar' ? 110 : 70, y: top, w: chart.chartType === 'bar' ? width - 170 : width - 110, h: height - top - 34 - legendHeight };
  const parts = [];
  const textParts = [];
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff" />`);
  if (titleText) textParts.push(`<text x="24" y="30" fill="#1f1f1f" font-family="Arial, sans-serif" font-size="17" font-weight="600">${esc(titleText)}</text>`);

  const palette = index => colors[index % colors.length];
  if (chart.chartType === 'pie') {
    const positive = chart.values.map(value => Math.max(0, Number(value) || 0));
    const total = positive.reduce((sum, value) => sum + value, 0);
    const cx = width / 2, cy = plot.y + plot.h / 2 + 4, radius = Math.max(40, Math.min(plot.w, plot.h) / 2 - 16);
    if (total <= 0) {
      textParts.push(`<text x="${cx}" y="${cy}" text-anchor="middle" fill="#5f6368" font-family="Arial, sans-serif" font-size="15">No data</text>`);
    } else {
      let angle = -Math.PI / 2;
      positive.forEach((value, index) => {
        if (value <= 0) return;
        const slice = (value / total) * Math.PI * 2;
        const end = angle + slice;
        const x1 = cx + radius * Math.cos(angle), y1 = cy + radius * Math.sin(angle);
        const x2 = cx + radius * Math.cos(end), y2 = cy + radius * Math.sin(end);
        const large = slice > Math.PI ? 1 : 0;
        const d = positive.filter(item => item > 0).length === 1
          ? `M ${cx} ${cy - radius} A ${radius} ${radius} 0 1 1 ${cx - 0.01} ${cy - radius} Z`
          : `M ${cx} ${cy} L ${rounded(x1, 2)} ${rounded(y1, 2)} A ${radius} ${radius} 0 ${large} 1 ${rounded(x2, 2)} ${rounded(y2, 2)} Z`;
        parts.push(`<path d="${d}" fill="${palette(index)}" stroke="#ffffff" stroke-width="1.5" />`);
        if (chart.showValues) {
          const mid = (angle + end) / 2;
          const lx = cx + radius * 0.62 * Math.cos(mid), ly = cy + radius * 0.62 * Math.sin(mid);
          textParts.push(`<text x="${rounded(lx, 2)}" y="${rounded(ly + 4, 2)}" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="11" font-weight="600">${Math.round((value / total) * 100)}%</text>`);
        }
        angle = end;
      });
    }
  } else if (chart.chartType === 'column' || chart.chartType === 'line') {
    const rawMin = Math.min(0, ...chart.values), rawMax = Math.max(0, ...chart.values);
    const min = rawMin < 0 ? rawMin : 0;
    const max = rawMax === min ? min + 1 : rawMax;
    const valueToY = value => plot.y + plot.h - ((value - min) / (max - min)) * plot.h;
    if (chart.gridlines) {
      for (let step = 0; step <= 4; step += 1) {
        const value = min + ((max - min) * step) / 4;
        const y = valueToY(value);
        parts.push(`<line x1="${plot.x}" y1="${rounded(y, 2)}" x2="${plot.x + plot.w}" y2="${rounded(y, 2)}" stroke="#e0e0e0" stroke-width="1" />`);
        textParts.push(`<text x="${plot.x - 8}" y="${rounded(y + 4, 2)}" text-anchor="end" fill="#5f6368" font-family="Arial, sans-serif" font-size="11">${esc(rounded(value, 1))}</text>`);
      }
    }
    parts.push(`<line x1="${plot.x}" y1="${rounded(valueToY(min), 2)}" x2="${plot.x + plot.w}" y2="${rounded(valueToY(min), 2)}" stroke="#9aa0a6" stroke-width="1" />`);
    const count = chart.labels.length;
    const step = plot.w / Math.max(1, count);
    if (chart.chartType === 'column') {
      const barWidth = Math.max(8, Math.min(64, step * 0.58));
      chart.values.forEach((value, index) => {
        const x = plot.x + step * index + (step - barWidth) / 2;
        const y0 = valueToY(Math.max(min, 0));
        const y1 = valueToY(value);
        const y = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0));
        parts.push(`<rect x="${rounded(x, 2)}" y="${rounded(y, 2)}" width="${rounded(barWidth, 2)}" height="${rounded(h, 2)}" rx="2" fill="${palette(index)}" />`);
        if (chart.showValues) textParts.push(`<text x="${rounded(x + barWidth / 2, 2)}" y="${rounded(Math.min(y0, y1) - 5, 2)}" text-anchor="middle" fill="#1f1f1f" font-family="Arial, sans-serif" font-size="11">${esc(value)}</text>`);
        textParts.push(`<text x="${rounded(x + barWidth / 2, 2)}" y="${plot.y + plot.h + 18}" text-anchor="middle" fill="#5f6368" font-family="Arial, sans-serif" font-size="11">${esc(chart.labels[index] || '')}</text>`);
      });
    } else {
      const points = chart.values.map((value, index) => [plot.x + step * index + step / 2, valueToY(value)]);
      if (points.length) parts.push(`<polyline points="${points.map(point => `${rounded(point[0], 2)},${rounded(point[1], 2)}`).join(' ')}" fill="none" stroke="${chart.color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" />`);
      points.forEach((point, index) => {
        parts.push(`<circle cx="${rounded(point[0], 2)}" cy="${rounded(point[1], 2)}" r="4" fill="${chart.color}" stroke="#ffffff" stroke-width="1.5" />`);
        if (chart.showValues) textParts.push(`<text x="${rounded(point[0], 2)}" y="${rounded(point[1] - 9, 2)}" text-anchor="middle" fill="#1f1f1f" font-family="Arial, sans-serif" font-size="11">${esc(chart.values[index])}</text>`);
        textParts.push(`<text x="${rounded(point[0], 2)}" y="${plot.y + plot.h + 18}" text-anchor="middle" fill="#5f6368" font-family="Arial, sans-serif" font-size="11">${esc(chart.labels[index] || '')}</text>`);
      });
    }
  } else {
    const rawMin = Math.min(0, ...chart.values), rawMax = Math.max(0, ...chart.values);
    const min = rawMin < 0 ? rawMin : 0;
    const max = rawMax === min ? min + 1 : rawMax;
    const valueToX = value => plot.x + ((value - min) / (max - min)) * plot.w;
    if (chart.gridlines) {
      for (let step = 0; step <= 4; step += 1) {
        const value = min + ((max - min) * step) / 4;
        const x = valueToX(value);
        parts.push(`<line x1="${rounded(x, 2)}" y1="${plot.y}" x2="${rounded(x, 2)}" y2="${plot.y + plot.h}" stroke="#e0e0e0" stroke-width="1" />`);
        textParts.push(`<text x="${rounded(x, 2)}" y="${plot.y + plot.h + 18}" text-anchor="middle" fill="#5f6368" font-family="Arial, sans-serif" font-size="11">${esc(rounded(value, 1))}</text>`);
      }
    }
    parts.push(`<line x1="${rounded(valueToX(min), 2)}" y1="${plot.y}" x2="${rounded(valueToX(min), 2)}" y2="${plot.y + plot.h}" stroke="#9aa0a6" stroke-width="1" />`);
    const count = chart.labels.length;
    const step = plot.h / Math.max(1, count);
    const barHeight = Math.max(8, Math.min(42, step * 0.58));
    chart.values.forEach((value, index) => {
      const y = plot.y + step * index + (step - barHeight) / 2;
      const x0 = valueToX(Math.max(min, 0));
      const x1 = valueToX(value);
      const x = Math.min(x0, x1), w = Math.max(1, Math.abs(x1 - x0));
      parts.push(`<rect x="${rounded(x, 2)}" y="${rounded(y, 2)}" width="${rounded(w, 2)}" height="${rounded(barHeight, 2)}" rx="2" fill="${palette(index)}" />`);
      if (chart.showValues) textParts.push(`<text x="${rounded(Math.max(x0, x1) + 6, 2)}" y="${rounded(y + barHeight / 2 + 4, 2)}" fill="#1f1f1f" font-family="Arial, sans-serif" font-size="11">${esc(value)}</text>`);
      textParts.push(`<text x="${plot.x - 10}" y="${rounded(y + barHeight / 2 + 4, 2)}" text-anchor="end" fill="#5f6368" font-family="Arial, sans-serif" font-size="11">${esc(chart.labels[index] || '')}</text>`);
    });
  }
  if (chart.showLegend) {
    const legendY = height - 14;
    const items = chart.labels.map((label, index) => ({ label, color: palette(index) }));
    const itemWidth = Math.max(60, Math.min(120, (width - 48) / Math.max(1, items.length)));
    items.forEach((item, index) => {
      const x = 24 + index * itemWidth;
      if (x > width - 30) return;
      parts.push(`<rect x="${rounded(x, 2)}" y="${legendY - 9}" width="9" height="9" rx="2" fill="${item.color}" />`);
      textParts.push(`<text x="${rounded(x + 14, 2)}" y="${legendY}" fill="#5f6368" font-family="Arial, sans-serif" font-size="11">${esc(String(item.label || '').slice(0, 14))}</text>`);
    });
  }
  const body = `${parts.join('')}${textParts.join('')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(titleText || 'Chart')}" preserveAspectRatio="xMidYMid meet">${body}</svg>`;
}

export function chartPlainText(input) {
  const chart = normalizeChart(input);
  return [chart.title, ...chart.labels.map((label, index) => `${label}: ${chart.values[index]}`)].filter(Boolean).join(' · ');
}

export function chartMarkdown(input) {
  const chart = normalizeChart(input);
  const lines = [];
  if (chart.title) lines.push(`### ${chart.title}`);
  lines.push('| ' + chart.labels.map(label => String(label || '').replace(/\|/g, '\\|')).join(' | ') + ' |');
  lines.push('| ' + chart.labels.map(() => '---').join(' | ') + ' |');
  lines.push('| ' + chart.values.join(' | ') + ' |');
  return lines.join('\n');
}
