// Pure presentation helpers for Visionary Slides: layouts, themes, motion,
// tables, hidden-slide presenting, charts, duplication and exports.
export const SLIDE_WIDTH = 1280;
export const SLIDE_HEIGHT = 720;

export const SLIDE_THEMES = [
  { id: 'light', label: 'Light', background: '#ffffff', foreground: '#1d1d1f', accent: '#0071e3', surface: '#f5f5f7', font: 'system' },
  { id: 'dark', label: 'Dark', background: '#111113', foreground: '#f5f5f7', accent: '#64a8ff', surface: '#1c1c1e', font: 'system' },
  { id: 'warm', label: 'Warm', background: '#fbf7ef', foreground: '#3a2c20', accent: '#b45309', surface: '#f2e8d8', font: 'system' },
  { id: 'editorial', label: 'Editorial', background: '#f7f3ec', foreground: '#2b2520', accent: '#a44a2a', surface: '#ebe2d4', font: 'serif' },
  { id: 'ocean', label: 'Ocean', background: '#0a1b2a', foreground: '#e8f3ff', accent: '#4cc9f0', surface: '#12293d', font: 'system' },
  { id: 'forest', label: 'Forest', background: '#0f1f17', foreground: '#eef7f0', accent: '#58c27d', surface: '#182d22', font: 'rounded' },
  { id: 'berry', label: 'Berry', background: '#1b1024', foreground: '#fbf1ff', accent: '#d48cff', surface: '#2a1838', font: 'rounded' },
  { id: 'slate', label: 'Slate', background: '#f1f3f5', foreground: '#15181c', accent: '#0f766e', surface: '#e2e7eb', font: 'mono' },
];
export const LEGACY_THEME_FONTS = ['system', 'serif'];
export const SLIDE_THEME_FONTS = [
  { id: 'system', label: 'System sans' },
  { id: 'serif', label: 'Editorial serif' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'mono', label: 'Monospace' },
];
export function themeFor(theme) {
  const base = SLIDE_THEMES.find(row => row.id === theme?.id) || (theme ? { ...SLIDE_THEMES[0], ...theme } : SLIDE_THEMES[0]);
  return { ...SLIDE_THEMES[0], ...base, ...(theme && typeof theme === 'object' ? theme : {}) };
}
export function fontFamilyFor(font) {
  if (font === 'serif') return 'Georgia, "Iowan Old Style", "Times New Roman", serif';
  if (font === 'rounded') return '"SF Pro Rounded", ui-rounded, "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif';
  if (font === 'mono') return '"SF Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  return undefined;
}
export function themeFontFamily(theme) { return fontFamilyFor(theme?.font); }
function safeHex(value, fallback) { return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : fallback; }
export function customThemeFrom(input, fallback = SLIDE_THEMES[0]) {
  const base = themeFor(fallback);
  const value = input && typeof input === 'object' ? input : {};
  const font = SLIDE_THEME_FONTS.some(row => row.id === value.font) ? value.font : (base.font || 'system');
  const label = typeof value.label === 'string' && value.label.trim() ? value.label.trim().slice(0, 60) : 'Custom';
  const id = typeof value.id === 'string' && value.id.trim() ? value.id.trim().slice(0, 40) : `custom-${slugify(label) || 'theme'}`;
  return {
    id, label, font,
    background: safeHex(value.background, base.background || '#ffffff'),
    foreground: safeHex(value.foreground, base.foreground || '#1d1d1f'),
    accent: safeHex(value.accent, base.accent || '#0071e3'),
    surface: safeHex(value.surface, base.surface || '#f5f5f7'),
  };
}
function slugify(value) { return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
export function normalizeCustomThemes(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const rows = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object' || rows.length >= 8) continue;
    const theme = customThemeFrom(entry);
    if (seen.has(theme.id)) continue;
    seen.add(theme.id); rows.push(theme);
  }
  return rows;
}
export function recolorDeckForTheme(deck, nextThemeInput) {
  if (!deck) return deck;
  const oldTheme = themeFor(deck.theme);
  const nextTheme = themeFor(nextThemeInput);
  const slides = (deck.slides || []).map(slide => ({
    ...slide, background: nextTheme.background,
    elements: (slide.elements || []).map(el => {
      if (el.type === 'text') return { ...el, color: nextTheme.foreground };
      if (el.type === 'table') return {
        ...el, color: nextTheme.foreground, headerFill: nextTheme.foreground,
        ...(el.fill === '#ffffff' || el.fill === oldTheme.background || el.fill === oldTheme.surface ? { fill: nextTheme.id === 'light' ? '#ffffff' : (nextTheme.surface || nextTheme.background) } : {}),
      };
      if ((el.type === 'shape' || el.type === 'line' || el.type === 'chart') && (!el.fill || el.fill === oldTheme.accent || el.fill === '#0071e3')) return { ...el, fill: nextTheme.accent };
      return el;
    }),
  }));
  return { ...deck, theme: { ...nextTheme }, slides };
}

export function visibleSlideIndexes(slides) {
  return (slides || []).map((slide, index) => slide?.hidden ? null : index).filter(index => index !== null);
}
export function hasVisibleSlides(slides) { return visibleSlideIndexes(slides).length > 0; }
export function presentStartIndex(slides, activeIndex) {
  const visible = visibleSlideIndexes(slides);
  if (!visible.length) return null;
  return visible.includes(activeIndex) ? activeIndex : visible[0];
}
export function stepPresentIndex(slides, current, direction) {
  const visible = visibleSlideIndexes(slides);
  if (!visible.length) return current;
  const position = visible.indexOf(current);
  if (position < 0) return visible[0];
  return visible[Math.min(visible.length - 1, Math.max(0, position + direction))];
}
export function presentPosition(slides, current) {
  const visible = visibleSlideIndexes(slides);
  const position = visible.indexOf(current);
  return { index: position < 0 ? 0 : position + 1, total: visible.length };
}
export function slideShowsNumber(deck, slide) {
  if (!slide) return false;
  if (slide.slideNumber === true) return true;
  if (slide.slideNumber === false) return false;
  return deck?.slideNumbers === true;
}
export const SLIDE_VIEW_MODES = ['filmstrip', 'grid'];
export function normalizeSlideViewMode(value) {
  return SLIDE_VIEW_MODES.includes(value) ? value : 'filmstrip';
}
export function stepSlideZoom(current, direction, levels = ['fit', 50, 75, 100, 125, 150]) {
  const list = Array.isArray(levels) && levels.length ? levels : ['fit'];
  const index = list.findIndex(level => String(level) === String(current));
  if (index < 0) return current;
  const delta = direction === 'in' || direction === 1 || direction === '+' ? 1 : direction === 'out' || direction === -1 || direction === '-' ? -1 : 0;
  if (!delta) return list[index];
  return list[Math.max(0, Math.min(list.length - 1, index + delta))];
}
export function nextVisibleSlideIndex(slides, current) {
  const visible = visibleSlideIndexes(slides);
  if (!visible.length) return current;
  const position = visible.indexOf(current);
  if (position < 0 || position >= visible.length - 1) return current;
  return visible[position + 1];
}
export function formatElapsed(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(safe / 60), rest = safe % 60;
  return String(minutes).padStart(2, '0') + ':' + String(rest).padStart(2, '0');
}

export function cloneSlideData(slide) {
  return {
    ...(slide || {}),
    id: crypto.randomUUID(),
    hidden: Boolean(slide?.hidden),
    notes: slide?.notes || '',
    elements: (slide?.elements || []).map(el => ({ ...el, id: crypto.randomUUID() })),
  };
}
export function duplicateElementData(el, offset = 24, maxWidth = SLIDE_WIDTH, maxHeight = SLIDE_HEIGHT) {
  return {
    ...(el || {}),
    id: crypto.randomUUID(),
    x: Math.max(0, Math.min(maxWidth - 40, (el?.x || 0) + offset)),
    y: Math.max(0, Math.min(maxHeight - 30, (el?.y || 0) + offset)),
  };
}

const BASE_SHAPE_OPTIONS = [
  { id: 'rect', label: 'Rectangle' }, { id: 'pill', label: 'Rounded rectangle' }, { id: 'circle', label: 'Circle' }, { id: 'ellipse', label: 'Ellipse' },
  { id: 'line', label: 'Line' }, { id: 'triangle', label: 'Triangle' }, { id: 'star', label: 'Star' }, { id: 'diamond', label: 'Diamond' },
  { id: 'hexagon', label: 'Hexagon' }, { id: 'pentagon', label: 'Pentagon' }, { id: 'parallelogram', label: 'Parallelogram' },
  { id: 'trapezoid', label: 'Trapezoid' }, { id: 'arrowRight', label: 'Right arrow' }, { id: 'arrowLeft', label: 'Left arrow' },
  { id: 'chevron', label: 'Chevron' }, { id: 'cross', label: 'Cross' }, { id: 'heart', label: 'Heart' }, { id: 'speech', label: 'Speech bubble' },
];
// Extra Google Slides-style shapes persist with an allowed base shape plus a
// `shapeVariant` field so older servers (which only validate the base enum)
// accept the deck and older clients still render a sensible fallback shape.
export const SHAPE_VARIANT_OPTIONS = [
  { id: 'rightTriangle', label: 'Right triangle', base: 'triangle' },
  { id: 'star4', label: '4-point star', base: 'star' }, { id: 'star6', label: '6-point star', base: 'star' },
  { id: 'star8', label: '8-point star', base: 'star' }, { id: 'star12', label: '12-point star', base: 'star' },
  { id: 'arrowDouble', label: 'Double arrow', base: 'arrowRight' }, { id: 'arrowUp', label: 'Up arrow', base: 'arrowRight' },
  { id: 'arrowDown', label: 'Down arrow', base: 'arrowRight' }, { id: 'arrowLeftRight', label: 'Left-right arrow', base: 'arrowRight' },
  { id: 'arrowBent', label: 'Bent arrow', base: 'arrowRight' }, { id: 'arrowUTurn', label: 'U-turn arrow', base: 'arrowRight' },
  { id: 'calloutRound', label: 'Rounded callout', base: 'speech' }, { id: 'calloutOval', label: 'Oval callout', base: 'speech' },
  { id: 'calloutCloud', label: 'Cloud callout', base: 'speech' },
  { id: 'octagon', label: 'Octagon', base: 'hexagon' }, { id: 'cloud', label: 'Cloud', base: 'rect' },
  { id: 'lightning', label: 'Lightning bolt', base: 'rect' }, { id: 'sun', label: 'Sun', base: 'circle' },
  { id: 'moon', label: 'Moon', base: 'circle' }, { id: 'donut', label: 'Donut', base: 'circle' },
  { id: 'teardrop', label: 'Teardrop', base: 'circle' }, { id: 'frame', label: 'Frame', base: 'rect' },
];
export const SLIDE_SHAPE_OPTIONS = [...BASE_SHAPE_OPTIONS, ...SHAPE_VARIANT_OPTIONS];
export const LEGACY_SHAPES = ['rect', 'pill', 'circle', 'line', 'triangle', 'star'];
export const SLIDE_LINE_PATHS = [
  { id: 'straight', label: 'Straight' }, { id: 'elbow', label: 'Elbow' }, { id: 'curved', label: 'Curved' },
];
export const SLIDE_ARROWS = [
  { id: 'none', label: 'None' }, { id: 'triangle', label: 'Arrow' }, { id: 'open', label: 'Open arrow' },
  { id: 'circle', label: 'Circle' }, { id: 'diamond', label: 'Diamond' }, { id: 'square', label: 'Square' },
];
export function shapeOptions() { return SLIDE_SHAPE_OPTIONS.map(shape => shape.id); }
export function shapeOptionForId(id) { return SLIDE_SHAPE_OPTIONS.find(shape => shape.id === id) || null; }
export function shapeBaseFor(id) { const option = shapeOptionForId(id); return option?.base || option?.id || 'rect'; }
export function shapeVariantFor(id) { const option = shapeOptionForId(id); return option?.base ? id : undefined; }
export function effectiveShapeId(el) { return el?.shapeVariant || el?.shape || 'rect'; }
export function shapeElementPatch(id) {
  const option = shapeOptionForId(id);
  if (!option) return { shape: 'rect', shapeVariant: undefined };
  return option.base ? { shape: option.base, shapeVariant: option.id } : { shape: option.id, shapeVariant: undefined };
}
export function normalizeLinePath(value) { return SLIDE_LINE_PATHS.some(row => row.id === value) ? value : 'straight'; }
export function normalizeArrow(value) { return SLIDE_ARROWS.some(row => row.id === value) ? value : 'none'; }

function starPolygonPoints(points, innerRatio = 0.4) {
  const rows = [];
  for (let index = 0; index < points * 2; index += 1) {
    const radius = index % 2 === 0 ? 50 : 50 * innerRatio;
    const angle = (-Math.PI / 2) + (index * Math.PI) / points;
    const x = 50 + radius * Math.cos(angle), y = 50 + radius * Math.sin(angle);
    rows.push(`${x.toFixed(1)}% ${y.toFixed(1)}%`);
  }
  return rows.join(', ');
}
const SHAPE_POINTS = {
  triangle: '50% 0%, 100% 100%, 0% 100%',
  rightTriangle: '0% 0%, 0% 100%, 100% 100%',
  star: '50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%',
  star4: starPolygonPoints(4, 0.4), star6: starPolygonPoints(6, 0.46), star8: starPolygonPoints(8, 0.5), star12: starPolygonPoints(12, 0.56),
  diamond: '50% 0%, 100% 50%, 50% 100%, 0% 50%',
  hexagon: '25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%',
  octagon: '30% 0%, 70% 0%, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0% 70%, 0% 30%',
  pentagon: '50% 0%, 100% 38%, 82% 100%, 18% 100%, 0% 38%',
  parallelogram: '22% 0%, 100% 0%, 78% 100%, 0% 100%',
  trapezoid: '22% 0%, 78% 0%, 100% 100%, 0% 100%',
  arrowRight: '0% 30%, 68% 30%, 68% 0%, 100% 50%, 68% 100%, 68% 70%, 0% 70%',
  arrowLeft: '100% 30%, 32% 30%, 32% 0%, 0% 50%, 32% 100%, 32% 70%, 100% 70%',
  arrowDouble: '0% 50%, 22% 16%, 22% 38%, 78% 38%, 78% 16%, 100% 50%, 78% 84%, 78% 62%, 22% 62%, 22% 84%',
  arrowUp: '50% 0%, 88% 42%, 64% 42%, 64% 100%, 36% 100%, 36% 42%, 12% 42%',
  arrowDown: '50% 100%, 88% 58%, 64% 58%, 64% 0%, 36% 0%, 36% 58%, 12% 58%',
  arrowLeftRight: '0% 50%, 22% 16%, 22% 38%, 78% 38%, 78% 16%, 100% 50%, 78% 84%, 78% 62%, 22% 62%, 22% 84%',
  arrowBent: '0% 100%, 0% 32%, 56% 32%, 56% 0%, 100% 50%, 56% 100%, 56% 62%, 30% 62%, 30% 100%',
  arrowUTurn: '100% 50%, 72% 82%, 72% 58%, 38% 58%, 38% 100%, 0% 100%, 0% 24%, 46% 24%, 46% 18%, 72% 18%, 72% 32%, 100% 32%',
  chevron: '0% 0%, 76% 0%, 100% 50%, 76% 100%, 0% 100%, 24% 50%',
  cross: '35% 0%, 65% 0%, 65% 35%, 100% 35%, 100% 65%, 65% 65%, 65% 100%, 35% 100%, 35% 65%, 0% 65%, 0% 35%, 35% 35%',
  speech: '0% 0%, 100% 0%, 100% 78%, 68% 78%, 80% 100%, 52% 78%, 0% 78%',
  lightning: '58% 0%, 14% 56%, 44% 56%, 34% 100%, 88% 42%, 57% 42%, 72% 0%',
  sun: starPolygonPoints(12, 0.72),
};
const SHAPE_PATHS = {
  heart: 'M 50 92 C 20 72 4 52 4 32 C 4 14 18 4 32 4 C 42 4 48 10 50 18 C 52 10 58 4 68 4 C 82 4 96 14 96 32 C 96 52 80 72 50 92 Z',
  calloutRound: 'M 10 8 H 90 Q 96 8 96 14 V 66 Q 96 72 90 72 H 58 L 74 94 L 46 72 H 10 Q 4 72 4 66 V 14 Q 4 8 10 8 Z',
  calloutOval: 'M 50 8 C 76 8 96 24 96 44 C 96 64 76 78 52 78 L 68 96 L 40 78 C 20 76 4 62 4 44 C 4 24 24 8 50 8 Z',
  calloutCloud: 'M 25 74 C 10 74 2 63 5 51 C 7 41 16 35 26 35 C 29 22 42 13 56 15 C 66 17 74 25 77 35 C 90 33 98 42 97 54 C 96 65 87 74 73 74 L 82 94 L 52 75 Z',
  cloud: 'M 25 75 C 10 75 2 64 5 52 C 7 42 16 36 26 36 C 29 22 42 14 56 16 C 66 18 74 26 77 36 C 90 34 98 43 97 55 C 96 66 87 75 73 75 Z',
  moon: 'M 64 6 C 40 12 22 32 22 55 C 22 78 42 96 66 94 C 80 93 92 85 97 72 C 83 78 65 74 55 62 C 45 50 47 32 61 20 C 65 16 66 10 64 6 Z',
  donut: 'M 50 4 A 46 46 0 1 0 50.1 4 Z M 50 28 A 22 22 0 1 0 50.1 28 Z',
  teardrop: 'M 50 4 C 50 4 86 40 86 62 C 86 82 70 96 50 96 C 30 96 14 82 14 62 C 14 40 50 4 50 4 Z',
  frame: 'M 2 2 H 98 V 98 H 2 Z M 16 16 H 84 V 84 H 16 Z',
};
export function shapeSvgPoints(kind) { return SHAPE_POINTS[kind] ? SHAPE_POINTS[kind].replace(/%/g, '') : ''; }
export function shapeSvgPath(kind) { return SHAPE_PATHS[kind] || ''; }
export function shapeFillRule(kind) { return kind === 'donut' || kind === 'frame' ? 'evenodd' : undefined; }
export function shapeClipPath(kind) {
  if (SHAPE_POINTS[kind]) return `polygon(${SHAPE_POINTS[kind]})`;
  if (SHAPE_PATHS[kind]) return `path("${SHAPE_PATHS[kind]}")`;
  return undefined;
}
export function shapeRadius(kind) {
  if (kind === 'circle' || kind === 'ellipse') return '50%';
  if (kind === 'pill') return '999px';
  if (SHAPE_POINTS[kind] || SHAPE_PATHS[kind] || kind === 'line') return '0';
  return '18px';
}
export function lineGeometry(linePath) {
  const path = normalizeLinePath(linePath);
  if (path === 'elbow') return { d: 'M 2 50 H 50 V 14 H 98', start: { x: 2, y: 50, dx: 1, dy: 0 }, end: { x: 98, y: 14, dx: 1, dy: 0 } };
  if (path === 'curved') return { d: 'M 2 50 C 30 2 70 98 98 50', start: { x: 2, y: 50, dx: 1, dy: 0 }, end: { x: 98, y: 50, dx: 1, dy: 0 } };
  return { d: 'M 2 50 L 98 50', start: { x: 2, y: 50, dx: 1, dy: 0 }, end: { x: 98, y: 50, dx: 1, dy: 0 } };
}
export function arrowheadPoints(kind, endpoint, size = 10) {
  const arrow = normalizeArrow(kind);
  if (arrow === 'none' || !endpoint) return '';
  const { x, y, dx, dy } = endpoint;
  const length = Math.hypot(dx, dy) || 1, ux = dx / length, uy = dy / length;
  const hx = x - ux * size, hy = y - uy * size, px = -uy, py = ux;
  if (arrow === 'triangle' || arrow === 'open') {
    const leftX = (hx + px * size * 0.55).toFixed(2), leftY = (hy + py * size * 0.55).toFixed(2);
    const rightX = (hx - px * size * 0.55).toFixed(2), rightY = (hy - py * size * 0.55).toFixed(2);
    const tipX = (x - ux * 2).toFixed(2), tipY = (y - uy * 2).toFixed(2);
    return arrow === 'open' ? `${leftX},${leftY} ${tipX},${tipY} ${rightX},${rightY}` : `${tipX},${tipY} ${leftX},${leftY} ${rightX},${rightY}`;
  }
  const cx = (x - ux * size * 0.55).toFixed(2), cy = (y - uy * size * 0.55).toFixed(2);
  if (arrow === 'diamond') return `${(x - ux * 2).toFixed(2)},${(y - uy * 2).toFixed(2)} ${(Number(cx) + px * size * 0.5).toFixed(2)},${(Number(cy) + py * size * 0.5).toFixed(2)} ${(x - ux * size * 1.15).toFixed(2)},${(y - uy * size * 1.15).toFixed(2)} ${(Number(cx) - px * size * 0.5).toFixed(2)},${(Number(cy) - py * size * 0.5).toFixed(2)}`;
  if (arrow === 'square') {
    const corners = [];
    for (const along of [0.15, 1.15]) for (const side of [-0.5, 0.5]) {
      const bx = x - ux * size * along + px * size * side, by = y - uy * size * along + py * size * side;
      corners.push(`${bx.toFixed(2)},${by.toFixed(2)}`);
    }
    return `${corners[0]} ${corners[2]} ${corners[3]} ${corners[1]}`;
  }
  if (arrow === 'circle') {
    const parts = [];
    for (let index = 0; index < 10; index += 1) {
      const angle = (index * Math.PI * 2) / 10;
      parts.push(`${(Number(cx) + Math.cos(angle) * size * 0.52).toFixed(2)},${(Number(cy) + Math.sin(angle) * size * 0.52).toFixed(2)}`);
    }
    return parts.join(' ');
  }
  return '';
}

export const CHART_TYPE_OPTIONS = [
  { id: 'bar', label: 'Column chart' }, { id: 'horizontalBar', label: 'Bar chart' }, { id: 'line', label: 'Line chart' },
  { id: 'area', label: 'Area chart' }, { id: 'pie', label: 'Pie chart' }, { id: 'doughnut', label: 'Doughnut chart' },
];
export const LEGACY_CHART_TYPES = ['bar', 'line', 'pie'];
export function chartTypeOptions() { return CHART_TYPE_OPTIONS.map(type => type.id); }
export function parseChartElement(el) {
  const values = String(el?.values || '').split(',').map(part => Number(part.trim())).filter(Number.isFinite).slice(0, 12);
  const labels = String(el?.labels || '').split(',').map(label => label.trim());
  return { labels, values };
}

export const SLIDE_LAYOUTS = [
  { id: 'blank', label: 'Blank', blocks: [] },
  { id: 'title', label: 'Title slide', blocks: [
    { role: 'title', x: 110, y: 230, w: 1060, h: 130, size: 60, weight: 700, align: 'left' },
    { role: 'subtitle', x: 110, y: 388, w: 960, h: 76, size: 26, weight: 400, align: 'left' },
  ] },
  { id: 'title-content', label: 'Title and content', blocks: [
    { role: 'title', x: 80, y: 64, w: 1120, h: 92, size: 42, weight: 650, align: 'left' },
    { role: 'body', x: 80, y: 196, w: 1120, h: 444, size: 26, weight: 400, align: 'left' },
  ] },
  { id: 'section', label: 'Section header', blocks: [
    { role: 'title', x: 110, y: 250, w: 1060, h: 140, size: 54, weight: 700, align: 'left' },
    { role: 'subtitle', x: 110, y: 415, w: 900, h: 72, size: 24, weight: 400, align: 'left' },
  ] },
  { id: 'title-only', label: 'Title only', blocks: [
    { role: 'title', x: 80, y: 64, w: 1120, h: 130, size: 44, weight: 650, align: 'left' },
  ] },
  { id: 'two-column', label: 'Two columns', blocks: [
    { role: 'title', x: 80, y: 64, w: 1120, h: 88, size: 40, weight: 650, align: 'left' },
    { role: 'left', x: 80, y: 190, w: 530, h: 450, size: 24, weight: 400, align: 'left' },
    { role: 'right', x: 670, y: 190, w: 530, h: 450, size: 24, weight: 400, align: 'left' },
  ] },
  { id: 'title-two-content', label: 'Title and two columns', blocks: [
    { role: 'title', x: 80, y: 56, w: 1120, h: 92, size: 40, weight: 650, align: 'left' },
    { role: 'left-body', x: 80, y: 184, w: 540, h: 456, size: 24, weight: 400, align: 'left' },
    { role: 'right-body', x: 660, y: 184, w: 540, h: 456, size: 24, weight: 400, align: 'left' },
  ] },
  { id: 'comparison', label: 'Comparison', blocks: [
    { role: 'title', x: 80, y: 56, w: 1120, h: 84, size: 40, weight: 650, align: 'left' },
    { role: 'left', x: 80, y: 176, w: 520, h: 170, size: 28, weight: 600, align: 'left' },
    { role: 'left-body', x: 80, y: 356, w: 520, h: 284, size: 22, weight: 400, align: 'left' },
    { role: 'right', x: 680, y: 176, w: 520, h: 170, size: 28, weight: 600, align: 'left' },
    { role: 'right-body', x: 680, y: 356, w: 520, h: 284, size: 22, weight: 400, align: 'left' },
  ] },
  { id: 'quote', label: 'Quote', blocks: [
    { role: 'quote', x: 140, y: 168, w: 1000, h: 264, size: 46, weight: 500, align: 'left', italic: true },
    { role: 'author', x: 140, y: 470, w: 800, h: 72, size: 24, weight: 500, align: 'left' },
  ] },
  { id: 'big-number', label: 'Big number', blocks: [
    { role: 'number', x: 110, y: 126, w: 520, h: 344, size: 200, weight: 700, align: 'left' },
    { role: 'title', x: 660, y: 226, w: 520, h: 132, size: 42, weight: 650, align: 'left' },
    { role: 'subtitle', x: 660, y: 376, w: 480, h: 112, size: 24, weight: 400, align: 'left' },
  ] },
  { id: 'caption', label: 'Caption', blocks: [
    { role: 'image', x: 220, y: 56, w: 840, h: 440 },
    { role: 'caption', x: 220, y: 524, w: 840, h: 112, size: 22, weight: 400, align: 'center' },
  ] },
];
export function layoutFor(id) { return SLIDE_LAYOUTS.find(layout => layout.id === id) || SLIDE_LAYOUTS[0]; }
const LAYOUT_SAMPLE = {
  title: 'Title', subtitle: 'Subtitle', body: 'Add text', left: 'Column heading', right: 'Column heading',
  'left-body': 'Add details', 'right-body': 'Add details', quote: 'Add a quote', author: 'Author', number: '01', caption: 'Add a caption',
};
export function createLayoutElements(layoutId, theme = SLIDE_THEMES[0], values = {}, labels = {}) {
  const palette = themeFor(theme), layout = layoutFor(layoutId);
  return layout.blocks.map(block => {
    if (block.role === 'image') {
      return { id: crypto.randomUUID(), type: 'image', itemId: null, x: block.x, y: block.y, w: block.w, h: block.h, alt: '', placeholder: block.role };
    }
    const value = values[block.role] !== undefined ? values[block.role] : labels[block.role] !== undefined ? labels[block.role] : LAYOUT_SAMPLE[block.role] || '';
    return {
      id: crypto.randomUUID(), type: 'text', x: block.x, y: block.y, w: block.w, h: block.h,
      text: String(value ?? ''), size: block.size, weight: block.weight, color: block.role === 'number' ? palette.accent : palette.foreground,
      align: block.align || 'left', italic: Boolean(block.italic), placeholder: block.role,
    };
  });
}
export function applySlideLayout(slide, layoutId, theme = SLIDE_THEMES[0], labels = {}, values = {}) {
  const existing = {};
  for (const el of slide?.elements || []) if (el?.placeholder && typeof el.text === 'string') existing[el.placeholder] = el.text;
  const custom = (slide?.elements || []).filter(el => !el?.placeholder);
  return { ...(slide || {}), layout: layoutFor(layoutId).id, elements: [...createLayoutElements(layoutId, theme, { ...existing, ...values }, labels), ...custom] };
}
export function layoutBlocks(layoutId) { return layoutFor(layoutId).blocks; }

export const SLIDE_TRANSITIONS = [
  { id: 'none', label: 'None' }, { id: 'fade', label: 'Fade' }, { id: 'slide', label: 'Slide' }, { id: 'push', label: 'Push' }, { id: 'zoom', label: 'Zoom' },
];
export const SLIDE_TRANSITION_DIRECTIONS = [
  { id: 'left', label: 'Left' }, { id: 'right', label: 'Right' }, { id: 'up', label: 'Up' }, { id: 'down', label: 'Down' },
];
export function normalizeTransition(transition) {
  const value = transition && typeof transition === 'object' ? transition : {};
  const type = SLIDE_TRANSITIONS.some(row => row.id === value.type) ? value.type : 'none';
  const direction = SLIDE_TRANSITION_DIRECTIONS.some(row => row.id === value.direction) ? value.direction : 'left';
  const duration = Math.max(100, Math.min(3000, Number.isFinite(Number(value.duration)) ? Number(value.duration) : 400));
  return { type, direction, duration };
}
export function slideTransitionFor(slide) { return normalizeTransition(slide?.transition); }

export const SLIDE_ANIMATIONS = [
  { id: 'none', label: 'None' }, { id: 'fade', label: 'Fade in' }, { id: 'rise', label: 'Rise up' }, { id: 'zoom', label: 'Zoom in' },
  { id: 'left', label: 'Slide from right' }, { id: 'right', label: 'Slide from left' }, { id: 'pop', label: 'Pop' },
];
export function normalizeAnimation(animation) {
  const value = animation && typeof animation === 'object' ? animation : {};
  const effect = SLIDE_ANIMATIONS.some(row => row.id === value.effect) ? value.effect : 'none';
  const order = Number.isInteger(Number(value.order)) ? Math.max(1, Math.min(20, Number(value.order))) : 1;
  const duration = Math.max(100, Math.min(3000, Number.isFinite(Number(value.duration)) ? Number(value.duration) : 500));
  const delay = Math.max(0, Math.min(5000, Number.isFinite(Number(value.delay)) ? Number(value.delay) : 0));
  return { effect, order, duration, delay };
}
export function elementAnimationFor(el) { return normalizeAnimation(el?.animation); }
export const SLIDE_ANIMATION_TRIGGERS = [
  { id: 'onClick', label: 'On click' }, { id: 'withPrevious', label: 'With previous' }, { id: 'afterPrevious', label: 'After previous' },
];
export function normalizeAnimationTrigger(value) {
  return SLIDE_ANIMATION_TRIGGERS.some(row => row.id === value) ? value : 'onClick';
}
export function animationTriggerFor(el) { return normalizeAnimationTrigger(el?.animation?.trigger); }
export function animationStepFor(el) {
  const animation = normalizeAnimation(el?.animation);
  if (animation.effect === 'none') return 0;
  if (animationTriggerFor(el) === 'withPrevious') return Math.max(1, animation.order - 1);
  return animation.order;
}
export function hasEntranceAnimations(slide) {
  return (slide?.elements || []).some(el => normalizeAnimation(el?.animation).effect !== 'none');
}
export function maxAnimationStep(slide) {
  let max = 0;
  for (const el of slide?.elements || []) {
    const animation = normalizeAnimation(el?.animation);
    if (animation.effect !== 'none') max = Math.max(max, animationStepFor(el));
  }
  return max;
}
export function visibleElementIdsForStep(slide, step) {
  const shown = new Set();
  for (const el of slide?.elements || []) {
    const animation = normalizeAnimation(el?.animation);
    if (animation.effect === 'none' || animationStepFor(el) <= step) shown.add(el.id);
  }
  return shown;
}
export function autoAdvanceForStep(slide, currentStep) {
  const upcoming = (slide?.elements || [])
    .filter(el => normalizeAnimation(el?.animation).effect !== 'none')
    .map(el => ({ el, step: animationStepFor(el) }))
    .filter(row => row.step > Number(currentStep || 0));
  if (!upcoming.length) return { auto: false, delay: 0 };
  const nextStep = Math.min(...upcoming.map(row => row.step));
  const pending = upcoming.filter(row => row.step === nextStep).map(row => row.el);
  if (pending.some(el => animationTriggerFor(el) === 'onClick')) return { auto: false, delay: 0 };
  const delay = Math.max(...pending.map(el => normalizeAnimation(el.animation).delay), 0);
  return { auto: true, delay };
}

export const TABLE_LIMITS = { maxRows: 20, maxCols: 10 };
const TABLE_CELL_STYLE_KEYS = ['fill', 'color', 'borderColor', 'bold', 'italic', 'underline', 'strike', 'align', 'verticalAlign', 'size', 'borderWidth', 'lineStyle'];
const TABLE_HEX_KEYS = ['fill', 'color', 'borderColor'];
function equalShares(count) { return Array.from({ length: count }, () => 100 / count); }
function normalizeShares(list, count) {
  if (!Array.isArray(list) || list.length !== count) return equalShares(count);
  const values = list.map(value => Number(value));
  if (values.some(value => !Number.isFinite(value) || value <= 0)) return equalShares(count);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!total) return equalShares(count);
  return values.map(value => Math.round((value / total) * 10000) / 100);
}
export function tableCellKey(row, col) { return `${row}:${col}`; }
export function normalizeTableMerges(merges, rows, cols) {
  if (!Array.isArray(merges)) return [];
  const used = new Set();
  const result = [];
  for (const raw of merges) {
    if (!raw || typeof raw !== 'object' || result.length >= 100) continue;
    const r = Number(raw.r), c = Number(raw.c), rs = Number(raw.rs), cs = Number(raw.cs);
    if (![r, c, rs, cs].every(Number.isInteger) || r < 0 || c < 0 || rs < 1 || cs < 1 || rs > rows || cs > cols) continue;
    if (r + rs > rows || c + cs > cols || (rs === 1 && cs === 1)) continue;
    let overlaps = false;
    for (let row = r; row < r + rs && !overlaps; row += 1) {
      for (let col = c; col < c + cs; col += 1) if (used.has(tableCellKey(row, col))) { overlaps = true; break; }
    }
    if (overlaps) continue;
    for (let row = r; row < r + rs; row += 1) for (let col = c; col < c + cs; col += 1) used.add(tableCellKey(row, col));
    result.push({ r, c, rs, cs });
  }
  return result;
}
export function normalizeTableCellStyles(styles, rows, cols) {
  if (!styles || typeof styles !== 'object' || Array.isArray(styles)) return {};
  const result = {};
  for (const [key, raw] of Object.entries(styles).slice(0, rows * cols)) {
    const match = /^(\d+):(\d+)$/.exec(key);
    if (!match || Number(match[1]) >= rows || Number(match[2]) >= cols || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const style = {};
    for (const field of TABLE_CELL_STYLE_KEYS) {
      if (raw[field] === undefined) continue;
      if (TABLE_HEX_KEYS.includes(field)) { if (/^#[0-9a-f]{6}$/i.test(String(raw[field]))) style[field] = String(raw[field]).toLowerCase(); }
      else if (['bold', 'italic', 'underline', 'strike'].includes(field)) { if (typeof raw[field] === 'boolean') style[field] = raw[field]; }
      else if (field === 'align') { if (['left', 'center', 'right'].includes(String(raw[field]))) style[field] = String(raw[field]); }
      else if (field === 'verticalAlign') { if (['top', 'middle', 'bottom'].includes(String(raw[field]))) style[field] = String(raw[field]); }
      else if (field === 'lineStyle') { if (['solid', 'dashed', 'dotted'].includes(String(raw[field]))) style[field] = String(raw[field]); }
      else if (field === 'size') { const value = Number(raw[field]); if (Number.isFinite(value)) style[field] = Math.max(8, Math.min(80, value)); }
      else if (field === 'borderWidth') { const value = Number(raw[field]); if (Number.isFinite(value)) style[field] = Math.max(0, Math.min(24, value)); }
    }
    if (Object.keys(style).length) result[key] = style;
  }
  return result;
}
export function createTableElement({ rows = 3, cols = 3, header = true, x = 160, y = 180, w = 760, h = 340 } = {}) {
  const safeRows = Math.max(1, Math.min(TABLE_LIMITS.maxRows, Math.round(rows)));
  const safeCols = Math.max(1, Math.min(TABLE_LIMITS.maxCols, Math.round(cols)));
  return {
    id: crypto.randomUUID(), type: 'table', x, y, w, h, rows: safeRows, cols: safeCols, header,
    cells: Array.from({ length: safeRows * safeCols }, () => ''),
    merges: [], cellStyles: {}, colWidths: equalShares(safeCols), rowHeights: equalShares(safeRows),
    fill: '#ffffff', headerFill: '#1d1d1f', color: '#1d1d1f', borderColor: '#d1d1d6', borderWidth: 1, lineStyle: 'solid', cellPadding: 10,
    size: 20, weight: 500, align: 'left',
  };
}
export function normalizeTable(el) {
  const rows = Math.max(1, Math.min(TABLE_LIMITS.maxRows, Math.round(Number(el?.rows) || 3)));
  const cols = Math.max(1, Math.min(TABLE_LIMITS.maxCols, Math.round(Number(el?.cols) || 3)));
  const source = Array.isArray(el?.cells) ? el.cells : [];
  const cells = Array.from({ length: rows * cols }, (_, index) => (typeof source[index] === 'string' ? source[index] : ''));
  const borderWidthValue = Number(el?.borderWidth);
  return {
    ...(el || {}), rows, cols, cells,
    merges: normalizeTableMerges(el?.merges, rows, cols),
    cellStyles: normalizeTableCellStyles(el?.cellStyles, rows, cols),
    colWidths: normalizeShares(el?.colWidths, cols),
    rowHeights: normalizeShares(el?.rowHeights, rows),
    borderWidth: Number.isFinite(borderWidthValue) ? Math.max(0, Math.min(24, borderWidthValue)) : 1,
    lineStyle: ['solid', 'dashed', 'dotted'].includes(String(el?.lineStyle)) ? el.lineStyle : 'solid',
    cellPadding: Number.isFinite(Number(el?.cellPadding)) ? Math.max(0, Math.min(40, Number(el.cellPadding))) : 10,
  };
}
export function updateTableCell(el, row, col, value) {
  const table = normalizeTable(el);
  if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= table.rows || col < 0 || col >= table.cols) return table;
  const cells = [...table.cells]; cells[row * table.cols + col] = String(value);
  return { ...table, cells };
}
export function normalizeCellRange(range, table) {
  const normalized = normalizeTable(table);
  if (!range) return null;
  const r = Math.max(0, Math.min(normalized.rows - 1, Math.round(Number(range.r) || 0)));
  const c = Math.max(0, Math.min(normalized.cols - 1, Math.round(Number(range.c) || 0)));
  const r2 = Math.max(0, Math.min(normalized.rows - 1, Math.round(Number(range.r2 ?? range.r) || 0)));
  const c2 = Math.max(0, Math.min(normalized.cols - 1, Math.round(Number(range.c2 ?? range.c) || 0)));
  return { r: Math.min(r, r2), c: Math.min(c, c2), r2: Math.max(r, r2), c2: Math.max(c, c2) };
}
export function tableRangeCells(range, table) {
  const bounds = normalizeCellRange(range, table);
  if (!bounds) return [];
  const rows = [];
  for (let row = bounds.r; row <= bounds.r2; row += 1) for (let col = bounds.c; col <= bounds.c2; col += 1) rows.push({ r: row, c: col, key: tableCellKey(row, col) });
  return rows;
}
export function tableCellStyleFor(table, row, col) {
  const normalized = normalizeTable(table);
  return normalized.cellStyles[tableCellKey(row, col)] || {};
}
export function tableMergeAt(table, row, col) {
  const normalized = normalizeTable(table);
  return normalized.merges.find(merge => row >= merge.r && row < merge.r + merge.rs && col >= merge.c && col < merge.c + merge.cs) || null;
}
export function tableCoveredCells(table) {
  const normalized = normalizeTable(table);
  const covered = new Set();
  for (const merge of normalized.merges) {
    for (let row = merge.r; row < merge.r + merge.rs; row += 1) {
      for (let col = merge.c; col < merge.c + merge.cs; col += 1) {
        if (row === merge.r && col === merge.c) continue;
        covered.add(tableCellKey(row, col));
      }
    }
  }
  return covered;
}
export function addTableRow(el) { return insertTableRowAt(el, normalizeTable(el).rows); }
export function removeTableRow(el) { const table = normalizeTable(el); return removeTableRowAt(table, table.rows - 1); }
export function addTableColumn(el) { return insertTableColumnAt(el, normalizeTable(el).cols); }
export function removeTableColumn(el) { const table = normalizeTable(el); return removeTableColumnAt(table, table.cols - 1); }
export function insertTableRowAt(el, index) {
  const table = normalizeTable(el);
  if (table.rows >= TABLE_LIMITS.maxRows) return table;
  const at = Math.max(0, Math.min(table.rows, Math.round(Number(index) || 0)));
  const cells = [];
  for (let row = 0; row < table.rows; row += 1) {
    if (row === at) cells.push(...Array.from({ length: table.cols }, () => ''));
    for (let col = 0; col < table.cols; col += 1) cells.push(table.cells[row * table.cols + col]);
  }
  if (at === table.rows) cells.push(...Array.from({ length: table.cols }, () => ''));
  const merges = table.merges.map(merge => {
    if (merge.r >= at) return { ...merge, r: merge.r + 1 };
    if (merge.r < at && merge.r + merge.rs > at) return { ...merge, rs: merge.rs + 1 };
    return merge;
  });
  const cellStyles = {};
  for (const [key, style] of Object.entries(table.cellStyles)) {
    const [row, col] = key.split(':').map(Number);
    cellStyles[tableCellKey(row >= at ? row + 1 : row, col)] = style;
  }
  const rowHeights = [...table.rowHeights]; rowHeights.splice(at, 0, 100 / (table.rows + 1));
  return normalizeTable({ ...table, rows: table.rows + 1, cells, merges, cellStyles, rowHeights });
}
export function removeTableRowAt(el, index) {
  const table = normalizeTable(el);
  if (table.rows <= 1) return table;
  const at = Math.max(0, Math.min(table.rows - 1, Math.round(Number(index) || 0)));
  const cells = [];
  for (let row = 0; row < table.rows; row += 1) {
    if (row === at) continue;
    for (let col = 0; col < table.cols; col += 1) cells.push(table.cells[row * table.cols + col]);
  }
  const merges = [];
  for (const merge of table.merges) {
    if (at < merge.r) { merges.push({ ...merge, r: merge.r - 1 }); continue; }
    if (at >= merge.r + merge.rs) { merges.push(merge); continue; }
    const rs = merge.rs - 1;
    if (rs < 1) continue;
    const r = merge.r === at ? merge.r : merge.r;
    merges.push({ ...merge, r, rs });
  }
  const cellStyles = {};
  for (const [key, style] of Object.entries(table.cellStyles)) {
    const [row, col] = key.split(':').map(Number);
    if (row === at) continue;
    cellStyles[tableCellKey(row > at ? row - 1 : row, col)] = style;
  }
  const rowHeights = [...table.rowHeights]; rowHeights.splice(at, 1);
  return normalizeTable({ ...table, rows: table.rows - 1, cells, merges, cellStyles, rowHeights });
}
export function insertTableColumnAt(el, index) {
  const table = normalizeTable(el);
  if (table.cols >= TABLE_LIMITS.maxCols) return table;
  const at = Math.max(0, Math.min(table.cols, Math.round(Number(index) || 0)));
  const cells = [];
  for (let row = 0; row < table.rows; row += 1) {
    for (let col = 0; col < table.cols; col += 1) {
      if (col === at) cells.push('');
      cells.push(table.cells[row * table.cols + col]);
    }
    if (at === table.cols) cells.push('');
  }
  const merges = table.merges.map(merge => {
    if (merge.c >= at) return { ...merge, c: merge.c + 1 };
    if (merge.c < at && merge.c + merge.cs > at) return { ...merge, cs: merge.cs + 1 };
    return merge;
  });
  const cellStyles = {};
  for (const [key, style] of Object.entries(table.cellStyles)) {
    const [row, col] = key.split(':').map(Number);
    cellStyles[tableCellKey(row, col >= at ? col + 1 : col)] = style;
  }
  const colWidths = [...table.colWidths]; colWidths.splice(at, 0, 100 / (table.cols + 1));
  return normalizeTable({ ...table, cols: table.cols + 1, cells, merges, cellStyles, colWidths });
}
export function removeTableColumnAt(el, index) {
  const table = normalizeTable(el);
  if (table.cols <= 1) return table;
  const at = Math.max(0, Math.min(table.cols - 1, Math.round(Number(index) || 0)));
  const cells = [];
  for (let row = 0; row < table.rows; row += 1) {
    for (let col = 0; col < table.cols; col += 1) {
      if (col === at) continue;
      cells.push(table.cells[row * table.cols + col]);
    }
  }
  const merges = [];
  for (const merge of table.merges) {
    if (at < merge.c) { merges.push({ ...merge, c: merge.c - 1 }); continue; }
    if (at >= merge.c + merge.cs) { merges.push(merge); continue; }
    const cs = merge.cs - 1;
    if (cs < 1) continue;
    merges.push({ ...merge, cs });
  }
  const cellStyles = {};
  for (const [key, style] of Object.entries(table.cellStyles)) {
    const [row, col] = key.split(':').map(Number);
    if (col === at) continue;
    cellStyles[tableCellKey(row, col > at ? col - 1 : col)] = style;
  }
  const colWidths = [...table.colWidths]; colWidths.splice(at, 1);
  return normalizeTable({ ...table, cols: table.cols - 1, cells, merges, cellStyles, colWidths });
}
export function mergeTableCells(el, rangeOrRow, col = 0, r2 = 0, c2 = 0) {
  const table = normalizeTable(el);
  const raw = rangeOrRow && typeof rangeOrRow === 'object' ? rangeOrRow : { r: rangeOrRow, c: col, r2, c2 };
  const bounds = normalizeCellRange(raw, table);
  if (!bounds) return table;
  const rs = bounds.r2 - bounds.r + 1, cs = bounds.c2 - bounds.c + 1;
  if (rs < 2 && cs < 2) return table;
  const keep = table.merges.filter(merge => {
    const overlap = !(merge.r + merge.rs <= bounds.r || merge.r > bounds.r2 || merge.c + merge.cs <= bounds.c || merge.c > bounds.c2);
    return !overlap;
  });
  keep.push({ r: bounds.r, c: bounds.c, rs, cs });
  return normalizeTable({ ...table, merges: keep });
}
export function unmergeTableCells(el, row, col) {
  const table = normalizeTable(el);
  const merges = table.merges.filter(merge => !(row >= merge.r && row < merge.r + merge.rs && col >= merge.c && col < merge.c + merge.cs));
  return normalizeTable({ ...table, merges });
}
export function applyTableCellStyle(el, range, patch) {
  const table = normalizeTable(el);
  const cells = tableRangeCells(range, table);
  if (!cells.length || !patch || typeof patch !== 'object') return table;
  const cellStyles = { ...table.cellStyles };
  for (const cell of cells) {
    const next = { ...(cellStyles[cell.key] || {}), ...patch };
    for (const field of Object.keys(next)) if (next[field] === undefined || next[field] === null) delete next[field];
    if (Object.keys(next).length) cellStyles[cell.key] = next; else delete cellStyles[cell.key];
  }
  return normalizeTable({ ...table, cellStyles });
}
export function clearTableCellStyles(el, range) {
  const table = normalizeTable(el);
  const cellStyles = { ...table.cellStyles };
  for (const cell of tableRangeCells(range, table)) delete cellStyles[cell.key];
  return normalizeTable({ ...table, cellStyles });
}
export function distributeTableColumns(el) {
  const table = normalizeTable(el);
  return { ...table, colWidths: equalShares(table.cols) };
}
export function distributeTableRows(el) {
  const table = normalizeTable(el);
  return { ...table, rowHeights: equalShares(table.rows) };
}
export function tableRowsOf(el) {
  const table = normalizeTable(el);
  return Array.from({ length: table.rows }, (_, row) => table.cells.slice(row * table.cols, (row + 1) * table.cols));
}
export function tableRowsFromCells(rows) { return rows.map(row => row.map(cell => (typeof cell === 'string' ? cell : ''))); }

export function selectionBounds(elements) {
  const list = (elements || []).filter(el => el && Number.isFinite(Number(el.x)) && Number.isFinite(Number(el.y)));
  if (!list.length) return null;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const el of list) {
    const x = Number(el.x), y = Number(el.y), w = Number(el.w) || 0, h = Number(el.h) || 0;
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + w); bottom = Math.max(bottom, y + h);
  }
  return { left, top, right, bottom, width: right - left, height: bottom - top, centerX: left + (right - left) / 2, centerY: top + (bottom - top) / 2 };
}
export function elementsInMarquee(elements, box) {
  if (!box) return [];
  const left = Math.min(box.x, box.x + box.w), right = Math.max(box.x, box.x + box.w);
  const top = Math.min(box.y, box.y + box.h), bottom = Math.max(box.y, box.y + box.h);
  return (elements || []).filter(el => {
    const x = Number(el.x) || 0, y = Number(el.y) || 0, w = Number(el.w) || 0, h = Number(el.h) || 0;
    return x < right && x + w > left && y < bottom && y + h > top;
  }).map(el => el.id);
}
export function expandGroupSelection(elements, id) {
  const list = elements || [];
  const element = list.find(el => el.id === id);
  if (!element) return [];
  if (!element.groupId) return [id];
  const group = list.filter(el => el.groupId === element.groupId).map(el => el.id);
  return group.length > 1 ? group : [id];
}
export function alignElements(elements, ids, mode) {
  const list = elements || []; const selectedSet = new Set(ids || []);
  const selected = list.filter(el => selectedSet.has(el.id));
  if (!selected.length) return list;
  const bounds = selectionBounds(selected);
  const single = selected.length === 1;
  return list.map(el => {
    if (!selectedSet.has(el.id)) return el;
    const patch = {};
    if (mode === 'left') patch.x = single ? 0 : Math.round(bounds.left);
    else if (mode === 'center') patch.x = Math.round(single ? (SLIDE_WIDTH - (el.w || 0)) / 2 : bounds.left + (bounds.width - (el.w || 0)) / 2);
    else if (mode === 'right') patch.x = Math.round(single ? SLIDE_WIDTH - (el.w || 0) : bounds.right - (el.w || 0));
    else if (mode === 'top') patch.y = single ? 0 : Math.round(bounds.top);
    else if (mode === 'middle') patch.y = Math.round(single ? (SLIDE_HEIGHT - (el.h || 0)) / 2 : bounds.top + (bounds.height - (el.h || 0)) / 2);
    else if (mode === 'bottom') patch.y = Math.round(single ? SLIDE_HEIGHT - (el.h || 0) : bounds.bottom - (el.h || 0));
    return { ...el, ...patch };
  });
}
export function centerElementsOnPage(elements, ids, axis = 'horizontal') {
  const list = elements || []; const selectedSet = new Set(ids || []);
  const selected = list.filter(el => selectedSet.has(el.id));
  if (!selected.length) return list;
  const bounds = selectionBounds(selected);
  const deltaX = Math.round((SLIDE_WIDTH - (bounds?.width || 0)) / 2 - (bounds?.left || 0));
  const deltaY = Math.round((SLIDE_HEIGHT - (bounds?.height || 0)) / 2 - (bounds?.top || 0));
  return list.map(el => {
    if (!selectedSet.has(el.id)) return el;
    if (axis === 'vertical') return { ...el, y: Math.round((Number(el.y) || 0) + deltaY) };
    return { ...el, x: Math.round((Number(el.x) || 0) + deltaX) };
  });
}

export function distributeElements(elements, ids, axis = 'horizontal') {
  const list = elements || []; const selectedSet = new Set(ids || []);
  const selected = list.filter(el => selectedSet.has(el.id));
  if (selected.length < 3) return list;
  const key = axis === 'vertical' ? 'y' : 'x', sizeKey = axis === 'vertical' ? 'h' : 'w';
  const sorted = [...selected].sort((a, b) => (Number(a[key]) || 0) - (Number(b[key]) || 0));
  const start = Number(sorted[0][key]) || 0;
  const last = sorted[sorted.length - 1];
  const end = (Number(last[key]) || 0) + (Number(last[sizeKey]) || 0);
  const totalSize = sorted.reduce((sum, el) => sum + (Number(el[sizeKey]) || 0), 0);
  const gap = (end - start - totalSize) / (sorted.length - 1);
  let cursor = start;
  const positions = new Map();
  for (const el of sorted) {
    positions.set(el.id, Math.round(cursor));
    cursor += (Number(el[sizeKey]) || 0) + gap;
  }
  return list.map(el => positions.has(el.id) ? { ...el, [key]: positions.get(el.id) } : el);
}
export function orderElements(elements, ids, direction) {
  const list = [...(elements || [])]; const selectedSet = new Set(ids || []);
  if (!selectedSet.size) return list;
  if (direction === 'front') return [...list.filter(el => !selectedSet.has(el.id)), ...list.filter(el => selectedSet.has(el.id))];
  if (direction === 'back') return [...list.filter(el => selectedSet.has(el.id)), ...list.filter(el => !selectedSet.has(el.id))];
  if (direction === 'forward') {
    for (let index = list.length - 2; index >= 0; index--) {
      if (selectedSet.has(list[index].id) && !selectedSet.has(list[index + 1].id)) [list[index], list[index + 1]] = [list[index + 1], list[index]];
    }
    return list;
  }
  if (direction === 'backward') {
    for (let index = 1; index < list.length; index++) {
      if (selectedSet.has(list[index].id) && !selectedSet.has(list[index - 1].id)) [list[index], list[index - 1]] = [list[index - 1], list[index]];
    }
    return list;
  }
  return list;
}
export function groupElements(elements, ids, groupId) {
  const selectedSet = new Set(ids || []);
  if (selectedSet.size < 2) return elements || [];
  return (elements || []).map(el => selectedSet.has(el.id) ? { ...el, groupId } : el);
}
export function ungroupElements(elements, ids) {
  const selectedSet = new Set(ids || []);
  return (elements || []).map(el => {
    if (!selectedSet.has(el.id) || !el.groupId) return el;
    const { groupId: _groupId, ...rest } = el; return rest;
  });
}
function cloneElementForCopy(el, offset, groupMap) {
  const copy = JSON.parse(JSON.stringify(el || {}));
  copy.id = crypto.randomUUID();
  copy.x = Math.max(0, Math.min(SLIDE_WIDTH - 40, Math.round((Number(el?.x) || 0) + offset)));
  copy.y = Math.max(0, Math.min(SLIDE_HEIGHT - 30, Math.round((Number(el?.y) || 0) + offset)));
  if (copy.groupId) {
    if (!groupMap.has(copy.groupId)) groupMap.set(copy.groupId, crypto.randomUUID());
    copy.groupId = groupMap.get(copy.groupId);
  }
  return copy;
}
export function duplicateElements(elements, ids, offset = 24) {
  const selectedSet = new Set(ids || []);
  const source = (elements || []).filter(el => selectedSet.has(el.id));
  const groupMap = new Map();
  const copies = source.map(el => cloneElementForCopy(el, offset, groupMap));
  return { copies, ids: copies.map(el => el.id) };
}
export function pasteElements(source, offset = 28) {
  const groupMap = new Map();
  return (source || []).map(el => cloneElementForCopy(el, offset, groupMap));
}
export function rotateElements(elements, ids, delta) {
  const selectedSet = new Set(ids || []);
  return (elements || []).map(el => {
    if (!selectedSet.has(el.id)) return el;
    const current = Number(el.rot) || 0;
    const next = (((current + delta + 180) % 360) + 360) % 360 - 180;
    return { ...el, rot: next };
  });
}

export const SLIDE_BASELINES = [
  { id: 'normal', label: 'Normal' }, { id: 'super', label: 'Superscript' }, { id: 'sub', label: 'Subscript' },
];
export const SLIDE_AUTOFIT_OPTIONS = [
  { id: 'none', label: 'Do not autofit' }, { id: 'shrink', label: 'Shrink text on overflow' }, { id: 'resize', label: 'Resize shape to fit text' },
];
export const SLIDE_BULLET_STYLES = [
  { id: 'disc', label: 'Disc' }, { id: 'circle', label: 'Circle' }, { id: 'square', label: 'Square' },
];
export const SLIDE_NUMBER_STYLES = [
  { id: 'decimal', label: '1, 2, 3' }, { id: 'lowerAlpha', label: 'a, b, c' }, { id: 'upperAlpha', label: 'A, B, C' },
  { id: 'lowerRoman', label: 'i, ii, iii' }, { id: 'upperRoman', label: 'I, II, III' },
];
export function normalizeBaseline(value) { return ['super', 'sub'].includes(value) ? value : 'normal'; }
export function normalizeAutofit(value) { return ['shrink', 'resize'].includes(value) ? value : 'none'; }
export function normalizeListStyle(list, value) {
  if (list === 'bullet') return SLIDE_BULLET_STYLES.some(row => row.id === value) ? value : 'disc';
  if (list === 'number') return SLIDE_NUMBER_STYLES.some(row => row.id === value) ? value : 'decimal';
  return 'disc';
}
function romanNumeral(value) {
  const table = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let number = Math.max(1, Math.min(3999, Math.round(value))), out = '';
  for (const [unit, glyph] of table) while (number >= unit) { out += glyph; number -= unit; }
  return out;
}
function alphaNumeral(value, upper = false) {
  let number = Math.max(1, Math.min(702, Math.round(value))), out = '';
  while (number > 0) { const rest = (number - 1) % 26; out = String.fromCharCode((upper ? 65 : 97) + rest) + out; number = Math.floor((number - 1) / 26); }
  return out;
}
export function listMarkerFor(style, ordinal) {
  if (style === 'circle') return '◦';
  if (style === 'square') return '▪';
  if (style === 'lowerAlpha') return alphaNumeral(ordinal, false) + '.';
  if (style === 'upperAlpha') return alphaNumeral(ordinal, true) + '.';
  if (style === 'lowerRoman') return romanNumeral(ordinal) + '.';
  if (style === 'upperRoman') return romanNumeral(ordinal).toUpperCase() + '.';
  if (style === 'decimal') return ordinal + '.';
  return '•';
}
export function decorateListText(text, list, listStyle = null, listStart = 1) {
  const source = String(text ?? '');
  if (list !== 'bullet' && list !== 'number') return source;
  const style = normalizeListStyle(list, listStyle);
  const start = Math.max(1, Math.min(99, Math.round(Number(listStart) || 1)));
  return source.split('\n').map((line, index) => line ? `${listMarkerFor(style, start + index)} ${line}` : line).join('\n');
}
export function autofitTextSize(el) {
  const base = Math.max(8, Number(el?.size) || 32);
  if (normalizeAutofit(el?.autofit) !== 'shrink') return base;
  const text = decorateListText(String(el?.text || ''), el?.list, el?.listStyle, el?.listStart);
  if (!text.trim()) return base;
  const w = Math.max(30, Number(el?.w) || 400), h = Math.max(20, Number(el?.h) || 100);
  const padding = Math.max(0, Number(el?.padding) || 0) * 2;
  const availableWidth = Math.max(20, w - padding), availableHeight = Math.max(20, h - padding);
  const lineHeightFactor = Math.max(0.8, Math.min(3, Number(el?.lineHeight) || 1.25));
  for (let size = Math.floor(base); size >= 8; size -= 1) {
    const charWidth = size * 0.56;
    const lines = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil((line.length * charWidth) / availableWidth)), 0);
    if (lines * size * lineHeightFactor <= availableHeight) return size;
  }
  return 8;
}
export function autofitElementHeight(el) {
  if (normalizeAutofit(el?.autofit) !== 'resize') return Math.max(20, Number(el?.h) || 100);
  const size = Math.max(8, Number(el?.size) || 32);
  const text = decorateListText(String(el?.text || ''), el?.list, el?.listStyle, el?.listStart);
  const width = Math.max(30, Number(el?.w) || 400);
  const padding = Math.max(0, Number(el?.padding) || 0) * 2;
  const availableWidth = Math.max(20, width - padding);
  const lines = String(text || '').split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil((line.length * size * 0.56) / availableWidth)), 0);
  const height = Math.ceil(lines * size * Math.max(0.8, Math.min(3, Number(el?.lineHeight) || 1.25)) + padding);
  return Math.max(20, Math.min(5000, height));
}
export function parseMediaEmbed(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 2000) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  let youtubeId = null;
  if (host === 'youtu.be') youtubeId = url.pathname.split('/').filter(Boolean)[0] || null;
  else if (['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)) {
    if (url.pathname === '/watch') youtubeId = url.searchParams.get('v');
    else if (url.pathname.startsWith('/embed/')) youtubeId = url.pathname.split('/')[2];
    else if (url.pathname.startsWith('/shorts/')) youtubeId = url.pathname.split('/')[2];
  }
  if (youtubeId && /^[A-Za-z0-9_-]{6,20}$/.test(youtubeId)) {
    return { kind: 'video', provider: 'youtube', id: youtubeId, src: raw, embedUrl: `https://www.youtube-nocookie.com/embed/${youtubeId}`, title: 'YouTube video' };
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = url.pathname.split('/').filter(Boolean).find(part => /^\d+$/.test(part));
    if (id && id.length <= 12) return { kind: 'video', provider: 'vimeo', id, src: raw, embedUrl: `https://player.vimeo.com/video/${id}`, title: 'Vimeo video' };
  }
  const extension = (url.pathname.toLowerCase().match(/\.([a-z0-9]{2,5})$/) || [])[1] || '';
  if (['mp4', 'webm', 'ogv', 'mov', 'm4v'].includes(extension)) return { kind: 'video', provider: 'file', src: raw, embedUrl: raw, title: 'Video' };
  if (['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac'].includes(extension)) return { kind: 'audio', provider: 'file', src: raw, embedUrl: raw, title: 'Audio' };
  return null;
}
export function mediaLabelFor(el, fallback = '') {
  const value = String(el?.name || el?.alt || fallback || (el?.mediaKind === 'audio' ? 'Audio' : 'Video')).trim();
  return (value || 'Media').slice(0, 120);
}
export function mediaEmbedForElement(el) {
  if (!el || el.type !== 'image' || !['video', 'audio'].includes(el.mediaKind)) return null;
  if (el.itemId && !el.src) {
    return { kind: el.mediaKind, provider: 'files', src: null, embedUrl: null, itemId: el.itemId, title: mediaLabelFor(el) };
  }
  const parsed = parseMediaEmbed(el.src);
  if (!parsed || parsed.kind !== el.mediaKind) return null;
  return parsed;
}
export function slideSummaryTitle(slide) {
  const elements = slide?.elements || [];
  const title = elements.find(el => el?.type === 'text' && el.placeholder === 'title' && String(el.text || '').trim())
    || elements.find(el => el?.type === 'text' && String(el.text || '').trim());
  return String(title?.text || '').split('\n')[0].trim().slice(0, 72);
}
export function slideSearchText(slide) {
  const parts = [];
  for (const el of slide?.elements || []) {
    if (typeof el?.text === 'string' && el.text.trim()) parts.push(el.text.trim());
    if (el?.type === 'table') for (const cell of normalizeTable(el).cells) if (cell.trim()) parts.push(cell.trim());
    if (typeof el?.title === 'string' && el.title.trim()) parts.push(el.title.trim());
  }
  if (slide?.notes?.trim()) parts.push(slide.notes.trim());
  return parts.join(' ').toLowerCase();
}

export function normalizeSlideDeck(input, fallbackName = 'Presentation') {
  const deck = input && typeof input === 'object' ? JSON.parse(JSON.stringify(input)) : {};
  const slides = (Array.isArray(deck.slides) ? deck.slides : []).map(slide => ({
    ...slide,
    id: String(slide?.id || crypto.randomUUID()),
    background: typeof slide?.background === 'string' ? slide.background : '#ffffff',
    notes: typeof slide?.notes === 'string' ? slide.notes : '',
    hidden: slide?.hidden === true,
    ...(typeof slide?.slideNumber === 'boolean' ? { slideNumber: slide.slideNumber } : {}),
    elements: (Array.isArray(slide?.elements) ? slide?.elements : []).filter(el => el && typeof el === 'object').map(el => ({ ...el, id: String(el.id || crypto.randomUUID()) })),
  }));
  if (!slides.length) slides.push({ id: crypto.randomUUID(), background: '#ffffff', notes: '', hidden: false, elements: [] });
  return {
    ...deck,
    title: typeof deck.title === 'string' && deck.title ? deck.title : fallbackName,
    theme: deck.theme && typeof deck.theme === 'object' ? themeFor(deck.theme) : { ...SLIDE_THEMES[0] },
    customThemes: normalizeCustomThemes(deck.customThemes),
    slideNumbers: deck.slideNumbers === true,
    slides,
  };
}
export function duplicateDeckContent(deck, title = null) {
  const normalized = normalizeSlideDeck(deck, deck?.title || 'Presentation');
  const slides = normalized.slides.map(slide => ({
    ...JSON.parse(JSON.stringify(slide)),
    id: crypto.randomUUID(),
    elements: (slide.elements || []).map(el => ({ ...JSON.parse(JSON.stringify(el)), id: crypto.randomUUID() })),
  }));
  return { ...JSON.parse(JSON.stringify(normalized)), title: title || normalized.title, slides };
}
function templateText(text, x, y, w, h, options = {}) {
  return {
    id: crypto.randomUUID(), type: 'text', x, y, w, h, text, size: options.size || 28, weight: options.weight || 500,
    color: options.color || '#1d1d1f', align: options.align || 'left', italic: Boolean(options.italic),
    ...(options.verticalAlign ? { verticalAlign: options.verticalAlign } : {}),
    ...(options.list ? { list: options.list, listStyle: options.listStyle || (options.list === 'number' ? 'decimal' : 'disc') } : {}),
    ...(options.placeholder ? { placeholder: options.placeholder } : {}),
    ...(options.lineHeight ? { lineHeight: options.lineHeight } : {}),
  };
}
function templateShape(shape, x, y, w, h, options = {}) {
  return {
    id: crypto.randomUUID(), type: 'shape', shape, x, y, w, h, fill: options.fill || '#0071e3', color: options.color || '#ffffff',
    borderColor: options.borderColor, borderWidth: options.borderWidth || 0, lineStyle: options.lineStyle || 'solid',
    ...(options.text ? { text: options.text, size: options.size || 24, weight: options.weight || 600, align: options.align || 'center' } : {}),
  };
}
function templateTable(rows, header, x, y, w, h, palette) {
  return {
    ...createTableElement({ rows: rows.length, cols: rows[0].length, header: true, x, y, w, h }),
    cells: rows.flat(), fill: palette.id === 'light' ? '#ffffff' : (palette.surface || palette.background),
    color: palette.foreground, headerFill: palette.foreground, borderColor: palette.surface === '#ffffff' ? '#c4c7c5' : palette.surface,
    size: 18,
  };
}
function templateSlide(layout, palette, elements, options = {}) {
  return {
    id: crypto.randomUUID(), layout, background: options.background || palette.background, notes: options.notes || '',
    hidden: options.hidden === true, elements,
    ...(options.transition ? { transition: options.transition } : {}),
  };
}
function templateBase(templateId, title, themeId, slideFactory) {
  const palette = themeFor(SLIDE_THEMES.find(row => row.id === themeId) || SLIDE_THEMES[0]);
  const slides = slideFactory(palette);
  return { title, theme: { ...palette }, customThemes: [], slideNumbers: true, slides };
}
export const SLIDE_TEMPLATES = [
  {
    id: 'project-proposal', label: 'Project proposal', category: 'Work', description: 'Overview, goals, budget and timeline for a client proposal.',
    build: () => templateBase('project-proposal', 'Project proposal', 'light', p => [
      templateSlide('title', p, [
        templateText('Project proposal', 110, 230, 1060, 130, { size: 60, weight: 700, color: p.foreground, placeholder: 'title' }),
        templateText('Prepared for your team · 2026', 110, 388, 960, 76, { size: 26, color: p.foreground, placeholder: 'subtitle' }),
      ], { notes: 'Introduce the proposal and set expectations for the review.' }),
      templateSlide('title-content', p, [
        templateText('Goals and scope', 80, 64, 1120, 92, { size: 42, weight: 650, color: p.foreground, placeholder: 'title' }),
        templateText('• Launch a reliable customer portal\n• Reduce manual handoffs by 40%\n• Deliver an accessible experience', 80, 196, 1120, 444, { size: 28, color: p.foreground, placeholder: 'body' }),
      ], { notes: 'Walk through the three measurable outcomes.' }),
      templateSlide('two-column', p, [
        templateText('Timeline and budget', 80, 64, 1120, 88, { size: 40, weight: 650, color: p.foreground, placeholder: 'title' }),
        templateText('Phase 1 · Discovery\nPhase 2 · Build\nPhase 3 · Launch', 80, 190, 530, 450, { size: 26, color: p.foreground, list: 'bullet', placeholder: 'left' }),
        templateText('Discovery · 2 weeks\nBuild · 6 weeks\nLaunch · 1 week', 670, 190, 530, 450, { size: 26, color: p.foreground, list: 'bullet', placeholder: 'right' }),
      ], { notes: 'Confirm the timeline and budget with the client.' }),
    ]),
  },
  {
    id: 'lesson-plan', label: 'Lesson plan', category: 'Education', description: 'Objectives, activities and an exit ticket for a single lesson.',
    build: () => templateBase('lesson-plan', 'Lesson plan', 'forest', p => [
      templateSlide('title', p, [
        templateText('Lesson plan', 110, 230, 1060, 130, { size: 60, weight: 700, color: p.foreground, placeholder: 'title' }),
        templateText('Topic · Date · Class', 110, 388, 960, 76, { size: 26, color: p.foreground, placeholder: 'subtitle' }),
      ], { notes: 'Share the lesson title and the learning goal.' }),
      templateSlide('title-content', p, [
        templateText('Learning objectives', 80, 64, 1120, 92, { size: 42, weight: 650, color: p.foreground, placeholder: 'title' }),
        templateText('By the end of this lesson, students can:\n1. Explain the core idea in their own words\n2. Apply it to a new example\n3. Ask one thoughtful question', 80, 196, 1120, 444, { size: 28, color: p.foreground, placeholder: 'body' }),
      ]),
      templateSlide('title-content', p, [
        templateText('Lesson flow', 80, 64, 1120, 92, { size: 42, weight: 650, color: p.foreground, placeholder: 'title' }),
        templateTable([['Stage', 'Time', 'Activity'], ['Warm-up', '5 min', 'Quick discussion'], ['Explore', '20 min', 'Guided practice'], ['Reflect', '10 min', 'Exit ticket']], true, 80, 196, 1120, 300, p),
      ], { notes: 'Keep the exit ticket responses for the next lesson.' }),
    ]),
  },
  {
    id: 'portfolio', label: 'Portfolio', category: 'Personal', description: 'Showcase selected work with a calm editorial layout.',
    build: () => templateBase('portfolio', 'Portfolio', 'editorial', p => [
      templateSlide('title', p, [
        templateText('Selected work', 110, 230, 1060, 130, { size: 60, weight: 700, color: p.foreground, placeholder: 'title' }),
        templateText('Name · Role · Location', 110, 388, 960, 76, { size: 26, color: p.foreground, placeholder: 'subtitle' }),
      ]),
      templateSlide('two-column', p, [
        templateText('Featured project', 80, 64, 1120, 88, { size: 40, weight: 650, color: p.foreground, placeholder: 'title' }),
        templateText('The challenge\nWhat we tried\nWhat changed', 80, 190, 530, 450, { size: 26, color: p.foreground, list: 'bullet', placeholder: 'left' }),
        templateText('Add a short result statement, a key metric and a next step.', 670, 190, 530, 450, { size: 26, color: p.foreground, placeholder: 'right' }),
      ], { notes: 'Tell the story behind the featured project.' }),
      templateSlide('quote', p, [
        templateText('“Design is not just what it looks like and feels like. Design is how it works.”', 140, 168, 1000, 264, { size: 44, weight: 500, color: p.foreground, italic: true, placeholder: 'quote' }),
        templateText('Closing thought', 140, 470, 800, 72, { size: 24, color: p.foreground, placeholder: 'author' }),
      ]),
    ]),
  },
  {
    id: 'pitch-deck', label: 'Pitch deck', category: 'Work', description: 'Problem, solution, market and ask for an investor pitch.',
    build: () => templateBase('pitch-deck', 'Pitch deck', 'dark', p => [
      templateSlide('title', p, [
        templateText('Company pitch', 110, 230, 1060, 130, { size: 60, weight: 700, color: p.foreground, placeholder: 'title' }),
        templateText('One line that explains what you do', 110, 388, 960, 76, { size: 26, color: p.foreground, placeholder: 'subtitle' }),
      ], { notes: 'Open with a memorable one-line description.' }),
      templateSlide('title-content', p, [
        templateText('Problem and solution', 80, 64, 1120, 92, { size: 42, weight: 650, color: p.foreground, placeholder: 'title' }),
        templateText('Problem: describe who feels the pain.\nSolution: explain the simpler way forward.', 80, 196, 1120, 444, { size: 28, color: p.foreground, placeholder: 'body' }),
      ]),
      templateSlide('title-content', p, [
        templateText('Market opportunity', 80, 64, 1120, 92, { size: 42, weight: 650, color: p.foreground, placeholder: 'title' }),
        { id: crypto.randomUUID(), type: 'chart', chartType: 'bar', x: 80, y: 196, w: 700, h: 420, labels: '2024,2025,2026', values: '12,24,48', title: 'Growth', fill: p.accent, showLegend: true, showValues: false, gridlines: true },
      ]),
      templateSlide('big-number', p, [
        templateText('01', 110, 126, 520, 344, { size: 200, weight: 700, color: p.accent, placeholder: 'number' }),
        templateText('The ask', 660, 226, 520, 132, { size: 42, weight: 650, color: p.foreground, placeholder: 'title' }),
        templateText('Describe the raise and what it unlocks.', 660, 376, 480, 112, { size: 24, color: p.foreground, placeholder: 'subtitle' }),
      ], { notes: 'Close with a clear next step.' }),
    ]),
  },
  {
    id: 'team-update', label: 'Team update', category: 'Work', description: 'Share progress, metrics and next steps in a short update.',
    build: () => templateBase('team-update', 'Team update', 'slate', p => [
      templateSlide('title', p, [
        templateText('Team update', 110, 230, 1060, 130, { size: 60, weight: 700, color: p.foreground, placeholder: 'title' }),
        templateText('Quarter · Owner · Date', 110, 388, 960, 76, { size: 26, color: p.foreground, placeholder: 'subtitle' }),
      ]),
      templateSlide('title-content', p, [
        templateText('Where we are', 80, 64, 1120, 92, { size: 42, weight: 650, color: p.foreground, placeholder: 'title' }),
        templateText('Shipped\nIn progress\nBlocked', 80, 196, 1120, 444, { size: 28, color: p.foreground, list: 'bullet', placeholder: 'body' }),
      ], { notes: 'Highlight one win and one risk.' }),
      templateSlide('two-column', p, [
        templateText('Metrics and next steps', 80, 64, 1120, 88, { size: 40, weight: 650, color: p.foreground, placeholder: 'title' }),
        templateText('12 → 18\n92% uptime\n4 open items', 80, 190, 530, 450, { size: 30, color: p.foreground, list: 'bullet', placeholder: 'left' }),
        templateText('Confirm owners\nSchedule follow-up\nShare notes', 670, 190, 530, 450, { size: 26, color: p.foreground, list: 'bullet', placeholder: 'right' }),
      ]),
    ]),
  },
  {
    id: 'report', label: 'Report', category: 'Education', description: 'Summary, data table and findings for a clear written report.',
    build: () => templateBase('report', 'Report', 'warm', p => [
      templateSlide('title', p, [
        templateText('Report', 110, 230, 1060, 130, { size: 60, weight: 700, color: p.foreground, placeholder: 'title' }),
        templateText('Prepared by · Date', 110, 388, 960, 76, { size: 26, color: p.foreground, placeholder: 'subtitle' }),
      ]),
      templateSlide('title-content', p, [
        templateText('Executive summary', 80, 64, 1120, 92, { size: 42, weight: 650, color: p.foreground, placeholder: 'title' }),
        templateText('Write the key finding in one sentence, then add the evidence that supports it.', 80, 196, 1120, 444, { size: 28, color: p.foreground, placeholder: 'body' }),
      ], { notes: 'Pause after the summary for questions.' }),
      templateSlide('title-content', p, [
        templateText('Results', 80, 64, 1120, 92, { size: 42, weight: 650, color: p.foreground, placeholder: 'title' }),
        templateTable([['Measure', 'Before', 'After'], ['Completion', '62%', '84%'], ['Satisfaction', '3.8', '4.5'], ['Time on task', '42 min', '31 min']], true, 80, 196, 1120, 300, p),
      ]),
    ]),
  },
];
export function templateFor(id) { return SLIDE_TEMPLATES.find(template => template.id === id) || null; }
export function createTemplateDeck(id, name = null) {
  const template = templateFor(id);
  if (!template) return normalizeSlideDeck(null, name || 'Presentation');
  const deck = template.build();
  if (name) deck.title = name;
  return normalizeSlideDeck(deck, name || template.label);
}

export const slideBackgroundPalette = [
  { label: 'White', value: '#ffffff' },
  { label: 'Dark', value: '#111113' },
  { label: 'Blue', value: '#e8f3ff' },
  { label: 'Green', value: '#eaf7ef' },
  { label: 'Orange', value: '#ffefe4' },
  { label: 'Purple', value: '#f1ecff' },
  { label: 'Yellow', value: '#fef3c7' },
  { label: 'Gray', value: '#e5e7eb' },
];
export const SLIDE_SWATCHES = ['#1d1d1f', '#ffffff', '#0071e3', '#34a853', '#f59e0b', '#e11d48', '#8b5cf6', '#0f766e', '#f5f5f7', '#fde68a'];

export function reorderSlides(slides, from, to) {
  const list = [...(slides || [])];
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return list;
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  return list;
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function chartSeriesColors(fill) { return [fill || '#0071e3', '#34a853', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4']; }
export function chartSvgMarkup(el, theme) {
  const { labels, values } = parseChartElement(el);
  const type = el.chartType || 'bar', fill = el.fill || theme.accent, title = el.title || '';
  const width = 400, height = 240, pad = 36;
  const titleMarkup = title ? `<text x="12" y="18" font-size="13" font-weight="600" fill="${escapeHtml(theme.foreground)}">${escapeHtml(title)}</text>` : '';
  if (!values.length) return `<svg viewBox="0 0 ${width} ${height}" class="chart" role="img" aria-label="${escapeHtml(title || 'Chart')}">${titleMarkup}</svg>`;
  const top = title ? 26 : 8;
  if (type === 'pie' || type === 'doughnut') {
    const total = values.reduce((sum, value) => sum + Math.abs(value), 0) || 1;
    const cx = 120, cy = 130, radius = 76, inner = type === 'doughnut' ? 42 : 0;
    let angle = -Math.PI / 2;
    const slices = values.map((value, index) => {
      const sweep = Math.abs(value) / total * Math.PI * 2, start = angle, end = angle + sweep; angle = end;
      const large = sweep > Math.PI ? 1 : 0, color = chartSeriesColors(fill)[index % 6];
      if (sweep >= Math.PI * 2 - 0.0001) {
        return `<circle cx="${cx}" cy="${cy}" r="${(radius + inner) / 2}" fill="none" stroke="${color}" stroke-width="${radius - inner}"/>`;
      }
      const x1 = cx + radius * Math.cos(start), y1 = cy + radius * Math.sin(start), x2 = cx + radius * Math.cos(end), y2 = cy + radius * Math.sin(end);
      if (inner > 0) {
        const ix1 = cx + inner * Math.cos(end), iy1 = cy + inner * Math.sin(end), ix2 = cx + inner * Math.cos(start), iy2 = cy + inner * Math.sin(start);
        return `<path d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${ix1.toFixed(2)} ${iy1.toFixed(2)} A ${inner} ${inner} 0 ${large} 0 ${ix2.toFixed(2)} ${iy2.toFixed(2)} Z" fill="${color}" stroke="${escapeHtml(theme.background)}" stroke-width="1.5"/>`;
      }
      return `<path d="M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${color}" stroke="${escapeHtml(theme.background)}" stroke-width="1.5"/>`;
    }).join('');
    const legend = el.showLegend === false ? '' : values.slice(0, 5).map((value, index) => `<rect x="234" y="${52 + index * 24}" width="11" height="11" rx="2" fill="${chartSeriesColors(fill)[index % 6]}"/><text x="252" y="${62 + index * 24}" font-size="12" fill="${escapeHtml(theme.foreground)}">${escapeHtml((labels[index] || String(index + 1)).slice(0, 14))}</text>`).join('');
    return `<svg viewBox="0 0 ${width} ${height}" class="chart" role="img" aria-label="${escapeHtml(title || 'Chart')}">${titleMarkup}${slices}${legend}</svg>`;
  }
  const max = Math.max(...values.map(value => Math.abs(value)), 1), min = Math.min(...values, 0), span = Math.max(max - min, 1);
  const bottom = height - pad, left = pad, plotW = width - pad - 16, plotH = bottom - top - 10;
  if (type === 'horizontalBar') {
    const rowH = plotH / Math.max(values.length, 1);
    const bars = values.map((value, index) => {
      const barW = Math.max(2, (Math.abs(value) / max) * (plotW - 46));
      return `<rect x="${left + 42}" y="${(top + index * rowH + rowH * 0.18).toFixed(2)}" width="${barW.toFixed(2)}" height="${(rowH * 0.64).toFixed(2)}" rx="5" fill="${chartSeriesColors(fill)[index % 6]}"/><text x="${left + 36}" y="${(top + index * rowH + rowH * 0.58).toFixed(2)}" text-anchor="end" font-size="11" fill="${escapeHtml(theme.foreground)}">${escapeHtml((labels[index] || '').slice(0, 10))}</text>`;
    }).join('');
    return `<svg viewBox="0 0 ${width} ${height}" class="chart" role="img" aria-label="${escapeHtml(title || 'Chart')}">${titleMarkup}${bars}</svg>`;
  }
  const y = value => bottom - ((value - min) / span) * plotH;
  const grid = el.gridlines === false ? '' : [0, 0.5, 1].map(ratio => `<line x1="${left}" y1="${(bottom - ratio * plotH).toFixed(2)}" x2="${width - 12}" y2="${(bottom - ratio * plotH).toFixed(2)}" stroke="${escapeHtml(theme.foreground)}" stroke-opacity=".12"/>`).join('');
  if (type === 'line' || type === 'area') {
    const points = values.map((value, index) => `${(left + (index + 0.5) * (plotW / values.length)).toFixed(2)},${y(value).toFixed(2)}`);
    const area = type === 'area' ? `<polygon points="${left + 0.5 * (plotW / values.length)},${bottom} ${points.join(' ')} ${left + (values.length - 0.5) * (plotW / values.length)},${bottom}" fill="${escapeHtml(fill)}" fill-opacity=".18"/>` : '';
    const dots = values.map((value, index) => { const cx = left + (index + 0.5) * (plotW / values.length); return `<circle cx="${cx.toFixed(2)}" cy="${y(value).toFixed(2)}" r="4.5" fill="${escapeHtml(fill)}"/><text x="${cx.toFixed(2)}" y="${height - 12}" text-anchor="middle" font-size="11" fill="${escapeHtml(theme.foreground)}">${escapeHtml((labels[index] || '').slice(0, 9))}</text>`; }).join('');
    return `<svg viewBox="0 0 ${width} ${height}" class="chart" role="img" aria-label="${escapeHtml(title || 'Chart')}">${titleMarkup}${grid}<line x1="${left}" y1="${bottom}" x2="${width - 12}" y2="${bottom}" stroke="${escapeHtml(theme.foreground)}" stroke-opacity=".22"/>${area}<polyline fill="none" stroke="${escapeHtml(fill)}" stroke-width="3" points="${points.join(' ')}"/>${dots}</svg>`;
  }
  const slot = plotW / Math.max(values.length, 1);
  const bars = values.map((value, index) => {
    const barH = Math.max(2, (Math.abs(value) / max) * plotH);
    const x = left + index * slot + slot * 0.16, w = slot * 0.68;
    const label = el.showValues ? `<text x="${(x + w / 2).toFixed(2)}" y="${(bottom - barH - 6).toFixed(2)}" text-anchor="middle" font-size="11" font-weight="600" fill="${escapeHtml(theme.foreground)}">${escapeHtml(String(value))}</text>` : '';
    return `<rect x="${x.toFixed(2)}" y="${(bottom - barH).toFixed(2)}" width="${w.toFixed(2)}" height="${barH.toFixed(2)}" rx="5" fill="${chartSeriesColors(fill)[index % 6]}"/>${label}<text x="${(x + w / 2).toFixed(2)}" y="${height - 12}" text-anchor="middle" font-size="11" fill="${escapeHtml(theme.foreground)}">${escapeHtml((labels[index] || '').slice(0, 9))}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" class="chart" role="img" aria-label="${escapeHtml(title || 'Chart')}">${titleMarkup}${grid}<line x1="${left}" y1="${bottom}" x2="${width - 12}" y2="${bottom}" stroke="${escapeHtml(theme.foreground)}" stroke-opacity=".22"/>${bars}</svg>`;
}
export function shapeSvgMarkup(options = {}) {
  const kind = options.shape || 'rect';
  const fill = options.fill || '#0071e3';
  const stroke = options.stroke || '';
  const strokeWidth = Number(options.strokeWidth) || 0;
  const hasBorder = strokeWidth > 0 && Boolean(stroke);
  const border = hasBorder ? ` stroke="${escapeHtml(stroke)}" stroke-width="${strokeWidth}" vector-effect="non-scaling-stroke"` : '';
  const dash = options.lineStyle === 'dashed' ? ' stroke-dasharray="8 6"' : options.lineStyle === 'dotted' ? ' stroke-dasharray="2 5"' : '';
  if (kind === 'line') {
    const strokeColor = escapeHtml(stroke || fill || '#0071e3');
    const width = Math.max(2, strokeWidth || 4);
    const geometry = lineGeometry(options.linePath);
    const start = arrowheadPoints(options.startArrow, geometry.start), end = arrowheadPoints(options.endArrow, geometry.end);
    return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="slide-shape-svg" aria-hidden="true"><path d="${geometry.d}" fill="none" stroke="${strokeColor}" stroke-width="${width}" stroke-linecap="round"${dash} vector-effect="non-scaling-stroke"/>${start ? `<polygon points="${start}" fill="${strokeColor}"/>` : ''}${end ? `<polygon points="${end}" fill="${strokeColor}"/>` : ''}</svg>`;
  }
  const safeFill = escapeHtml(fill);
  if (kind === 'circle') return `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" class="slide-shape-svg" aria-hidden="true"><circle cx="50" cy="50" r="48" fill="${safeFill}"${border}${dash}/></svg>`;
  if (kind === 'ellipse') return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="slide-shape-svg" aria-hidden="true"><ellipse cx="50" cy="50" rx="48" ry="48" fill="${safeFill}"${border}${dash}/></svg>`;
  if (kind === 'rect' || kind === 'pill') {
    const rx = kind === 'pill' ? 50 : Math.max(0, Math.min(50, parseInt(options.radius || '0', 10) || 0));
    return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="slide-shape-svg" aria-hidden="true"><rect x="2" y="2" width="96" height="96" rx="${rx}" ry="${rx}" fill="${safeFill}"${border}${dash}/></svg>`;
  }
  const path = shapeSvgPath(kind), points = shapeSvgPoints(kind);
  if (path) return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="slide-shape-svg" aria-hidden="true"><path d="${path}" fill="${safeFill}" fill-rule="${shapeFillRule(kind) || 'nonzero'}"${border}${dash}/></svg>`;
  if (points) return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="slide-shape-svg" aria-hidden="true"><polygon points="${points}" fill="${safeFill}"${border}${dash}/></svg>`;
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="slide-shape-svg" aria-hidden="true"><rect x="2" y="2" width="96" height="96" rx="8" fill="${safeFill}"${border}${dash}/></svg>`;
}
function tableCellExportStyle(table, r, c, theme) {
  const style = tableCellStyleFor(table, r, c);
  const isHeader = table.header !== false && r === 0;
  const fill = style.fill || (isHeader ? (table.headerFill || theme.foreground) : (table.fill || '#ffffff'));
  const color = style.color || (isHeader ? readableText(fill) : (table.color || theme.foreground));
  const borderColor = style.borderColor || table.borderColor || '#d1d1d6';
  const borderWidth = style.borderWidth !== undefined ? style.borderWidth : (table.borderWidth !== undefined ? table.borderWidth : 1);
  const fontSize = ((style.size || table.size || 20) * 100 / SLIDE_WIDTH).toFixed(3);
  return [
    `background:${escapeHtml(fill)}`, `color:${escapeHtml(color)}`, `font-size:${fontSize}cqw`,
    `font-weight:${style.bold === true || (isHeader && style.bold !== false) ? 700 : (table.weight || 500)}`,
    `font-style:${style.italic ? 'italic' : 'normal'}`,
    `text-align:${style.align || table.align || 'left'}`,
    `vertical-align:${style.verticalAlign || 'middle'}`,
    `text-decoration:${[style.underline ? 'underline' : '', style.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none'}`,
    `border:${borderWidth}px ${style.lineStyle || table.lineStyle || 'solid'} ${escapeHtml(borderColor)}`,
    `padding:${((table.cellPadding ?? 10) * 100 / SLIDE_WIDTH).toFixed(3)}cqw`,
  ].join(';');
}
function readableText(hex) {
  const value = /^#[0-9a-f]{6}$/i.test(String(hex || '')) ? parseInt(String(hex).slice(1), 16) : 0;
  const r = (value >> 16) & 255, g = (value >> 8) & 255, b = value & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1d1d1f' : '#ffffff';
}
function tableExportMarkup(el, theme) {
  const table = normalizeTable(el);
  const rows = tableRowsOf(table), covered = tableCoveredCells(table);
  const colgroup = `<colgroup>${table.colWidths.map(width => `<col style="width:${width}%">`).join('')}</colgroup>`;
  const body = rows.map((row, r) => `<tr${table.header !== false && r === 0 ? ' class="table-head-row"' : ''}>${row.map((cell, c) => {
    if (covered.has(tableCellKey(r, c))) return '';
    const merge = table.merges.find(rowMerge => rowMerge.r === r && rowMerge.c === c);
    const span = merge ? ` rowspan="${merge.rs}" colspan="${merge.cs}"` : '';
    return `<td${span} style="${tableCellExportStyle(table, r, c, theme)}">${escapeHtml(cell)}</td>`;
  }).join('')}</tr>`).join('');
  return `<table class="el-table" style="border-collapse:collapse;table-layout:fixed;font-size:${((el.size || 20) * 100 / SLIDE_WIDTH).toFixed(3)}cqw;color:${escapeHtml(el.color || theme.foreground)};">${colgroup}<tbody>${body}</tbody></table>`;
}
function mediaExportMarkup(el, options = {}) {
  const label = mediaLabelFor(el, el.mediaKind === 'audio' ? 'Audio' : 'Video');
  if (el.itemId && !el.src) {
    const resolved = options.mediaUrls?.[el.id] || options.mediaUrls?.[el.itemId];
    if (resolved) {
      if (el.mediaKind === 'audio') return `<audio class="el-media" controls preload="metadata" src="${escapeHtml(resolved)}" style="width:100%;height:100%;"></audio>`;
      return `<video class="el-media" controls preload="metadata" playsinline src="${escapeHtml(resolved)}" style="width:100%;height:100%;object-fit:contain;background:#000;"></video>`;
    }
    return `<div class="el-placeholder el-media-poster" role="img" aria-label="${escapeHtml(label)}">${escapeHtml(label)}</div>`;
  }
  const media = mediaEmbedForElement(el);
  if (!media) return `<div class="el-placeholder" role="img" aria-label="${escapeHtml(label)}">${escapeHtml(label)}</div>`;
  if (media.provider === 'youtube' || media.provider === 'vimeo') {
    return `<iframe class="el-media" src="${escapeHtml(media.embedUrl)}" title="${escapeHtml(el.alt || media.title)}" loading="lazy" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" style="width:100%;height:100%;border:0;"></iframe>`;
  }
  if (media.kind === 'audio') return `<audio class="el-media" controls preload="metadata" src="${escapeHtml(media.src)}" style="width:100%;height:100%;"></audio>`;
  return `<video class="el-media" controls preload="metadata" playsinline src="${escapeHtml(media.src)}" style="width:100%;height:100%;object-fit:contain;background:#000;"></video>`;
}
export function elementExportMarkup(el, theme, options = {}) {
  const box = `left:${(el.x / SLIDE_WIDTH * 100).toFixed(3)}%;top:${(el.y / SLIDE_HEIGHT * 100).toFixed(3)}%;width:${(el.w / SLIDE_WIDTH * 100).toFixed(3)}%;height:${(el.h / SLIDE_HEIGHT * 100).toFixed(3)}%;${el.rot ? `transform:rotate(${el.rot}deg);` : ''}${el.opacity !== undefined ? `opacity:${el.opacity};` : ''}`;
  let inner = '';
  if (el.type === 'text') {
    const family = fontFamilyFor(el.font || theme.font);
    const size = (autofitTextSize(el) * 100) / SLIDE_WIDTH;
    const color = el.color || theme.foreground;
    const baseline = normalizeBaseline(el.baseline);
    const textStyle = baseline !== 'normal' ? `;font-size:.72em;vertical-align:${baseline}` : '';
    const style = `font-size:${size.toFixed(3)}cqw;font-weight:${el.weight || 500};color:${escapeHtml(color)};text-align:${el.align || 'left'};line-height:${el.lineHeight || 1.25};letter-spacing:${el.letterSpacing || 0}cqw;font-style:${el.italic ? 'italic' : 'normal'};text-decoration:${[el.underline ? 'underline' : '', el.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none'};${family ? `font-family:${family};` : ''}${el.highlight ? `background:${escapeHtml(el.highlight)};` : ''}display:flex;flex-direction:column;justify-content:${el.verticalAlign === 'middle' ? 'center' : el.verticalAlign === 'bottom' ? 'flex-end' : 'flex-start'};`;
    const text = decorateListText(el.text || '', el.list, el.listStyle, el.listStart);
    inner = `<div class="el-text" style="${style}"><span style="white-space:pre-wrap;${el.highlight ? `background:${escapeHtml(el.highlight)};` : ''}${textStyle}">${escapeHtml(text)}</span></div>`;
  } else if (el.type === 'shape' || el.type === 'line') {
    const shape = el.type === 'line' ? 'line' : effectiveShapeId(el);
    const shapeMarkup = shapeSvgMarkup({ shape, fill: el.fill || '#0071e3', stroke: el.borderColor, strokeWidth: el.borderWidth || 0, lineStyle: el.lineStyle, linePath: el.linePath, startArrow: el.startArrow, endArrow: el.endArrow, radius: el.radius });
    const shapeDiv = `<div class="el-shape" style="position:relative;width:100%;height:100%;${el.text ? 'display:flex;align-items:center;justify-content:center;padding:4%;' : ''}">${shapeMarkup}${el.text ? `<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:${escapeHtml(el.color || readableText(el.fill || '#0071e3'))};font-size:${((autofitTextSize(el) || el.size || 28) * 100 / SLIDE_WIDTH).toFixed(3)}cqw;font-weight:${el.weight || 600};text-align:${escapeHtml(el.align || 'center')};white-space:pre-wrap;">${escapeHtml(decorateListText(el.text, el.list, el.listStyle, el.listStart))}</span>` : ''}</div>`;
    inner = shapeDiv;
  } else if (el.type === 'image') {
    if (el.mediaKind) inner = mediaExportMarkup(el, options);
    else if (el.src) inner = `<img class="el-image" src="${escapeHtml(el.src)}" alt="${escapeHtml(el.alt || '')}" style="object-fit:${escapeHtml(el.fit || 'contain')};border-radius:${escapeHtml(el.radius || '0')};">`;
    else inner = `<div class="el-placeholder" role="img" aria-label="${escapeHtml(el.alt || 'Image')}">${escapeHtml(el.alt || 'Image')}</div>`;
  } else if (el.type === 'chart') inner = chartSvgMarkup(el, theme);
  else if (el.type === 'table') inner = tableExportMarkup(el, theme);
  const wrapped = el.link && /^(https?:|mailto:)/i.test(String(el.link)) ? `<a href="${escapeHtml(el.link)}" target="_blank" rel="noopener noreferrer" style="display:block;width:100%;height:100%;color:inherit;text-decoration:none;">${inner}</a>` : inner;
  return `<div class="el el-${escapeHtml(el.type)}" data-type="${escapeHtml(el.type)}" style="${box}">${wrapped}</div>`;
}
export function buildSlideHtmlExport(deck, options = {}) {
  const normalized = normalizeSlideDeck(deck, deck?.title || 'Presentation');
  const theme = themeFor(normalized.theme);
  const title = escapeHtml(normalized.title || options.title || 'Presentation');
  const visible = normalized.slides.filter(slide => !slide.hidden);
  const slides = (visible.length ? visible : normalized.slides).map((slide, index) => {
    const background = escapeHtml(slide.background || theme.background);
    const elements = (slide.elements || []).map(el => elementExportMarkup(el, theme, options)).join('');
    const number = slideShowsNumber(normalized, slide) ? `<span class="slide-number" aria-hidden="true">${normalized.slides.findIndex(row => row.id === slide.id) + 1}</span>` : '';
    const notes = slide.notes?.trim() ? `<aside class="slide-notes"><strong>${escapeHtml(options.notesLabel || 'Speaker notes')}</strong><p>${escapeHtml(slide.notes)}</p></aside>` : '';
    return `<section class="slide" id="slide-${index + 1}" style="background:${background};color:${escapeHtml(theme.foreground)};${fontFamilyFor(theme.font) ? `font-family:${fontFamilyFor(theme.font)};` : ''}">${elements}${number}${notes}</section>`;
  }).join('');
  return `<!doctype html>
<html lang="${escapeHtml(options.lang || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b0b0d;color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.deck{display:grid;gap:18px;justify-items:center;padding:24px 12px 72px}
.slide{position:relative;width:min(100%,1280px);aspect-ratio:16/9;overflow:hidden;border-radius:12px;container-type:inline-size;box-shadow:0 18px 50px -28px rgba(0,0,0,.7)}
.el{position:absolute;overflow:hidden}.el-text{width:100%;height:100%;padding:1.2%;white-space:pre-wrap;overflow-wrap:anywhere}
.el-shape{width:100%;height:100%}.el-shape svg{width:100%;height:100%;display:block}.el-image{width:100%;height:100%;display:block}.el-placeholder{display:grid;place-items:center;width:100%;height:100%;border:1px dashed rgba(127,127,127,.5);color:inherit;opacity:.7}.el-media{display:block;width:100%;height:100%;border:0}
.chart{width:100%;height:100%;display:block}.el-table{width:100%;height:100%;border-collapse:collapse;table-layout:fixed;background:#fff}
.el-table td{border:1px solid rgba(127,127,127,.35);padding:.6cqw 1cqw;overflow-wrap:anywhere;vertical-align:middle}
.el-table .table-head-row td{background:#1d1d1f;color:#fff;font-weight:600}
.slide-number{position:absolute;right:2.2%;bottom:2.4%;font-size:1.5cqw;font-weight:500;opacity:.55;font-variant-numeric:tabular-nums}
.slide-notes{display:none;position:absolute;inset:auto 2% 2% 2%;padding:12px 16px;border-radius:12px;background:rgba(10,10,14,.92);color:#f5f5f7;font-size:13px;line-height:1.45}
.show-notes .slide-notes{display:block}.slide-notes strong{display:block;margin-bottom:4px}.slide-notes p{margin:0;white-space:pre-wrap}
.deck-controls{position:fixed;inset:auto 50% 16px auto;transform:translateX(50%);display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:999px;background:rgba(28,28,32,.92);font-size:13px;z-index:5}
.deck-controls button{min-width:36px;min-height:32px;border:0;border-radius:999px;background:rgba(255,255,255,.12);color:#fff;cursor:pointer}
@media print{body{background:#fff}.deck{display:block;padding:0}.deck-controls{display:none}.slide{width:100%;border-radius:0;box-shadow:none;break-after:page;page-break-after:always}}
</style>
</head>
<body>
<main class="deck" id="deck">${slides}</main>
<div class="deck-controls" aria-label="Slides"><button type="button" data-prev aria-label="Previous slide">‹</button><span id="counter">1 / ${visible.length || normalized.slides.length}</span><button type="button" data-next aria-label="Next slide">›</button></div>
<script>
(function(){var slides=Array.prototype.slice.call(document.querySelectorAll('.slide'));if(!slides.length)return;var index=0;var counter=document.getElementById('counter');function show(next){index=Math.max(0,Math.min(slides.length-1,next));slides.forEach(function(slide,i){slide.hidden=i!==index;});if(counter)counter.textContent=(index+1)+' / '+slides.length;}var prev=document.querySelector('[data-prev]'),next=document.querySelector('[data-next]');if(prev)prev.addEventListener('click',function(){show(index-1);});if(next)next.addEventListener('click',function(){show(index+1);});document.addEventListener('keydown',function(event){if(event.key==='ArrowRight'||event.key===' '||event.key==='PageDown'){event.preventDefault();show(index+1);}else if(event.key==='ArrowLeft'||event.key==='PageUp'){event.preventDefault();show(index-1);}else if(event.key==='Home'){show(0);}else if(event.key==='End'){show(slides.length-1);}else if(event.key.toLowerCase()==='n'){document.body.classList.toggle('show-notes');}});show(0);})();
</script>
</body>
</html>`;
}
export function buildSlideOutline(deck) {
  const normalized = normalizeSlideDeck(deck, deck?.title || 'Presentation');
  const lines = ['# ' + normalized.title, ''];
  normalized.slides.forEach((slide, index) => {
    const summary = slideSummaryTitle(slide);
    lines.push(`## Slide ${index + 1}${slide.hidden ? ' (hidden)' : ''}${summary ? ': ' + summary : ''}`);
    for (const el of slide.elements || []) {
      if (el.type === 'text' && String(el.text || '').trim() && el.placeholder !== 'title') {
        const text = String(el.text).trim();
        const stripped = el.list === 'bullet' || el.list === 'number' ? text.split('\n').map(line => '- ' + line).join('\n') : text;
        lines.push('', stripped);
      } else if (el.type === 'table') {
        lines.push('');
        for (const row of tableRowsOf(el)) lines.push('| ' + row.map(cell => cell.replace(/\|/g, '\\|')).join(' | ') + ' |');
      } else if (el.type === 'chart' && el.title) {
        lines.push('', '**' + el.title + '**');
      }
    }
    if (String(slide.notes || '').trim()) lines.push('', '**Speaker notes**', '', String(slide.notes).trim());
    lines.push('');
  });
  return lines.join('\n').trimEnd() + '\n';
}
