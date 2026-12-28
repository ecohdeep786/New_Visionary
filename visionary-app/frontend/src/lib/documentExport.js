import {
  MARGIN_PX, PAGE_SIZES, activeDocumentTab, collectDocumentOutline, documentToHtml, extractFootnotes, imageBorderCss,
  isTocBlock, normalizeLineNumbers, normalizeTableCellStyles, normalizeTableMerges, paragraphStyleOf, tableBorderForSide,
  tableCellBorderStyle, tableCellStyleAt, tableColWidths, tableRenderRows, tableRowHeights, tableStyleOf,
} from './documentFormat.js';
import {
  DRAWING_HEIGHT, DRAWING_WIDTH, chartPlainText, chartSvg, drawingPlainText, drawingSvg, normalizeChart, normalizeDrawing,
} from './documentVisuals.js';

const encoder = new TextEncoder();
const xml = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const hex = value => {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value || '').trim());
  if (!match) return '';
  const raw = match[1].length === 3 ? match[1].split('').map(char => char + char).join('') : match[1];
  return raw.toUpperCase();
};
const hexToRgb = value => {
  const clean = hex(value);
  if (!clean) return null;
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
};
const pxToCm = px => (Math.max(0, Number(px) || 0) * 0.0264583).toFixed(2) + 'cm';
const pxToPt = px => (Math.max(0, Number(px) || 0) * 0.75).toFixed(2) + 'pt';
const TWIP_PX = 15;
const SVG_NS = 'http://www.w3.org/2000/svg';

function documentTabs(content) {
  const normalized = content || {};
  if (Array.isArray(normalized.tabs) && normalized.tabs.length) return normalized.tabs;
  return [{ id: 'tab-1', title: 'Tab 1', blocks: Array.isArray(normalized.blocks) ? normalized.blocks : [] }];
}
function blockDirection(block) {
  return block?.direction === 'rtl' ? 'rtl' : block?.direction === 'ltr' ? 'ltr' : 'ltr';
}
function tableHeadRows(block) {
  const rows = Array.isArray(block?.rows) ? block.rows : [];
  const colCount = rows[0]?.length || 0;
  return { rows, colCount, rowCount: rows.length };
}

// ---- Dependency-free ZIP writer (store method; valid for DOCX/ODT/EPUB/ZIP) ----
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function dosDateTime(date = new Date('2026-01-01T00:00:00Z')) {
  const year = Math.max(1980, date.getUTCFullYear());
  return {
    time: ((date.getUTCHours() & 31) << 11) | ((date.getUTCMinutes() & 63) << 5) | ((date.getUTCSeconds() / 2) & 31),
    date: (((year - 1980) & 127) << 9) | (((date.getUTCMonth() + 1) & 15) << 5) | (date.getUTCDate() & 31),
  };
}
function concatBytes(chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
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
    const data = typeof entry.data === 'string' ? encoder.encode(entry.data) : entry.data;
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

// ---- RTF ----
function rtfEscape(value) {
  let out = '';
  for (const ch of String(value ?? '')) {
    const cp = ch.codePointAt(0);
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch;
    else if (ch === '\n') out += '\\line ';
    else if (ch === '\t') out += '\\tab ';
    else if (cp < 128) out += ch;
    else {
      for (let i = 0; i < ch.length; i += 1) {
        const code = ch.charCodeAt(i);
        out += `\\u${code > 32767 ? code - 65536 : code}?`;
      }
    }
  }
  return out;
}
function rtfColorTable(content) {
  const colors = new Map();
  const add = value => { const clean = hex(value); if (clean && !colors.has(clean)) colors.set(clean, colors.size + 1); };
  for (const tab of documentTabs(content)) {
    for (const block of tab.blocks || []) {
      if (!block) continue;
      for (const run of block.runs || []) { add(run.color); add(run.backgroundColor); }
      add(block.color); add(block.shading); add(block.borderColor);
      if (block.type === 'table') {
        const style = tableStyleOf(block);
        add(style.borderColor);
        for (const border of Object.values(style.borders || {})) add(border.color);
        for (const cellStyle of Object.values(normalizeTableCellStyles(block))) {
          add(cellStyle.backgroundColor); add(cellStyle.textColor); add(cellStyle.borderColor);
          for (const side of Object.values(cellStyle.borderSides || {})) add(side.color);
        }
      }
      if (block.type === 'image') add(block.borderColor);
    }
  }
  return colors;
}
function rtfRuns(runs, base = '', colors = new Map(), blockDir = 'ltr') {
  return (runs || []).map(run => {
    let controls = base;
    if (run.bold) controls += '\\b';
    if (run.italic) controls += '\\i';
    if (run.underline) controls += '\\ul';
    if (run.strike) controls += '\\strike';
    if (run.superscript || run.footnoteId) controls += '\\super';
    if (run.subscript) controls += '\\sub';
    const runDir = run.direction === 'rtl' || (!run.direction && blockDir === 'rtl') ? 'rtl' : 'ltr';
    controls += runDir === 'rtl' ? '\\rtlch' : '\\ltrch';
    const color = colors.get(hex(run.color));
    if (color) controls += `\\cf${color}`;
    const background = colors.get(hex(run.backgroundColor));
    if (background) controls += `\\highlight${background}`;
    return `{${controls} ${rtfEscape(run.text || '').replace(/\n/g, '\\line ')}}`;
  }).join('');
}
function rtfAlign(align) {
  return align === 'center' ? '\\qc' : align === 'right' ? '\\qr' : align === 'justify' ? '\\qj' : '\\ql';
}
function rtfDirection(block) {
  return block?.direction === 'rtl' ? '\\rtlpar ' : block?.direction === 'ltr' ? '\\ltrpar ' : '';
}
function rtfBorderControls(prefix, side, css, colors) {
  if (!css || css === '0') return `\\${prefix}${side}\\brdrnil`;
  const match = /^(\d+(?:\.\d+)?)px\s+(solid|dashed|dotted|double)\s+(#[0-9a-f]{3,6})$/i.exec(css);
  if (!match) return `\\${prefix}${side}\\brdrs\\brdrw10`;
  const styleMap = { solid: '\\brdrs', dashed: '\\brdrdash', dotted: '\\brdrdot', double: '\\brdrdb' };
  const colorIndex = colors.get(hex(match[3]));
  return `\\${prefix}${side}${styleMap[match[2]] || '\\brdrs'}\\brdrw${Math.max(1, Math.round(Number(match[1]) * 15))}${colorIndex ? `\\brdrcf${colorIndex}` : ''}`;
}
export function documentToRtf(content, title = 'Document') {
  const normalized = content || {};
  const colors = rtfColorTable(normalized);
  const paragraphs = [];
  const fontSizeHalfPoints = size => Math.round(Number(size || 17) * 1.5);
  const container = (text, options = {}) => {
    const { align = 'left', direction = '', size = 17 } = options;
    return `\\pard${rtfAlign(align)}${direction}\\f0\\fs${fontSizeHalfPoints(size)} ${text}\\par\n`;
  };
  paragraphs.push(container(`{\\b\\fs32 ${rtfEscape(title)}}`, { align: 'center' }));
  const tabs = documentTabs(normalized);
  tabs.forEach((tab, tabIndex) => {
    if (tabs.length > 1) {
      if (tabIndex > 0) paragraphs.push('\\page\n');
      paragraphs.push(container(`{\\b\\fs26 ${rtfEscape(tab.title || `Tab ${tabIndex + 1}`)}}`));
    }
    for (const block of tab.blocks || []) {
      if (!block) continue;
      const dir = rtfDirection(block);
      if (block.type === 'pageBreak') {
        const kind = block.breakType || 'page';
        paragraphs.push(kind === 'column' ? '\\column\n' : kind === 'section-continuous' ? '\\par\n' : '\\page\n');
        continue;
      }
      if (block.type === 'divider') { paragraphs.push(`\\pard${dir}\\brdrb\\brdrs\\brdrw10\\brsp20 \\par\n`); continue; }
      if (isTocBlock(block)) { paragraphs.push(container(rtfEscape(collectDocumentOutline(tab.blocks).map(item => item.label).join(' · ')))); continue; }
      const style = block.type === 'heading1' ? 'heading1' : block.type === 'heading2' ? 'heading2' : block.type === 'heading3' ? 'heading3' : paragraphStyleOf(block);
      if (['heading1', 'heading2', 'heading3', 'title', 'subtitle', 'heading4', 'heading5', 'heading6'].includes(style)) {
        const sizes = { title: 40, subtitle: 26, heading1: 32, heading2: 26, heading3: 22, heading4: 20, heading5: 18, heading6: 17 };
        const size = fontSizeHalfPoints(sizes[style] || 24);
        paragraphs.push(`\\pard${rtfAlign(block.align || (block.direction === 'rtl' ? 'right' : 'left'))}${dir}\\f0\\fs${size}\\b ${rtfRuns(block.runs, '\\b', colors, blockDirection(block))}\\b0\\par\n`);
        continue;
      }
      if (['bullets', 'numbers', 'checklist'].includes(block.type)) {
        (block.items || []).forEach((item, index) => {
          const text = typeof item === 'string' ? item : item.text || '';
          const prefix = block.type === 'numbers' ? `${index + 1}. ` : block.type === 'checklist' ? (item.done ? '☑ ' : '☐ ') : '• ';
          paragraphs.push(`\\pard${rtfAlign(block.align || (block.direction === 'rtl' ? 'right' : 'left'))}${dir}\\li360\\fi-180\\f0\\fs${fontSizeHalfPoints(block.fontSize || 17)} ${rtfEscape(prefix)}${rtfEscape(text)}\\par\n`);
        });
        continue;
      }
      if (block.type === 'table') {
        const rows = Array.isArray(block.rows) ? block.rows : [];
        const styleRow = tableStyleOf(block);
        const widths = tableColWidths(block);
        const heights = tableRowHeights(block);
        const cellStyles = normalizeTableCellStyles(block);
        const colCount = rows[0]?.length || 0;
        const merged = normalizeTableMerges(block);
        rows.forEach((row, rowIndex) => {
          let rowDef = `\\trowd\\trgaph80${heights[rowIndex] ? `\\trrh${Math.round(heights[rowIndex] * TWIP_PX)}` : ''}`;
          let edge = 0;
          row.forEach((_, colIndex) => {
            edge += widths[colIndex] || (100 / Math.max(1, colCount));
            const cellStyle = cellStyles[rowIndex + ':' + colIndex] || {};
            const isMergedCovered = merged.some(merge => merge.r <= rowIndex && rowIndex < merge.r + merge.rs && merge.c <= colIndex && colIndex < merge.c + merge.cs && !(merge.r === rowIndex && merge.c === colIndex));
            if (colIndex === 0 || !isMergedCovered) {
              const border = tableCellBorderStyle(block, { r: rowIndex, c: colIndex, rowSpan: 1, colSpan: 1 }, styleRow, cellStyle);
              rowDef += rtfBorderControls('clbrdr', 't', border.borderTop, colors);
              rowDef += rtfBorderControls('clbrdr', 'l', border.borderLeft, colors);
              rowDef += rtfBorderControls('clbrdr', 'b', border.borderBottom, colors);
              rowDef += rtfBorderControls('clbrdr', 'r', border.borderRight, colors);
              if (cellStyle.backgroundColor) { const idx = colors.get(hex(cellStyle.backgroundColor)); if (idx) rowDef += `\\clcbpat${idx}`; }
            }
            rowDef += `\\cellx${Math.round(edge * 100)}`;
          });
          paragraphs.push(rowDef + '\n');
          row.forEach((cell, colIndex) => {
            const cellStyle = cellStyles[rowIndex + ':' + colIndex] || {};
            const text = String(cell ?? '');
            const controls = `\\pard\\intbl${rtfAlign(cellStyle.align || block.align || 'left')}${dir}\\f0\\fs${fontSizeHalfPoints(block.fontSize || 15)}${rowIndex === 0 && block.headerRow ? '\\b' : ''}`;
            paragraphs.push(`${controls} ${rtfEscape(text)}\\cell `);
          });
          paragraphs.push('\\row\n');
        });
        continue;
      }
      if (block.type === 'code') {
        paragraphs.push(`\\pard${dir}\\f1\\fs${fontSizeHalfPoints(14)} ${rtfEscape(block.code || '').replace(/\n/g, '\\line ')}\\par\n`);
        continue;
      }
      if (block.type === 'chips') { paragraphs.push(container(rtfEscape((block.chips || []).map(chip => `[${chip.label || ''}]`).join(' ')), { direction: dir })); continue; }
      if (block.type === 'bookmark') { paragraphs.push(container(`{\\b ${rtfEscape(block.title || block.url || '')}} — ${rtfEscape(block.description || '')} ${rtfEscape(block.url || '')}`, { direction: dir })); continue; }
      if (block.type === 'signature') { paragraphs.push(container(rtfEscape([block.signer, block.role, block.date, block.note].filter(Boolean).join(' · ')), { direction: dir })); continue; }
      if (block.type === 'image') { paragraphs.push(container(rtfEscape(block.caption || block.alt || 'Image'), { align: block.align || 'center', direction: dir })); continue; }
      if (block.type === 'drawing') {
        const summary = drawingPlainText(block);
        paragraphs.push(container(rtfEscape(summary ? `[Drawing] ${summary}` : '[Drawing]'), { align: 'center', direction: dir }));
        continue;
      }
      if (block.type === 'chart') {
        paragraphs.push(container(rtfEscape(`[Chart] ${chartPlainText(block)}`), { align: 'center', direction: dir }));
        continue;
      }
      if (block.type === 'math') { paragraphs.push(container(`{\\i ${rtfEscape(block.text || '')}}`, { align: block.align || 'center', direction: dir })); continue; }
      if (block.runs) {
        paragraphs.push(`\\pard${rtfAlign(block.align || (block.direction === 'rtl' ? 'right' : 'left'))}${dir}\\f0\\fs${fontSizeHalfPoints(block.fontSize || 17)} ${rtfRuns(block.runs, '', colors, blockDirection(block))}\\par\n`);
      }
    }
  });
  const notes = documentTabs(normalized).flatMap(tab => extractFootnotes(tab.blocks || []));
  if (notes.length) {
    paragraphs.push(container('{\\b Notes}'));
    notes.forEach(note => paragraphs.push(container(`[${rtfEscape(note.id)}] ${rtfEscape(note.text)}`)));
  }
  const sizeInfo = PAGE_SIZES[normalized.paperSize] || PAGE_SIZES.A4;
  const landscape = normalized.orientation === 'landscape';
  const pageW = Math.round((landscape ? sizeInfo.height : sizeInfo.width) * TWIP_PX);
  const pageH = Math.round((landscape ? sizeInfo.width : sizeInfo.height) * TWIP_PX);
  const margins = normalized.customMargins || MARGIN_PX[normalized.margins] || MARGIN_PX.normal;
  const colorTable = `{\\colortbl ;${[...colors.keys()].map(color => { const [r, g, b] = hexToRgb(color); return `\\red${r}\\green${g}\\blue${b};`; }).join('')}}`;
  const header = normalized.header ? `{\\header\\pard\\f0\\fs20 ${rtfEscape(normalized.header)}\\par}` : '';
  const footerParts = [];
  if (normalized.footer) footerParts.push(rtfEscape(normalized.footer));
  if (normalized.pageNumberConfig?.enabled) footerParts.push('{\\field{\\*\\fldinst PAGE}{\\fldrslt 1}}');
  const footer = footerParts.length ? `{\\footer\\pard\\f0\\fs20 ${footerParts.join('   ')}\\par}` : '';
  const columns = Number(normalized.columns) > 1 ? `\\cols${Number(normalized.columns)}\\colsx720` : '';
  return `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1{\\fonttbl{\\f0\\fswiss Helvetica;}{\\f1\\fmodern Courier New;}}${colorTable}\\paperw${pageW}\\paperh${pageH}\\margl${Math.round(margins.left * TWIP_PX)}\\margr${Math.round(margins.right * TWIP_PX)}\\margt${Math.round(margins.top * TWIP_PX)}\\margb${Math.round(margins.bottom * TWIP_PX)}${columns}${header}${footer}\n${paragraphs.join('')}}`;
}

// ---- DOCX ----
function docxStyleVal(style) {
  return style === 'dashed' ? 'dashed' : style === 'dotted' ? 'dotted' : style === 'double' ? 'double' : 'single';
}
function docxBorder(tag, border) {
  if (!border || !(Number(border.width) > 0)) return `<w:${tag} w:val="nil"/>`;
  return `<w:${tag} w:val="${docxStyleVal(border.style)}" w:sz="${Math.max(2, Math.round(Number(border.width) * 6))}" w:space="0" w:color="${hex(border.color) || 'C4C7C5'}"/>`;
}
function docxCssBorder(css) {
  if (!css || css === '0') return { width: 0, style: 'solid', color: '#c4c7c5' };
  const match = /^(\d+(?:\.\d+)?)px\s+(solid|dashed|dotted|double)\s+(#[0-9a-f]{3,6})$/i.exec(css);
  if (!match) return { width: 1, style: 'solid', color: '#c4c7c5' };
  return { width: Number(match[1]), style: match[2].toLowerCase(), color: match[3] };
}
function docxRun(run, rels, blockDir = 'ltr') {
  const props = [];
  if (run.bold) props.push('<w:b/>');
  if (run.italic) props.push('<w:i/>');
  if (run.underline) props.push('<w:u w:val="single"/>');
  if (run.strike) props.push('<w:strike/>');
  if (run.superscript || run.footnoteId) props.push('<w:vertAlign w:val="superscript"/>');
  if (run.subscript) props.push('<w:vertAlign w:val="subscript"/>');
  const color = hex(run.color); if (color) props.push(`<w:color w:val="${color}"/>`);
  const fill = hex(run.backgroundColor); if (fill) props.push(`<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`);
  if (run.fontFamily) props.push(`<w:rFonts w:ascii="${xml(run.fontFamily)}" w:hAnsi="${xml(run.fontFamily)}"/>`);
  if (run.fontSize) props.push(`<w:sz w:val="${Math.max(12, Math.round(Number(run.fontSize) * 1.5))}"/>`);
  const effectiveDir = run.direction || blockDir;
  if (effectiveDir === 'rtl') props.push('<w:rtl/>');
  const rPr = props.length ? `<w:rPr>${props.join('')}</w:rPr>` : '';
  const pieces = String(run.text || '').split('\n');
  const content = pieces.map((piece, index) => `${index ? '<w:br/>' : ''}<w:t xml:space="preserve">${xml(piece)}</w:t>`).join('');
  const inner = `<w:r>${rPr}${content}</w:r>`;
  if (/^(https?:|mailto:)/i.test(run.href || '')) {
    const id = `rId${rels.length + 1}`;
    rels.push({ id, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', target: run.href, external: true });
    return `<w:hyperlink r:id="${id}">${inner}</w:hyperlink>`;
  }
  return inner;
}
function docxParagraph(textOrRuns, options = {}, rels = []) {
  const { style = null, align = 'left', size = 17, bold = false, spacing = {}, color = '', indent = 0, border = false, shading = '', direction = 'ltr', indentLeft = 0, indentRight = 0, firstLine = 0 } = options;
  const pPr = [];
  if (style) pPr.push(`<w:pStyle w:val="${style}"/>`);
  if (direction === 'rtl') pPr.push('<w:bidi/>');
  if (align && align !== (direction === 'rtl' ? 'right' : 'left')) pPr.push(`<w:jc w:val="${align === 'right' ? 'right' : align === 'center' ? 'center' : align === 'justify' ? 'both' : 'left'}"/>`);
  const spacingAttrs = [];
  if (spacing.before) spacingAttrs.push(`w:before="${Math.round(spacing.before * TWIP_PX)}"`);
  if (spacing.after) spacingAttrs.push(`w:after="${Math.round(spacing.after * TWIP_PX)}"`);
  if (spacing.line) spacingAttrs.push(`w:line="${Math.round(spacing.line * 240)}" w:lineRule="auto"`);
  if (spacingAttrs.length) pPr.push(`<w:spacing ${spacingAttrs.join(' ')}/>`);
  const indAttrs = [];
  if (indent) indAttrs.push(`w:left="${Math.round(indent * 24 * TWIP_PX)}"`);
  if (indentLeft) indAttrs.push(`w:left="${Math.round(indentLeft * TWIP_PX)}"`);
  if (indentRight) indAttrs.push(`w:right="${Math.round(indentRight * TWIP_PX)}"`);
  if (firstLine) indAttrs.push(`w:firstLine="${Math.round(firstLine * TWIP_PX)}"`);
  if (indAttrs.length) pPr.push(`<w:ind ${indAttrs.join(' ')}/>`);
  if (border) pPr.push('<w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="D2D2D7"/><w:left w:val="single" w:sz="4" w:space="4" w:color="D2D2D7"/><w:bottom w:val="single" w:sz="4" w:space="4" w:color="D2D2D7"/><w:right w:val="single" w:sz="4" w:space="4" w:color="D2D2D7"/></w:pBdr>');
  if (shading) pPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${hex(shading) || 'F5F5F7'}"/>`);
  const pPrXml = pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';
  const runs = Array.isArray(textOrRuns) ? textOrRuns : [{ text: textOrRuns || '', bold, size, color }];
  const bodyRuns = runs.length ? runs.map(run => docxRun(run, rels, direction)).join('') : '<w:r><w:t xml:space="preserve"></w:t></w:r>';
  return `<w:p>${pPrXml}${bodyRuns}</w:p>`;
}
function addDocxMedia(svg, prefix, ctx) {
  ctx.mediaIndex += 1;
  const filename = `${prefix}${ctx.mediaIndex}.svg`;
  const id = `rId${ctx.rels.length + 1}`;
  ctx.rels.push({ id, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', target: `media/${filename}` });
  ctx.media.push({ name: `word/media/${filename}`, data: svg });
  ctx.hasSvg = true;
  return id;
}
function docxVisualParagraph(svg, widthPx, heightPx, title, ctx) {
  const relId = addDocxMedia(svg, 'visual', ctx);
  ctx.drawingIndex += 1;
  const cx = Math.round(widthPx * 9525), cy = Math.round(heightPx * 9525);
  const descr = xml(title || 'Drawing');
  return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${ctx.drawingIndex}" name="Visual ${ctx.drawingIndex}" descr="${descr}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="visual${ctx.drawingIndex}.svg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}
function tableGridFor(block, full = false) {
  const { rows, colCount, rowCount } = tableHeadRows(block);
  const rendered = tableRenderRows(block);
  const merges = normalizeTableMerges(block);
  const anchors = new Map();
  for (const line of rendered) for (const cell of line) anchors.set(`${cell.r}:${cell.c}`, cell);
  if (full) {
    const covered = new Set();
    for (const merge of merges) {
      for (let r = merge.r; r < merge.r + merge.rs; r += 1) {
        for (let c = merge.c; c < merge.c + merge.cs; c += 1) {
          if (!(r === merge.r && c === merge.c)) covered.add(`${r}:${c}`);
        }
      }
    }
    return Array.from({ length: rowCount }, (_, r) => Array.from({ length: colCount }, (_, c) => {
      const key = `${r}:${c}`;
      if (anchors.has(key)) return { kind: 'cell', cell: anchors.get(key) };
      if (covered.has(key)) return { kind: 'covered' };
      return { kind: 'cell', cell: { r, c, rowSpan: 1, colSpan: 1, value: String(rows[r]?.[c] ?? ''), header: block.headerRow === true && r === 0 } };
    }));
  }
  return Array.from({ length: rowCount }, (_, r) => {
    const cells = (rendered[r] || []).map(cell => ({ kind: 'cell', cell, c: cell.c }));
    for (const merge of merges) if (merge.r < r && r < merge.r + merge.rs) cells.push({ kind: 'continuation', merge, c: merge.c });
    return cells.sort((a, b) => a.c - b.c);
  });
}
function docxTable(block, rels, ctx) {
  const { colCount } = tableHeadRows(block);
  const totalWidth = 9000;
  const rows = tableGridFor(block, false);
  const widths = tableColWidths(block);
  const heights = tableRowHeights(block);
  const style = tableStyleOf(block);
  const cellStyles = normalizeTableCellStyles(block);
  const colWidth = index => Math.max(1, Math.round((widths[index] || (100 / Math.max(1, colCount))) / 100 * totalWidth));
  const spanWidth = (start, span) => Array.from({ length: span }, (_, offset) => colWidth(start + offset)).reduce((sum, value) => sum + value, 0);
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];
  const borderXml = `<w:tblBorders>${borders.map(side => docxBorder(side, tableBorderForSide(style, side))).join('')}</w:tblBorders>`;
  const grid = `<w:tblGrid>${Array.from({ length: colCount }, (_, index) => `<w:gridCol w:w="${colWidth(index)}"/>`).join('')}</w:tblGrid>`;
  const cellMargin = `<w:tblCellMar><w:top w:w="${Math.round(style.cellPadding * TWIP_PX)}" w:type="dxa"/><w:left w:w="${Math.round(style.cellPadding * TWIP_PX)}" w:type="dxa"/><w:bottom w:w="${Math.round(style.cellPadding * TWIP_PX)}" w:type="dxa"/><w:right w:w="${Math.round(style.cellPadding * TWIP_PX)}" w:type="dxa"/></w:tblCellMar>`;
  const rowXml = rows.map((rowCells, rowIndex) => {
    const height = heights[rowIndex] || 0;
    const trPr = height ? `<w:trPr><w:trHeight w:val="${Math.round(height * TWIP_PX)}" w:hRule="atLeast"/></w:trPr>` : '';
    const cells = rowCells.map(entry => {
      if (entry.kind === 'continuation') {
        const merge = entry.merge;
        const width = `<w:tcW w:w="${spanWidth(merge.c, merge.cs)}" w:type="dxa"/>`;
        const gridSpan = merge.cs > 1 ? `<w:gridSpan w:val="${merge.cs}"/>` : '';
        return `<w:tc><w:tcPr><w:tcW w:w="${spanWidth(merge.c, merge.cs)}" w:type="dxa"/>${gridSpan}<w:vMerge/></w:tcPr><w:p/></w:tc>`;
      }
      const cell = entry.cell;
      const cellStyle = cellStyles[cell.r + ':' + cell.c] || {};
      const cellWidth = spanWidth(cell.c, cell.colSpan);
      const header = cell.header || (block.headerRow === true && cell.r === 0);
      const fill = hex(cellStyle.backgroundColor) || (header ? hex(style.headerBackground) : hex(style.cellBackground));
      const borderCss = tableCellBorderStyle(block, cell, style, cellStyle);
      const tcBorders = ['top', 'left', 'bottom', 'right'].map(side => {
        const key = 'border' + side[0].toUpperCase() + side.slice(1);
        const border = docxCssBorder(borderCss[key]);
        return docxBorder(side, border);
      }).join('');
      const tcPr = `<w:tcPr><w:tcW w:w="${cellWidth}" w:type="dxa"/>${cell.colSpan > 1 ? `<w:gridSpan w:val="${cell.colSpan}"/>` : ''}${cell.rowSpan > 1 ? '<w:vMerge w:val="restart"/>' : ''}<w:tcBorders>${tcBorders}</w:tcBorders>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}<w:vAlign w:val="${cellStyle.verticalAlign || style.verticalAlign || 'top'}"/></w:tcPr>`;
      const textColor = hex(cellStyle.textColor) || (header ? hex(style.headerColor) : '1F1F1F');
      const runs = [{ text: cell.value || '', bold: typeof cellStyle.bold === 'boolean' ? cellStyle.bold : header, italic: cellStyle.italic === true, color: textColor, fontSize: block.fontSize || 15 }];
      const paragraph = docxParagraph(runs, { align: cellStyle.align || 'left', size: 15, direction: blockDirection(block) }, rels);
      return `<w:tc>${tcPr}${paragraph}</w:tc>`;
    }).join('');
    return `<w:tr>${trPr}${cells}</w:tr>`;
  }).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${totalWidth}" w:type="dxa"/>${borderXml}<w:tblLayout w:type="fixed"/>${cellMargin}</w:tblPr>${grid}${rowXml}</w:tbl>`;
}
export function documentToDocx(content, title = 'Document') {
  const normalized = content || {};
  const rels = [];
  const media = [];
  const ctx = { rels, media, mediaIndex: 0, drawingIndex: 0, hasSvg: false };
  const body = [];
  const fontSize = block => ({ size: block.fontSize || 17 });
  const styleMap = { title: 'Title', subtitle: 'Subtitle', heading1: 'Heading1', heading2: 'Heading2', heading3: 'Heading3', heading4: 'Heading4', heading5: 'Heading5', heading6: 'Heading6' };
  const tabs = documentTabs(normalized);
  tabs.forEach((tab, tabIndex) => {
    if (tabs.length > 1) {
      if (tabIndex > 0) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      body.push(docxParagraph([{ text: tab.title || `Tab ${tabIndex + 1}`, bold: true, fontSize: 22 }], { style: 'Heading1', size: 22 }, rels));
    }
    for (const block of tab.blocks || []) {
      if (!block) continue;
      const direction = blockDirection(block);
      if (block.type === 'pageBreak') { body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>'); continue; }
      if (block.type === 'divider') { body.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D2D2D7"/></w:pBdr></w:pPr></w:p>'); continue; }
      if (isTocBlock(block)) { body.push(docxParagraph(collectDocumentOutline(tab.blocks).map(item => item.label).join('  ·  '), { size: 16 }, rels)); continue; }
      const style = block.type === 'heading1' ? 'heading1' : block.type === 'heading2' ? 'heading2' : block.type === 'heading3' ? 'heading3' : paragraphStyleOf(block);
      if (['heading1', 'heading2', 'heading3', 'title', 'subtitle', 'heading4', 'heading5', 'heading6'].includes(style)) {
        body.push(docxParagraph(block.runs, { style: styleMap[style], align: block.align, spacing: { before: block.spaceBefore, after: block.spaceAfter, line: block.lineHeight }, indent: block.indent, border: block.border, shading: block.shading, size: block.fontSize || 26, color: block.color, direction }, rels));
        continue;
      }
      if (['bullets', 'numbers', 'checklist'].includes(block.type)) {
        (block.items || []).forEach((item, index) => {
          const text = typeof item === 'string' ? item : item.text || '';
          const prefix = block.type === 'numbers' ? `${index + 1}. ` : block.type === 'checklist' ? (item.done ? '☑ ' : '☐ ') : '• ';
          body.push(docxParagraph([{ text: prefix + text }], { size: block.fontSize || 17, indent: (block.indent || 0) + 1, spacing: { line: block.lineHeight || 1.5 }, direction }, rels));
        });
        continue;
      }
      if (block.type === 'table') { body.push(docxTable(block, rels, ctx)); continue; }
      if (block.type === 'image') {
        const caption = block.caption || block.alt || 'Image';
        body.push(docxParagraph(`[${caption}]${block.borderWidth ? ` · ${imageBorderCss(block)}` : ''}${block.recolor && block.recolor !== 'none' ? ` · ${block.recolor}` : ''}`, { align: block.align || 'center', size: 15, direction }, rels));
        continue;
      }
      if (block.type === 'drawing') {
        const svg = drawingSvg(normalizeDrawing(block), { blockId: block.id, title: block.alt || 'Drawing' });
        body.push(docxVisualParagraph(svg, 600, Math.round(600 * DRAWING_HEIGHT / DRAWING_WIDTH), block.alt || drawingPlainText(block) || 'Drawing', ctx));
        continue;
      }
      if (block.type === 'chart') {
        const chart = normalizeChart(block);
        body.push(docxVisualParagraph(chartSvg(chart), 560, 315, chart.title || chartPlainText(chart) || 'Chart', ctx));
        continue;
      }
      if (block.type === 'code') {
        for (const line of String(block.code || '').split('\n')) body.push(docxParagraph([{ text: line || ' ', fontFamily: 'Courier New', fontSize: 14, backgroundColor: '#F5F5F7' }], { spacing: { after: 0, line: 1.15 }, direction }, rels));
        continue;
      }
      if (block.type === 'chips') { body.push(docxParagraph((block.chips || []).map(chip => chip.label || '').join(' · '), { size: 16, direction }, rels)); continue; }
      if (block.type === 'bookmark') { body.push(docxParagraph(block.title || block.url || '', { size: 16, direction }, rels)); if (block.description) body.push(docxParagraph(block.description, { size: 14, direction }, rels)); continue; }
      if (block.type === 'signature') { body.push(docxParagraph([block.signer, block.role, block.date, block.note].filter(Boolean).join(' · '), { size: 16, direction }, rels)); continue; }
      if (block.type === 'math') { body.push(docxParagraph([{ text: block.text || '', italic: true }], { align: 'center', size: 18, direction }, rels)); continue; }
      if (block.runs) {
        body.push(docxParagraph(block.runs, { align: block.align, spacing: { before: block.spaceBefore, after: block.spaceAfter, line: block.lineHeight }, indent: block.indent, border: block.border, shading: block.shading, size: block.fontSize || 17, color: block.color, direction, indentLeft: block.leftIndent, indentRight: block.rightIndent, firstLine: block.firstLineIndent }, rels));
      }
    }
  });
  const notes = tabs.flatMap(tab => extractFootnotes(tab.blocks || []));
  if (notes.length) {
    body.push(docxParagraph([{ text: 'Footnotes', bold: true }], { size: 16 }, rels));
    notes.forEach((note, index) => body.push(docxParagraph([{ text: `${index + 1}. ${note.text}` }], { size: 14 }, rels)));
  }
  const size = PAGE_SIZES[normalized.paperSize] || PAGE_SIZES.A4;
  const landscape = normalized.orientation === 'landscape';
  const pageW = Math.round((landscape ? size.height : size.width) * TWIP_PX);
  const pageH = Math.round((landscape ? size.width : size.height) * TWIP_PX);
  const margins = normalized.customMargins || MARGIN_PX[normalized.margins] || MARGIN_PX.normal;
  const headerText = normalized.header || '';
  const footerText = normalized.footer || '';
  const pageNumbers = normalized.pageNumberConfig?.enabled;
  if (headerText) rels.push({ id: `rId${rels.length + 1}`, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header', target: 'header1.xml' });
  if (footerText || pageNumbers) rels.push({ id: `rId${rels.length + 1}`, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer', target: 'footer1.xml' });
  const headerRel = rels.find(rel => rel.target === 'header1.xml');
  const footerRel = rels.find(rel => rel.target === 'footer1.xml');
  const lineNumbers = normalizeLineNumbers(normalized.lineNumbers);
  const lineNumberXml = lineNumbers.enabled && normalized.pageless !== true ? `<w:lnNumType w:countBy="${lineNumbers.every}" w:restart="${lineNumbers.restart === 'page' ? 'newPage' : 'continuous'}"/>` : '';
  const pageNumberFormat = pageNumbers && normalized.pageNumberConfig?.format && normalized.pageNumberConfig.format !== '1'
    ? `<w:pgNumType w:fmt="${normalized.pageNumberConfig.format === 'i' ? 'lowerRoman' : normalized.pageNumberConfig.format === 'I' ? 'upperRoman' : normalized.pageNumberConfig.format === 'a' ? 'lowerLetter' : 'upperLetter'}"/>` : '';
  const sectPr = `<w:sectPr>${headerRel ? `<w:headerReference w:type="default" r:id="${headerRel.id}"/>` : ''}${footerRel ? `<w:footerReference w:type="default" r:id="${footerRel.id}"/>` : ''}${normalized.differentFirstPage ? '<w:titlePg/>' : ''}<w:pgSz w:w="${pageW}" w:h="${pageH}"${landscape ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${Math.round(margins.top * TWIP_PX)}" w:right="${Math.round(margins.right * TWIP_PX)}" w:bottom="${Math.round(margins.bottom * TWIP_PX)}" w:left="${Math.round(margins.left * TWIP_PX)}" w:header="720" w:footer="720" w:gutter="0"/><w:cols w:num="${normalized.columns || 1}" w:space="${Math.round((normalized.columnGap ?? 36) * TWIP_PX)}"/>${lineNumberXml}${pageNumberFormat}</w:sectPr>`;
  const pageColor = hex(normalized.pageColor);
  const backgroundXml = pageColor && pageColor !== 'FFFFFF' ? `<w:background w:color="${pageColor}"/><w:displayBackgroundShape/>` : '';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${backgroundXml}${body.join('')}${sectPr}</w:body></w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Helvetica" w:hAnsi="Helvetica"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="56"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="6E6E73"/><w:sz w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading5"><w:name w:val="heading 5"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="22"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading6"><w:name w:val="heading 6"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:i/><w:sz w:val="20"/></w:rPr></w:style></w:styles>`;
  const headerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p>${docxRun({ text: headerText }, [])}</w:p></w:hdr>`;
  const footerContent = `${footerText ? docxRun({ text: footerText + '   ' }, []) : ''}${pageNumbers ? '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>' : ''}`;
  const footerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p>${footerContent}</w:p></w:ftr>`;
  const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.map(rel => `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${xml(rel.target)}"${rel.external ? ' TargetMode="External"' : ''}/>`).join('')}<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${ctx.hasSvg ? '<Default Extension="svg" ContentType="image/svg+xml"/>' : ''}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${headerRel ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}${footerRel ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(title)}</dc:title><dc:creator>Visionary Documents</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
  const appXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Visionary Documents</Application></Properties>';
  const entries = [
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/styles.xml', data: stylesXml },
    { name: 'word/_rels/document.xml.rels', data: documentRels },
    { name: 'docProps/core.xml', data: coreXml },
    { name: 'docProps/app.xml', data: appXml },
    ...media,
  ];
  if (headerRel) entries.push({ name: 'word/header1.xml', data: headerXml });
  if (footerRel) entries.push({ name: 'word/footer1.xml', data: footerXml });
  return createStoredZip(entries);
}

// ---- ODT ----
function odfEscape(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/\t/g, '<text:tab/>').replace(/\n/g, '<text:line-break/>');
}
function odfInline(runs, styles) {
  return (runs || []).map(run => {
    const props = [];
    if (run.bold) props.push('fo:font-weight="bold"');
    if (run.italic) props.push('fo:font-style="italic"');
    if (run.underline) props.push('style:text-underline-style="solid"');
    if (run.strike) props.push('style:text-line-through-style="solid"');
    if (run.superscript || run.footnoteId) props.push('style:text-position="super 58%"');
    if (run.subscript) props.push('style:text-position="sub 58%"');
    const color = hex(run.color); if (color) props.push(`fo:color="#${color.toLowerCase()}"`);
    const bg = hex(run.backgroundColor); if (bg) props.push(`fo:background-color="#${bg.toLowerCase()}"`);
    if (run.fontSize) props.push(`fo:font-size="${Number(run.fontSize) || 16}pt"`);
    if (run.fontFamily) props.push(`style:font-name="${xml(run.fontFamily)}"`);
    const key = props.join(' ');
    let name = '';
    if (key) {
      if (!styles.text.has(key)) styles.text.set(key, `T${styles.text.size + 1}`);
      name = styles.text.get(key);
    }
    const inner = odfEscape(run.text || '');
    return name ? `<text:span text:style-name="${name}">${inner}</text:span>` : inner;
  }).join('');
}
function odfStyleXml(name, family, propsXml) {
  return `<style:style style:name="${xml(name)}" style:family="${family}">${propsXml}</style:style>`;
}
function odfBorderCss(css) {
  if (!css || css === '0') return 'none';
  const match = /^(\d+(?:\.\d+)?)px\s+(solid|dashed|dotted|double)\s+(#[0-9a-f]{3,6})$/i.exec(css);
  if (!match) return '0.75pt solid #c4c7c5';
  return `${(Number(match[1]) * 0.75).toFixed(2)}pt ${match[2]} ${match[3].toLowerCase()}`;
}
export function documentToOdt(content, title = 'Document') {
  const normalized = content || {};
  const tabs = documentTabs(normalized);
  const styles = {
    text: new Map(), paragraph: new Map(), paragraphXml: [], cell: new Map(), cellXml: [], table: new Map(), tableXml: [],
    row: new Map(), rowXml: [], col: new Map(), colXml: [],
  };
  function paragraphStyle(props = {}, name = null) {
    const chunks = [];
    if (props.direction === 'rtl') chunks.push('style:writing-mode="rl-tb"');
    else if (props.direction === 'ltr') chunks.push('style:writing-mode="lr-tb"');
    if (props.align) chunks.push(`fo:text-align="${props.align === 'justify' ? 'justify' : props.align === 'center' ? 'center' : props.align === 'right' ? 'right' : 'left'}"`);
    if (props.marginLeftPx) chunks.push(`fo:margin-left="${pxToCm(props.marginLeftPx)}"`);
    if (props.marginRightPx) chunks.push(`fo:margin-right="${pxToCm(props.marginRightPx)}"`);
    if (props.textIndentPx) chunks.push(`fo:text-indent="${pxToCm(props.textIndentPx)}"`);
    if (props.marginTopPx) chunks.push(`fo:margin-top="${pxToCm(props.marginTopPx)}"`);
    if (props.marginBottomPx) chunks.push(`fo:margin-bottom="${pxToCm(props.marginBottomPx)}"`);
    if (props.background) chunks.push(`fo:background-color="${props.background}"`);
    if (props.keepWithNext) chunks.push('fo:keep-with-next="always"');
    if (props.pageBreakBefore) chunks.push('fo:break-before="page"');
    if (props.fontSize) chunks.push(`fo:font-size="${props.fontSize}"`);
    if (props.fontWeight) chunks.push(`fo:font-weight="${props.fontWeight}"`);
    if (props.color) chunks.push(`fo:color="${props.color}"`);
    if (props.border) chunks.push(`fo:border="${props.border}"`);
    const key = chunks.join(';') + '|parent=' + (props.parent || '');
    if (!key || key === '|parent=') return name || '';
    if (!styles.paragraph.has(key)) {
      const styleName = `P${styles.paragraph.size + 1}`;
      styles.paragraph.set(key, styleName);
      styles.paragraphXml.push(`<style:style style:name="${styleName}" style:family="paragraph"${props.parent ? ` style:parent-style-name="${props.parent}"` : ''}>${props.paragraphProps ? `<style:paragraph-properties ${props.paragraphProps}/>` : (chunks.length ? `<style:paragraph-properties ${chunks.join(' ')}/>` : '')}</style:style>`);
    }
    return styles.paragraph.get(key);
  }
  const paragraphPropertyKeys = new Set(['direction', 'align', 'marginLeftPx', 'marginRightPx', 'textIndentPx', 'marginTopPx', 'marginBottomPx', 'background', 'keepWithNext', 'pageBreakBefore']);
  function blockParagraphProps(block) {
    return {
      direction: block.direction,
      align: block.align || (block.direction === 'rtl' ? 'right' : 'left'),
      marginLeftPx: block.leftIndent || (block.indent ? Math.min(12, block.indent) * 24 : 0),
      marginRightPx: block.rightIndent || 0,
      textIndentPx: block.firstLineIndent || 0,
      marginTopPx: block.spaceBefore || 0,
      marginBottomPx: block.spaceAfter || 0,
      background: block.shading ? hex(block.shading).toLowerCase() : undefined,
      keepWithNext: block.keepWithNext === true,
      pageBreakBefore: block.pageBreakBefore === true,
      color: block.color ? hex(block.color).toLowerCase() : undefined,
      fontSize: block.fontSize ? `${Number(block.fontSize) * 0.75}pt` : undefined,
      border: block.border ? `${Math.max(1, Number(block.borderWidth) || 1) * 0.75}pt ${block.borderStyle || 'solid'} ${block.borderColor || '#d2d2d7'}` : undefined,
    };
  }
  function cellStyle(props) {
    const chunks = [];
    for (const [key, value] of Object.entries(props.borders || {})) chunks.push(`fo:border-${key}="${odfBorderCss(value)}"`);
    if (props.padding !== undefined) chunks.push(`fo:padding="${(Number(props.padding) * 0.75).toFixed(2)}pt"`);
    if (props.background) chunks.push(`fo:background-color="${props.background}"`);
    if (props.verticalAlign) chunks.push(`style:vertical-align="${props.verticalAlign === 'middle' ? 'middle' : props.verticalAlign === 'bottom' ? 'bottom' : 'top'}"`);
    const key = chunks.join(';');
    if (!key) return '';
    if (!styles.cell.has(key)) {
      const name = `Cell${styles.cell.size + 1}`;
      styles.cell.set(key, name);
      styles.cellXml.push(`<style:style style:name="${name}" style:family="table-cell"><style:table-cell-properties ${chunks.join(' ')}/></style:style>`);
    }
    return styles.cell.get(key);
  }
  function tableStyle() {
    const key = 'width=17cm';
    if (!styles.table.has(key)) {
      styles.table.set(key, 'Table1');
      styles.tableXml.push('<style:style style:name="Table1" style:family="table"><style:table-properties table:width="17cm" table:align="margins"/></style:style>');
    }
    return 'Table1';
  }
  function rowStyle(height) {
    if (!height) return '';
    const key = `height=${height}`;
    if (!styles.row.has(key)) {
      const name = `Row${styles.row.size + 1}`;
      styles.row.set(key, name);
      styles.rowXml.push(`<style:style style:name="${name}" style:family="table-row"><style:table-row-properties style:row-height="${pxToCm(height)}" style:use-optimal-row-height="false"/></style:style>`);
    }
    return styles.row.get(key);
  }
  function colStyle(widthPct) {
    const key = String(widthPct);
    if (!styles.col.has(key)) {
      const name = `Col${styles.col.size + 1}`;
      styles.col.set(key, name);
      const cm = (17 * (Number(widthPct) || 0) / 100).toFixed(2);
      styles.colXml.push(`<style:style style:name="${name}" style:family="table-column"><style:table-column-properties style:column-width="${cm}cm"/></style:style>`);
    }
    return styles.col.get(key);
  }
  const media = [];
  const manifestMedia = [];
  let mediaIndex = 0;
  function embedSvg(svg, widthCm = 14, heightCm = 7.88) {
    mediaIndex += 1;
    const name = `Pictures/visual${mediaIndex}.svg`;
    media.push({ name, data: svg });
    manifestMedia.push({ name, mediaType: 'image/svg+xml' });
    return `<draw:frame draw:name="Visual ${mediaIndex}" svg:width="${widthCm}cm" svg:height="${heightCm}cm"><draw:image xlink:href="${name}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`;
  }
  const paragraphs = [];
  const p = (text, style = '') => `<text:p${style ? ` text:style-name="${style}"` : ''}>${text}</text:p>`;
  const defaultParagraphStyle = (block) => {
    const props = blockParagraphProps(block);
    const styleProps = { ...props };
    if (styleProps.align === 'left' && block.align === undefined) delete styleProps.align;
    return paragraphStyle(styleProps);
  };
  tabs.forEach((tab, tabIndex) => {
    if (tabs.length > 1) {
      if (tabIndex > 0) paragraphs.push('<text:p text:style-name="PageBreak"/>');
      paragraphs.push(`<text:h text:style-name="Heading_20_1" text:outline-level="1">${odfEscape(tab.title || `Tab ${tabIndex + 1}`)}</text:h>`);
    }
    for (const block of tab.blocks || []) {
      if (!block) continue;
      const pStyle = defaultParagraphStyle(block);
      if (block.type === 'pageBreak') {
        const kind = block.breakType || 'page';
        if (kind === 'column') paragraphs.push('<text:p text:style-name="ColumnBreak"/>');
        else if (kind === 'section-continuous') paragraphs.push(p('', pStyle));
        else paragraphs.push(p('', 'PageBreak'));
        continue;
      }
      if (block.type === 'divider') { paragraphs.push(p('────────', pStyle)); continue; }
      if (isTocBlock(block)) { paragraphs.push(p(odfEscape(collectDocumentOutline(tab.blocks).map(item => item.label).join(' · ')), pStyle)); continue; }
      const styleKey = block.type === 'heading1' ? 'heading1' : block.type === 'heading2' ? 'heading2' : block.type === 'heading3' ? 'heading3' : paragraphStyleOf(block);
      if (['heading1', 'heading2', 'heading3', 'title', 'subtitle', 'heading4', 'heading5', 'heading6'].includes(styleKey)) {
        const level = { title: 1, subtitle: 1, heading1: 1, heading2: 2, heading3: 3, heading4: 4, heading5: 5, heading6: 6 }[styleKey] || 1;
        const baseName = styleKey === 'title' ? 'Title' : styleKey === 'subtitle' ? 'Subtitle' : styleKey === 'heading1' ? 'Heading_20_1' : styleKey === 'heading2' ? 'Heading_20_2' : styleKey === 'heading3' ? 'Heading_20_3' : 'Heading_20_1';
        let headingStyle = baseName;
        if (block.direction || block.align) {
          const props = blockParagraphProps(block);
          headingStyle = paragraphStyle({ ...props, parent: baseName });
        }
        paragraphs.push(`<text:h text:style-name="${headingStyle}" text:outline-level="${level}">${odfInline(block.runs, styles)}</text:h>`);
        continue;
      }
      if (['bullets', 'numbers', 'checklist'].includes(block.type)) {
        const listStyle = block.type === 'numbers' ? 'Numbering' : 'Bullet';
        const items = (block.items || []).map(item => {
          const text = typeof item === 'string' ? item : item.text || '';
          const prefix = block.type === 'checklist' ? (item.done ? '☑ ' : '☐ ') : '';
          return `<text:list-item>${p(prefix + odfEscape(text), pStyle)}</text:list-item>`;
        }).join('');
        paragraphs.push(`<text:list text:style-name="${listStyle}">${items}</text:list>`);
        continue;
      }
      if (block.type === 'table') {
        const grid = tableGridFor(block, true);
        const widths = tableColWidths(block);
        const heights = tableRowHeights(block);
        const tableStyleRow = tableStyleOf(block);
        const cellStyles = normalizeTableCellStyles(block);
        const columnsXml = widths.map(width => `<table:table-column table:style-name="${colStyle(width)}"/>`).join('');
        const rowsXml = grid.map((row, rowIndex) => {
          const cellsXml = row.map(entry => {
            if (entry.kind === 'covered') return '<table:covered-table-cell/>';
            const cell = entry.cell;
            const cellStyleRow = cellStyles[cell.r + ':' + cell.c] || {};
            const borderCss = tableCellBorderStyle(block, cell, tableStyleRow, cellStyleRow);
            const cellStyleName = cellStyle({
              borders: { top: borderCss.borderTop, right: borderCss.borderRight, bottom: borderCss.borderBottom, left: borderCss.borderLeft },
              padding: tableStyleRow.cellPadding,
              background: cellStyleRow.backgroundColor ? hex(cellStyleRow.backgroundColor).toLowerCase() : (cell.header ? hex(tableStyleRow.headerBackground).toLowerCase() : hex(tableStyleRow.cellBackground).toLowerCase()),
              verticalAlign: cellStyleRow.verticalAlign || tableStyleRow.verticalAlign,
            });
            const align = cellStyleRow.align || undefined;
            const contentStyle = align || block.direction ? paragraphStyle({ align, direction: block.direction }) : '';
            const runs = [{
              text: cell.value || '',
              bold: typeof cellStyleRow.bold === 'boolean' ? cellStyleRow.bold : cell.header,
              italic: cellStyleRow.italic === true,
              color: cellStyleRow.textColor || (cell.header ? tableStyleRow.headerColor : undefined),
            }];
            const attrs = `${cellStyleName ? ` table:style-name="${cellStyleName}"` : ''}${cell.colSpan > 1 ? ` table:number-columns-spanned="${cell.colSpan}"` : ''}${cell.rowSpan > 1 ? ` table:number-rows-spanned="${cell.rowSpan}"` : ''} office:value-type="string"`;
            return `<table:table-cell${attrs}>${p(odfInline(runs, styles), contentStyle)}</table:table-cell>`;
          }).join('');
          const rowStyleName = rowStyle(heights[rowIndex] || 0);
          return `<table:table-row${rowStyleName ? ` table:style-name="${rowStyleName}"` : ''}>${cellsXml}</table:table-row>`;
        }).join('');
        paragraphs.push(`<table:table table:name="Table${paragraphs.length}" table:style-name="${tableStyle()}">${columnsXml}${rowsXml}</table:table>`);
        continue;
      }
      if (block.type === 'code') {
        const codeStyle = paragraphStyle({ ...blockParagraphProps(block), parent: 'Code' });
        paragraphs.push(p(odfInline([{ text: block.code || '', fontFamily: 'Courier New', fontSize: 10, backgroundColor: '#f5f5f7' }], styles), codeStyle));
        continue;
      }
      if (block.type === 'chips') { paragraphs.push(p(odfEscape((block.chips || []).map(chip => `[${chip.label || ''}]`).join(' ')), pStyle)); continue; }
      if (block.type === 'bookmark') { paragraphs.push(p(`${odfEscape(block.title || block.url || '')} — ${odfEscape(block.description || '')}`, pStyle)); continue; }
      if (block.type === 'signature') { paragraphs.push(p(odfEscape([block.signer, block.role, block.date, block.note].filter(Boolean).join(' · ')), pStyle)); continue; }
      if (block.type === 'image') {
        if (/^https?:\/\//i.test(block.src || '')) {
          paragraphs.push(`<text:p${pStyle ? ` text:style-name="${pStyle}"` : ''}><draw:frame draw:name="Image" svg:width="12cm" svg:height="7cm"><draw:image xlink:href="${xml(block.src)}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame></text:p>`);
        } else {
          paragraphs.push(p(odfEscape(block.caption || block.alt || 'Image'), pStyle));
        }
        continue;
      }
      if (block.type === 'drawing') {
        const svg = drawingSvg(normalizeDrawing(block), { blockId: block.id, title: block.alt || 'Drawing' });
        paragraphs.push(`<text:p${pStyle ? ` text:style-name="${pStyle}"` : ''}>${embedSvg(svg, 14, 7.88)}</text:p>`);
        continue;
      }
      if (block.type === 'chart') {
        const chart = normalizeChart(block);
        paragraphs.push(`<text:p${pStyle ? ` text:style-name="${pStyle}"` : ''}>${embedSvg(chartSvg(chart), 14, 7.88)}</text:p>`);
        continue;
      }
      if (block.type === 'math') {
        paragraphs.push(p(odfInline([{ text: block.text || '', fontFamily: 'Cambria Math', italic: true }], styles), pStyle));
        continue;
      }
      if (block.runs) paragraphs.push(p(odfInline(block.runs, styles), pStyle));
    }
  });
  const notes = tabs.flatMap(tab => extractFootnotes(tab.blocks || []));
  if (notes.length) {
    paragraphs.push('<text:h text:style-name="Heading_20_3" text:outline-level="3">Footnotes</text:h>');
    notes.forEach(note => paragraphs.push(p(odfEscape(`[${note.id}] ${note.text}`))));
  }
  styles.paragraphXml.unshift(
    `<style:style style:name="PageBreak" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:break-before="page"/></style:style>`,
    `<style:style style:name="ColumnBreak" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:break-before="column"/></style:style>`,
    `<style:style style:name="Code" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties style:font-name="Courier New" fo:font-size="10pt" fo:background-color="#f5f5f7"/></style:style>`,
  );
  const autoStyles = [
    ...[...styles.text.entries()].map(([key, name]) => odfStyleXml(name, 'text', `<style:text-properties ${key}/>`)),
    ...styles.paragraphXml,
    ...styles.cellXml,
    ...styles.tableXml,
    ...styles.rowXml,
    ...styles.colXml,
  ].join('');
  const listStyles = '<text:list-style style:name="Bullet"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/></text:list-style><text:list-style style:name="Numbering"><text:list-level-style-number text:level="1" style:num-suffix="." style:num-format="1"/></text:list-style>';
  const contentXml = `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" office:version="1.3"><office:automatic-styles>${autoStyles}</office:automatic-styles><office:body><office:text>${paragraphs.join('')}</office:text></office:body></office:document-content>`;
  const pageSize = PAGE_SIZES[normalized.paperSize] || PAGE_SIZES.A4;
  const landscape = normalized.orientation === 'landscape';
  const margins = normalized.customMargins || MARGIN_PX[normalized.margins] || MARGIN_PX.normal;
  const pageWidthCm = pxToCm(landscape ? pageSize.height : pageSize.width);
  const pageHeightCm = pxToCm(landscape ? pageSize.width : pageSize.height);
  const columnProps = Number(normalized.columns) > 1
    ? `<style:columns fo:column-count="${Number(normalized.columns)}" fo:column-gap="${pxToCm(normalized.columnGap ?? 36)}"${normalized.columnLine ? ' style:column-sep="0.02cm solid #c4c7c5"' : ''}/>`
    : '';
  const pageNumberConfig = normalized.pageNumberConfig || {};
  const pageNumberText = pageNumberConfig.enabled ? '<text:page-number text:select-page="current">1</text:page-number>' : '';
  const headerText = normalized.header ? odfEscape(normalized.header) : '';
  const footerText = normalized.footer ? odfEscape(normalized.footer) : '';
  const headerInner = pageNumberConfig.enabled && pageNumberConfig.position === 'header' ? `${headerText ? headerText + ' ' : ''}${pageNumberText}` : headerText;
  const footerInner = pageNumberConfig.enabled && pageNumberConfig.position !== 'header' ? `${footerText ? footerText + ' ' : ''}${pageNumberText}` : footerText;
  const pageColor = hex(normalized.pageColor);
  const pageBg = pageColor && pageColor !== 'FFFFFF' ? ` fo:background-color="#${pageColor.toLowerCase()}"` : '';
  const namedStyles = '<style:style style:name="Title" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-bottom="0.25in"/><style:text-properties fo:font-size="26pt" fo:font-weight="bold"/></style:style><style:style style:name="Subtitle" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-bottom="0.2in"/><style:text-properties fo:font-size="15pt" fo:color="#6e6e73"/></style:style><style:style style:name="Heading_20_1" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-top="0.25in" fo:margin-bottom="0.08in"/><style:text-properties fo:font-size="20pt" fo:font-weight="bold"/></style:style><style:style style:name="Heading_20_2" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-top="0.2in" fo:margin-bottom="0.06in"/><style:text-properties fo:font-size="16pt" fo:font-weight="bold"/></style:style><style:style style:name="Heading_20_3" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-top="0.16in" fo:margin-bottom="0.05in"/><style:text-properties fo:font-size="13pt" fo:font-weight="bold"/></style:style>';
  const stylesXml = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" office:version="1.3"><office:styles><style:style style:name="Standard" style:family="paragraph" style:class="text"/>${namedStyles}${listStyles}</office:styles><office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="${pageWidthCm}" fo:page-height="${pageHeightCm}" style:print-orientation="${landscape ? 'landscape' : 'portrait'}" fo:margin-top="${pxToCm(margins.top)}" fo:margin-bottom="${pxToCm(margins.bottom)}" fo:margin-left="${pxToCm(margins.left)}" fo:margin-right="${pxToCm(margins.right)}"${pageBg}>${columnProps}</style:page-layout-properties></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1">${headerInner ? `<style:header><text:p>${headerInner}</text:p></style:header>` : ''}${footerInner ? `<style:footer><text:p>${footerInner}</text:p></style:footer>` : ''}</style:master-page></office:master-styles></office:document-styles>`;
  const manifestMediaXml = manifestMedia.map(row => `<manifest:file-entry manifest:full-path="${xml(row.name)}" manifest:media-type="${row.mediaType}"/>`).join('');
  const manifest = `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>${manifestMediaXml}</manifest:manifest>`;
  const meta = `<?xml version="1.0" encoding="UTF-8"?><office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.3"><office:meta><dc:title>${xml(title)}</dc:title><meta:generator>Visionary Documents</meta:generator></office:meta></office:document-meta>`;
  return createStoredZip([
    { name: 'mimetype', data: 'application/vnd.oasis.opendocument.text' },
    { name: 'META-INF/manifest.xml', data: manifest },
    { name: 'content.xml', data: contentXml },
    { name: 'styles.xml', data: stylesXml },
    { name: 'meta.xml', data: meta },
    ...media,
  ]);
}

// ---- EPUB ----
export function documentToEpub(content, title = 'Document') {
  const normalized = content || {};
  const html = documentToHtml(normalized, title);
  const bodyMatch = /<main>([\s\S]*?)<\/main>/.exec(html);
  let body = bodyMatch ? bodyMatch[1] : '';
  body = body
    .replace(/<br>/g, '<br/>')
    .replace(/<hr>/g, '<hr/>')
    .replace(/<img([^>]*?)(?<!\/)>/g, '<img$1/>')
    .replace(/<header class="doc-header">[\s\S]*?<\/header>/g, '')
    .replace(/<footer class="doc-footer">[\s\S]*?<\/footer>/g, '')
    .replace(/<div class="line-numbers"[^>]*><\/div>/g, '');
  const lang = xml(normalized.language || 'en');
  const outline = documentTabs(normalized).flatMap(tab => collectDocumentOutline(tab.blocks || []));
  const navItems = outline.length
    ? outline.map(item => `<li><a href="chapter.xhtml">${xml(item.label || 'Section')}</a></li>`).join('')
    : `<li><a href="chapter.xhtml">${xml(title)}</a></li>`;
  const chapter = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:svg="http://www.w3.org/2000/svg" xml:lang="${lang}" lang="${lang}"><head><meta charset="utf-8"/><title>${xml(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body><h1>${xml(title)}</h1>${body}</body></html>`;
  const nav = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}"><head><meta charset="utf-8"/><title>Contents</title></head><body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${navItems}</ol></nav></body></html>`;
  const opf = `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="pub-id">urn:uuid:${globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : 'visionary-document'}</dc:identifier><dc:title>${xml(title)}</dc:title><dc:language>${lang}</dc:language><meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/></manifest><spine><itemref idref="chapter"/></spine></package>`;
  const container = `<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;
  const css = `body{font-family:serif;line-height:1.6;margin:5%;}h1,h2,h3{line-height:1.2;}table{border-collapse:collapse;width:100%;}td,th{padding:6px;vertical-align:top;}pre{white-space:pre-wrap;background:#f5f5f7;padding:12px;}.page-break{break-after:page;}figure.drawing,figure.chart{margin:1em 0;}figure.drawing svg,figure.chart svg{width:100%;height:auto;display:block;}figure img{max-width:100%;height:auto;}[dir="rtl"]{direction:rtl;text-align:right;}`;
  return createStoredZip([
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: container },
    { name: 'OEBPS/content.opf', data: opf },
    { name: 'OEBPS/nav.xhtml', data: nav },
    { name: 'OEBPS/chapter.xhtml', data: chapter },
    { name: 'OEBPS/style.css', data: css },
  ]);
}

export function documentToHtmlZip(content, title = 'Document', filenameBase = 'document') {
  const safe = (String(filenameBase || 'document').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'document').slice(0, 120);
  const html = documentToHtml(content, title);
  return createStoredZip([{ name: `${safe}.html`, data: html }]);
}

export const documentExportMime = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  epub: 'application/epub+zip',
  html: 'application/zip',
  md: 'text/markdown;charset=utf-8',
};
