// Pure-JS export engine for Visionary Slides: stored ZIP writer, SVG slides,
// PDF, PPTX (PresentationML), ODP (OpenDocument Presentation), plain text and
// browser canvas raster rendering. No paid dependencies or server round-trips.
import {
  SLIDE_HEIGHT, SLIDE_WIDTH, autofitTextSize, chartSvgMarkup, decorateListText, effectiveShapeId,
  escapeHtml, fontFamilyFor, lineGeometry, normalizeBaseline, normalizeSlideDeck, normalizeTable,
  parseChartElement, parseMediaEmbed, mediaLabelFor, arrowheadPoints, shapeFillRule, shapeSvgMarkup, shapeSvgPath, shapeSvgPoints,
  slideShowsNumber, tableCellKey, tableCellStyleFor, tableCoveredCells, tableRowsOf, themeFor,
} from './slideFormat.js';

const encoder = new TextEncoder();
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();
function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function dosDateTime(date = new Date('2026-01-01T00:00:00Z')) {
  const year = Math.max(1980, date.getUTCFullYear());
  return {
    time: ((date.getUTCHours() & 31) << 11) | ((date.getUTCMinutes() & 63) << 5) | ((date.getUTCSeconds() >> 1) & 31),
    date: (((year - 1980) & 127) << 9) | (((date.getUTCMonth() + 1) & 15) << 5) | (date.getUTCDate() & 31),
  };
}
function concatBytes(chunks) {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}
export function createStoredZip(entries, date = new Date('2026-01-01T00:00:00Z')) {
  const { time, date: dosDate } = dosDateTime(date);
  const localChunks = [], centralChunks = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = typeof entry.data === 'string' ? encoder.encode(entry.data) : (entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data));
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true); lv.setUint16(10, time, true); lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true); local.set(name, 30);
    localChunks.push(local, data);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true); cv.setUint16(12, time, true); cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
    central.set(name, 46);
    centralChunks.push(central);
    offset += local.length + data.length;
  }
  const centralSize = centralChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true); ev.setUint16(20, 0, true);
  return concatBytes([...localChunks, ...centralChunks, end]);
}

export const slideExportMime = {
  pdf: 'application/pdf', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odp: 'application/vnd.oasis.opendocument.presentation', txt: 'text/plain;charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpeg: 'image/jpeg', zip: 'application/zip',
};
export const slideExportExtensions = { pdf: 'pdf', pptx: 'pptx', odp: 'odp', txt: 'txt', svg: 'svg', png: 'png', jpeg: 'jpg', zip: 'zip' };

function xmlEscape(value) { return escapeHtml(value); }
export function readableTextForExport(hex) {
  const value = /^#[0-9a-f]{6}$/i.test(String(hex || '')) ? parseInt(String(hex).slice(1), 16) : 0;
  const r = (value >> 16) & 255, g = (value >> 8) & 255, b = value & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1d1d1f' : '#ffffff';
}
function activeSlides(deck) {
  const visible = deck.slides.filter(slide => !slide.hidden);
  return visible.length ? visible : deck.slides;
}
function hex6(value, fallback = '#000000') {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(value || ''));
  return (match ? match[1] : String(fallback).replace('#', '')).toUpperCase();
}
function pxToEmu(px) { return Math.round(Number(px || 0) * 9525); }
function rgbPdf(hex, fallback = '#000000') {
  const value = parseInt(hex6(hex, fallback), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255].map(part => part.toFixed(3)).join(' ');
}
function asciiText(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n').replace(/[^\x20-\x7e\n]/g, ch => (ch === '“' || ch === '”' ? '"' : ch === '‘' || ch === '’' ? "'" : ch === '–' || ch === '—' ? '-' : '?'));
}

// ---------------------------------------------------------------------------
// SVG slide images
// ---------------------------------------------------------------------------
function svgWrapInner(svgMarkup, attrs) {
  return svgMarkup.replace('<svg ', `<svg ${attrs} `);
}
function svgTextLines(el, theme) {
  const lines = decorateListText(el.text || '', el.list, el.listStyle, el.listStart).split('\n');
  const size = autofitTextSize(el);
  const align = el.align || 'left';
  const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
  const lineHeight = size * (el.lineHeight || 1.25);
  const totalHeight = lines.length * lineHeight;
  const padding = Number(el.padding) || 0;
  let startY = padding + size * 0.85;
  if (el.verticalAlign === 'middle') startY = Math.max(padding + size * 0.85, (Number(el.h) - totalHeight) / 2 + size * 0.85);
  else if (el.verticalAlign === 'bottom') startY = Math.max(padding + size * 0.85, Number(el.h) - padding - totalHeight + size * 0.85);
  const availableWidth = Math.max(20, Number(el.w) - padding * 2);
  const maxChars = Math.max(1, Math.floor(availableWidth / (size * 0.55)));
  const wrapped = [];
  for (const line of lines) {
    if (line.length <= maxChars) { wrapped.push(line); continue; }
    let rest = line;
    while (rest.length > maxChars) { wrapped.push(rest.slice(0, maxChars)); rest = rest.slice(maxChars); }
    if (rest) wrapped.push(rest);
  }
  const x = align === 'center' ? padding + availableWidth / 2 : align === 'right' ? padding + availableWidth : padding;
  return wrapped.map((line, index) => `<text x="${x.toFixed(2)}" y="${(startY + index * lineHeight).toFixed(2)}" font-size="${size}" font-weight="${el.weight || 500}" font-style="${el.italic ? 'italic' : 'normal'}" fill="${escapeHtml(el.color || theme.foreground)}" text-anchor="${anchor}" font-family="${escapeHtml(fontFamilyFor(el.font || theme.font) || 'Arial, Helvetica, sans-serif')}"${el.underline ? ' text-decoration="underline"' : ''}${el.strike ? ' text-decoration="line-through"' : ''}>${escapeHtml(line)}</text>`).join('');
}
function svgTable(el, theme) {
  const table = normalizeTable(el);
  const rows = tableRowsOf(table), covered = tableCoveredCells(table);
  const cellW = (table.colWidths || []).map(width => (Number(el.w) * width) / 100);
  const cellH = (table.rowHeights || []).map(height => (Number(el.h) * height) / 100);
  const xAt = col => cellW.slice(0, col).reduce((sum, value) => sum + value, 0);
  const yAt = row => cellH.slice(0, row).reduce((sum, value) => sum + value, 0);
  const out = [];
  rows.forEach((row, r) => row.forEach((cell, c) => {
    if (covered.has(tableCellKey(r, c))) return;
    const merge = table.merges.find(item => item.r === r && item.c === c);
    const spanW = cellW.slice(c, c + (merge?.cs || 1)).reduce((sum, value) => sum + value, 0);
    const spanH = cellH.slice(r, r + (merge?.rs || 1)).reduce((sum, value) => sum + value, 0);
    const style = tableCellStyleFor(table, r, c);
    const isHeader = table.header !== false && r === 0;
    const fill = style.fill || (isHeader ? (table.headerFill || theme.foreground) : (table.fill || '#ffffff'));
    const color = style.color || (isHeader ? readableTextForExport(fill) : (table.color || theme.foreground));
    const borderColor = style.borderColor || table.borderColor || '#d1d1d6';
    const borderWidth = style.borderWidth !== undefined ? style.borderWidth : (table.borderWidth ?? 1);
    const size = style.size || table.size || 20;
    const x = xAt(c), y = yAt(r);
    out.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${spanW.toFixed(2)}" height="${spanH.toFixed(2)}" fill="${escapeHtml(fill)}" stroke="${escapeHtml(borderColor)}" stroke-width="${borderWidth}"${table.lineStyle === 'dashed' ? ' stroke-dasharray="6 4"' : table.lineStyle === 'dotted' ? ' stroke-dasharray="2 4"' : ''}/>`);
    const align = style.align || table.align || 'left';
    const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
    const tx = align === 'center' ? x + spanW / 2 : align === 'right' ? x + spanW - 6 : x + 6;
    const ty = y + spanH / 2 + size * 0.35;
    const weight = style.bold === true || (isHeader && style.bold !== false) ? 700 : (table.weight || 500);
    if (cell) out.push(`<text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" font-size="${size}" font-weight="${weight}" font-style="${style.italic ? 'italic' : 'normal'}" fill="${escapeHtml(color)}" text-anchor="${anchor}">${escapeHtml(cell.slice(0, 80))}</text>`);
  }));
  return out.join('');
}
function svgElement(el, theme) {
  const x = Number(el.x) || 0, y = Number(el.y) || 0, w = Number(el.w) || 0, h = Number(el.h) || 0;
  const rot = Number(el.rot) || 0;
  const transform = rot ? ` transform="rotate(${rot} ${(x + w / 2).toFixed(2)} ${(y + h / 2).toFixed(2)})"` : '';
  const opacity = el.opacity !== undefined && el.opacity !== null ? ` opacity="${el.opacity}"` : '';
  let inner = '';
  if (el.type === 'text') {
    const lines = svgTextLines(el, theme);
    const highlight = el.highlight ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeHtml(el.highlight)}" opacity=".55"/>` : '';
    inner = `${highlight}<g transform="translate(${x} ${y})">${lines}</g>`;
  } else if (el.type === 'shape' || el.type === 'line') {
    const shape = el.type === 'line' ? 'line' : effectiveShapeId(el);
    const shapeSvg = shapeSvgMarkup({ shape, fill: el.fill || '#0071e3', stroke: el.borderColor, strokeWidth: el.borderWidth || 0, lineStyle: el.lineStyle, linePath: el.linePath, startArrow: el.startArrow, endArrow: el.endArrow, radius: el.radius });
    const nested = svgWrapInner(shapeSvg, `x="${x}" y="${y}" width="${w}" height="${h}"`);
    const text = el.text ? `<g transform="translate(${x} ${y})"><foreignObject width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml" style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;padding:4%;box-sizing:border-box;color:${escapeHtml(el.color || readableTextForExport(el.fill || '#0071e3'))};font:${el.italic ? 'italic ' : ''}${el.weight || 600} ${(el.size || 28)}px Arial,sans-serif;text-align:${escapeHtml(el.align || 'center')};white-space:pre-wrap;">${escapeHtml(decorateListText(el.text, el.list, el.listStyle, el.listStart))}</div></foreignObject></g>` : '';
    inner = nested + text;
  } else if (el.type === 'image') {
    const media = el.mediaKind && el.src ? parseMediaEmbed(el.src) : null;
    if (el.mediaKind) {
      const poster = el.itemId && !el.src ? mediaLabelFor(el, el.mediaKind === 'audio' ? 'Audio' : 'Video') : '';
      const detail = el.itemId && !el.src ? poster : (media?.embedUrl || el.src || mediaLabelFor(el, el.mediaKind === 'audio' ? 'Audio' : 'Video'));
      inner = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#1d1d1f" opacity=".86"/><text x="${(x + w / 2).toFixed(2)}" y="${(y + h / 2 - 4).toFixed(2)}" text-anchor="middle" font-size="${Math.max(16, Math.min(34, h / 5))}" font-weight="600" fill="#ffffff">${escapeHtml(el.mediaKind === 'audio' ? 'Audio' : 'Video')}</text><text x="${(x + w / 2).toFixed(2)}" y="${(y + h / 2 + 22).toFixed(2)}" text-anchor="middle" font-size="13" fill="#d3d3d8">${escapeHtml(String(detail || '').slice(0, 64))}</text>`;
    } else if (el.src) {
      inner = `<image x="${x}" y="${y}" width="${w}" height="${h}" href="${escapeHtml(el.src)}" preserveAspectRatio="${el.fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet'}"/>`;
    } else {
      inner = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#f1f3f4" stroke="#9aa0a6" stroke-dasharray="6 5"/><text x="${(x + w / 2).toFixed(2)}" y="${(y + h / 2 + 6).toFixed(2)}" text-anchor="middle" font-size="18" fill="#5f6368">${escapeHtml(el.alt || 'Image')}</text>`;
    }
  } else if (el.type === 'chart') {
    const chart = chartSvgMarkup(el, theme);
    inner = svgWrapInner(chart, `x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none"`);
  } else if (el.type === 'table') {
    inner = `<g transform="translate(${x} ${y})">${svgTable(el, theme)}</g>`;
  }
  const link = el.link && /^(https?:|mailto:)/i.test(String(el.link)) ? `<a href="${escapeHtml(el.link)}">${inner}</a>` : inner;
  return `<g${transform}${opacity}>${link}</g>`;
}
function slideSvg(deck, slide, theme) {
  const background = escapeHtml(slide.background || theme.background);
  const elements = (slide.elements || []).map(el => svgElement(el, theme)).join('');
  const deckIndex = deck.slides.findIndex(row => row.id === slide.id);
  const number = slideShowsNumber(deck, slide) ? `<text x="${SLIDE_WIDTH - 48}" y="${SLIDE_HEIGHT - 36}" text-anchor="end" font-size="20" font-family="Arial, sans-serif" fill="${escapeHtml(theme.foreground)}" opacity=".55">${deckIndex + 1}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" viewBox="0 0 ${SLIDE_WIDTH} ${SLIDE_HEIGHT}" role="img" aria-label="${escapeHtml(slide.notes || deck.title || 'Slide')}"><rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="${background}"/>${elements}${number}</svg>`;
}
export function buildSlideSvgSlides(deck) {
  const normalized = normalizeSlideDeck(deck, deck?.title || 'Presentation');
  const theme = themeFor(normalized.theme);
  return activeSlides(normalized).map((slide, index) => ({ name: `Slide ${index + 1}.svg`, svg: slideSvg(normalized, slide, theme) }));
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------
function pdfEscape(value) {
  return asciiText(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}
function pdfWrapLines(text, width, size) {
  const maxChars = Math.max(4, Math.floor(width / (size * 0.52)));
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    let rest = raw;
    if (!rest) { out.push(''); continue; }
    while (rest.length > maxChars) { out.push(rest.slice(0, maxChars)); rest = rest.slice(maxChars); }
    out.push(rest);
  }
  return out;
}
function pdfShapePath(kind, x, y, w, h) {
  const pointsText = shapeSvgPoints(kind);
  if (pointsText) {
    const points = pointsText.split(',').map(pair => pair.trim().split(/\s+/).map(value => Number(value)));
    if (points.length >= 3 && points.every(pair => pair.length === 2 && pair.every(Number.isFinite))) {
      return points.map(([px, py], index) => `${(x + (px / 100) * w).toFixed(2)} ${(y + (h - (py / 100) * h)).toFixed(2)} ${index === 0 ? 'm' : 'l'}`).join(' ') + ' h';
    }
  }
  return `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`;
}
function buildPdfPageContent(slide, deck, theme) {
  const scale = 0.75, pageW = SLIDE_WIDTH * scale, pageH = SLIDE_HEIGHT * scale;
  const sx = value => (Number(value) || 0) * scale, sy = value => pageH - (Number(value) || 0) * scale;
  const ops = [];
  const bg = rgbPdf(slide.background || theme.background, '#ffffff');
  ops.push(`${bg} rg 0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)} re f`);
  for (const el of slide.elements || []) {
    const x = Number(el.x) || 0, y = Number(el.y) || 0, w = Number(el.w) || 0, h = Number(el.h) || 0;
    const opacity = el.opacity !== undefined && el.opacity !== null ? Math.max(0, Math.min(1, Number(el.opacity))) : 1;
    if (opacity < 1) ops.push(`q`);
    if (el.type === 'text') {
      const text = decorateListText(el.text || '', el.list, el.listStyle, el.listStart);
      const size = autofitTextSize(el) * scale;
      const lineHeight = size * (el.lineHeight || 1.25);
      const padding = (Number(el.padding) || 0) * scale;
      const lines = pdfWrapLines(text, Math.max(20, w * scale - padding * 2), size);
      const total = lines.length * lineHeight;
      let top = sy(y) - Math.max(size, (el.verticalAlign === 'middle' ? (h * scale - total) / 2 : el.verticalAlign === 'bottom' ? h * scale - total : 0) + padding + size * 0.8);
      const font = (el.weight || 500) >= 650 || el.bold ? 'F2' : 'F1';
      ops.push(`${rgbPdf(el.color || theme.foreground)} rg`);
      const align = el.align || 'left';
      for (const line of lines) {
        const textWidth = line.length * size * 0.5;
        const tx = align === 'center' ? sx(x) + (w * scale) / 2 - textWidth / 2 : align === 'right' ? sx(x) + w * scale - padding - textWidth : sx(x) + padding;
        if (line.trim()) ops.push(`BT /${font} ${size.toFixed(2)} Tf ${rgbPdf(el.color || theme.foreground)} rg ${tx.toFixed(2)} ${top.toFixed(2)} Td (${pdfEscape(line)}) Tj ET`);
        top -= lineHeight;
      }
    } else if (el.type === 'shape' || el.type === 'line') {
      const shape = el.type === 'line' ? 'line' : effectiveShapeId(el);
      const fill = el.fill || '#0071e3';
      const stroke = el.borderColor || fill;
      const strokeWidth = Math.max(0, Number(el.borderWidth) || (el.type === 'line' ? 4 : 0)) * scale;
      if (shape === 'line') {
        const geometry = lineGeometry(el.linePath);
        const start = geometry.start, end = geometry.end;
        const x1 = sx(x + (start.x / 100) * w), y1 = sy(y + (start.y / 100) * h);
        const x2 = sx(x + (end.x / 100) * w), y2 = sy(y + (end.y / 100) * h);
        ops.push(`q ${rgbPdf(stroke, fill)} RG ${Math.max(0.5, strokeWidth).toFixed(2)} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`);
        for (const [arrow, endpoint, px, py] of [[el.startArrow, start, x1, y1], [el.endArrow, end, x2, y2]]) {
          const points = arrowheadPoints(arrow, endpoint, 9);
          if (!points) continue;
          const mapped = points.split(' ').map(pair => {
            const [ax, ay] = pair.split(',').map(Number);
            return `${(sx(x) + (ax / 100) * w * scale).toFixed(2)} ${sy(y + (ay / 100) * h).toFixed(2)}`;
          });
          ops.push(`q ${rgbPdf(stroke, fill)} rg ${mapped[0]} m ${mapped.slice(1).map(p => `${p} l`).join(' ')} h f Q`);
        }
      } else {
        const paint = strokeWidth > 0 ? 'B' : 'f';
        if (shape === 'circle' || shape === 'ellipse') {
          const rx = (w * scale) / 2, ry = (h * scale) / 2, cx = sx(x + w / 2), cy = sy(y + h / 2);
          const k = 0.5523;
          ops.push('q');
          ops.push(`${rgbPdf(fill)} rg ${strokeWidth > 0 ? `${rgbPdf(stroke)} RG ${strokeWidth.toFixed(2)} w` : ''}`);
          ops.push(`${(cx + rx).toFixed(2)} ${cy.toFixed(2)} m`);
          ops.push(`${(cx + rx).toFixed(2)} ${(cy + k * ry).toFixed(2)} ${(cx + k * rx).toFixed(2)} ${(cy + ry).toFixed(2)} ${cx.toFixed(2)} ${(cy + ry).toFixed(2)} c`);
          ops.push(`${(cx - k * rx).toFixed(2)} ${(cy + ry).toFixed(2)} ${(cx - rx).toFixed(2)} ${(cy + k * ry).toFixed(2)} ${(cx - rx).toFixed(2)} ${cy.toFixed(2)} c`);
          ops.push(`${(cx - rx).toFixed(2)} ${(cy - k * ry).toFixed(2)} ${(cx - k * rx).toFixed(2)} ${(cy - ry).toFixed(2)} ${cx.toFixed(2)} ${(cy - ry).toFixed(2)} c`);
          ops.push(`${(cx + k * rx).toFixed(2)} ${(cy - ry).toFixed(2)} ${(cx + rx).toFixed(2)} ${(cy - k * ry).toFixed(2)} ${(cx + rx).toFixed(2)} ${cy.toFixed(2)} c`);
          ops.push(`${paint} Q`);
        } else {
          const path = pdfShapePath(shape, sx(x), sy(y + h), w * scale, h * scale);
          ops.push(`q ${rgbPdf(fill)} rg ${strokeWidth > 0 ? `${rgbPdf(stroke)} RG ${strokeWidth.toFixed(2)} w` : ''} ${path} ${paint} Q`);
        }
      }
      if (el.text) {
        const size = (el.size || 28) * scale;
        const lines = pdfWrapLines(decorateListText(el.text, el.list, el.listStyle, el.listStart), Math.max(20, w * scale - 12), size);
        const total = lines.length * size * 1.2;
        let ty = sy(y + h / 2) + total / 2 - size * 0.9;
        const font = (el.weight || 600) >= 650 ? 'F2' : 'F1';
        const color = el.color || readableTextForExport(fill);
        for (const line of lines) {
          const approx = line.length * size * 0.5;
          const tx = sx(x + w / 2) - approx / 2;
          if (line.trim()) ops.push(`BT /${font} ${size.toFixed(2)} Tf ${rgbPdf(color)} rg ${tx.toFixed(2)} ${ty.toFixed(2)} Td (${pdfEscape(line)}) Tj ET`);
          ty -= size * 1.2;
        }
      }
    } else if (el.type === 'image') {
      const media = el.mediaKind && el.src ? parseMediaEmbed(el.src) : null;
      const kindLabel = el.mediaKind === 'audio' ? 'Audio' : 'Video';
      const label = el.mediaKind
        ? (el.itemId && !el.src ? `${kindLabel}: ${mediaLabelFor(el, kindLabel)}` : kindLabel)
        : (el.alt || (el.src ? 'Image' : 'Image placeholder'));
      ops.push(`q ${rgbPdf('#f1f3f4')} rg ${rgbPdf('#9aa0a6')} RG 1 w ${sx(x).toFixed(2)} ${sy(y + h).toFixed(2)} ${(w * scale).toFixed(2)} ${(h * scale).toFixed(2)} re B Q`);
      const size = Math.max(8, Math.min(24, h * scale / 5));
      ops.push(`BT /F2 ${size.toFixed(2)} Tf ${rgbPdf('#5f6368')} rg ${(sx(x) + 8).toFixed(2)} ${(sy(y + h / 2)).toFixed(2)} Td (${pdfEscape(label.slice(0, 60))}) Tj ET`);
      if (media?.embedUrl || (el.src && !el.itemId)) {
        ops.push(`BT /F1 ${(size * 0.55).toFixed(2)} Tf ${rgbPdf('#5f6368')} rg ${(sx(x) + 8).toFixed(2)} ${(sy(y + h / 2) - size).toFixed(2)} Td (${pdfEscape(String(media?.embedUrl || el.src).slice(0, 80))}) Tj ET`);
      }
    } else if (el.type === 'chart') {
      const { labels, values } = parseChartElement(el);
      const title = el.title || 'Chart';
      ops.push(`BT /F2 ${Math.max(10, Math.min(20, h * scale / 16)).toFixed(2)} Tf ${rgbPdf(theme.foreground)} rg ${(sx(x) + 8).toFixed(2)} ${(sy(y) - 18).toFixed(2)} Td (${pdfEscape(title.slice(0, 60))}) Tj ET`);
      const max = Math.max(...values.map(value => Math.abs(value)), 1);
      const plotW = w * scale - 24, plotH = h * scale - 48;
      const colors = [el.fill || theme.accent, '#34a853', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'];
      if (!values.length) {
        ops.push(`BT /F1 10 Tf ${rgbPdf(theme.foreground)} rg ${(sx(x) + 8).toFixed(2)} ${(sy(y + h / 2)).toFixed(2)} Td (No data) Tj ET`);
      } else {
        const slot = plotW / values.length;
        values.forEach((value, index) => {
          const barH = Math.max(1, (Math.abs(value) / max) * (plotH - 14));
          const bx = sx(x) + 12 + index * slot + slot * 0.18, by = sy(y + h) + 22;
          ops.push(`${rgbPdf(colors[index % colors.length])} rg ${bx.toFixed(2)} ${by.toFixed(2)} ${(slot * 0.64).toFixed(2)} ${barH.toFixed(2)} re f`);
          const label = (labels[index] || String(index + 1)).slice(0, 10);
          ops.push(`BT /F1 ${Math.max(7, Math.min(10, slot * 0.22)).toFixed(2)} Tf ${rgbPdf(theme.foreground)} rg ${(bx + slot * 0.1).toFixed(2)} ${(by - 10).toFixed(2)} Td (${pdfEscape(label)}) Tj ET`);
        });
      }
    } else if (el.type === 'table') {
      const table = normalizeTable(el);
      const rows = tableRowsOf(table), covered = tableCoveredCells(table);
      const colW = (table.colWidths || []).map(value => (w * scale * value) / 100);
      const rowH = (table.rowHeights || []).map(value => (h * scale * value) / 100);
      let top = sy(y);
      rows.forEach((row, r) => {
        const rh = rowH[r] || 0;
        let left = sx(x);
        row.forEach((cell, c) => {
          const cw = colW[c] || 0;
          if (!covered.has(tableCellKey(r, c))) {
            const merge = table.merges.find(item => item.r === r && item.c === c);
            const spanW = colW.slice(c, c + (merge?.cs || 1)).reduce((sum, value) => sum + value, 0);
            const spanH = rowH.slice(r, r + (merge?.rs || 1)).reduce((sum, value) => sum + value, 0);
            const style = tableCellStyleFor(table, r, c);
            const isHeader = table.header !== false && r === 0;
            const fill = style.fill || (isHeader ? (table.headerFill || theme.foreground) : (table.fill || '#ffffff'));
            const color = style.color || (isHeader ? readableTextForExport(fill) : (table.color || theme.foreground));
            ops.push(`q ${rgbPdf(fill)} rg ${rgbPdf(style.borderColor || table.borderColor || '#d1d1d6')} RG 0.6 w ${left.toFixed(2)} ${(top - spanH).toFixed(2)} ${spanW.toFixed(2)} ${spanH.toFixed(2)} re B Q`);
            if (cell) {
              const size = Math.max(6, Math.min(14, (style.size || table.size || 20) * scale * 0.75));
              const bold = style.bold === true || (isHeader && style.bold !== false) ? 'F2' : 'F1';
              ops.push(`BT /${bold} ${size.toFixed(2)} Tf ${rgbPdf(color)} rg ${(left + 4).toFixed(2)} ${(top - spanH / 2 - size * 0.25).toFixed(2)} Td (${pdfEscape(cell.slice(0, 60))}) Tj ET`);
            }
          }
          left += cw;
        });
        top -= rh;
      });
    }
    if (opacity < 1) ops.push('Q');
  }
  if (slideShowsNumber(deck, slide)) {
    const number = deck.slides.findIndex(row => row.id === slide.id) + 1;
    ops.push(`BT /F1 12 Tf ${rgbPdf(theme.foreground)} rg ${(pageW - 34).toFixed(2)} 16 Td (${number}) Tj ET`);
  }
  return ops.join('\n');
}
export function buildSlidePdf(deck) {
  const normalized = normalizeSlideDeck(deck, deck?.title || 'Presentation');
  const theme = themeFor(normalized.theme);
  const slides = activeSlides(normalized);
  const objects = [];
  const addObject = body => { objects.push(body); return objects.length; };
  const catalogId = addObject('<< /Type /Catalog /Pages 2 0 R >>');
  const pagesId = addObject('PAGES');
  const fontRegular = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBold = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pageIds = [];
  for (const slide of slides) {
    const content = buildPdfPageContent(slide, normalized, theme);
    const contentId = addObject(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const pageId = addObject(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${(SLIDE_WIDTH * 0.75).toFixed(2)} ${(SLIDE_HEIGHT * 0.75).toFixed(2)}] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const title = pdfEscape(normalized.title || 'Presentation');
  const infoId = addObject(`<< /Title (${title}) /Producer (Visionary Slides) /Creator (Visionary Slides) >>`);
  let output = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(output.length);
    output += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = output.length;
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) output += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  output += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return encoder.encode(output);
}

// ---------------------------------------------------------------------------
// PPTX (PresentationML)
// ---------------------------------------------------------------------------
const PPTX_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const PRESET_SHAPES = {
  rect: 'rect', pill: 'roundRect', circle: 'ellipse', ellipse: 'ellipse', line: 'line', triangle: 'triangle', rightTriangle: 'rtTriangle',
  star: 'star5', star4: 'star4', star6: 'star6', star8: 'star8', star12: 'star12', diamond: 'diamond', hexagon: 'hexagon', octagon: 'octagon',
  pentagon: 'pentagon', parallelogram: 'parallelogram', trapezoid: 'trapezoid', arrowRight: 'rightArrow', arrowLeft: 'leftArrow',
  arrowDouble: 'leftRightArrow', arrowLeftRight: 'leftRightArrow', arrowUp: 'upArrow', arrowDown: 'downArrow', arrowBent: 'bentArrow',
  arrowUTurn: 'uturnArrow', chevron: 'chevron', cross: 'plus', heart: 'heart', speech: 'wedgeRectCallout', calloutRound: 'wedgeRoundRectCallout',
  calloutOval: 'wedgeEllipseCallout', calloutCloud: 'cloudCallout', cloud: 'cloud', lightning: 'lightningBolt', sun: 'sun', moon: 'moon',
  donut: 'donut', teardrop: 'teardrop', frame: 'frame',
};
const PPTX_FONTS = { system: 'Arial', serif: 'Georgia', rounded: 'Arial Rounded MT Bold', mono: 'Consolas' };
const PPTX_ARROWS = { none: 'none', triangle: 'triangle', open: 'arrow', circle: 'oval', diamond: 'diamond', square: 'square' };
function pptxFont(el, theme) { return PPTX_FONTS[el?.font || theme?.font] || 'Arial'; }
function pptxTextRunXml(el, theme) {
  const size = Math.round(autofitTextSize(el) * 75);
  const color = hex6(el.color || theme.foreground, '#1d1d1f');
  const baseline = normalizeBaseline(el.baseline);
  const baselineAttr = baseline === 'super' ? ' baseline="30000"' : baseline === 'sub' ? ' baseline="-25000"' : '';
  const attrs = `lang="en-US" sz="${size}"${(el.weight || 500) >= 650 ? ' b="1"' : ''}${el.italic ? ' i="1"' : ''}${el.underline ? ' u="sng"' : ''}${el.strike ? ' strike="sngStrike"' : ''}${baselineAttr} dirty="0"`;
  const fill = `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`;
  const latin = `<a:latin typeface="${xmlEscape(pptxFont(el, theme))}"/>`;
  return `<a:rPr ${attrs}>${fill}${latin}</a:rPr>`;
}
function pptxTextBody(el, theme, options = {}) {
  const pad = Math.round((Number(el.padding) || 0) * 9525);
  const lIns = options.inset !== undefined ? options.inset : pad;
  const anchor = el.verticalAlign === 'middle' ? 'ctr' : el.verticalAlign === 'bottom' ? 'b' : 't';
  const algn = el.align === 'center' ? 'ctr' : el.align === 'right' ? 'r' : 'l';
  const text = decorateListText(el.text || '', el.list, el.listStyle, el.listStart);
  const lines = text.split('\n');
  const paragraphs = lines.map(line => `<a:p><a:pPr algn="${algn}"${el.lineHeight ? `><a:lnSpc><a:spcPct val="${Math.round((el.lineHeight / 1.25) * 100000)}"/></a:lnSpc></a:pPr>` : '/>'}<a:r>${pptxTextRunXml(el, theme)}<a:t>${xmlEscape(line)}</a:t></a:r></a:p>`).join('');
  const body = `<p:txBody><a:bodyPr wrap="square" lIns="${lIns}" tIns="${lIns}" rIns="${lIns}" bIns="${lIns}" anchor="${anchor}">${el.autofit === 'shrink' ? '<a:normAutofit/>' : ''}</a:bodyPr><a:lstStyle/>${paragraphs || '<a:p><a:endParaRPr lang="en-US"/></a:p>'}</p:txBody>`;
  return body;
}
function pptxXfrm(el) {
  const x = pxToEmu(el.x), y = pxToEmu(el.y), cx = Math.max(1, pxToEmu(el.w)), cy = Math.max(1, pxToEmu(el.h));
  const rot = el.rot ? ` rot="${Math.round((Number(el.rot) || 0) * 60000)}"` : '';
  const flip = el.flipH ? ' flipH="1"' : '';
  return `<a:xfrm${rot}${flip}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;
}
function pptxLineXml(el, theme, options = {}) {
  const width = Math.max(0, Number(el.borderWidth) || (options.defaultWidth || 0));
  const color = hex6(el.borderColor || el.fill || theme.accent, '#1d1d1f');
  if (width === 0) return '<a:ln><a:noFill/></a:ln>';
  const dash = el.lineStyle === 'dashed' ? '<a:prstDash val="dash"/>' : el.lineStyle === 'dotted' ? '<a:prstDash val="sysDot"/>' : '';
  const head = options.startArrow ? `<a:headEnd type="${PPTX_ARROWS[options.startArrow] || 'none'}"/>` : '';
  const tail = options.endArrow ? `<a:tailEnd type="${PPTX_ARROWS[options.endArrow] || 'none'}"/>` : '';
  return `<a:ln w="${pxToEmu(Math.max(width, options.minWidth || 0))}" cap="rnd"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>${dash}${head}${tail}</a:ln>`;
}
function pptxShapeElement(el, theme, shapeId, id) {
  const preset = PRESET_SHAPES[shapeId] || 'rect';
  const isText = el.type === 'text';
  const isLine = el.type === 'line' || shapeId === 'line';
  const fill = isLine || isText ? '<a:noFill/>' : `<a:solidFill><a:srgbClr val="${hex6(el.fill || theme.accent, '#0071e3')}"/></a:solidFill>`;
  const line = isLine
    ? `<a:ln w="${pxToEmu(Math.max(2, Number(el.borderWidth) || 4))}" cap="rnd"><a:solidFill><a:srgbClr val="${hex6(el.borderColor || el.fill || theme.accent, '#0071e3')}"/></a:solidFill>${el.lineStyle === 'dashed' ? '<a:prstDash val="dash"/>' : el.lineStyle === 'dotted' ? '<a:prstDash val="sysDot"/>' : ''}<a:headEnd type="${PPTX_ARROWS[el.startArrow] || 'none'}"/><a:tailEnd type="${PPTX_ARROWS[el.endArrow] || 'none'}"/></a:ln>`
    : isText ? '<a:ln><a:noFill/></a:ln>' : pptxLineXml(el, theme);
  const hasText = el.text !== undefined && String(el.text || '').length > 0 && (el.type !== 'shape' || !el.placeholder);
  const txBody = hasText ? pptxTextBody(el.type === 'shape' ? { ...el, color: el.color || readableTextForExport(el.fill || theme.accent), verticalAlign: el.verticalAlign || 'middle', align: el.align || 'center' } : el, theme, { inset: el.type === 'shape' ? pxToEmu(12) : undefined }) : '';
  if (isLine) {
    return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="Line ${id}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${pptxXfrm(el)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom>${line}</p:spPr></p:cxnSp>`;
  }
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xmlEscape(el.placeholder || el.type || 'Shape')} ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${pptxXfrm(el)}<a:prstGeom prst="${preset}"><a:avLst/></a:prstGeom>${fill}${line}${el.shadow ? '<a:effectLst><a:outerShdw blurRad="88900" dist="38100" dir="5400000" algn="ctr" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="32000"/></a:srgbClr></a:outerShdw></a:effectLst>' : ''}</p:spPr>${txBody}</p:sp>`;
}
function pptxTableElement(el, theme, id) {
  const table = normalizeTable(el);
  const rows = tableRowsOf(table), covered = tableCoveredCells(table);
  const totalW = pxToEmu(el.w), totalH = pxToEmu(el.h);
  const colW = (table.colWidths || []).map(value => Math.max(1, Math.round((totalW * value) / 100)));
  const rowH = (table.rowHeights || []).map(value => Math.max(1, Math.round((totalH * value) / 100)));
  const grid = `<a:tblGrid>${colW.map(width => `<a:gridCol w="${width}"/>`).join('')}</a:tblGrid>`;
  const trs = rows.map((row, r) => `<a:tr h="${rowH[r] || 0}">${row.map((cell, c) => {
    if (covered.has(tableCellKey(r, c))) {
      const merge = table.merges.find(item => r >= item.r && r < item.r + item.rs && c >= item.c && c < item.c + item.cs);
      const horizontal = merge && c > merge.c;
      const vertical = merge && r > merge.r;
      return `<a:tc${horizontal ? ' hMerge="1"' : ''}${vertical ? ' vMerge="1"' : ''}><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>`;
    }
    const merge = table.merges.find(item => item.r === r && item.c === c);
    const style = tableCellStyleFor(table, r, c);
    const isHeader = table.header !== false && r === 0;
    const fill = hex6(style.fill || (isHeader ? (table.headerFill || theme.foreground) : (table.fill || '#ffffff')), '#ffffff');
    const color = hex6(style.color || (isHeader ? readableTextForExport(fill) : (table.color || theme.foreground)), '#1d1d1f');
    const size = Math.round((style.size || table.size || 20) * 75);
    const borderColor = hex6(style.borderColor || table.borderColor || '#d1d1d6', '#d1d1d6');
    const borderW = Math.round((style.borderWidth !== undefined ? style.borderWidth : (table.borderWidth ?? 1)) * 9525);
    const border = `<a:lnL w="${borderW}"><a:solidFill><a:srgbClr val="${borderColor}"/></a:solidFill></a:lnL><a:lnR w="${borderW}"><a:solidFill><a:srgbClr val="${borderColor}"/></a:solidFill></a:lnR><a:lnT w="${borderW}"><a:solidFill><a:srgbClr val="${borderColor}"/></a:solidFill></a:lnT><a:lnB w="${borderW}"><a:solidFill><a:srgbClr val="${borderColor}"/></a:solidFill></a:lnB>`;
    const algn = (style.align || table.align || 'left') === 'center' ? 'ctr' : (style.align || table.align || 'left') === 'right' ? 'r' : 'l';
    const bold = style.bold === true || (isHeader && style.bold !== false);
    const p = `<a:p><a:pPr algn="${algn}"/><a:r><a:rPr lang="en-US" sz="${size}"${bold ? ' b="1"' : ''}${style.italic ? ' i="1"' : ''}${style.underline ? ' u="sng"' : ''}${style.strike ? ' strike="sngStrike"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:rPr><a:t>${xmlEscape(cell)}</a:t></a:r></a:p>`;
    const span = `${merge?.cs > 1 ? ` gridSpan="${merge.cs}"` : ''}${merge?.rs > 1 ? ` rowSpan="${merge.rs}"` : ''}${merge?.cs > 1 ? ' hMerge="0"' : ''}${merge?.rs > 1 ? ' vMerge="0"' : ''}`;
    return `<a:tc${span}><a:txBody><a:bodyPr/><a:lstStyle/>${p}</a:txBody><a:tcPr marL="45720" marR="45720" marT="27432" marB="27432" anchor="ctr">${border}<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></a:tcPr></a:tc>`;
  }).join('')}</a:tr>`).join('');
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${pxToEmu(el.x)}" y="${pxToEmu(el.y)}"/><a:ext cx="${totalW}" cy="${totalH}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="${table.header !== false ? 1 : 0}" bandRow="1">${table.fill ? `<a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId>` : ''}</a:tblPr>${grid}${trs}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}
function pptxPictureElement(el, mediaRelId, id) {
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${xmlEscape(el.alt || el.title || 'Media')} ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${mediaRelId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${pptxXfrm(el)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
}
function svgForMediaElement(el, theme) {
  if (el.type === 'chart') {
    const chart = chartSvgMarkup(el, theme);
    return chart.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
  }
  const width = 800, height = 450;
  if (el.mediaKind) {
    const media = el.src ? parseMediaEmbed(el.src) : null;
    const detail = el.itemId && !el.src ? mediaLabelFor(el, el.mediaKind === 'audio' ? 'Audio' : 'Video') : (media?.embedUrl || el.src || mediaLabelFor(el, el.mediaKind === 'audio' ? 'Audio' : 'Video'));
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" rx="18" fill="#202124"/><text x="40" y="210" font-family="Arial" font-size="36" font-weight="600" fill="#ffffff">${xmlEscape(el.mediaKind === 'audio' ? 'Audio' : 'Video')}</text><text x="40" y="256" font-family="Arial" font-size="18" fill="#c4c7c5">${xmlEscape(String(detail || '').slice(0, 90))}</text></svg>`;
  }
  if (el.src) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#f1f3f4"/><image href="${xmlEscape(el.src)}" width="${width}" height="${height}" preserveAspectRatio="${el.fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet'}"/></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#f1f3f4" stroke="#9aa0a6" stroke-dasharray="12 10" stroke-width="3"/><text x="400" y="236" text-anchor="middle" font-family="Arial" font-size="30" fill="#5f6368">${xmlEscape(el.alt || 'Image')}</text></svg>`;
}
function pptxSlideXml(deck, slide, theme, mediaItems) {
  const shapeEls = [];
  let idCounter = 2;
  const mediaByElement = new Map(mediaItems.map((item, index) => [item.elementId, `rId${index + 2}`]));
  for (const el of slide.elements || []) {
    const id = idCounter++;
    if (el.type === 'chart' || el.type === 'image') {
      const relId = mediaByElement.get(el.id);
      if (relId) { shapeEls.push(pptxPictureElement(el, relId, id)); continue; }
      if (el.type === 'image') { shapeEls.push(pptxShapeElement({ ...el, type: 'shape', shape: 'rect', fill: '#f1f3f4' }, theme, 'rect', id)); continue; }
    }
    if (el.type === 'table') { shapeEls.push(pptxTableElement(el, theme, id)); continue; }
    if (el.type === 'shape' || el.type === 'line') { shapeEls.push(pptxShapeElement(el, theme, el.type === 'line' ? 'line' : effectiveShapeId(el), id)); continue; }
    if (el.type === 'text') { shapeEls.push(pptxShapeElement(el, theme, 'rect', id)); }
  }
  const background = `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${hex6(slide.background || theme.background, '#ffffff')}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`;
  const transitionType = slide.transition?.type;
  const transitionInner = transitionType === 'fade' || transitionType === 'zoom'
    ? '<p:fade/>'
    : (transitionType === 'slide' || transitionType === 'push')
      ? `<p:push dir="${slide.transition?.direction === 'right' ? 'r' : slide.transition?.direction === 'up' ? 'u' : slide.transition?.direction === 'down' ? 'd' : 'l'}"/>`
      : '';
  const transition = transitionInner ? `<p:transition spd="med" advClick="1">${transitionInner}</p:transition>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld ${PPTX_NS}${slide.hidden ? ' show="0"' : ''}><p:cSld>${background}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shapeEls.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${transition}</p:sld>`;
}
function pptxNotesSlideXml(notes) {
  const paragraphs = String(notes || '').split('\n').map(line => `<a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${xmlEscape(line)}</a:t></a:r></a:p>`).join('') || '<a:p><a:endParaRPr lang="en-US"/></a:p>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:notes ${PPTX_NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paragraphs}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
}
function pptxThemeXml(theme) {
  const accent = hex6(theme.accent, '#1a73e8'), bg = hex6(theme.background, '#ffffff'), fg = hex6(theme.foreground, '#202124');
  const fillStyle = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const lineStyle = '<a:ln w="9525" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Visionary"><a:themeElements><a:clrScheme name="Visionary"><a:dk1><a:srgbClr val="${fg}"/></a:dk1><a:lt1><a:srgbClr val="${bg}"/></a:lt1><a:dk2><a:srgbClr val="${fg}"/></a:dk2><a:lt2><a:srgbClr val="${bg}"/></a:lt2><a:accent1><a:srgbClr val="${accent}"/></a:accent1><a:accent2><a:srgbClr val="34A853"/></a:accent2><a:accent3><a:srgbClr val="F59E0B"/></a:accent3><a:accent4><a:srgbClr val="8B5CF6"/></a:accent4><a:accent5><a:srgbClr val="EC4899"/></a:accent5><a:accent6><a:srgbClr val="06B6D4"/></a:accent6><a:hlink><a:srgbClr val="1A73E8"/></a:hlink><a:folHlink><a:srgbClr val="8B5CF6"/></a:folHlink></a:clrScheme><a:fontScheme name="Visionary"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Visionary"><a:fillStyleLst>${fillStyle}${fillStyle}${fillStyle}</a:fillStyleLst><a:lnStyleLst>${lineStyle}${lineStyle}${lineStyle}</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>${fillStyle}${fillStyle}${fillStyle}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
}
function pptxMasterXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldMaster ${PPTX_NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="4400" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr marL="0" indent="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="2800" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr></p:otherStyle></p:txStyles></p:sldMaster>`;
}
function pptxLayoutXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldLayout ${PPTX_NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
}
function pptxNotesMasterXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:notesMaster ${PPTX_NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:notesStyle><a:lvl1pPr marL="0" indent="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1200" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`;
}
function relationshipXml(rels) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.map(rel => `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${xmlEscape(rel.target)}"${rel.external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
}
export function buildSlidePptx(deck) {
  const normalized = normalizeSlideDeck(deck, deck?.title || 'Presentation');
  const theme = themeFor(normalized.theme);
  const entries = [];
  const contentTypeOverrides = [];
  const media = []; // { fileName, svg }
  const slides = normalized.slides;
  const slideMedia = slides.map(slide => {
    const items = [];
    for (const el of slide.elements || []) {
      if (el.type === 'chart' || el.type === 'image') {
        const fileName = `image${media.length + 1}.svg`;
        media.push({ fileName, svg: svgForMediaElement(el, theme) });
        items.push({ elementId: el.id, fileName, relId: `rId${items.length + 2}` });
      }
    }
    return items;
  });
  const notesSlides = [];
  slides.forEach((slide, index) => {
    const mediaItems = slideMedia[index];
    const notes = String(slide.notes || '').trim();
    const notesIndex = notes ? notesSlides.push({ slideIndex: index, notes }) : null;
    entries.push({ name: `ppt/slides/slide${index + 1}.xml`, data: pptxSlideXml(normalized, slide, theme, mediaItems) });
    const rels = [{ id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout', target: '../slideLayouts/slideLayout1.xml' }];
    mediaItems.forEach(item => rels.push({ id: item.relId, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', target: `../media/${item.fileName}` }));
    if (notes) rels.push({ id: `rId${mediaItems.length + 2}`, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide', target: `../notesSlides/notesSlide${notesIndex}.xml` });
    entries.push({ name: `ppt/slides/_rels/slide${index + 1}.xml.rels`, data: relationshipXml(rels) });
    contentTypeOverrides.push({ part: `/ppt/slides/slide${index + 1}.xml`, type: 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml' });
  });
  notesSlides.forEach((note, index) => {
    const number = index + 1;
    entries.push({ name: `ppt/notesSlides/notesSlide${number}.xml`, data: pptxNotesSlideXml(note.notes) });
    entries.push({ name: `ppt/notesSlides/_rels/notesSlide${number}.xml.rels`, data: relationshipXml([
      { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide', target: `../slides/slide${note.slideIndex + 1}.xml` },
      { id: 'rId2', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster', target: '../notesMasters/notesMaster1.xml' },
    ]) });
    contentTypeOverrides.push({ part: `/ppt/notesSlides/notesSlide${number}.xml`, type: 'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml' });
  });
  media.forEach(item => {
    entries.push({ name: `ppt/media/${item.fileName}`, data: item.svg });
  });
  const presentationRels = [
    { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster', target: 'slideMasters/slideMaster1.xml' },
    ...slides.map((_, index) => ({ id: `rId${index + 2}`, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide', target: `slides/slide${index + 1}.xml` })),
    { id: `rId${slides.length + 2}`, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster', target: 'notesMasters/notesMaster1.xml' },
    { id: `rId${slides.length + 3}`, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme', target: 'theme/theme1.xml' },
    { id: `rId${slides.length + 4}`, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps', target: 'presProps.xml' },
    { id: `rId${slides.length + 5}`, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps', target: 'viewProps.xml' },
    { id: `rId${slides.length + 6}`, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles', target: 'tableStyles.xml' },
  ];
  const presentationXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentation ${PPTX_NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId${slides.length + 2}"/></p:notesMasterIdLst><p:sldIdLst>${slides.map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr></p:defaultTextStyle></p:presentation>`;
  const appXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Visionary Slides</Application><PresentationFormat>Widescreen</PresentationFormat><Slides>${slides.length}</Slides><Notes>${notesSlides.length}</Notes><Company></Company><AppVersion>1.0</AppVersion></Properties>`;
  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEscape(normalized.title || 'Presentation')}</dc:title><dc:creator>Visionary Slides</dc:creator><cp:lastModifiedBy>Visionary Slides</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">2026-01-01T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-01-01T00:00:00Z</dcterms:modified></cp:coreProperties>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="svg" ContentType="image/svg+xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/><Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/><Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/><Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>${contentTypeOverrides.map(row => `<Override PartName="${row.part}" ContentType="${row.type}"/>`).join('')}</Types>`;
  entries.push(
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: relationshipXml([
      { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument', target: 'ppt/presentation.xml' },
      { id: 'rId2', type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', target: 'docProps/core.xml' },
      { id: 'rId3', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties', target: 'docProps/app.xml' },
    ]) },
    { name: 'docProps/core.xml', data: coreXml },
    { name: 'docProps/app.xml', data: appXml },
    { name: 'ppt/presentation.xml', data: presentationXml },
    { name: 'ppt/_rels/presentation.xml.rels', data: relationshipXml(presentationRels) },
    { name: 'ppt/presProps.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentationPr xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"/>' },
    { name: 'ppt/viewProps.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:viewPr xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>' },
    { name: 'ppt/tableStyles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>' },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: pptxMasterXml() },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: relationshipXml([
      { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout', target: '../slideLayouts/slideLayout1.xml' },
      { id: 'rId2', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme', target: '../theme/theme1.xml' },
    ]) },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: pptxLayoutXml() },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: relationshipXml([{ id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster', target: '../slideMasters/slideMaster1.xml' }]) },
    { name: 'ppt/theme/theme1.xml', data: pptxThemeXml(theme) },
    { name: 'ppt/notesMasters/notesMaster1.xml', data: pptxNotesMasterXml() },
    { name: 'ppt/notesMasters/_rels/notesMaster1.xml.rels', data: relationshipXml([{ id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme', target: '../theme/theme1.xml' }]) },
  );
  return createStoredZip(entries);
}

// ---------------------------------------------------------------------------
// ODP (OpenDocument Presentation)
// ---------------------------------------------------------------------------
const ODP_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
function odpCm(px) { return (Number(px || 0) * 2.54 / 96).toFixed(3) + 'cm'; }
function odpColor(value, fallback = '#000000') { return ('#' + hex6(value, fallback)).toLowerCase(); }
function odpPoints(kind) {
  return shapeSvgPoints(kind).split(',').map(pair => pair.trim().replace(/\s+/g, ',')).join(' ');
}
function odpElementXml(el, theme, styleRows, pictures, pictureRefs) {
  const id = styleRows.nextId++;
  const x = Number(el.x) || 0, y = Number(el.y) || 0, w = Number(el.w) || 1, h = Number(el.h) || 1;
  const fill = odpColor(el.fill || theme.accent, '#0071e3');
  const stroke = odpColor(el.borderColor || el.fill || theme.accent, '#0071e3');
  const borderWidth = Math.max(0, Number(el.borderWidth) || 0);
  const dash = el.lineStyle === 'dashed' ? 'dash' : el.lineStyle === 'dotted' ? 'dot' : 'solid';
  let xml = '';
  if (el.type === 'text' || (el.type === 'shape' && el.text !== undefined && String(el.text || '').trim())) {
    // Shape graphics are emitted below; text is added as its own text box overlay.
  }
  if (el.type === 'text') {
    const sizePt = (autofitTextSize(el) * 0.75).toFixed(1);
    const color = odpColor(el.color || theme.foreground, '#1d1d1f');
    const pName = `P${id}`, gName = `gr${id}`;
    styleRows.auto.push(`<style:style style:name="${gName}" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none" fo:padding-left="${odpCm(el.padding || 0)}" fo:padding-right="${odpCm(el.padding || 0)}" fo:padding-top="${odpCm(el.padding || 0)}" fo:padding-bottom="${odpCm(el.padding || 0)}"/></style:style>`);
    styleRows.auto.push(`<style:style style:name="${pName}" style:family="paragraph"><style:paragraph-properties fo:text-align="${el.align === 'center' ? 'center' : el.align === 'right' ? 'end' : 'start'}" fo:line-height="${Math.round((el.lineHeight || 1.25) * 100)}%"/><style:text-properties fo:font-size="${sizePt}pt" fo:font-weight="${(el.weight || 500) >= 650 ? 'bold' : 'normal'}" fo:font-style="${el.italic ? 'italic' : 'normal'}" fo:color="${color}" style:text-underline-style="${el.underline ? 'solid' : 'none'}" style:text-line-through-style="${el.strike ? 'solid' : 'none'}" style:font-name="Arial"${el.letterSpacing ? ` fo:letter-spacing="${(el.letterSpacing * 0.75).toFixed(2)}pt"` : ''}${el.highlight ? ` fo:background-color="${odpColor(el.highlight)}"` : ''}${normalizeBaseline(el.baseline) !== 'normal' ? ` style:text-position="${normalizeBaseline(el.baseline) === 'super' ? 'super 58%' : 'sub 58%'}"` : ''}/></style:style>`);
    const lines = decorateListText(el.text || '', el.list, el.listStyle, el.listStart).split('\n');
    xml += `<draw:frame draw:style-name="${gName}" draw:text-style-name="${pName}" draw:layer="layout" svg:x="${odpCm(x)}" svg:y="${odpCm(y)}" svg:width="${odpCm(w)}" svg:height="${odpCm(h)}"${el.rot ? ` draw:transform="rotate(${(Number(el.rot) * Math.PI / 180).toFixed(4)})"` : ''}><draw:text-box>${lines.map(line => `<text:p text:style-name="${pName}">${xmlEscape(line)}</text:p>`).join('')}</draw:text-box></draw:frame>`;
  } else if (el.type === 'shape' || el.type === 'line') {
    const shape = el.type === 'line' ? 'line' : effectiveShapeId(el);
    const gName = `gr${id}`;
    const drawFill = el.type === 'line' ? 'none' : `draw:fill="solid" draw:fill-color="${fill}"`;
    const drawStroke = borderWidth > 0 || el.type === 'line' ? `draw:stroke="solid" svg:stroke-color="${stroke}" svg:stroke-width="${odpCm(Math.max(el.type === 'line' ? 2 : 1, borderWidth || (el.type === 'line' ? 3 : 0)))}" draw:stroke-dash="${dash}"` : 'draw:stroke="none"';
    const rotation = el.rot ? ` draw:transform="rotate(${(Number(el.rot) * Math.PI / 180).toFixed(4)})"` : '';
    const opacity = el.opacity !== undefined && el.opacity !== null && el.opacity < 1 ? ` draw:opacity="${Math.round(el.opacity * 100)}%"` : '';
    if (shape === 'line') {
      styleRows.auto.push(`<style:style style:name="${gName}" style:family="graphic"><style:graphic-properties draw:stroke="solid" svg:stroke-color="${stroke}" svg:stroke-width="${odpCm(Math.max(2, borderWidth || 4))}" draw:stroke-dash="${dash}" draw:marker-start="${el.startArrow && el.startArrow !== 'none' ? 'Arrow' : 'None'}" draw:marker-end="${el.endArrow && el.endArrow !== 'none' ? 'Arrow' : 'None'}"/></style:style>`);
      xml += `<draw:line draw:style-name="${gName}" draw:layer="layout" svg:x1="${odpCm(x)}" svg:y1="${odpCm(y + h / 2)}" svg:x2="${odpCm(x + w)}" svg:y2="${odpCm(y + h / 2)}"/>`;
    } else {
      styleRows.auto.push(`<style:style style:name="${gName}" style:family="graphic"><style:graphic-properties ${drawFill} ${drawStroke} draw:textarea-horizontal-align="${el.align || 'center'}" draw:textarea-vertical-align="middle" fo:padding="${odpCm(8)}"${opacity}/></style:style>`);
      const geometryAttrs = `draw:style-name="${gName}" draw:layer="layout" svg:x="${odpCm(x)}" svg:y="${odpCm(y)}" svg:width="${odpCm(w)}" svg:height="${odpCm(h)}"${rotation}${opacity}`;
      if (shape === 'circle' || shape === 'ellipse') xml += `<draw:ellipse ${geometryAttrs}/>`;
      else if (shape === 'rect' || shape === 'pill') xml += `<draw:rect ${geometryAttrs} draw:corner-radius="${shape === 'pill' ? odpCm(Math.min(w, h) / 2) : odpCm(Math.min(Number(el.radius) || 0.18 * 96, Math.min(w, h) / 2))}"/>`;
      else if (shapeSvgPoints(shape)) xml += `<draw:polygon ${geometryAttrs} svg:viewBox="0 0 100 100" draw:points="${odpPoints(shape)}"/>`;
      else if (shapeSvgPath(shape)) xml += `<draw:path ${geometryAttrs} svg:viewBox="0 0 100 100" svg:d="${shapeSvgPath(shape)}"/>`;
      else xml += `<draw:rect ${geometryAttrs}/>`;
    }
    if (el.text && el.type !== 'line') {
      const sizePt = (autofitTextSize(el) * 0.75).toFixed(1);
      const pName = `P${id}a`, gNameText = `gr${id}a`;
      const color = odpColor(el.color || readableTextForExport(el.fill || theme.accent), '#ffffff');
      styleRows.auto.push(`<style:style style:name="${gNameText}" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none"/></style:style>`);
      styleRows.auto.push(`<style:style style:name="${pName}" style:family="paragraph"><style:paragraph-properties fo:text-align="${el.align === 'left' ? 'start' : el.align === 'right' ? 'end' : 'center'}"/><style:text-properties fo:font-size="${sizePt}pt" fo:font-weight="${(el.weight || 600) >= 650 ? 'bold' : 'normal'}" fo:color="${color}" style:font-name="Arial"/></style:style>`);
      xml += `<draw:frame draw:style-name="${gNameText}" draw:text-style-name="${pName}" draw:layer="layout" svg:x="${odpCm(x)}" svg:y="${odpCm(y)}" svg:width="${odpCm(w)}" svg:height="${odpCm(h)}"><draw:text-box>${decorateListText(el.text, el.list, el.listStyle, el.listStart).split('\n').map(line => `<text:p text:style-name="${pName}">${xmlEscape(line)}</text:p>`).join('')}</draw:text-box></draw:frame>`;
    }
  } else if (el.type === 'image' || el.type === 'chart') {
    const pictureName = `Pictures/slideImage${pictures.length + 1}.svg`;
    const svg = svgForMediaElement(el, theme);
    pictures.push({ name: pictureName, svg });
    pictureRefs.push({ name: pictureName, type: 'image/svg+xml' });
    const gName = `grImg${id}`;
    styleRows.auto.push(`<style:style style:name="${gName}" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none"/></style:style>`);
    const anchor = el.link || (el.mediaKind ? el.src : '');
    const wrapped = anchor && /^(https?:|mailto:)/i.test(String(anchor))
      ? `<draw:a xlink:href="${xmlEscape(anchor)}" xlink:type="simple">`
      : '';
    const closing = wrapped ? '</draw:a>' : '';
    const rot = el.rot ? ` draw:transform="rotate(${(Number(el.rot) * Math.PI / 180).toFixed(4)})"` : '';
    xml += `${wrapped}<draw:frame draw:style-name="${gName}" draw:layer="layout" svg:x="${odpCm(x)}" svg:y="${odpCm(y)}" svg:width="${odpCm(w)}" svg:height="${odpCm(h)}"${rot}><draw:image xlink:href="${pictureName}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>${closing}`;
  } else if (el.type === 'table') {
    const table = normalizeTable(el);
    const rows = tableRowsOf(table), covered = tableCoveredCells(table);
    const tableName = `Table${id}`, tableStyle = `Tbl${id}`, cellStyle = `Cell${id}`, colStyle = `Col${id}`;
    const totalW = w * 2.54 / 96;
    styleRows.auto.push(`<style:style style:name="${tableStyle}" style:family="table"><style:table-properties style:width="${totalW.toFixed(3)}cm" table:align="margins" table:border-model="collapsing"/></style:style>`);
    const colW = (table.colWidths || []).map(value => ((totalW * value) / 100).toFixed(3) + 'cm');
    styleRows.auto.push(`<style:style style:name="${colStyle}" style:family="table-column"><style:table-column-properties style:column-width="${colW[0] || '2cm'}"/></style:style>`);
    const fontSize = ((table.size || 20) * 0.75).toFixed(1);
    styleRows.auto.push(`<style:style style:name="${cellStyle}" style:family="table-cell"><style:table-cell-properties fo:padding="${odpCm(table.cellPadding ?? 10)}" fo:border="${((table.borderWidth ?? 1) * 0.75).toFixed(2)}pt ${table.lineStyle || 'solid'} ${odpColor(table.borderColor, '#d1d1d6')}" style:vertical-align="middle"/><style:paragraph-properties fo:text-align="${table.align || 'left'}"/><style:text-properties fo:font-size="${fontSize}pt" fo:color="${odpColor(table.color || theme.foreground, '#1d1d1f')}" style:font-name="Arial"/></style:style>`);
    const headerFontSize = fontSize;
    const tableXml = `<table:table table:name="${tableName}" table:style-name="${tableStyle}">${(table.colWidths || []).map(() => `<table:table-column table:style-name="${colStyle}"/>`).join('')}${rows.map((row, r) => `<table:table-row>${row.map((cell, c) => {
      if (covered.has(tableCellKey(r, c))) return '<table:covered-table-cell/>';
      const merge = table.merges.find(item => item.r === r && item.c === c);
      const style = tableCellStyleFor(table, r, c);
      const isHeader = table.header !== false && r === 0;
      const fill = style.fill || (isHeader ? (table.headerFill || theme.foreground) : (table.fill || '#ffffff'));
      const color = style.color || (isHeader ? readableTextForExport(fill) : (table.color || theme.foreground));
      const cellStyleName = `Cell${id}_${r}_${c}`;
      styleRows.auto.push(`<style:style style:name="${cellStyleName}" style:family="table-cell"><style:table-cell-properties fo:padding="${odpCm(table.cellPadding ?? 10)}" fo:border="${(((style.borderWidth !== undefined ? style.borderWidth : (table.borderWidth ?? 1)) * 0.75)).toFixed(2)}pt ${style.lineStyle || table.lineStyle || 'solid'} ${odpColor(style.borderColor || table.borderColor, '#d1d1d6')}" fo:background-color="${odpColor(fill, '#ffffff')}" style:vertical-align="${style.verticalAlign || 'middle'}"/><style:paragraph-properties fo:text-align="${style.align || table.align || 'left'}"/><style:text-properties fo:font-size="${headerFontSize}pt" fo:font-weight="${style.bold === true || (isHeader && style.bold !== false) ? 'bold' : 'normal'}" fo:font-style="${style.italic ? 'italic' : 'normal'}" fo:color="${odpColor(color, '#1d1d1f')}" style:font-name="Arial"/></style:style>`);
      const spans = `${merge?.cs > 1 ? ` table:number-columns-spanned="${merge.cs}"` : ''}${merge?.rs > 1 ? ` table:number-rows-spanned="${merge.rs}"` : ''}`;
      return `<table:table-cell table:style-name="${cellStyleName}" office:value-type="string"${spans}>${cell ? `<text:p>${xmlEscape(cell)}</text:p>` : '<text:p/>'}</table:table-cell>`;
    }).join('')}</table:table-row>`).join('')}</table:table>`;
    const frameStyle = `grTbl${id}`;
    styleRows.auto.push(`<style:style style:name="${frameStyle}" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none"/></style:style>`);
    xml += `<draw:frame draw:style-name="${frameStyle}" draw:layer="layout" svg:x="${odpCm(x)}" svg:y="${odpCm(y)}" svg:width="${odpCm(w)}" svg:height="${odpCm(h)}">${tableXml}</draw:frame>`;
  }
  return xml;
}
export function buildSlideOdp(deck) {
  const normalized = normalizeSlideDeck(deck, deck?.title || 'Presentation');
  const theme = themeFor(normalized.theme);
  const styleRows = { nextId: 1, auto: [] };
  const pictures = [], pictureRefs = [], pages = [];
  normalized.slides.forEach((slide, index) => {
    const pageStyle = `dp${index + 1}`;
    styleRows.auto.push(`<style:style style:name="${pageStyle}" style:family="drawing-page"><style:drawing-page-properties draw:fill="solid" draw:fill-color="${odpColor(slide.background || theme.background, '#ffffff')}" presentation:background-visible="true" presentation:background-objects-visible="true"/></style:style>`);
    const elements = (slide.elements || []).map(el => odpElementXml(el, theme, styleRows, pictures, pictureRefs)).join('');
    const number = slideShowsNumber(normalized, slide) ? (() => {
      const id = styleRows.nextId++;
      const pName = `PNum${id}`, gName = `grNum${id}`;
      styleRows.auto.push(`<style:style style:name="${gName}" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none"/></style:style>`);
      styleRows.auto.push(`<style:style style:name="${pName}" style:family="paragraph"><style:paragraph-properties fo:text-align="end"/><style:text-properties fo:font-size="10pt" fo:color="${odpColor(theme.foreground, '#1d1d1f')}" style:font-name="Arial"/></style:style>`);
      return `<draw:frame draw:style-name="${gName}" draw:text-style-name="${pName}" draw:layer="layout" svg:x="${odpCm(SLIDE_WIDTH - 120)}" svg:y="${odpCm(SLIDE_HEIGHT - 52)}" svg:width="${odpCm(88)}" svg:height="${odpCm(32)}"><draw:text-box><text:p text:style-name="${pName}">${index + 1}</text:p></draw:text-box></draw:frame>`;
    })() : '';
    const notes = String(slide.notes || '').trim();
    let notesXml = '';
    if (notes) {
      const nid = styleRows.nextId++;
      const gName = `grNotes${nid}`, pName = `PNotes${nid}`;
      styleRows.auto.push(`<style:style style:name="${gName}" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none"/></style:style>`);
      styleRows.auto.push(`<style:style style:name="${pName}" style:family="paragraph"><style:text-properties fo:font-size="12pt" fo:color="#000000" style:font-name="Arial"/></style:style>`);
      notesXml = `<presentation:notes><draw:page draw:name="Notes ${index + 1}" draw:style-name="${pageStyle}" draw:master-page-name="Default"><draw:frame draw:style-name="${gName}" draw:text-style-name="${pName}" draw:layer="layout" svg:x="1cm" svg:y="1cm" svg:width="28cm" svg:height="15cm"><draw:text-box>${notes.split('\n').map(line => `<text:p text:style-name="${pName}">${xmlEscape(line)}</text:p>`).join('')}</draw:text-box></draw:frame></draw:page></presentation:notes>`;
    }
    pages.push(`<draw:page draw:name="Slide ${index + 1}" draw:style-name="${pageStyle}" draw:master-page-name="Default"${slide.hidden ? ' presentation:visibility="hidden"' : ''}>${elements}${number}${notesXml}</draw:page>`);
  });
  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${ODP_NS} office:version="1.3"><office:automatic-styles>${styleRows.auto.join('')}</office:automatic-styles><office:body><office:presentation>${pages.join('')}</office:presentation></office:body></office:document-content>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-styles ${ODP_NS} office:version="1.3"><office:font-face-decls><style:font-face style:name="Arial" svg:font-family="Arial"/></office:font-face-decls><office:styles><style:style style:name="Standard" style:family="paragraph" style:class="text"/><draw:marker draw:name="Arrow" svg:viewBox="0 0 20 30" svg:d="M 0 0 L 20 15 L 0 30 Z" svg:opacity="1"/><draw:marker draw:name="None" svg:viewBox="0 0 1 1" svg:d="M 0 0 L 0 0 Z"/></office:styles><office:automatic-styles><style:page-layout style:name="PM1"><style:page-layout-properties fo:page-width="${odpCm(SLIDE_WIDTH)}" fo:page-height="${odpCm(SLIDE_HEIGHT)}" style:print-orientation="landscape" fo:margin-top="0cm" fo:margin-bottom="0cm" fo:margin-left="0cm" fo:margin-right="0cm"/></style:page-layout><style:style style:name="dpMaster" style:family="drawing-page"><style:drawing-page-properties draw:fill="solid" draw:fill-color="#ffffff" presentation:background-visible="true" presentation:background-objects-visible="true"/></style:style></office:automatic-styles><office:master-styles><style:master-page style:name="Default" style:page-layout-name="PM1" draw:style-name="dpMaster"/></office:master-styles></office:document-styles>`;
  const metaXml = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.3"><office:meta><dc:title>${xmlEscape(normalized.title || 'Presentation')}</dc:title><meta:generator>Visionary Slides</meta:generator></office:meta></office:document-meta>`;
  const manifestEntries = [
    '<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.presentation"/>',
    '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>',
    '<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>',
    '<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>',
    ...pictureRefs.map(pic => `<manifest:file-entry manifest:full-path="${xmlEscape(pic.name)}" manifest:media-type="${pic.type}"/>`),
  ];
  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">${manifestEntries.join('')}</manifest:manifest>`;
  return createStoredZip([
    { name: 'mimetype', data: 'application/vnd.oasis.opendocument.presentation' },
    { name: 'content.xml', data: contentXml },
    { name: 'styles.xml', data: stylesXml },
    { name: 'meta.xml', data: metaXml },
    { name: 'META-INF/manifest.xml', data: manifestXml },
    ...pictures.map(pic => ({ name: pic.name, data: pic.svg })),
  ]);
}

// ---------------------------------------------------------------------------
// Plain text
// ---------------------------------------------------------------------------
export function buildSlideTextExport(deck) {
  const normalized = normalizeSlideDeck(deck, deck?.title || 'Presentation');
  const lines = [normalized.title || 'Presentation', ''];
  activeSlides(normalized).forEach((slide, index) => {
    const deckIndex = normalized.slides.findIndex(row => row.id === slide.id);
    lines.push(`Slide ${deckIndex + 1}`, '');
    for (const el of slide.elements || []) {
      if (el.type === 'text' && String(el.text || '').trim()) lines.push(decorateListText(el.text, el.list, el.listStyle, el.listStart), '');
      else if (el.type === 'shape' && String(el.text || '').trim()) lines.push(decorateListText(el.text, el.list, el.listStyle, el.listStart), '');
      else if (el.type === 'table') for (const row of tableRowsOf(el)) lines.push(row.join('\t'), '');
      else if (el.type === 'chart' && el.title) lines.push(el.title, '');
      else if (el.type === 'image' && el.mediaKind) lines.push(`${el.mediaKind === 'audio' ? 'Audio' : 'Video'}: ${el.itemId && !el.src ? mediaLabelFor(el) : el.src}`, '');
    }
    if (String(slide.notes || '').trim()) lines.push('Speaker notes', String(slide.notes).trim(), '');
    lines.push('');
  });
  return lines.join('\n').trimEnd() + '\n';
}

// ---------------------------------------------------------------------------
// Browser raster export (PNG/JPEG)
// ---------------------------------------------------------------------------
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const timer = setTimeout(() => reject(new Error('Image timeout')), 8000);
    image.onload = () => { clearTimeout(timer); resolve(image); };
    image.onerror = () => { clearTimeout(timer); reject(new Error('Image failed')); };
    image.src = src;
  });
}
function svgToImage(svg) {
  return loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
}
function wrapCanvasText(context, text, maxWidth) {
  const lines = [];
  for (const raw of String(text || '').split('\n')) {
    if (!raw) { lines.push(''); continue; }
    let rest = raw;
    while (context.measureText(rest).width > maxWidth && rest.length > 1) {
      let cut = rest.length;
      while (cut > 1 && context.measureText(rest.slice(0, cut)).width > maxWidth) cut -= 1;
      lines.push(rest.slice(0, cut)); rest = rest.slice(cut);
    }
    lines.push(rest);
  }
  return lines;
}
async function drawSlideToCanvas(canvas, deck, slide, theme) {
  const context = canvas.getContext('2d');
  const W = SLIDE_WIDTH, H = SLIDE_HEIGHT;
  context.save();
  context.fillStyle = slide.background || theme.background;
  context.fillRect(0, 0, W, H);
  for (const el of slide.elements || []) {
    context.save();
    context.globalAlpha = el.opacity !== undefined && el.opacity !== null ? el.opacity : 1;
    const x = Number(el.x) || 0, y = Number(el.y) || 0, w = Number(el.w) || 0, h = Number(el.h) || 0;
    if (el.rot) { context.translate(x + w / 2, y + h / 2); context.rotate((Number(el.rot) * Math.PI) / 180); context.translate(-(x + w / 2), -(y + h / 2)); }
    if (el.type === 'text') {
      const text = decorateListText(el.text || '', el.list, el.listStyle, el.listStart);
      const size = autofitTextSize(el);
      const weight = (el.weight || 500) >= 650 ? 'bold' : 'normal';
      const family = fontFamilyFor(el.font || theme.font) || 'Arial, Helvetica, sans-serif';
      context.font = `${el.italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
      context.fillStyle = el.color || theme.foreground;
      context.textBaseline = 'top';
      const pad = Number(el.padding) || 0;
      const lines = wrapCanvasText(context, text, Math.max(10, w - pad * 2));
      const lineHeight = size * (el.lineHeight || 1.25);
      let ty = y + pad;
      if (el.verticalAlign === 'middle') ty = y + Math.max(pad, (h - lines.length * lineHeight) / 2);
      else if (el.verticalAlign === 'bottom') ty = y + Math.max(pad, h - pad - lines.length * lineHeight);
      context.textAlign = el.align === 'center' ? 'center' : el.align === 'right' ? 'right' : 'left';
      const tx = el.align === 'center' ? x + w / 2 : el.align === 'right' ? x + w - pad : x + pad;
      for (const line of lines) {
        if (el.highlight && line) { const metrics = context.measureText(line); const left = el.align === 'center' ? tx - metrics.width / 2 : el.align === 'right' ? tx - metrics.width : tx; context.fillStyle = el.highlight; context.fillRect(left, ty, metrics.width, lineHeight * 0.86); context.fillStyle = el.color || theme.foreground; }
        if (line) context.fillText(line, tx, ty);
        ty += lineHeight;
      }
    } else if (el.type === 'shape' || el.type === 'line') {
      const shape = el.type === 'line' ? 'line' : effectiveShapeId(el);
      const fill = el.fill || '#0071e3';
      const stroke = el.borderColor || (el.type === 'line' ? fill : null);
      const strokeWidth = Math.max(el.type === 'line' ? 2 : 0, Number(el.borderWidth) || 0);
      context.save();
      context.translate(x, y);
      context.scale(w / 100, h / 100);
      const dash = el.lineStyle === 'dashed' ? [8, 6] : el.lineStyle === 'dotted' ? [2, 5] : [];
      if (typeof context.setLineDash === 'function') context.setLineDash(dash);
      if (shape === 'line') {
        const geometry = lineGeometry(el.linePath);
        context.strokeStyle = stroke || fill;
        context.fillStyle = stroke || fill;
        context.lineWidth = Math.max(2, strokeWidth || 4);
        context.beginPath();
        if (el.linePath === 'elbow') { context.moveTo(2, 50); context.lineTo(50, 50); context.lineTo(50, 14); context.lineTo(98, 14); }
        else if (el.linePath === 'curved') { context.moveTo(2, 50); context.bezierCurveTo(30, 2, 70, 98, 98, 50); }
        else { context.moveTo(2, 50); context.lineTo(98, 50); }
        context.stroke();
        for (const [arrow, endpoint] of [[el.startArrow, geometry.start], [el.endArrow, geometry.end]]) {
          const points = arrowheadPoints(arrow, endpoint, 10);
          if (!points) continue;
          const pairs = points.split(' ').map(pair => pair.split(',').map(Number));
          context.beginPath();
          pairs.forEach(([ax, ay], index) => { if (index === 0) context.moveTo(ax, ay); else context.lineTo(ax, ay); });
          context.closePath(); context.fill();
        }
        context.restore();
      } else if (shape === 'circle' || shape === 'ellipse') {
        context.beginPath();
        if (shape === 'circle') context.arc(50, 50, 48, 0, Math.PI * 2);
        else context.ellipse(50, 50, 48, 48, 0, 0, Math.PI * 2);
        context.fillStyle = fill; context.fill();
        if (stroke && strokeWidth > 0) { context.strokeStyle = stroke; context.lineWidth = strokeWidth * 100 / Math.max(1, Math.min(w, h)); context.stroke(); }
      } else {
        const pathData = shapeSvgPath(shape);
        if (pathData && typeof Path2D !== 'undefined') {
          context.fillStyle = fill;
          context.fill(new Path2D(pathData), shapeFillRule(shape) === 'evenodd' ? 'evenodd' : 'nonzero');
          if (stroke && strokeWidth > 0) { context.strokeStyle = stroke; context.lineWidth = strokeWidth * 100 / Math.max(1, Math.min(w, h)); context.stroke(new Path2D(pathData)); }
        } else {
          const points = shapeSvgPoints(shape);
          context.beginPath();
          if (points) {
            points.split(',').forEach((pair, index) => {
              const [px, py] = pair.trim().split(/\s+/).map(Number);
              if (index === 0) context.moveTo(px, py); else context.lineTo(px, py);
            });
            context.closePath();
          } else if (shape === 'rect' || shape === 'pill') {
            const radius = shape === 'pill' ? 50 : Math.min(50, parseInt(el.radius || '0', 10) || 0);
            context.moveTo(2 + radius, 2); context.lineTo(98 - radius, 2); context.quadraticCurveTo(98, 2, 98, 2 + radius); context.lineTo(98, 98 - radius); context.quadraticCurveTo(98, 98, 98 - radius, 98); context.lineTo(2 + radius, 98); context.quadraticCurveTo(2, 98, 2, 98 - radius); context.lineTo(2, 2 + radius); context.quadraticCurveTo(2, 2, 2 + radius, 2); context.closePath();
          } else {
            context.rect(2, 2, 96, 96);
          }
          context.fillStyle = fill; context.fill();
          if (stroke && strokeWidth > 0) { context.strokeStyle = stroke; context.lineWidth = strokeWidth * 100 / Math.max(1, Math.min(w, h)); context.stroke(); }
        }
      }
      context.restore();
      if (el.text && el.type !== 'line') {
        const text = decorateListText(el.text, el.list, el.listStyle, el.listStart);
        const size = autofitTextSize(el) || el.size || 28;
        context.font = `${el.italic ? 'italic ' : ''}${(el.weight || 600) >= 650 ? 'bold' : 'normal'} ${size}px ${fontFamilyFor(el.font || theme.font) || 'Arial, sans-serif'}`;
        context.fillStyle = el.color || readableTextForExport(fill);
        context.textAlign = el.align === 'left' ? 'left' : el.align === 'right' ? 'right' : 'center';
        context.textBaseline = 'middle';
        const lines = text.split('\n');
        const lh = size * (el.lineHeight || 1.2);
        let ty = y + h / 2 - ((lines.length - 1) * lh) / 2;
        const tx = el.align === 'left' ? x + 8 : el.align === 'right' ? x + w - 8 : x + w / 2;
        for (const line of lines) { context.fillText(line, tx, ty); ty += lh; }
      }
    } else if (el.type === 'chart') {
      try {
        const svg = chartSvgMarkup(el, theme).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
        const image = await svgToImage(svg);
        context.drawImage(image, x, y, w, h);
      } catch {
        context.fillStyle = '#f1f3f4'; context.fillRect(x, y, w, h);
        context.fillStyle = theme.foreground; context.font = '16px Arial'; context.fillText(el.title || 'Chart', x + 12, y + 28);
      }
    } else if (el.type === 'image') {
      if (el.mediaKind) {
        context.fillStyle = '#202124'; context.fillRect(x, y, w, h);
        context.fillStyle = '#ffffff'; context.textAlign = 'center'; context.textBaseline = 'middle';
        context.font = `600 ${Math.max(16, Math.min(32, h / 5))}px Arial, sans-serif`;
        context.fillText(el.mediaKind === 'audio' ? 'Audio' : 'Video', x + w / 2, y + h / 2 - 10);
        context.font = '12px Arial, sans-serif'; context.fillStyle = '#c4c7c5';
        context.fillText(String(el.itemId && !el.src ? (el.name || el.alt || '') : (el.src || '')).slice(0, 64), x + w / 2, y + h / 2 + 18);
      } else if (el.src) {
        try {
          const image = await loadImage(el.src);
          const ratio = el.fit === 'cover' ? Math.max(w / image.width, h / image.height) : Math.min(w / image.width, h / image.height);
          const dw = image.width * ratio, dh = image.height * ratio;
          context.save(); context.beginPath(); context.rect(x, y, w, h); context.clip();
          context.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); context.restore();
        } catch {
          context.fillStyle = '#f1f3f4'; context.fillRect(x, y, w, h);
          context.fillStyle = '#5f6368'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.font = '18px Arial';
          context.fillText(el.alt || 'Image', x + w / 2, y + h / 2);
        }
      } else {
        context.fillStyle = '#f1f3f4'; context.fillRect(x, y, w, h);
        context.strokeStyle = '#9aa0a6'; context.setLineDash([6, 5]); context.strokeRect(x + 1, y + 1, w - 2, h - 2); context.setLineDash([]);
        context.fillStyle = '#5f6368'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.font = '18px Arial';
        context.fillText(el.alt || 'Image', x + w / 2, y + h / 2);
      }
    } else if (el.type === 'table') {
      const table = normalizeTable(el);
      const rows = tableRowsOf(table), covered = tableCoveredCells(table);
      const colW = (table.colWidths || []).map(value => (w * value) / 100);
      const rowH = (table.rowHeights || []).map(value => (h * value) / 100);
      let top = y;
      rows.forEach((row, r) => {
        const rh = rowH[r] || 0;
        let left = x;
        row.forEach((cell, c) => {
          const cw = colW[c] || 0;
          if (!covered.has(tableCellKey(r, c))) {
            const merge = table.merges.find(item => item.r === r && item.c === c);
            const spanW = colW.slice(c, c + (merge?.cs || 1)).reduce((sum, value) => sum + value, 0);
            const spanH = rowH.slice(r, r + (merge?.rs || 1)).reduce((sum, value) => sum + value, 0);
            const style = tableCellStyleFor(table, r, c);
            const isHeader = table.header !== false && r === 0;
            const fill = style.fill || (isHeader ? (table.headerFill || theme.foreground) : (table.fill || '#ffffff'));
            const color = style.color || (isHeader ? readableTextForExport(fill) : (table.color || theme.foreground));
            context.fillStyle = fill; context.fillRect(left, top, spanW, spanH);
            context.strokeStyle = style.borderColor || table.borderColor || '#d1d1d6'; context.lineWidth = style.borderWidth !== undefined ? style.borderWidth : (table.borderWidth ?? 1);
            context.strokeRect(left, top, spanW, spanH);
            if (cell) {
              const size = style.size || table.size || 20;
              const weight = style.bold === true || (isHeader && style.bold !== false) ? 'bold' : 'normal';
              context.font = `${style.italic ? 'italic ' : ''}${weight} ${size}px Arial, sans-serif`;
              context.fillStyle = color; context.textBaseline = 'middle';
              const align = style.align || table.align || 'left';
              context.textAlign = align === 'center' ? 'center' : align === 'right' ? 'right' : 'left';
              const tx = align === 'center' ? left + spanW / 2 : align === 'right' ? left + spanW - 6 : left + 6;
              const maxWidth = Math.max(10, spanW - 12);
              const clipped = cell.length * size * 0.56 > maxWidth ? cell.slice(0, Math.max(1, Math.floor(maxWidth / (size * 0.56)))) : cell;
              context.fillText(clipped, tx, top + spanH / 2);
            }
          }
          left += cw;
        });
        top += rh;
      });
    }
    context.restore();
  }
  if (slideShowsNumber(deck, slide)) {
    const number = deck.slides.findIndex(row => row.id === slide.id) + 1;
    context.fillStyle = theme.foreground; context.globalAlpha = 0.55; context.textAlign = 'right'; context.textBaseline = 'bottom';
    context.font = '20px Arial, sans-serif'; context.fillText(String(number), W - 42, H - 26);
    context.globalAlpha = 1;
  }
  context.restore();
}
export async function renderSlideDeckRaster(deck, format = 'png', options = {}) {
  if (typeof document === 'undefined' || typeof Image === 'undefined') throw new Error('Image export needs a browser canvas.');
  const normalized = normalizeSlideDeck(deck, deck?.title || 'Presentation');
  const theme = themeFor(normalized.theme);
  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const extension = format === 'jpeg' ? 'jpg' : 'png';
  const scale = Math.max(1, Math.min(2, Number(options.scale) || 1));
  const results = [];
  for (const [index, slide] of activeSlides(normalized).entries()) {
    const canvas = document.createElement('canvas');
    canvas.width = SLIDE_WIDTH * scale; canvas.height = SLIDE_HEIGHT * scale;
    const context = canvas.getContext('2d');
    if (scale !== 1) context.scale(scale, scale);
    await drawSlideToCanvas(canvas, normalized, slide, theme);
    const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not render slide image.')), mime, 0.92));
    results.push({ name: `Slide ${index + 1}.${extension}`, blob });
  }
  return results;
}
