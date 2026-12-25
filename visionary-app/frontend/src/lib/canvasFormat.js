// Pure Canvas helpers: board templates, sticky-note matrices, voting, viewport fitting, selection,
// layout, connectors, exported outlines and node factories.
export const STICKY_COLORS = ['#fde68a', '#bfdbfe', '#bbf7d0', '#fecaca', '#e9d5ff', '#fed7aa', '#fbcfe8', '#cffafe', '#d9f99d', '#e7e5e4'];
export const SHAPE_COLORS = ['#dbeafe', '#dcfce7', '#fef3c7', '#fee2e2', '#ede9fe', '#e0f2fe', '#fce7f3', '#f5f5f4'];
export const TEXT_COLORS = ['#1f1f1f', '#444746', '#0b57d0', '#146c2e', '#b06000', '#b3261e', '#8430ce', '#006a60'];
export const DRAWING_COLORS = ['#1f1f1f', '#444746', '#0b57d0', '#146c2e', '#b06000', '#b3261e', '#8430ce', '#006a60'];
export const DRAWING_STROKE_WIDTHS = [2, 4, 8, 12, 16];
export const DEFAULT_DRAWING_COLOR = DRAWING_COLORS[0];
export const DEFAULT_STROKE_WIDTH = 4;
export const MIN_STROKE_WIDTH = 1;
export const MAX_STROKE_WIDTH = 64;
export const MIN_DRAWING_POINTS = 2;
export const MAX_DRAWING_POINTS = 1000;
export const BOARD_PALETTE = ['#fbfbfd', '#f8fafd', '#f0f4f9', '#e6f4ea', '#fef7e0', '#f3e8fd', '#fce8e6', '#e0f2f1'];
export const DEFAULT_BOARD_BACKGROUND = BOARD_PALETTE[0];
export const TEXT_SIZES = [12, 14, 16, 20, 24, 32];
export const GRID_SIZE = 16;
export const MIN_NODE_SIZE = Object.freeze({ width: 40, height: 30 });
export const DEFAULT_VIEWPORT = { x: 60, y: 40, zoom: 1 };
export const MIN_OVERVIEW_ZOOM = 0.05;
export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 2.2;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const NODE_TYPES = ['sticky', 'shape', 'text', 'image', 'group', 'drawing'];

function newId() {
  return globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `n-${Math.random().toString(36).slice(2)}`;
}

function finiteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function safeColor(value, fallback = '#ffffff') {
  return typeof value === 'string' && HEX_COLOR.test(value) ? value : fallback;
}

export function contrastInk(hex) {
  const value = HEX_COLOR.test(String(hex || '')) ? parseInt(String(hex).slice(1), 16) : 0xffffff;
  const r = (value >> 16) & 255, g = (value >> 8) & 255, b = value & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1f1f1f' : '#ffffff';
}

export function normalizeFontSize(value, fallback = 14) {
  const safeFallback = TEXT_SIZES.includes(fallback) ? fallback : 14;
  if (value === null || value === undefined || value === '') return safeFallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return safeFallback;
  let closest = TEXT_SIZES[0];
  for (const size of TEXT_SIZES) if (Math.abs(size - parsed) < Math.abs(closest - parsed)) closest = size;
  return closest;
}

export function nodeFontSize(node) {
  return normalizeFontSize(node?.fontSize, 14);
}

function clampStrokeWidth(value, fallback = DEFAULT_STROKE_WIDTH) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return clampStrokeWidth(fallback, DEFAULT_STROKE_WIDTH);
  const clamped = Math.max(MIN_STROKE_WIDTH, Math.min(MAX_STROKE_WIDTH, parsed));
  return Math.round(clamped * 10) / 10;
}

export function normalizeStrokeWidth(value, fallback = DEFAULT_STROKE_WIDTH) {
  const safeFallback = clampStrokeWidth(fallback, DEFAULT_STROKE_WIDTH);
  if (value === null || value === undefined || value === '') return safeFallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return safeFallback;
  return clampStrokeWidth(parsed, safeFallback);
}

export function nodeStrokeWidth(node) {
  return normalizeStrokeWidth(node?.strokeWidth, DEFAULT_STROKE_WIDTH);
}

export function nodeAlign(node) {
  if (['left', 'center', 'right'].includes(node?.align)) return node.align;
  return node?.type === 'sticky' || node?.type === 'shape' ? 'center' : 'left';
}

export function nodeInk(node) {
  if (!node) return '#1f1f1f';
  if (node.type === 'sticky' || node.type === 'shape') return contrastInk(node.color);
  if (node.type === 'text') return HEX_COLOR.test(String(node.color || '')) && String(node.color).toLowerCase() !== '#ffffff' ? node.color : '#1f1f1f';
  if (node.type === 'group' || node.type === 'image') return '#444746';
  return '#1f1f1f';
}

export function nodeTextVars(node) {
  return {
    '--canvas-node-font-size': `${nodeFontSize(node)}px`,
    '--canvas-node-font-weight': node?.bold ? '700' : '500',
    '--canvas-node-font-style': node?.italic ? 'italic' : 'normal',
    '--canvas-node-text-align': nodeAlign(node),
    '--canvas-node-ink': nodeInk(node),
  };
}

export function normalizeLinkUrl(value, options = {}) {
  const allowMailto = options.allowMailto !== false;
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2000) return '';
  if (/^mailto:/i.test(trimmed)) return allowMailto && /^mailto:\S+$/i.test(trimmed) ? trimmed : '';
  if (!/^https?:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function normalizeImageUrl(value) {
  const url = normalizeLinkUrl(value, { allowMailto: false });
  return /^https?:\/\//i.test(url) ? url : '';
}

export function screenToWorld(point, viewport) {
  const zoom = finiteNumber(viewport?.zoom, 1) > 0 ? finiteNumber(viewport.zoom, 1) : 1;
  return {
    x: (finiteNumber(point?.x, 0) - finiteNumber(viewport?.x, 0)) / zoom,
    y: (finiteNumber(point?.y, 0) - finiteNumber(viewport?.y, 0)) / zoom,
  };
}

export function worldToScreen(point, viewport) {
  const zoom = finiteNumber(viewport?.zoom, 1) > 0 ? finiteNumber(viewport.zoom, 1) : 1;
  return {
    x: finiteNumber(point?.x, 0) * zoom + finiteNumber(viewport?.x, 0),
    y: finiteNumber(point?.y, 0) * zoom + finiteNumber(viewport?.y, 0),
  };
}

export function zoomViewport(viewport, nextZoom, anchor = { x: 0, y: 0 }) {
  const currentZoom = finiteNumber(viewport?.zoom, 1) > 0 ? finiteNumber(viewport.zoom, 1) : 1;
  const zoom = Math.max(MIN_OVERVIEW_ZOOM, Math.min(MAX_ZOOM, Math.round(finiteNumber(nextZoom, currentZoom) * 100) / 100));
  const currentX = finiteNumber(viewport?.x, DEFAULT_VIEWPORT.x), currentY = finiteNumber(viewport?.y, DEFAULT_VIEWPORT.y);
  const ax = finiteNumber(anchor?.x, 0), ay = finiteNumber(anchor?.y, 0);
  return {
    zoom,
    x: Math.round(ax - (ax - currentX) * (zoom / currentZoom)),
    y: Math.round(ay - (ay - currentY) * (zoom / currentZoom)),
  };
}

export function snapCoordinate(value, grid = GRID_SIZE) {
  const step = finiteNumber(grid, GRID_SIZE) > 0 ? finiteNumber(grid, GRID_SIZE) : GRID_SIZE;
  return Math.round(finiteNumber(value, 0) / step) * step;
}

export function normalizeRect(rect) {
  let x = finiteNumber(rect?.x, 0), y = finiteNumber(rect?.y, 0);
  let w = finiteNumber(rect?.w, 0), h = finiteNumber(rect?.h, 0);
  if (w < 0) { x += w; w = -w; }
  if (h < 0) { y += h; h = -h; }
  return { x, y, w, h };
}

export function rectBetween(a, b) {
  const ax = finiteNumber(a?.x, 0), ay = finiteNumber(a?.y, 0);
  const bx = finiteNumber(b?.x, 0), by = finiteNumber(b?.y, 0);
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}

export function nodesInRect(nodes, rect, options = {}) {
  const list = Array.isArray(nodes) ? nodes : [];
  const bounds = normalizeRect(rect);
  if (bounds.w <= 0 || bounds.h <= 0) return [];
  const includeGroups = options.includeGroups === true;
  const hits = [];
  for (const node of list) {
    if (!node || typeof node.id !== 'string') continue;
    if (!includeGroups && node.type === 'group') continue;
    const x = finiteNumber(node.x, NaN), y = finiteNumber(node.y, NaN);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const w = Math.max(1, finiteNumber(node.w, 1)), h = Math.max(1, finiteNumber(node.h, 1));
    if (x < bounds.x + bounds.w && x + w > bounds.x && y < bounds.y + bounds.h && y + h > bounds.y) hits.push(node.id);
  }
  return hits;
}

export function resizeNodeBox(origin, dx, dy, corner = 'se', minimum = MIN_NODE_SIZE) {
  const minW = Math.max(1, finiteNumber(minimum?.width, MIN_NODE_SIZE.width));
  const minH = Math.max(1, finiteNumber(minimum?.height, MIN_NODE_SIZE.height));
  const x0 = finiteNumber(origin?.x, 0), y0 = finiteNumber(origin?.y, 0);
  const w0 = Math.max(1, finiteNumber(origin?.w, minW)), h0 = Math.max(1, finiteNumber(origin?.h, minH));
  const right = x0 + w0, bottom = y0 + h0;
  if (corner === 'nw') {
    const w = Math.max(minW, Math.round(w0 - finiteNumber(dx, 0)));
    const h = Math.max(minH, Math.round(h0 - finiteNumber(dy, 0)));
    return { x: Math.round(right - w), y: Math.round(bottom - h), w, h };
  }
  if (corner === 'ne') {
    const w = Math.max(minW, Math.round(w0 + finiteNumber(dx, 0)));
    const h = Math.max(minH, Math.round(h0 - finiteNumber(dy, 0)));
    return { x: Math.round(x0), y: Math.round(bottom - h), w, h };
  }
  if (corner === 'sw') {
    const w = Math.max(minW, Math.round(w0 - finiteNumber(dx, 0)));
    const h = Math.max(minH, Math.round(h0 + finiteNumber(dy, 0)));
    return { x: Math.round(right - w), y: Math.round(y0), w, h };
  }
  return {
    x: Math.round(x0), y: Math.round(y0),
    w: Math.max(minW, Math.round(w0 + finiteNumber(dx, 0))),
    h: Math.max(minH, Math.round(h0 + finiteNumber(dy, 0))),
  };
}

export function blankBoard(name) {
  return { title: name, viewport: { ...DEFAULT_VIEWPORT }, nodes: [], edges: [], background: DEFAULT_BOARD_BACKGROUND };
}

export function createBoardNode(type, extra = {}) {
  const base = {
    id: newId(), type, x: 220, y: 180, w: type === 'text' ? 260 : 200, h: type === 'text' ? 80 : 110,
    text: type === 'sticky' ? 'New note' : type === 'text' ? 'Text' : '',
    color: type === 'sticky' ? STICKY_COLORS[0] : type === 'text' ? '#1f1f1f' : '#ffffff', shape: 'rect',
  };
  if (type === 'group') return { ...base, w: 440, h: 300, text: 'Group', color: '#f5f5f7', ...extra };
  if (type === 'image') return { ...base, w: 300, h: 200, itemId: null, ...extra };
  if (type === 'drawing') {
    const drawing = { ...base, w: 180, h: 140, color: DEFAULT_DRAWING_COLOR, strokeWidth: DEFAULT_STROKE_WIDTH, points: [[0.1, 0.5], [0.9, 0.5]], ...extra };
    delete drawing.shape;
    return drawing;
  }
  return { ...base, ...extra };
}

function drawingWorldPoint(point) {
  if (Array.isArray(point)) {
    const x = Number(point[0]), y = Number(point[1]);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }
  if (!point || typeof point !== 'object') return null;
  const x = Number(point.x), y = Number(point.y);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

function unitCoord(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.round(Math.max(0, Math.min(1, parsed)) * 10000) / 10000;
}

function samplePointList(list, limit) {
  if (list.length <= limit) return list;
  if (limit <= 1) return [list[0]];
  const sampled = [];
  for (let index = 0; index < limit; index += 1) {
    const sourceIndex = Math.round((index * (list.length - 1)) / (limit - 1));
    sampled.push(list[sourceIndex]);
  }
  return sampled;
}

function simplifyWorldPoints(points, minDistance = 0.5) {
  if (!points.length) return [];
  const result = [points[0]];
  for (let index = 1; index < points.length; index += 1) {
    const last = result[result.length - 1];
    if (Math.hypot(points[index].x - last.x, points[index].y - last.y) >= minDistance) result.push(points[index]);
  }
  const sourceLast = points[points.length - 1];
  const resultLast = result[result.length - 1];
  if (result.length === 1 || Math.hypot(sourceLast.x - resultLast.x, sourceLast.y - resultLast.y) > 0.0001) result.push(sourceLast);
  return result;
}

export function normalizeDrawingPoints(points, max = MAX_DRAWING_POINTS) {
  if (!Array.isArray(points)) return [];
  const requested = Math.trunc(Number(max));
  const limit = Math.max(MIN_DRAWING_POINTS, Math.min(MAX_DRAWING_POINTS, Number.isFinite(requested) && requested > 0 ? requested : MAX_DRAWING_POINTS));
  const normalized = [];
  for (const point of points) {
    if (!Array.isArray(point) || point.length < 2) continue;
    const x = unitCoord(point[0]);
    const y = unitCoord(point[1]);
    if (x === null || y === null) continue;
    normalized.push([x, y]);
  }
  if (normalized.length < MIN_DRAWING_POINTS) return [];
  return samplePointList(normalized, limit);
}

export function drawingBounds(worldPoints, strokeWidth = DEFAULT_STROKE_WIDTH) {
  const points = (Array.isArray(worldPoints) ? worldPoints : []).map(drawingWorldPoint).filter(Boolean);
  if (!points.length) return null;
  const stroke = normalizeStrokeWidth(strokeWidth, DEFAULT_STROKE_WIDTH);
  const pad = Math.max(4, stroke / 2 + 2);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
  }
  let left = Math.floor(minX - pad), right = Math.ceil(maxX + pad);
  let top = Math.floor(minY - pad), bottom = Math.ceil(maxY + pad);
  if (right - left < MIN_NODE_SIZE.width) {
    const center = (left + right) / 2;
    left = Math.floor(center - MIN_NODE_SIZE.width / 2);
    right = left + MIN_NODE_SIZE.width;
  }
  if (bottom - top < MIN_NODE_SIZE.height) {
    const center = (top + bottom) / 2;
    top = Math.floor(center - MIN_NODE_SIZE.height / 2);
    bottom = top + MIN_NODE_SIZE.height;
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

export function createDrawingNode(worldPoints, options = {}) {
  const source = (Array.isArray(worldPoints) ? worldPoints : []).map(drawingWorldPoint).filter(Boolean);
  if (!source.length) return null;
  const strokeWidth = normalizeStrokeWidth(options.strokeWidth, DEFAULT_STROKE_WIDTH);
  const bounds = drawingBounds(source, strokeWidth);
  if (!bounds) return null;
  const simplified = simplifyWorldPoints(source);
  const points = simplified.map(point => [
    unitCoord((point.x - bounds.x) / bounds.w) ?? 0,
    unitCoord((point.y - bounds.y) / bounds.h) ?? 0,
  ]);
  let normalized = normalizeDrawingPoints(points, options.maxPoints || MAX_DRAWING_POINTS);
  if (normalized.length < MIN_DRAWING_POINTS) {
    const first = points[0] || [unitCoord((source[0].x - bounds.x) / bounds.w) ?? 0.5, unitCoord((source[0].y - bounds.y) / bounds.h) ?? 0.5];
    const single = [first[0] ?? 0.5, first[1] ?? 0.5];
    normalized = [single, [...single]];
  }
  const node = {
    id: typeof options.id === 'string' && options.id ? options.id : newId(),
    type: 'drawing',
    x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h,
    points: normalized,
    color: safeColor(options.color, DEFAULT_DRAWING_COLOR),
    strokeWidth,
  };
  if (typeof options.groupId === 'string' && options.groupId) node.groupId = options.groupId;
  if (Array.isArray(options.votes)) {
    const votes = [...new Set(options.votes.filter(vote => typeof vote === 'string' && vote))].slice(0, 200);
    if (votes.length) node.votes = votes;
  }
  return node;
}

export function drawingWorldPoints(node) {
  const points = normalizeDrawingPoints(node?.points);
  if (!points.length) return [];
  const x = finiteNumber(node?.x, 0), y = finiteNumber(node?.y, 0);
  const w = Math.max(1, finiteNumber(node?.w, 1)), h = Math.max(1, finiteNumber(node?.h, 1));
  return points.map(([px, py]) => ({ x: x + px * w, y: y + py * h }));
}

export function drawingPathData(points, width, height, options = {}) {
  const list = normalizeDrawingPoints(points);
  if (!list.length) return '';
  const w = Math.max(1, finiteNumber(width, 1));
  const h = Math.max(1, finiteNumber(height, 1));
  const offsetX = finiteNumber(options?.offsetX ?? options?.x, 0);
  const offsetY = finiteNumber(options?.offsetY ?? options?.y, 0);
  const round = value => Math.round(value * 100) / 100;
  return list.map(([px, py], index) => `${index === 0 ? 'M' : 'L'} ${round(offsetX + px * w)} ${round(offsetY + py * h)}`).join(' ');
}

export function worldPathData(worldPoints) {
  const list = (Array.isArray(worldPoints) ? worldPoints : []).map(drawingWorldPoint).filter(Boolean);
  if (!list.length) return '';
  const sampled = samplePointList(list, MAX_DRAWING_POINTS);
  const round = value => Math.round(value * 100) / 100;
  const path = sampled.map((point, index) => `${index === 0 ? 'M' : 'L'} ${round(point.x)} ${round(point.y)}`).join(' ');
  if (sampled.length === 1) return `${path} L ${round(sampled[0].x)} ${round(sampled[0].y)}`;
  return path;
}

function distanceToSegment(point, start, end) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq <= 1e-9) return Math.hypot(point.x - start.x, point.y - start.y);
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSq));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

export function drawingHitTest(node, point, options = {}) {
  if (!node || node.type !== 'drawing') return false;
  const target = drawingWorldPoint(point);
  if (!target) return false;
  const world = drawingWorldPoints(node);
  if (!world.length) return false;
  const tolerance = typeof options === 'number' ? options : finiteNumber(options?.tolerance, 10);
  const strokeWidth = normalizeStrokeWidth(node.strokeWidth, DEFAULT_STROKE_WIDTH);
  const limit = Math.max(1, Math.max(0, tolerance) + strokeWidth / 2);
  const x = finiteNumber(node.x, 0), y = finiteNumber(node.y, 0);
  const w = Math.max(1, finiteNumber(node.w, 1)), h = Math.max(1, finiteNumber(node.h, 1));
  if (target.x < x - limit || target.x > x + w + limit || target.y < y - limit || target.y > y + h + limit) return false;
  if (world.length === 1) return Math.hypot(target.x - world[0].x, target.y - world[0].y) <= limit;
  for (let index = 1; index < world.length; index += 1) {
    if (distanceToSegment(target, world[index - 1], world[index]) <= limit) return true;
  }
  return false;
}

export function drawingEraserTarget(nodes, point, options = {}) {
  const list = Array.isArray(nodes) ? nodes : [];
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const node = list[index];
    if (node?.type !== 'drawing') continue;
    if (drawingHitTest(node, point, options)) return node.id;
  }
  return null;
}

export function drawingEraserTargetsAlong(nodes, fromPoint, toPoint, options = {}) {
  const list = Array.isArray(nodes) ? nodes : [];
  const from = drawingWorldPoint(fromPoint);
  if (!from) return [];
  const to = drawingWorldPoint(toPoint) || from;
  const tolerance = typeof options === 'number' ? options : finiteNumber(options?.tolerance, 10);
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.min(256, Math.ceil(distance / Math.max(2, Math.abs(tolerance) || 10))));
  const samples = [];
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    samples.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
  }
  const hits = new Set();
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const node = list[index];
    if (node?.type !== 'drawing' || hits.has(node.id)) continue;
    if (samples.some(sample => drawingHitTest(node, sample, options))) hits.add(node.id);
  }
  return [...hits];
}

export function mindMapTemplate(name) {
  const center = createBoardNode('sticky', { x: 360, y: 240, w: 220, h: 120, text: name, color: '#bfdbfe' });
  const a = createBoardNode('sticky', { x: 80, y: 80, text: 'Main idea', color: '#fde68a' });
  const b = createBoardNode('sticky', { x: 680, y: 90, text: 'Example', color: '#bbf7d0' });
  const c = createBoardNode('sticky', { x: 120, y: 450, text: 'Question', color: '#fecaca' });
  return { ...blankBoard(name), nodes: [center, a, b, c], edges: [
    { id: newId(), from: center.id, to: a.id, label: '' },
    { id: newId(), from: center.id, to: b.id, label: '' },
    { id: newId(), from: center.id, to: c.id, label: '' },
  ] };
}

export function noteGridNodes(options = {}) {
  const rows = Math.max(1, Math.min(8, Math.trunc(Number(options.rows) || 2)));
  const cols = Math.max(1, Math.min(10, Math.trunc(Number(options.cols) || 3)));
  const startX = Number.isFinite(Number(options.startX)) ? Number(options.startX) : 80;
  const startY = Number.isFinite(Number(options.startY)) ? Number(options.startY) : 80;
  const text = String(options.text ?? 'New note').slice(0, 6000);
  const palette = Array.isArray(options.palette) && options.palette.length ? options.palette : STICKY_COLORS;
  const chosen = typeof options.color === 'string' && HEX_COLOR.test(options.color) ? options.color : null;
  const width = 200; const height = 110; const gapX = 28; const gapY = 28;
  const nodes = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col;
      nodes.push(createBoardNode('sticky', {
        x: Math.round(startX + col * (width + gapX)), y: Math.round(startY + row * (height + gapY)), w: width, h: height, text,
        color: chosen || palette[index % palette.length],
      }));
    }
  }
  return nodes;
}

export function noteGridStart(nodes, gap = 80) {
  const list = Array.isArray(nodes) ? nodes.filter(node => Number.isFinite(Number(node?.x)) && Number.isFinite(Number(node?.y))) : [];
  if (!list.length) return { x: 80, y: 80 };
  const minX = Math.min(...list.map(node => Number(node.x)));
  const maxY = Math.max(...list.map(node => Number(node.y) + (Number(node.h) || 0)));
  return { x: Math.round(Math.max(60, minX)), y: Math.round(maxY + gap) };
}

export function brainstormTemplate(name) {
  const frame = createBoardNode('group', { x: 80, y: 80, w: 900, h: 440, text: 'Brainstorm' });
  const notes = noteGridNodes({ rows: 2, cols: 3, startX: 130, startY: 170, text: 'New note' }).map(node => ({ ...node, groupId: frame.id }));
  return { ...blankBoard(name), nodes: [frame, ...notes], edges: [] };
}

export function flowchartTemplate(name) {
  const start = createBoardNode('shape', { x: 100, y: 180, w: 170, h: 100, shape: 'circle', color: '#dcfce7', text: 'Start' });
  const collect = createBoardNode('shape', { x: 370, y: 175, w: 220, h: 110, color: '#dbeafe', text: 'Collect ideas' });
  const decide = createBoardNode('shape', { x: 690, y: 175, w: 220, h: 110, color: '#fde68a', text: 'Enough ideas?' });
  const share = createBoardNode('shape', { x: 1010, y: 180, w: 170, h: 100, shape: 'circle', color: '#fecaca', text: 'Share board' });
  return { ...blankBoard(name), nodes: [start, collect, decide, share], edges: [
    { id: newId(), from: start.id, to: collect.id, label: '', style: 'solid' },
    { id: newId(), from: collect.id, to: decide.id, label: '', style: 'solid' },
    { id: newId(), from: decide.id, to: share.id, label: 'Yes', style: 'solid' },
  ] };
}

export function voteCount(node) {
  if (!Array.isArray(node?.votes)) return 0;
  return new Set(node.votes.filter(vote => typeof vote === 'string' && vote)).size;
}

export function toggleNodeVote(node, uid) {
  const current = Array.isArray(node?.votes) ? [...new Set(node.votes.filter(vote => typeof vote === 'string' && vote))] : [];
  if (!uid) return { ...node, votes: current };
  const votes = current.includes(uid) ? current.filter(vote => vote !== uid) : [...current, uid].slice(-200);
  return { ...node, votes };
}

export function fitViewport(nodes, size, padding = 56, minimumZoom = MIN_ZOOM) {
  const list = Array.isArray(nodes) ? nodes.filter(node => Number.isFinite(Number(node?.x)) && Number.isFinite(Number(node?.y))) : [];
  if (!list.length) return { ...DEFAULT_VIEWPORT };
  const minX = Math.min(...list.map(node => Number(node.x)));
  const minY = Math.min(...list.map(node => Number(node.y)));
  const maxX = Math.max(...list.map(node => Number(node.x) + Math.max(1, Number(node.w) || 1)));
  const maxY = Math.max(...list.map(node => Number(node.y) + Math.max(1, Number(node.h) || 1)));
  const contentW = Math.max(1, maxX - minX); const contentH = Math.max(1, maxY - minY);
  const width = Math.max(160, Number(size?.width) || 900); const height = Math.max(160, Number(size?.height) || 600);
  const pad = Math.max(0, Number(padding) || 0);
  const availableW = Math.max(80, width - pad * 2); const availableH = Math.max(80, height - pad * 2);
  const rawZoom = Math.min(availableW / contentW, availableH / contentH);
  const zoom = Math.max(minimumZoom, Math.min(MAX_ZOOM, Math.floor(rawZoom * 100) / 100));
  const x = Math.round(pad + (availableW - contentW * zoom) / 2 - minX * zoom);
  const y = Math.round(pad + (availableH - contentH * zoom) / 2 - minY * zoom);
  return { x, y, zoom };
}

export function normalizeBoard(content, fallbackTitle = 'Board') {
  const source = content && typeof content === 'object' && !Array.isArray(content) ? content : {};
  const rawNodes = Array.isArray(source.nodes) ? source.nodes : [];
  const nodes = [];
  const seenNodeIds = new Set();
  for (const raw of rawNodes) {
    if (!raw || typeof raw !== 'object' || !NODE_TYPES.includes(raw.type)) continue;
    const type = raw.type;
    const drawingPoints = type === 'drawing' ? normalizeDrawingPoints(raw.points) : null;
    if (type === 'drawing' && !drawingPoints.length) continue;
    let id = typeof raw.id === 'string' && raw.id && raw.id.length <= 100 ? raw.id : newId();
    while (seenNodeIds.has(id)) id = newId();
    seenNodeIds.add(id);
    const defaultWidth = type === 'text' ? 260 : type === 'group' ? 440 : type === 'image' ? 300 : type === 'drawing' ? 180 : 200;
    const defaultHeight = type === 'text' ? 80 : type === 'group' ? 300 : type === 'image' ? 200 : type === 'drawing' ? 140 : 110;
    const defaultColor = type === 'sticky' ? STICKY_COLORS[0] : type === 'text' ? '#1f1f1f' : type === 'group' ? '#f5f5f7' : type === 'drawing' ? DEFAULT_DRAWING_COLOR : '#ffffff';
    const node = {
      ...raw, id, type,
      x: Math.round(finiteNumber(raw.x, 0)), y: Math.round(finiteNumber(raw.y, 0)),
      w: Math.max(1, Math.round(finiteNumber(raw.w, defaultWidth))), h: Math.max(1, Math.round(finiteNumber(raw.h, defaultHeight))),
      text: typeof raw.text === 'string' ? raw.text.slice(0, 6000) : '',
      color: safeColor(raw.color, defaultColor),
    };
    if (type === 'drawing') {
      node.points = drawingPoints;
      node.strokeWidth = normalizeStrokeWidth(raw.strokeWidth, DEFAULT_STROKE_WIDTH);
      delete node.shape;
    } else node.shape = raw.shape === 'circle' ? 'circle' : 'rect';
    if (type === 'image') node.itemId = typeof raw.itemId === 'string' && /^[a-f0-9-]{36}$/i.test(raw.itemId) ? raw.itemId : null;
    else if ('itemId' in raw) delete node.itemId;
    if (typeof raw.groupId === 'string' && raw.groupId && raw.groupId.length <= 100) node.groupId = raw.groupId;
    else if (raw.groupId !== undefined) node.groupId = null;
    if (Array.isArray(raw.votes)) {
      const votes = [...new Set(raw.votes.filter(vote => typeof vote === 'string' && vote && vote.length <= 128))].slice(0, 200);
      if (votes.length || raw.votes.length === 0) node.votes = votes; else delete node.votes;
    } else if (raw.votes !== undefined) delete node.votes;
    if (raw.src !== undefined) {
      const src = normalizeLinkUrl(raw.src, { allowMailto: type !== 'image' });
      if (src) node.src = src; else delete node.src;
    }
    if (raw.fontSize !== undefined) node.fontSize = normalizeFontSize(raw.fontSize, 14);
    if (raw.bold !== undefined) { if (raw.bold === true) node.bold = true; else delete node.bold; }
    if (raw.italic !== undefined) { if (raw.italic === true) node.italic = true; else delete node.italic; }
    if (raw.align !== undefined) { if (['left', 'center', 'right'].includes(raw.align)) node.align = raw.align; else delete node.align; }
    nodes.push(node);
  }
  const groupIds = new Set(nodes.filter(node => node.type === 'group').map(node => node.id));
  for (const node of nodes) {
    if (node.groupId && (!groupIds.has(node.groupId) || node.groupId === node.id)) node.groupId = null;
  }
  const nodeIds = new Set(nodes.map(node => node.id));
  const rawEdges = Array.isArray(source.edges) ? source.edges : [];
  const edges = [];
  const seenEdgeIds = new Set();
  for (const raw of rawEdges) {
    if (!raw || typeof raw !== 'object') continue;
    if (typeof raw.from !== 'string' || typeof raw.to !== 'string' || raw.from === raw.to) continue;
    if (!nodeIds.has(raw.from) || !nodeIds.has(raw.to)) continue;
    let id = typeof raw.id === 'string' && raw.id && raw.id.length <= 100 ? raw.id : newId();
    while (seenEdgeIds.has(id)) id = newId();
    seenEdgeIds.add(id);
    edges.push({
      ...raw, id, from: raw.from, to: raw.to,
      label: typeof raw.label === 'string' ? raw.label.slice(0, 120) : '',
      style: raw.style === 'dashed' ? 'dashed' : 'solid',
    });
  }
  const viewportInput = source.viewport && typeof source.viewport === 'object' && !Array.isArray(source.viewport) ? source.viewport : {};
  const zoomInput = Number(viewportInput.zoom);
  const zoom = Number.isFinite(zoomInput) && zoomInput > 0
    ? Math.max(MIN_OVERVIEW_ZOOM, Math.min(MAX_ZOOM, Math.round(zoomInput * 100) / 100))
    : DEFAULT_VIEWPORT.zoom;
  const title = typeof source.title === 'string' && source.title.trim() ? source.title.slice(0, 200) : String(fallbackTitle || 'Board').slice(0, 200);
  return {
    ...source,
    title,
    background: safeColor(source.background, DEFAULT_BOARD_BACKGROUND),
    nodes,
    edges,
    viewport: {
      x: Math.round(finiteNumber(viewportInput.x, DEFAULT_VIEWPORT.x)),
      y: Math.round(finiteNumber(viewportInput.y, DEFAULT_VIEWPORT.y)),
      zoom,
    },
  };
}

export function deleteEdges(board, ids) {
  const source = board && typeof board === 'object' ? board : { nodes: [], edges: [] };
  const edges = Array.isArray(source.edges) ? source.edges : [];
  const idSet = new Set(Array.isArray(ids) ? ids : [ids]);
  if (!idSet.size) return source;
  const nextEdges = edges.filter(edge => !idSet.has(edge?.id));
  if (nextEdges.length === edges.length) return source;
  return { ...source, edges: nextEdges };
}

export function deleteNodes(board, ids) {
  const source = board && typeof board === 'object' ? board : { nodes: [], edges: [] };
  const nodes = Array.isArray(source.nodes) ? source.nodes : [];
  const edges = Array.isArray(source.edges) ? source.edges : [];
  const idSet = new Set(Array.isArray(ids) ? ids : [ids]);
  if (!idSet.size) return source;
  const remaining = nodes.filter(node => !idSet.has(node?.id));
  if (remaining.length === nodes.length) return source;
  const remainingGroupIds = new Set(remaining.filter(node => node?.type === 'group').map(node => node.id));
  const nextNodes = remaining.map(node => node.groupId && !remainingGroupIds.has(node.groupId) ? { ...node, groupId: null } : node);
  return {
    ...source,
    nodes: nextNodes,
    edges: edges.filter(edge => !idSet.has(edge?.from) && !idSet.has(edge?.to)),
  };
}

export function duplicateNodes(board, ids, options = {}) {
  const source = board && typeof board === 'object' ? board : { nodes: [], edges: [] };
  const nodes = Array.isArray(source.nodes) ? source.nodes : [];
  const edges = Array.isArray(source.edges) ? source.edges : [];
  const idSet = new Set(Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []);
  const selected = nodes.filter(node => idSet.has(node?.id));
  if (!selected.length) return { board: source, nodeIds: [], edgeIds: [] };
  const makeId = typeof options.makeId === 'function' ? options.makeId : newId;
  const dx = finiteNumber(options.offset?.x, 36), dy = finiteNumber(options.offset?.y, 36);
  const idMap = new Map();
  const copies = selected.map(node => {
    const id = makeId();
    idMap.set(node.id, id);
    const copy = { ...node, id, x: Math.round(finiteNumber(node.x, 0) + dx), y: Math.round(finiteNumber(node.y, 0) + dy) };
    if (Array.isArray(node.points)) copy.points = node.points.map(point => (Array.isArray(point) ? [...point] : point));
    delete copy.votes;
    return copy;
  });
  for (const copy of copies) {
    if (copy.groupId && idMap.has(copy.groupId)) copy.groupId = idMap.get(copy.groupId);
  }
  const copiedEdges = edges.filter(edge => idMap.has(edge?.from) && idMap.has(edge?.to)).map(edge => ({
    ...edge, id: makeId(), from: idMap.get(edge.from), to: idMap.get(edge.to),
  }));
  return {
    board: { ...source, nodes: [...nodes, ...copies], edges: [...edges, ...copiedEdges] },
    nodeIds: copies.map(node => node.id),
    edgeIds: copiedEdges.map(edge => edge.id),
  };
}

export function clipboardSnapshot(board, ids) {
  const source = board && typeof board === 'object' ? board : { nodes: [], edges: [] };
  const nodes = Array.isArray(source.nodes) ? source.nodes : [];
  const edges = Array.isArray(source.edges) ? source.edges : [];
  const idSet = new Set(Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []);
  const selected = nodes.filter(node => node && idSet.has(node.id));
  if (!selected.length) return null;
  const selectedIds = new Set(selected.map(node => node.id));
  const snapshotNodes = selected.map(node => {
    const copy = { ...node };
    if (Array.isArray(node.points)) copy.points = node.points.map(point => (Array.isArray(point) ? [...point] : point));
    if (copy.groupId && !selectedIds.has(copy.groupId)) delete copy.groupId;
    return copy;
  });
  const snapshotEdges = edges.filter(edge => edge && selectedIds.has(edge.from) && selectedIds.has(edge.to)).map(edge => ({ ...edge }));
  return { nodes: snapshotNodes, edges: snapshotEdges };
}

export function pasteClipboardNodes(board, snapshot, options = {}) {
  const source = board && typeof board === 'object' ? board : { nodes: [], edges: [] };
  const sourceNodes = Array.isArray(source.nodes) ? source.nodes : [];
  const sourceEdges = Array.isArray(source.edges) ? source.edges : [];
  const snapshotNodes = Array.isArray(snapshot?.nodes) ? snapshot.nodes : [];
  const snapshotEdges = Array.isArray(snapshot?.edges) ? snapshot.edges : [];
  if (!snapshotNodes.length) return { board: source, nodeIds: [], edgeIds: [] };
  const makeId = typeof options.makeId === 'function' ? options.makeId : newId;
  const dx = finiteNumber(options.offset?.x, 36), dy = finiteNumber(options.offset?.y, 36);
  const idMap = new Map();
  const usedIds = new Set(sourceNodes.map(node => node?.id).filter(Boolean));
  const copies = [];
  for (const node of snapshotNodes) {
    if (!node || typeof node !== 'object' || !NODE_TYPES.includes(node.type) || typeof node.id !== 'string' || !node.id) continue;
    if (node.type === 'drawing' && !normalizeDrawingPoints(node.points).length) continue;
    let id = makeId();
    for (let attempt = 0; usedIds.has(id) && attempt < 8; attempt += 1) id = makeId();
    while (!id || usedIds.has(id)) id = newId();
    usedIds.add(id);
    idMap.set(node.id, id);
    const copy = { ...node, id, x: Math.round(finiteNumber(node.x, 0) + dx), y: Math.round(finiteNumber(node.y, 0) + dy) };
    if (Array.isArray(node.points)) copy.points = node.points.map(point => (Array.isArray(point) ? [...point] : point));
    if (node.type === 'drawing') {
      copy.points = normalizeDrawingPoints(node.points);
      copy.color = safeColor(node.color, DEFAULT_DRAWING_COLOR);
      copy.strokeWidth = normalizeStrokeWidth(node.strokeWidth, DEFAULT_STROKE_WIDTH);
    }
    delete copy.votes;
    copies.push(copy);
  }
  if (!copies.length) return { board: source, nodeIds: [], edgeIds: [] };
  for (const copy of copies) {
    if (copy.groupId !== undefined) {
      if (copy.groupId && idMap.has(copy.groupId)) copy.groupId = idMap.get(copy.groupId);
      else if (copy.groupId) delete copy.groupId;
    }
  }
  const copiedEdges = snapshotEdges.filter(edge => idMap.has(edge?.from) && idMap.has(edge?.to)).map(edge => ({
    ...edge, id: makeId(), from: idMap.get(edge.from), to: idMap.get(edge.to),
  }));
  return {
    board: { ...source, nodes: [...sourceNodes, ...copies], edges: [...sourceEdges, ...copiedEdges] },
    nodeIds: copies.map(node => node.id),
    edgeIds: copiedEdges.map(edge => edge.id),
  };
}

export function groupNodes(board, ids, label = 'Group', options = {}) {
  const source = board && typeof board === 'object' ? board : { nodes: [], edges: [] };
  const nodes = Array.isArray(source.nodes) ? source.nodes : [];
  const idSet = new Set(Array.isArray(ids) ? ids : []);
  const children = nodes.filter(node => idSet.has(node?.id) && node.type !== 'group'
    && Number.isFinite(Number(node.x)) && Number.isFinite(Number(node.y)));
  if (children.length < 2) return null;
  const minX = Math.min(...children.map(node => Number(node.x)));
  const minY = Math.min(...children.map(node => Number(node.y)));
  const maxX = Math.max(...children.map(node => Number(node.x) + Math.max(1, finiteNumber(node.w, 1))));
  const maxY = Math.max(...children.map(node => Number(node.y) + Math.max(1, finiteNumber(node.h, 1))));
  const padding = Math.max(0, finiteNumber(options.padding, 24));
  const groupId = typeof options.makeId === 'function' ? options.makeId() : undefined;
  const group = createBoardNode('group', {
    ...(groupId ? { id: groupId } : {}),
    x: Math.round(minX - padding), y: Math.round(minY - padding),
    w: Math.round(maxX - minX + padding * 2), h: Math.round(maxY - minY + padding * 2),
    text: options.label ?? label,
  });
  const childIds = new Set(children.map(node => node.id));
  return {
    groupId: group.id,
    board: {
      ...source,
      nodes: [group, ...nodes.map(node => childIds.has(node.id) ? { ...node, groupId: group.id } : node)],
    },
  };
}

export function ungroupNodes(board, groupId) {
  const source = board && typeof board === 'object' ? board : { nodes: [], edges: [] };
  const nodes = Array.isArray(source.nodes) ? source.nodes : [];
  const group = nodes.find(node => node?.id === groupId && node.type === 'group');
  if (!group) return source;
  return {
    ...source,
    nodes: nodes.filter(node => node.id !== groupId).map(node => node.groupId === groupId ? { ...node, groupId: null } : node),
  };
}

export function reorderNodes(nodes, ids, direction) {
  const list = Array.isArray(nodes) ? nodes : [];
  const idSet = new Set(Array.isArray(ids) ? ids : []);
  if (!idSet.size) return list;
  let next;
  if (direction === 'front') next = [...list.filter(node => !idSet.has(node?.id)), ...list.filter(node => idSet.has(node?.id))];
  else if (direction === 'back') next = [...list.filter(node => idSet.has(node?.id)), ...list.filter(node => !idSet.has(node?.id))];
  else if (direction === 'forward' || direction === 'backward') {
    next = [...list];
    if (direction === 'forward') {
      for (let index = next.length - 2; index >= 0; index -= 1) {
        if (idSet.has(next[index]?.id) && !idSet.has(next[index + 1]?.id)) [next[index], next[index + 1]] = [next[index + 1], next[index]];
      }
    } else {
      for (let index = 1; index < next.length; index += 1) {
        if (idSet.has(next[index]?.id) && !idSet.has(next[index - 1]?.id)) [next[index], next[index - 1]] = [next[index - 1], next[index]];
      }
    }
  } else return list;
  return next.length === list.length && next.every((node, index) => node === list[index]) ? list : next;
}

export function alignNodes(nodes, ids, mode) {
  const list = Array.isArray(nodes) ? nodes : [];
  const idSet = new Set(Array.isArray(ids) ? ids : []);
  const selected = list.filter(node => idSet.has(node?.id)
    && Number.isFinite(Number(node.x)) && Number.isFinite(Number(node.y)));
  if (selected.length < 2) return list;
  const left = Math.min(...selected.map(node => Number(node.x)));
  const right = Math.max(...selected.map(node => Number(node.x) + Math.max(1, finiteNumber(node.w, 1))));
  const top = Math.min(...selected.map(node => Number(node.y)));
  const bottom = Math.max(...selected.map(node => Number(node.y) + Math.max(1, finiteNumber(node.h, 1))));
  let changed = false;
  const next = list.map(node => {
    if (!idSet.has(node?.id) || !Number.isFinite(Number(node.x)) || !Number.isFinite(Number(node.y))) return node;
    const w = Math.max(1, finiteNumber(node.w, 1)), h = Math.max(1, finiteNumber(node.h, 1));
    let x = Number(node.x), y = Number(node.y);
    if (mode === 'left') x = left;
    else if (mode === 'right') x = right - w;
    else if (mode === 'center' || mode === 'centerX') x = (left + right) / 2 - w / 2;
    else if (mode === 'top') y = top;
    else if (mode === 'bottom') y = bottom - h;
    else if (mode === 'middle' || mode === 'centerY') y = (top + bottom) / 2 - h / 2;
    else return node;
    x = Math.round(x); y = Math.round(y);
    if (x === Math.round(Number(node.x)) && y === Math.round(Number(node.y))) return node;
    changed = true;
    return { ...node, x, y };
  });
  return changed ? next : list;
}

export function distributeNodes(nodes, ids, axis = 'x') {
  const list = Array.isArray(nodes) ? nodes : [];
  const idSet = new Set(Array.isArray(ids) ? ids : []);
  const selected = list.filter(node => idSet.has(node?.id)
    && Number.isFinite(Number(node.x)) && Number.isFinite(Number(node.y)));
  if (selected.length < 3) return list;
  const horizontal = axis !== 'y';
  const sized = selected.map(node => {
    const size = Math.max(1, finiteNumber(horizontal ? node.w : node.h, 1));
    const start = Number(horizontal ? node.x : node.y);
    return { node, size, center: start + size / 2 };
  }).sort((a, b) => a.center - b.center || String(a.node.id).localeCompare(String(b.node.id)));
  const first = sized[0], last = sized[sized.length - 1];
  const span = last.center - first.center;
  if (!Number.isFinite(span) || span === 0) return list;
  const step = span / (sized.length - 1);
  const positions = new Map();
  sized.forEach((entry, index) => {
    const center = first.center + step * index;
    const value = Math.round(center - entry.size / 2);
    positions.set(entry.node.id, value);
  });
  let changed = false;
  const next = list.map(node => {
    if (!positions.has(node?.id)) return node;
    const value = positions.get(node.id);
    const key = horizontal ? 'x' : 'y';
    if (Math.round(Number(node[key])) === value) return node;
    changed = true;
    return { ...node, [key]: value };
  });
  return changed ? next : list;
}

export function connectorPoints(fromNode, toNode) {
  if (!fromNode || !toNode) return null;
  const values = [fromNode.x, fromNode.y, fromNode.w, fromNode.h, toNode.x, toNode.y, toNode.w, toNode.h].map(Number);
  if (values.some(value => !Number.isFinite(value))) return null;
  const a = { x: Number(fromNode.x) + Math.max(1, Number(fromNode.w)) / 2, y: Number(fromNode.y) + Math.max(1, Number(fromNode.h)) / 2 };
  const b = { x: Number(toNode.x) + Math.max(1, Number(toNode.w)) / 2, y: Number(toNode.y) + Math.max(1, Number(toNode.h)) / 2 };
  const dx = b.x - a.x, dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance < 0.001) return null;
  const ux = dx / distance, uy = dy / distance;
  const boundary = (node, dirX, dirY) => {
    const rx = Math.max(1, Number(node.w)) / 2, ry = Math.max(1, Number(node.h)) / 2;
    if (node.type === 'shape' && node.shape === 'circle') {
      const denominator = Math.sqrt((dirX / rx) ** 2 + (dirY / ry) ** 2);
      return denominator > 0 ? 1 / denominator : 0;
    }
    const tx = Math.abs(dirX) > 1e-9 ? rx / Math.abs(dirX) : Infinity;
    const ty = Math.abs(dirY) > 1e-9 ? ry / Math.abs(dirY) : Infinity;
    return Math.min(tx, ty);
  };
  const startDistance = boundary(fromNode, ux, uy);
  const endDistance = boundary(toNode, -ux, -uy);
  const round = value => Math.round(value * 10) / 10;
  const x1 = round(a.x + ux * startDistance), y1 = round(a.y + uy * startDistance);
  const x2 = round(b.x - ux * endDistance), y2 = round(b.y - uy * endDistance);
  return { x1, y1, x2, y2, mx: round((x1 + x2) / 2), my: round((y1 + y2) / 2) };
}

export function boardFrames(board) {
  const nodes = Array.isArray(board?.nodes) ? board.nodes : [];
  return nodes.filter(node => node?.type === 'group').map(frame => {
    const children = nodes.filter(node => node.id !== frame.id && node.groupId === frame.id);
    let minX = finiteNumber(frame.x, 0), minY = finiteNumber(frame.y, 0);
    let maxX = minX + Math.max(1, finiteNumber(frame.w, 1)), maxY = minY + Math.max(1, finiteNumber(frame.h, 1));
    for (const child of children) {
      const cx = Number(child.x), cy = Number(child.y);
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
      minX = Math.min(minX, cx); minY = Math.min(minY, cy);
      maxX = Math.max(maxX, cx + Math.max(1, finiteNumber(child.w, 1)));
      maxY = Math.max(maxY, cy + Math.max(1, finiteNumber(child.h, 1)));
    }
    return {
      id: frame.id, text: frame.text || '', node: frame, children, childIds: children.map(child => child.id),
      bounds: { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) },
    };
  });
}

export function boardBackground(board, fallback = DEFAULT_BOARD_BACKGROUND) {
  return safeColor(board?.background, fallback);
}

export function initialsForName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function escapeXml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function nodeTextLines(node, maxLines = 12, maxChars = 60) {
  return String(node?.text || '').split(/\r?\n/).slice(0, maxLines).map(line => line.slice(0, maxChars));
}

export function boardToSvg(board, options = {}) {
  const data = normalizeBoard(board, options?.title || 'Board');
  const background = boardBackground(data);
  const nodes = data.nodes;
  const hasNodes = nodes.length > 0;
  const minX = hasNodes ? Math.min(...nodes.map(node => node.x)) : 0;
  const minY = hasNodes ? Math.min(...nodes.map(node => node.y)) : 0;
  const maxX = hasNodes ? Math.max(...nodes.map(node => node.x + node.w)) : 1200;
  const maxY = hasNodes ? Math.max(...nodes.map(node => node.y + node.h)) : 800;
  const pad = 60;
  const vbX = hasNodes ? minX - pad : 0;
  const vbY = hasNodes ? minY - pad : 0;
  const width = Math.max(320, maxX - minX + (hasNodes ? pad * 2 : 0));
  const height = Math.max(240, maxY - minY + (hasNodes ? pad * 2 : 0));
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const edges = data.edges.map(edge => {
    const a = nodeById.get(edge.from), b = nodeById.get(edge.to);
    const points = connectorPoints(a, b);
    if (!points) return '';
    const dash = edge.style === 'dashed' ? 'stroke-dasharray="8 6" ' : '';
    const label = edge.label
      ? `<text x="${points.mx}" y="${points.my - 8}" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="600" fill="#1f1f1f" stroke="${escapeXml(background)}" stroke-width="4" paint-order="stroke">${escapeXml(edge.label)}</text>`
      : '';
    return `<line x1="${points.x1}" y1="${points.y1}" x2="${points.x2}" y2="${points.y2}" stroke="#5f6368" stroke-width="2" stroke-linecap="round" ${dash}marker-end="url(#canvas-arrow)" />${label}`;
  }).join('');
  const renderNodeText = node => {
    const fontSize = nodeFontSize(node);
    const lineHeight = Math.round(fontSize * 1.35);
    const lines = nodeTextLines(node);
    if (!lines.some(line => line.trim())) return '';
    const align = nodeAlign(node);
    const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
    const ink = nodeInk(node);
    const centered = node.type === 'sticky' || node.type === 'shape';
    const x = centered ? node.x + node.w / 2 : anchor === 'middle' ? node.x + node.w / 2 : anchor === 'end' ? node.x + node.w - 10 : node.x + 10;
    const startY = centered ? node.y + (node.h - lines.length * lineHeight) / 2 + fontSize : node.y + fontSize + 8;
    const weight = node.bold ? '700' : '500';
    const style = node.italic ? ' font-style="italic"' : '';
    return lines.map((line, index) => line.trim()
      ? `<text x="${Math.round(x)}" y="${Math.round(startY + index * lineHeight)}" text-anchor="${anchor}" font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="${weight}"${style} fill="${escapeXml(ink)}">${escapeXml(line)}</text>`
      : '').join('');
  };
  const orderedNodes = [...nodes.filter(node => node.type === 'group'), ...nodes.filter(node => node.type !== 'group')];
  const shapes = orderedNodes.map(node => {
    const votes = voteCount(node);
    const badge = votes > 0
      ? `<g><rect x="${node.x + node.w - 34}" y="${node.y - 10}" width="34" height="22" rx="11" fill="#1a73e8" /><text x="${node.x + node.w - 17}" y="${node.y + 5}" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="700" fill="#ffffff">${votes}</text></g>`
      : '';
    if (node.type === 'group') {
      return `<g><rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="18" fill="#f5f5f7" fill-opacity="0.65" stroke="#bdc1c6" stroke-width="1.5" stroke-dasharray="7 5" /><text x="${node.x + 14}" y="${node.y + 26}" font-family="Arial, sans-serif" font-size="13" font-weight="700" fill="#5f6368">${escapeXml((node.text || 'Frame').slice(0, 60))}</text></g>`;
    }
    if (node.type === 'drawing') {
      const pathData = drawingPathData(node.points, node.w, node.h, { offsetX: node.x, offsetY: node.y });
      if (!pathData) return '';
      const stroke = normalizeStrokeWidth(node.strokeWidth, DEFAULT_STROKE_WIDTH);
      return `<g><path d="${pathData}" fill="none" stroke="${escapeXml(node.color)}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" />${badge}</g>`;
    }
    if (node.type === 'image') {
      if (node.src) return `<g><rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="14" fill="#f1f3f4" stroke="#c4c7c5" /><image href="${escapeXml(node.src)}" x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" preserveAspectRatio="xMidYMid meet" />${badge}</g>`;
      return `<g><rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="14" fill="#f1f3f4" stroke="#c4c7c5" /><text x="${Math.round(node.x + node.w / 2)}" y="${Math.round(node.y + node.h / 2)}" text-anchor="middle" font-family="Arial, sans-serif" font-size="14" fill="#5f6368">Image</text>${badge}</g>`;
    }
    if (node.type === 'shape') {
      const fill = escapeXml(node.color);
      const shape = node.shape === 'circle'
        ? `<ellipse cx="${node.x + node.w / 2}" cy="${node.y + node.h / 2}" rx="${node.w / 2}" ry="${node.h / 2}" fill="${fill}" stroke="#c4c7c5" stroke-width="1.5" />`
        : `<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="18" fill="${fill}" stroke="#c4c7c5" stroke-width="1.5" />`;
      return `<g>${shape}${renderNodeText(node)}${badge}</g>`;
    }
    if (node.type === 'text') return `<g>${renderNodeText(node)}${badge}</g>`;
    return `<g><rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="12" fill="${escapeXml(node.color)}" stroke="#00000022" /><path d="M ${node.x + node.w - 22} ${node.y} L ${node.x + node.w} ${node.y} L ${node.x + node.w} ${node.y + 22} Z" fill="#00000014" />${renderNodeText(node)}${badge}</g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width)}" height="${Math.round(height)}" viewBox="${vbX} ${vbY} ${width} ${height}"><defs><marker id="canvas-arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#5f6368" /></marker></defs><rect x="${vbX}" y="${vbY}" width="${width}" height="${height}" fill="${escapeXml(background)}" />${edges}${shapes}</svg>`;
}

export function boardToMarkdown(board, options = {}) {
  const data = normalizeBoard(board, options?.title || 'Board');
  const title = String(options?.title || data.title || 'Board').replace(/\r?\n/g, ' ').trim() || 'Board';
  const drawingLabel = typeof options?.drawingLabel === 'string' && options.drawingLabel.trim() ? options.drawingLabel.trim() : 'Drawing';
  const lines = [`# ${title}`, ''];
  const nodeById = new Map(data.nodes.map(node => [node.id, node]));
  const describe = node => {
    const text = String(node?.text || '').trim().replace(/\r?\n/g, ' / ');
    const base = text || (node?.type === 'drawing' ? drawingLabel : node?.type || 'Object');
    const votes = voteCount(node);
    return votes > 0 ? `${base} (${votes})` : base;
  };
  const frames = boardFrames(data);
  const grouped = new Set();
  for (const frame of frames) {
    for (const id of frame.childIds) grouped.add(id);
    lines.push(`## ${String(frame.text || 'Frame').trim() || 'Frame'}`);
    for (const child of frame.children) lines.push(`- ${describe(child)}`);
    if (!frame.children.length) lines.push('-');
    lines.push('');
  }
  const ungrouped = data.nodes.filter(node => node.type !== 'group' && !grouped.has(node.id));
  if (ungrouped.length || !frames.length) {
    lines.push('## Objects');
    if (!ungrouped.length) lines.push('-');
    for (const node of ungrouped) lines.push(`- ${describe(node)}`);
    lines.push('');
  }
  if (data.edges.length) {
    lines.push('## Connectors');
    for (const edge of data.edges) {
      const from = describe(nodeById.get(edge.from));
      const to = describe(nodeById.get(edge.to));
      const label = edge.label ? ` (${edge.label})` : '';
      lines.push(`- ${from} -> ${to}${label}${edge.style === 'dashed' ? ' [dashed]' : ''}`);
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd() + '\n';
}
