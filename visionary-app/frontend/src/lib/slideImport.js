// Bounded importers that turn PowerPoint (PPTX) and OpenDocument (ODP)
// presentations into native Visionary Slides decks. The ZIP layer is the same
// hardened reader the office preview uses (stored/deflate only, CRC checked,
// entry and size caps, VBA/ActiveX/embedding parts rejected). XML parsing is a
// self-contained saxes reader covering both OOXML (p/a/r) and ODF namespaces
// with depth, element, attribute and text budgets. Imported decks are clamped
// into the backend workspace-apps slides contract: 1-120 slides, 120 objects
// per slide, contract colors/sizes/ranges and a 1.5 MB content cap. Embedded
// pictures, charts and media are honestly skipped: the native slide model has
// no inline media slot for untrusted package bytes. Themes are not parsed;
// imported slides keep their own backgrounds and explicit element colors and
// otherwise render with the default light theme.
import { SaxesParser } from 'saxes';
import { officeArchive } from './officePreviewArchive.js';
import { shapeElementPatch, shapeOptions, shapeSvgPath, shapeSvgPoints, SLIDE_HEIGHT, SLIDE_WIDTH } from './slideFormat.js';

export class SlideImportError extends Error {
  constructor(code) {
    super(code);
    this.name = 'SlideImportError';
    this.code = code;
  }
}

export const SLIDE_IMPORT_LIMITS = {
  fileBytes: 25 * 1024 * 1024,
  slides: 120,
  elementsPerSlide: 120,
  text: 6000,
  notes: 6000,
  tableRows: 20,
  tableCols: 10,
  tableCells: 300,
  cellText: 1000,
  contentBytes: 1_500_000,
};

const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const ODP_MIME = 'application/vnd.oasis.opendocument.presentation';
const EMU_PER_PX = 9525;
// Native line objects keep a generous grab box (the editor inserts straight
// lines with this height); ODP lines only carry their endpoints, so imported
// ODP lines reuse the same box height to stay consistent and visible.
const ODP_LINE_BOX_HEIGHT = 220;
// Sentinel: the node was embedded media that the parser honestly skipped.
const MEDIA = { media: true };

export function slideImportFormat(fileName, mimeType = '') {
  const name = String(fileName || '').trim().toLowerCase();
  const mime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const ext = /\.[a-z0-9]+$/.exec(name)?.[0] || '';
  if (ext === '.pptx' || mime === PPTX_MIME) return 'pptx';
  if (ext === '.odp' || mime === ODP_MIME) return 'odp';
  return 'unknown';
}
export function isImportableSlideFile(file) {
  const format = slideImportFormat(file?.name, file?.mimeType);
  return format === 'pptx' || format === 'odp';
}

// ---------------------------------------------------------------------------
// Bounded XML reader (OOXML + ODF)
// ---------------------------------------------------------------------------
const XML_NS = new Map([
  ['http://schemas.openxmlformats.org/presentationml/2006/main', 'p'],
  ['http://purl.oclc.org/ooxml/presentationml/main', 'p'],
  ['http://schemas.openxmlformats.org/drawingml/2006/main', 'a'],
  ['http://purl.oclc.org/ooxml/drawingml/main', 'a'],
  ['http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'r'],
  ['http://purl.oclc.org/ooxml/officeDocument/relationships', 'r'],
  ['http://schemas.openxmlformats.org/package/2006/relationships', 'rels'],
  ['urn:oasis:names:tc:opendocument:xmlns:office:1.0', 'office'],
  ['urn:oasis:names:tc:opendocument:xmlns:style:1.0', 'style'],
  ['urn:oasis:names:tc:opendocument:xmlns:text:1.0', 'text'],
  ['urn:oasis:names:tc:opendocument:xmlns:table:1.0', 'table'],
  ['urn:oasis:names:tc:opendocument:xmlns:drawing:1.0', 'draw'],
  ['urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0', 'fo'],
  ['urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0', 'svg'],
  ['urn:oasis:names:tc:opendocument:xmlns:presentation:1.0', 'presentation'],
  ['http://www.w3.org/1999/xlink', 'xlink'],
]);

function slideXml(bytes, rootTag, budget) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new SlideImportError('encoding'); }
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text)) throw new SlideImportError('unsafe');
  const parser = new SaxesParser({ xmlns: true });
  const stack = [];
  let result = null, count = 0, attributes = 0;
  parser.on('xmldecl', decl => { if (decl.encoding && !/^utf-?8$/i.test(decl.encoding)) throw new SlideImportError('encoding'); });
  parser.on('doctype', () => { throw new SlideImportError('unsafe'); });
  parser.on('processinginstruction', () => { throw new SlideImportError('unsafe'); });
  parser.on('opentagstart', () => { attributes = 0; });
  parser.on('attribute', attr => {
    if (++attributes > 128 || attr.value.length > 8192 || --budget.attributes < 0) throw new SlideImportError('corrupt');
  });
  parser.on('opentag', tag => {
    if (stack.length >= 80 || ++count > 500000 || --budget.elements < 0) throw new SlideImportError('corrupt');
    const prefix = XML_NS.get(tag.uri) || '';
    const parent = stack.at(-1);
    const attr = Object.create(null);
    for (const field of Object.values(tag.attributes)) {
      const fieldPrefix = XML_NS.get(field.uri);
      attr[fieldPrefix ? fieldPrefix + ':' + field.local : field.local] = field.value;
    }
    const node = { tag: prefix ? prefix + ':' + tag.local : tag.local, attr, children: [], text: '' };
    if (parent) parent.children.push(node);
    else result = node;
    stack.push(node);
  });
  const characters = value => {
    const node = stack.at(-1);
    if (!node) return;
    node.text += value;
    if (node.text.length > 131072) throw new SlideImportError('corrupt');
  };
  parser.on('text', characters);
  parser.on('cdata', characters);
  parser.on('closetag', () => { stack.pop(); });
  try { parser.write(text).close(); }
  catch (cause) { if (cause instanceof SlideImportError) throw cause; throw new SlideImportError('corrupt'); }
  if (!result || result.tag !== rootTag) throw new SlideImportError('corrupt');
  return result;
}

const child = (node, tag) => node?.children.find(item => item.tag === tag) || null;
const children = (node, tag) => node?.children.filter(item => item.tag === tag) || [];
const nested = (node, ...path) => path.reduce((current, tag) => child(current, tag), node);
function nodeText(node) {
  if (!node) return '';
  let text = node.text;
  for (const item of node.children) text += nodeText(item);
  return text;
}

async function packagePart(archive, budget, name, rootTag, signal, limit = 6 * 1024 * 1024) {
  signal?.throwIfAborted?.();
  let bytes;
  try { bytes = await archive.read(name, limit); }
  catch { throw new SlideImportError('corrupt'); }
  return slideXml(bytes, rootTag, budget);
}

function resolveTarget(source, target) {
  const value = String(target || '');
  if (!value || /[\\:%?#\u0000-\u001f]/.test(value) || value.length > 512) throw new SlideImportError('corrupt');
  const segments = value.startsWith('/') ? [] : source.split('/').slice(0, -1);
  for (const part of value.replace(/^\//, '').split('/')) {
    if (part === '..') { if (!segments.pop()) throw new SlideImportError('corrupt'); }
    else if (part !== '.') { if (!part) throw new SlideImportError('corrupt'); segments.push(part); }
  }
  return segments.join('/');
}

// ---------------------------------------------------------------------------
// Shared value helpers
// ---------------------------------------------------------------------------
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const round2 = value => Math.round(value * 100) / 100;
const emu = value => { const number = Number(value); return Number.isFinite(number) ? number : 0; };
function hexColor(value) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(value || '').trim());
  return match ? '#' + match[1].toLowerCase() : undefined;
}
const FONT_BY_TYPEFACE = { arial: 'system', georgia: 'serif', 'arial rounded mt bold': 'rounded', consolas: 'mono' };
function fontFromTypeface(typeface) { return FONT_BY_TYPEFACE[String(typeface || '').trim().toLowerCase()] || undefined; }
const PPTX_ARROW_IDS = { triangle: 'triangle', arrow: 'open', oval: 'circle', diamond: 'diamond', square: 'square' };
const PPTX_SHAPES = {
  rect: 'rect', roundRect: 'pill', ellipse: 'ellipse', triangle: 'triangle', rtTriangle: 'rightTriangle',
  star5: 'star', star4: 'star4', star6: 'star6', star8: 'star8', star12: 'star12',
  diamond: 'diamond', hexagon: 'hexagon', octagon: 'octagon', pentagon: 'pentagon',
  parallelogram: 'parallelogram', trapezoid: 'trapezoid',
  rightArrow: 'arrowRight', leftArrow: 'arrowLeft', leftRightArrow: 'arrowDouble',
  upArrow: 'arrowUp', downArrow: 'arrowDown', bentArrow: 'arrowBent', uturnArrow: 'arrowUTurn',
  chevron: 'chevron', plus: 'cross', heart: 'heart',
  wedgeRectCallout: 'speech', wedgeRoundRectCallout: 'calloutRound', wedgeEllipseCallout: 'calloutOval', cloudCallout: 'calloutCloud',
  cloud: 'cloud', lightningBolt: 'lightning', sun: 'sun', moon: 'moon', donut: 'donut', teardrop: 'teardrop', frame: 'frame',
};

// Scale a foreign slide size uniformly onto the native 1280x720 canvas and
// center it. Visionary's own 16:9 exports map to the identity, so a deck that
// leaves through export and comes back through import keeps its geometry.
function makeMapper(sourceWidth, sourceHeight) {
  const width = Number.isFinite(sourceWidth) && sourceWidth > 0 ? sourceWidth : SLIDE_WIDTH;
  const height = Number.isFinite(sourceHeight) && sourceHeight > 0 ? sourceHeight : SLIDE_HEIGHT;
  const scale = Math.min(SLIDE_WIDTH / width, SLIDE_HEIGHT / height);
  const safe = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const offsetX = (SLIDE_WIDTH - width * safe) / 2;
  const offsetY = (SLIDE_HEIGHT - height * safe) / 2;
  return {
    scale: safe,
    x: value => clamp(round2(offsetX + (Number.isFinite(Number(value)) ? Number(value) : 0) * safe), -5000, 5000),
    y: value => clamp(round2(offsetY + (Number.isFinite(Number(value)) ? Number(value) : 0) * safe), -5000, 5000),
    w: value => clamp(round2((Number.isFinite(Number(value)) ? Number(value) : 0) * safe), 0, 5000),
    h: value => clamp(round2((Number.isFinite(Number(value)) ? Number(value) : 0) * safe), 0, 5000),
  };
}

function odpLength(value) {
  const match = /^(-?\d*\.?\d+)(cm|in|pt|mm|px)?$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const number = Number(match[1]);
  if (!Number.isFinite(number)) return null;
  switch (match[2] || 'cm') {
    case 'cm': return number * 96 / 2.54;
    case 'in': return number * 96;
    case 'pt': return number * 96 / 72;
    case 'mm': return number * 96 / 25.4;
    case 'px': return number;
    default: return null;
  }
}
function odpPointsValue(value) {
  const match = /^(-?\d*\.?\d+)pt$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isFinite(number) ? number : null;
}
function odpPercent(value) {
  const match = /^(-?\d*\.?\d+)%$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isFinite(number) ? number : null;
}
function odpRotation(radians) {
  if (!Number.isFinite(radians)) return undefined;
  let degrees = radians * 180 / Math.PI;
  // The ODP writer rounds radians to four decimals; snap back to whole
  // degrees when the difference is invisible so round trips stay exact.
  const snapped = Math.round(degrees);
  if (Math.abs(degrees - snapped) < 0.05) degrees = snapped;
  return clamp(round2(degrees), -180, 180) || undefined;
}
function odpRotationAttr(value) {
  const match = /^rotate\((-?\d*\.?\d+)\)$/.exec(String(value ?? '').trim());
  return match ? odpRotation(Number(match[1])) : undefined;
}

function normalizeShares(list, count) {
  const shares = Array.from({ length: count }, (_, index) => {
    const value = Number(list?.[index]);
    return Number.isFinite(value) && value > 0 ? value : 100 / count;
  });
  const total = shares.reduce((sum, value) => sum + value, 0) || 1;
  return shares.map(value => clamp(round2((value / total) * 100), 0.01, 100));
}

function textOfParagraphs(paragraphs) {
  return paragraphs.map(paragraph => {
    let text = '';
    for (const item of paragraph.children) {
      if (item.tag === 'a:br') text += '\n';
      else if (item.tag === 'a:r' || item.tag === 'a:fld') {
        for (const part of item.children) if (part.tag === 'a:t') text += part.text;
      }
    }
    return text;
  }).join('\n');
}

// ---------------------------------------------------------------------------
// PPTX
// ---------------------------------------------------------------------------
async function pptxRelations(archive, budget, source, signal) {
  const slash = source.lastIndexOf('/') + 1;
  const name = source.slice(0, slash) + '_rels/' + source.slice(slash) + '.rels';
  const result = new Map();
  if (!archive.has(name)) return result;
  const doc = await packagePart(archive, budget, name, 'rels:Relationships', signal);
  // The relationships namespace is normally the document default, so rows
  // carry the rels: prefix; tolerate namespace-free writers as well.
  for (const row of [...children(doc, 'rels:Relationship'), ...children(doc, 'Relationship')]) {
    const attr = row.attr;
    if (attr.TargetMode && attr.TargetMode !== 'Internal') continue;
    const type = String(attr.Type || '');
    const kind = type.slice(type.lastIndexOf('/') + 1);
    if (!['slide', 'notesSlide', 'image', 'slideLayout', 'slideMaster'].includes(kind)) continue;
    if (!attr.Id) continue;
    if (result.has(attr.Id)) throw new SlideImportError('corrupt');
    result.set(attr.Id, { kind, path: resolveTarget(source, attr.Target) });
  }
  return result;
}

function pptxBox(xfrm, mapper) {
  const off = child(xfrm, 'a:off');
  const ext = child(xfrm, 'a:ext');
  if (!off || !ext) return null;
  const rotation = Number(xfrm?.attr.rot);
  const rot = Number.isFinite(rotation) && rotation ? clamp(round2(rotation / 60000), -180, 180) : undefined;
  return {
    x: mapper.x(emu(off.attr.x) / EMU_PER_PX),
    y: mapper.y(emu(off.attr.y) / EMU_PER_PX),
    w: Math.max(0, mapper.w(emu(ext.attr.cx) / EMU_PER_PX)),
    h: Math.max(0, mapper.h(emu(ext.attr.cy) / EMU_PER_PX)),
    ...(rot ? { rot } : {}),
    ...(xfrm?.attr.flipH === '1' ? { flipH: true } : {}),
  };
}

function pptxStroke(ln) {
  const result = {};
  if (!ln || child(ln, 'a:noFill')) return result;
  const color = hexColor(nested(ln, 'a:solidFill', 'a:srgbClr')?.attr.val);
  if (color) result.borderColor = color;
  const width = emu(ln.attr.w) / EMU_PER_PX;
  if (width > 0) result.borderWidth = clamp(round2(width), 0, 24);
  const dash = child(ln, 'a:prstDash')?.attr.val;
  if (dash === 'dash') result.lineStyle = 'dashed';
  else if (dash === 'sysDot') result.lineStyle = 'dotted';
  const head = child(ln, 'a:headEnd')?.attr.type;
  const tail = child(ln, 'a:tailEnd')?.attr.type;
  if (head && head !== 'none' && PPTX_ARROW_IDS[head]) result.startArrow = PPTX_ARROW_IDS[head];
  if (tail && tail !== 'none' && PPTX_ARROW_IDS[tail]) result.endArrow = PPTX_ARROW_IDS[tail];
  return result;
}

function pptxRunProps(rPr) {
  const props = {};
  const size = Number(rPr.attr.sz);
  if (Number.isFinite(size) && size > 0) props.size = clamp(round2(size / 75), 8, 240);
  if (rPr.attr.b === '1' || rPr.attr.b === 'true') props.weight = 700;
  if (rPr.attr.i === '1' || rPr.attr.i === 'true') props.italic = true;
  if (rPr.attr.u === 'sng') props.underline = true;
  if (rPr.attr.strike === 'sngStrike') props.strike = true;
  const color = hexColor(nested(rPr, 'a:solidFill', 'a:srgbClr')?.attr.val);
  if (color) props.color = color;
  if (rPr.attr.baseline === '30000') props.baseline = 'super';
  else if (rPr.attr.baseline === '-25000') props.baseline = 'sub';
  const font = fontFromTypeface(child(rPr, 'a:latin')?.attr.typeface);
  if (font) props.font = font;
  return props;
}

function pptxTextBody(txBody) {
  if (!txBody) return { text: '' };
  const bodyPr = child(txBody, 'a:bodyPr');
  const paragraphs = children(txBody, 'a:p');
  const text = textOfParagraphs(paragraphs).slice(0, SLIDE_IMPORT_LIMITS.text);
  let props = {};
  for (const paragraph of paragraphs) {
    for (const run of children(paragraph, 'a:r')) {
      const rPr = child(run, 'a:rPr');
      if (rPr) { props = pptxRunProps(rPr); break; }
    }
    if (Object.keys(props).length) break;
  }
  const firstPr = child(paragraphs[0], 'a:pPr');
  const align = { ctr: 'center', r: 'right' }[firstPr?.attr.algn];
  const anchor = { ctr: 'middle', b: 'bottom' }[bodyPr?.attr.anchor];
  const padding = bodyPr ? clamp(round2(emu(bodyPr.attr.lIns) / EMU_PER_PX), 0, 80) : 0;
  const spcPct = Number(child(firstPr, 'a:lnSpc')?.children.find(item => item.tag === 'a:spcPct')?.attr.val);
  const lineHeight = Number.isFinite(spcPct) && spcPct > 0 ? clamp(round2((spcPct / 100000) * 1.25), 0.8, 3) : undefined;
  return {
    text,
    ...props,
    ...(align ? { align } : {}),
    ...(anchor ? { verticalAlign: anchor } : {}),
    ...(padding > 0 ? { padding } : {}),
    ...(child(bodyPr, 'a:normAutofit') ? { autofit: 'shrink' } : {}),
    ...(lineHeight ? { lineHeight } : {}),
  };
}

function pptxShape(sp, mapper) {
  const spPr = child(sp, 'p:spPr') || {};
  const box = pptxBox(child(spPr, 'a:xfrm'), mapper);
  if (!box) return null;
  const preset = child(spPr, 'a:prstGeom')?.attr.prst || 'rect';
  const fill = hexColor(nested(spPr, 'a:solidFill', 'a:srgbClr')?.attr.val);
  const line = pptxStroke(child(spPr, 'a:ln'));
  const shadow = Boolean(nested(spPr, 'a:effectLst', 'a:outerShdw'));
  const body = pptxTextBody(child(sp, 'p:txBody'));
  const text = body.text;
  if (fill) {
    const shapeId = PPTX_SHAPES[preset] || 'rect';
    const { text: _text, ...textProps } = body;
    return {
      id: crypto.randomUUID(), type: 'shape', ...box, ...shapeElementPatch(shapeId),
      fill, ...line, ...(shadow ? { shadow: true } : {}),
      ...(text.trim() ? { text, ...textProps } : {}),
    };
  }
  if (text.trim()) return { id: crypto.randomUUID(), type: 'text', ...box, ...body };
  return null;
}

function pptxLine(cxnSp, mapper) {
  const spPr = child(cxnSp, 'p:spPr') || {};
  const box = pptxBox(child(spPr, 'a:xfrm'), mapper);
  if (!box) return null;
  const line = pptxStroke(child(spPr, 'a:ln'));
  return {
    id: crypto.randomUUID(), type: 'shape', ...box, ...shapeElementPatch('line'),
    ...(line.borderColor ? { borderColor: line.borderColor, fill: line.borderColor } : { fill: '#1d1d1f' }),
    ...(line.borderWidth !== undefined ? { borderWidth: line.borderWidth } : { borderWidth: 4 }),
    ...(line.lineStyle ? { lineStyle: line.lineStyle } : {}),
    ...(line.startArrow ? { startArrow: line.startArrow } : {}),
    ...(line.endArrow ? { endArrow: line.endArrow } : {}),
    linePath: 'straight',
  };
}

function pptxCellStyle(tc) {
  const style = {};
  const tcPr = child(tc, 'a:tcPr');
  const fill = hexColor(nested(tcPr, 'a:solidFill', 'a:srgbClr')?.attr.val);
  if (fill) style.fill = fill;
  const lnL = child(tcPr, 'a:lnL');
  const borderColor = hexColor(nested(lnL, 'a:solidFill', 'a:srgbClr')?.attr.val);
  if (borderColor) style.borderColor = borderColor;
  const borderWidth = emu(lnL?.attr.w) / EMU_PER_PX;
  if (borderWidth > 0) style.borderWidth = clamp(round2(borderWidth), 0, 24);
  const verticalAlign = { ctr: 'middle', b: 'bottom', t: 'top' }[tcPr?.attr.anchor];
  if (verticalAlign) style.verticalAlign = verticalAlign;
  const paragraph = children(child(tc, 'a:txBody'), 'a:p')[0];
  const align = { ctr: 'center', r: 'right' }[child(paragraph, 'a:pPr')?.attr.algn];
  if (align) style.align = align;
  const rPr = child(children(paragraph, 'a:r')[0], 'a:rPr');
  if (rPr) {
    const size = Number(rPr.attr.sz);
    if (Number.isFinite(size) && size > 0) style.size = clamp(round2(size / 75), 8, 80);
    if (rPr.attr.b === '1' || rPr.attr.b === 'true') style.bold = true;
    if (rPr.attr.i === '1' || rPr.attr.i === 'true') style.italic = true;
    if (rPr.attr.u === 'sng') style.underline = true;
    if (rPr.attr.strike === 'sngStrike') style.strike = true;
    const color = hexColor(nested(rPr, 'a:solidFill', 'a:srgbClr')?.attr.val);
    if (color) style.color = color;
  }
  return style;
}

function pptxTable(frame, mapper, skipped) {
  const box = pptxBox(child(frame, 'p:xfrm'), mapper);
  if (!box) return null;
  const tbl = nested(frame, 'a:graphic', 'a:graphicData', 'a:tbl');
  if (!tbl) { skipped.media += 1; return MEDIA; }
  const firstRow = child(tbl, 'a:tblPr')?.attr.firstRow;
  const gridCols = children(child(tbl, 'a:tblGrid'), 'a:gridCol').map(col => emu(col.attr.w) / EMU_PER_PX);
  const sourceRows = children(tbl, 'a:tr');
  if (sourceRows.length > SLIDE_IMPORT_LIMITS.tableRows || gridCols.length > SLIDE_IMPORT_LIMITS.tableCols) skipped.tables += 1;
  const rows = sourceRows.slice(0, SLIDE_IMPORT_LIMITS.tableRows);
  const cols = Math.min(gridCols.length, SLIDE_IMPORT_LIMITS.tableCols);
  if (!rows.length || !cols) { skipped.tables += 1; return null; }
  const totalW = gridCols.slice(0, cols).reduce((sum, value) => sum + value, 0);
  const colWidths = normalizeShares(totalW > 0 ? gridCols.slice(0, cols).map(width => (width / totalW) * 100) : [], cols);
  const totalH = rows.reduce((sum, row) => sum + emu(row.attr.h) / EMU_PER_PX, 0);
  const rowHeights = totalH > 0 ? normalizeShares(rows.map(row => (emu(row.attr.h) / EMU_PER_PX / totalH) * 100), rows.length) : undefined;
  const cells = [];
  const merges = [];
  const cellStyles = {};
  rows.forEach((row, r) => {
    let c = 0;
    for (const tc of children(row, 'a:tc')) {
      if (c >= cols || cells.length >= SLIDE_IMPORT_LIMITS.tableCells) break;
      if (tc.attr.hMerge === '1' || tc.attr.vMerge === '1') { cells.push(''); c += 1; continue; }
      const cs = Math.max(1, Number(tc.attr.gridSpan) || 1);
      const rs = Math.max(1, Number(tc.attr.rowSpan) || 1);
      if ((cs > 1 || rs > 1) && r + rs <= rows.length && c + cs <= cols) merges.push({ r, c, rs, cs });
      cells.push(textOfParagraphs(children(child(tc, 'a:txBody'), 'a:p')).slice(0, SLIDE_IMPORT_LIMITS.cellText));
      const style = pptxCellStyle(tc);
      if (Object.keys(style).length) cellStyles[`${r}:${c}`] = style;
      c += 1;
    }
    while (cells.length < (r + 1) * cols && cells.length < SLIDE_IMPORT_LIMITS.tableCells) cells.push('');
  });
  return {
    id: crypto.randomUUID(), type: 'table', ...box,
    rows: rows.length, cols, cells,
    ...(firstRow === '1' ? { header: true } : firstRow === '0' ? { header: false } : {}),
    ...(merges.length ? { merges } : {}),
    ...(Object.keys(cellStyles).length ? { cellStyles } : {}),
    colWidths, ...(rowHeights ? { rowHeights } : {}),
  };
}

function pptxNotes(notesDoc) {
  const tree = nested(notesDoc, 'p:cSld', 'p:spTree');
  if (!tree) return '';
  for (const sp of children(tree, 'p:sp')) {
    const ph = nested(sp, 'p:nvSpPr', 'p:nvPr', 'p:ph');
    if (ph?.attr.type !== 'body') continue;
    return textOfParagraphs(children(child(sp, 'p:txBody'), 'a:p')).slice(0, SLIDE_IMPORT_LIMITS.notes);
  }
  return '';
}

function pptxTransition(slide) {
  const transition = child(slide, 'p:transition');
  if (!transition) return undefined;
  if (child(transition, 'p:fade')) return { type: 'fade' };
  const push = child(transition, 'p:push');
  if (push) return { type: 'push', direction: { r: 'right', u: 'up', d: 'down' }[push.attr.dir] || 'left' };
  return undefined;
}

async function pptxSlide(slide, slideRels, archive, budget, mapper, skipped, signal) {
  const background = hexColor(nested(slide, 'p:cSld', 'p:bg', 'p:bgPr', 'a:solidFill', 'a:srgbClr')?.attr.val);
  const transition = pptxTransition(slide);
  const tree = nested(slide, 'p:cSld', 'p:spTree');
  if (!tree) throw new SlideImportError('corrupt');
  const elements = [];
  function collect(node) {
    for (const item of node.children) {
      if (item.tag === 'p:grpSp') { collect(child(item, 'p:spTree') || item); continue; }
      if (elements.length >= SLIDE_IMPORT_LIMITS.elementsPerSlide) { skipped.elements += 1; continue; }
      let element = null;
      if (item.tag === 'p:sp') element = pptxShape(item, mapper);
      else if (item.tag === 'p:cxnSp') element = pptxLine(item, mapper);
      else if (item.tag === 'p:graphicFrame') element = pptxTable(item, mapper, skipped);
      else if (item.tag === 'p:pic') { skipped.media += 1; continue; }
      if (element === MEDIA) continue;
      if (element) elements.push(element);
      else if (['p:sp', 'p:cxnSp', 'p:graphicFrame'].includes(item.tag)) skipped.elements += 1;
    }
  }
  collect(tree);
  signal?.throwIfAborted?.();
  let notes = '';
  const notesLink = [...slideRels.values()].find(rel => rel.kind === 'notesSlide');
  if (notesLink) {
    const notesDoc = await packagePart(archive, budget, notesLink.path, 'p:notes', signal);
    notes = pptxNotes(notesDoc);
  }
  return {
    id: crypto.randomUUID(),
    ...(background ? { background } : {}),
    ...(slide.attr.show === '0' || slide.attr.show === 'false' ? { hidden: true } : {}),
    ...(notes ? { notes } : {}),
    ...(transition ? { transition } : {}),
    elements,
  };
}

async function readPptx(blob, budget, signal) {
  if (blob.size > SLIDE_IMPORT_LIMITS.fileBytes) throw new SlideImportError('limit');
  let archive;
  try { archive = await officeArchive(blob); }
  catch { throw new SlideImportError('corrupt'); }
  const presentation = await packagePart(archive, budget, 'ppt/presentation.xml', 'p:presentation', signal);
  const rels = await pptxRelations(archive, budget, 'ppt/presentation.xml', signal);
  const slideIds = children(child(presentation, 'p:sldIdLst'), 'p:sldId');
  if (!slideIds.length) throw new SlideImportError('empty');
  if (slideIds.length > SLIDE_IMPORT_LIMITS.slides) throw new SlideImportError('limit');
  const size = child(presentation, 'p:sldSz');
  const mapper = makeMapper(emu(size?.attr.cx) / EMU_PER_PX, emu(size?.attr.cy) / EMU_PER_PX);
  const skipped = skippedCounter(budget);
  const slides = [];
  for (const item of slideIds) {
    const link = rels.get(item.attr['r:id']);
    if (link?.kind !== 'slide') throw new SlideImportError('corrupt');
    const slide = await packagePart(archive, budget, link.path, 'p:sld', signal);
    const slideRels = await pptxRelations(archive, budget, link.path, signal);
    slides.push(await pptxSlide(slide, slideRels, archive, budget, mapper, skipped, signal));
  }
  return { slides };
}

// ---------------------------------------------------------------------------
// ODP
// ---------------------------------------------------------------------------
function collectOdpStyles(doc, styles) {
  const automatic = child(doc, 'office:automatic-styles');
  if (!automatic) return;
  for (const style of automatic.children) {
    if (style.tag === 'style:style' && style.attr['style:name']) styles.set(style.attr['style:name'], style);
  }
}
function odpPageLayout(stylesDoc) {
  if (!stylesDoc) return {};
  const stack = [stylesDoc];
  while (stack.length) {
    const node = stack.pop();
    if (node.tag === 'style:page-layout') {
      const props = child(node, 'style:page-layout-properties');
      const width = odpLength(props?.attr['fo:page-width']);
      const height = odpLength(props?.attr['fo:page-height']);
      if (width && height) return { width, height };
    }
    stack.push(...node.children);
  }
  return {};
}

function odpTextProps(styles, textStyleSheet) {
  const style = styles.get(textStyleSheet);
  const paragraph = child(style, 'style:paragraph-properties');
  const text = child(style, 'style:text-properties');
  const props = {};
  const align = { center: 'center', end: 'right' }[paragraph?.attr['fo:text-align']];
  if (align) props.align = align;
  const lineHeight = paragraph?.attr['fo:line-height'] ? odpPercent(paragraph.attr['fo:line-height']) : null;
  if (lineHeight !== null && lineHeight !== undefined) props.lineHeight = clamp(round2(lineHeight / 100), 0.8, 3);
  const sizePt = odpPointsValue(text?.attr['fo:font-size']);
  if (sizePt !== null && sizePt > 0) props.size = clamp(round2(sizePt / 0.75), 8, 240);
  const weight = text?.attr['fo:font-weight'];
  if (weight === 'bold') props.weight = 700;
  else if (weight && Number.isFinite(Number(weight))) props.weight = clamp(Math.round(Number(weight) / 100) * 100, 100, 900);
  if (text?.attr['fo:font-style'] === 'italic') props.italic = true;
  const color = hexColor(text?.attr['fo:color']);
  if (color) props.color = color;
  if (text?.attr['style:text-underline-style'] && text.attr['style:text-underline-style'] !== 'none') props.underline = true;
  if (text?.attr['style:text-line-through-style'] && text.attr['style:text-line-through-style'] !== 'none') props.strike = true;
  const highlight = hexColor(text?.attr['fo:background-color']);
  if (highlight) props.highlight = highlight;
  const spacingPt = odpPointsValue(text?.attr['fo:letter-spacing']);
  if (spacingPt !== null) props.letterSpacing = clamp(round2(spacingPt / 0.75), -2, 30);
  const position = String(text?.attr['style:text-position'] || '');
  if (position.startsWith('super')) props.baseline = 'super';
  else if (position.startsWith('sub')) props.baseline = 'sub';
  const font = fontFromTypeface(text?.attr['style:font-name']);
  if (font) props.font = font;
  return props;
}

function odpPadding(gProps, mapper) {
  const shorthand = odpLength(gProps?.attr['fo:padding']);
  const sides = ['fo:padding-left', 'fo:padding-right', 'fo:padding-top', 'fo:padding-bottom']
    .map(key => odpLength(gProps?.attr[key]))
    .filter(value => value !== null);
  const value = shorthand !== null ? shorthand : sides.length ? Math.max(...sides) : 0;
  return value > 0 ? clamp(round2(value * mapper.scale), 0, 80) : undefined;
}

function odpBox(node, mapper) {
  const x = odpLength(node.attr['svg:x']);
  const y = odpLength(node.attr['svg:y']);
  const w = odpLength(node.attr['svg:width']);
  const h = odpLength(node.attr['svg:height']);
  if (x === null || y === null || w === null || h === null) return null;
  const rot = odpRotationAttr(node.attr['draw:transform']);
  return {
    x: mapper.x(x), y: mapper.y(y),
    w: Math.max(0, mapper.w(w)), h: Math.max(0, mapper.h(h)),
    ...(rot ? { rot } : {}),
  };
}

function odpStrokeProps(styles, styleSheet, mapper) {
  const gProps = child(styles.get(styleSheet), 'style:graphic-properties');
  const props = {};
  if (gProps?.attr['draw:fill'] !== 'none') {
    const fill = hexColor(gProps?.attr['draw:fill-color']);
    if (fill) props.fill = fill;
  }
  if (gProps?.attr['draw:stroke'] !== 'none') {
    const color = hexColor(gProps?.attr['svg:stroke-color']);
    if (color) props.borderColor = color;
    const width = odpLength(gProps?.attr['svg:stroke-width']);
    if (width !== null && width > 0) props.borderWidth = clamp(round2(width * mapper.scale), 0, 24);
    const dash = { dash: 'dashed', dot: 'dotted' }[gProps?.attr['draw:stroke-dash']];
    if (dash) props.lineStyle = dash;
  }
  if (gProps?.attr['draw:marker-start'] === 'Arrow') props.startArrow = 'triangle';
  if (gProps?.attr['draw:marker-end'] === 'Arrow') props.endArrow = 'triangle';
  const opacity = gProps?.attr['draw:opacity'] ? odpPercent(gProps.attr['draw:opacity']) : null;
  if (opacity !== null && opacity !== undefined) props.opacity = clamp(round2(opacity / 100), 0.05, 1);
  return props;
}

function parsePointNumbers(value) {
  const numbers = String(value ?? '').trim().split(/[\s,]+/).filter(Boolean).map(Number);
  if (numbers.length < 6 || numbers.length % 2 !== 0 || numbers.some(number => !Number.isFinite(number))) return null;
  const pairs = [];
  for (let index = 0; index < numbers.length; index += 2) pairs.push([numbers[index], numbers[index + 1]]);
  return pairs;
}
function matchOdpPoints(node, skipped) {
  const points = parsePointNumbers(node.attr['draw:points']);
  if (!points) { skipped.shapes += 1; return 'rect'; }
  const viewBox = String(node.attr['svg:viewBox'] || '').trim().split(/\s+/).map(Number);
  if (viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0) {
    const scaleX = 100 / viewBox[2], scaleY = 100 / viewBox[3];
    for (const pair of points) { pair[0] = (pair[0] - viewBox[0]) * scaleX; pair[1] = (pair[1] - viewBox[1]) * scaleY; }
  }
  for (const id of shapeOptions()) {
    const target = parsePointNumbers(shapeSvgPoints(id));
    if (!target || target.length !== points.length) continue;
    if (target.every((pair, index) => Math.abs(pair[0] - points[index][0]) < 0.06 && Math.abs(pair[1] - points[index][1]) < 0.06)) return id;
  }
  skipped.shapes += 1;
  return 'rect';
}
function normalizeSvgPath(value) { return String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function matchOdpPath(node, skipped) {
  const viewBox = String(node.attr['svg:viewBox'] || '').trim();
  const d = normalizeSvgPath(node.attr['svg:d']);
  if (!d || (viewBox && viewBox !== '0 0 100 100')) { skipped.shapes += 1; return 'rect'; }
  for (const id of shapeOptions()) {
    const target = normalizeSvgPath(shapeSvgPath(id));
    if (target && target === d) return id;
  }
  skipped.shapes += 1;
  return 'rect';
}

function odpTextFrame(frame, styles, mapper) {
  const box = odpBox(frame, mapper);
  if (!box) return null;
  const textBox = child(frame, 'draw:text-box');
  if (!textBox) return null;
  const text = children(textBox, 'text:p').map(nodeText).join('\n').slice(0, SLIDE_IMPORT_LIMITS.text);
  if (!text.trim()) return null;
  const gProps = child(styles.get(frame.attr['draw:style-name']), 'style:graphic-properties');
  const padding = odpPadding(gProps, mapper);
  return {
    id: crypto.randomUUID(), type: 'text', ...box,
    ...(padding !== undefined ? { padding } : {}),
    ...odpTextProps(styles, frame.attr['draw:text-style-name']),
    text,
  };
}

function odpShape(node, styles, mapper, skipped) {
  const box = odpBox(node, mapper);
  if (!box) return null;
  let shapeId = 'rect';
  let radius;
  if (node.tag === 'draw:ellipse') shapeId = 'ellipse';
  else if (node.tag === 'draw:circle') shapeId = 'circle';
  else if (node.tag === 'draw:rect') {
    const corner = odpLength(node.attr['draw:corner-radius']);
    if (corner !== null && corner * mapper.scale >= Math.min(box.w, box.h) / 2 - 0.5) shapeId = 'pill';
    // The native model reads radius through parseInt, so snap the cm-rounded
    // corner back to whole pixels instead of carrying sub-pixel noise.
    else if (corner !== null && corner > 0) { shapeId = 'rect'; radius = String(Math.max(1, Math.round(corner * mapper.scale))); }
  } else if (node.tag === 'draw:polygon') shapeId = matchOdpPoints(node, skipped);
  else if (node.tag === 'draw:path') shapeId = matchOdpPath(node, skipped);
  else if (node.tag === 'draw:custom-shape') { skipped.shapes += 1; }
  const stroke = odpStrokeProps(styles, node.attr['draw:style-name'], mapper);
  const text = children(node, 'text:p').map(nodeText).join('\n').slice(0, SLIDE_IMPORT_LIMITS.text);
  return {
    id: crypto.randomUUID(), type: 'shape', ...box, ...shapeElementPatch(shapeId),
    ...(radius ? { radius } : {}),
    ...stroke,
    ...(text.trim() ? { text } : {}),
  };
}

function odpLine(node, styles, mapper) {
  const x1 = odpLength(node.attr['svg:x1']);
  const y1 = odpLength(node.attr['svg:y1']);
  const x2 = odpLength(node.attr['svg:x2']);
  const y2 = odpLength(node.attr['svg:y2']);
  if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
  const dx = x2 - x1, dy = y2 - y1;
  const height = ODP_LINE_BOX_HEIGHT;
  let box;
  if (Math.abs(dy) <= 0.5) {
    box = { x: mapper.x(Math.min(x1, x2)), y: mapper.y(y1) - height / 2, w: Math.max(0, mapper.w(Math.abs(dx))), h: height };
  } else {
    const length = Math.max(1, mapper.w(Math.hypot(dx, dy)));
    const rot = odpRotation(Math.atan2(dy, dx));
    box = { x: mapper.x((x1 + x2) / 2) - length / 2, y: mapper.y((y1 + y2) / 2) - height / 2, w: length, h: height, ...(rot ? { rot } : {}) };
  }
  const stroke = odpStrokeProps(styles, node.attr['draw:style-name'], mapper);
  return {
    id: crypto.randomUUID(), type: 'shape', ...box, ...shapeElementPatch('line'),
    ...(stroke.borderColor ? { borderColor: stroke.borderColor, fill: stroke.borderColor } : { fill: '#1d1d1f' }),
    ...(stroke.borderWidth !== undefined ? { borderWidth: stroke.borderWidth } : { borderWidth: 4 }),
    ...(stroke.lineStyle ? { lineStyle: stroke.lineStyle } : {}),
    ...(stroke.startArrow ? { startArrow: stroke.startArrow } : {}),
    ...(stroke.endArrow ? { endArrow: stroke.endArrow } : {}),
    ...(stroke.opacity !== undefined ? { opacity: stroke.opacity } : {}),
    linePath: 'straight',
  };
}

function findTableNode(node) {
  if (!node) return null;
  if (node.tag === 'table:table') return node;
  for (const item of node.children) {
    const found = findTableNode(item);
    if (found) return found;
  }
  return null;
}

function odpCellStyle(styles, styleSheet) {
  const style = styles.get(styleSheet);
  const props = child(style, 'style:table-cell-properties');
  const paragraph = child(style, 'style:paragraph-properties');
  const text = child(style, 'style:text-properties');
  const result = {};
  const fill = hexColor(props?.attr['fo:background-color']);
  if (fill) result.fill = fill;
  const border = /^(-?\d*\.?\d+)pt\s+(solid|dashed|dotted)\s+(#[0-9a-f]{6})$/i.exec(String(props?.attr['fo:border'] || '').trim());
  if (border) {
    result.borderWidth = clamp(round2(Number(border[1])), 0, 24);
    result.lineStyle = border[2];
    const color = hexColor(border[3]);
    if (color) result.borderColor = color;
  }
  const verticalAlign = { middle: 'middle', top: 'top', bottom: 'bottom' }[props?.attr['style:vertical-align']];
  if (verticalAlign) result.verticalAlign = verticalAlign;
  const align = { center: 'center', end: 'right' }[paragraph?.attr['fo:text-align']];
  if (align) result.align = align;
  const sizePt = odpPointsValue(text?.attr['fo:font-size']);
  if (sizePt !== null && sizePt > 0) result.size = clamp(round2(sizePt / 0.75), 8, 80);
  if (text?.attr['fo:font-weight'] === 'bold') result.bold = true;
  if (text?.attr['fo:font-style'] === 'italic') result.italic = true;
  if (text?.attr['style:text-underline-style'] && text.attr['style:text-underline-style'] !== 'none') result.underline = true;
  if (text?.attr['style:text-line-through-style'] && text.attr['style:text-line-through-style'] !== 'none') result.strike = true;
  const color = hexColor(text?.attr['fo:color']);
  if (color) result.color = color;
  return result;
}

function odpTable(frame, styles, mapper, skipped) {
  const box = odpBox(frame, mapper);
  if (!box) return null;
  const tableNode = findTableNode(frame);
  if (!tableNode) return null;
  const columns = children(tableNode, 'table:table-column');
  const sourceRows = children(tableNode, 'table:table-row');
  if (sourceRows.length > SLIDE_IMPORT_LIMITS.tableRows || columns.length > SLIDE_IMPORT_LIMITS.tableCols) skipped.tables += 1;
  const rows = sourceRows.slice(0, SLIDE_IMPORT_LIMITS.tableRows);
  const cols = Math.min(columns.length, SLIDE_IMPORT_LIMITS.tableCols);
  if (!rows.length || !cols) { skipped.tables += 1; return null; }
  const columnWidths = columns.slice(0, cols).map(column => {
    const columnProps = child(styles.get(column.attr['table:style-name']), 'style:table-column-properties');
    return (odpLength(columnProps?.attr['style:column-width']) || 0) * mapper.scale;
  });
  const totalWidth = columnWidths.reduce((sum, value) => sum + value, 0);
  const colWidths = normalizeShares(totalWidth > 0 ? columnWidths.map(width => (width / totalWidth) * 100) : [], cols);
  const cells = [];
  const merges = [];
  const cellStyles = {};
  let cellPadding;
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of children(row, 'table:table-cell')) {
      if (c >= cols || cells.length >= SLIDE_IMPORT_LIMITS.tableCells) break;
      if (cell.tag === 'table:covered-table-cell') { cells.push(''); c += 1; continue; }
      const cs = Math.max(1, Number(cell.attr['table:number-columns-spanned']) || 1);
      const rs = Math.max(1, Number(cell.attr['table:number-rows-spanned']) || 1);
      if ((cs > 1 || rs > 1) && r + rs <= rows.length && c + cs <= cols) merges.push({ r, c, rs, cs });
      cells.push(children(cell, 'text:p').map(nodeText).join('\n').slice(0, SLIDE_IMPORT_LIMITS.cellText));
      const style = odpCellStyle(styles, cell.attr['table:style-name']);
      if (cellPadding === undefined) {
        const cellProps = child(styles.get(cell.attr['table:style-name']), 'style:table-cell-properties');
        const padding = odpLength(cellProps?.attr['fo:padding']);
        if (padding !== null) cellPadding = clamp(round2(padding * mapper.scale), 0, 40);
      }
      if (Object.keys(style).length) cellStyles[`${r}:${c}`] = style;
      c += 1;
    }
    while (cells.length < (r + 1) * cols && cells.length < SLIDE_IMPORT_LIMITS.tableCells) cells.push('');
  });
  return {
    id: crypto.randomUUID(), type: 'table', ...box,
    rows: rows.length, cols, cells,
    ...(merges.length ? { merges } : {}),
    ...(Object.keys(cellStyles).length ? { cellStyles } : {}),
    colWidths,
    ...(cellPadding !== undefined ? { cellPadding } : {}),
  };
}

function odpNotes(notesNode) {
  const page = child(notesNode, 'draw:page');
  if (!page) return '';
  for (const node of page.children) {
    if (node.tag !== 'draw:frame') continue;
    const textBox = child(node, 'draw:text-box');
    if (!textBox) continue;
    return children(textBox, 'text:p').map(nodeText).join('\n').slice(0, SLIDE_IMPORT_LIMITS.notes);
  }
  return '';
}

// The ODP writer emits shape text as an overlay text frame on the same box.
// Re-attach it so an imported shape keeps one native element.
function mergeOdpShapeText(elements) {
  const kept = [];
  for (const element of elements) {
    if (element.type === 'text' && element.text !== undefined) {
      const host = kept.find(row => row.type === 'shape' && row.text === undefined
        && Math.abs(row.x - element.x) < 0.6 && Math.abs(row.y - element.y) < 0.6
        && Math.abs(row.w - element.w) < 0.6 && Math.abs(row.h - element.h) < 0.6);
      if (host) {
        const { type: _type, x: _x, y: _y, w: _w, h: _h, id: _id, ...textProps } = element;
        Object.assign(host, textProps);
        continue;
      }
    }
    kept.push(element);
  }
  return kept;
}

const ODP_OBJECT_TAGS = ['draw:frame', 'draw:rect', 'draw:ellipse', 'draw:circle', 'draw:polygon', 'draw:path', 'draw:line', 'draw:custom-shape'];

// Returns the imported element, MEDIA for skipped embedded content or null
// when the node carries no importable object.
function odpElement(node, styles, mapper, skipped) {
  if (node.tag === 'draw:frame') {
    if (child(node, 'draw:text-box')) return odpTextFrame(node, styles, mapper);
    if (findTableNode(node)) return odpTable(node, styles, mapper, skipped);
    skipped.media += 1;
    return MEDIA;
  }
  if (node.tag === 'draw:image') { skipped.media += 1; return MEDIA; }
  if (node.tag === 'draw:line') return odpLine(node, styles, mapper);
  if (['draw:rect', 'draw:ellipse', 'draw:circle', 'draw:polygon', 'draw:path', 'draw:custom-shape'].includes(node.tag)) return odpShape(node, styles, mapper, skipped);
  return null;
}

function odpSlide(page, styles, mapper, skipped) {
  const pageProps = child(styles.get(page.attr['draw:style-name']), 'style:drawing-page-properties');
  const background = hexColor(pageProps?.attr['draw:fill-color']);
  // Hidden pages carry presentation:visibility on the page itself; some
  // writers also mirror it on the drawing-page style.
  const hidden = page.attr['presentation:visibility'] === 'hidden' || pageProps?.attr['presentation:visibility'] === 'hidden';
  const elements = [];
  let notes = '';
  function collect(node) {
    if (node.tag === 'presentation:notes') { notes = odpNotes(node); return; }
    if (node.tag === 'draw:a') { node.children.forEach(collect); return; }
    if (elements.length >= SLIDE_IMPORT_LIMITS.elementsPerSlide) { skipped.elements += 1; return; }
    const imported = odpElement(node, styles, mapper, skipped);
    if (imported === MEDIA) return;
    if (imported) elements.push(imported);
    else if (ODP_OBJECT_TAGS.includes(node.tag)) skipped.elements += 1;
  }
  page.children.forEach(collect);
  return {
    id: crypto.randomUUID(),
    background: background || '#ffffff',
    ...(hidden ? { hidden: true } : {}),
    ...(notes ? { notes } : {}),
    elements: mergeOdpShapeText(elements),
  };
}

async function readOdp(blob, budget, signal) {
  if (blob.size > SLIDE_IMPORT_LIMITS.fileBytes) throw new SlideImportError('limit');
  let archive;
  try { archive = await officeArchive(blob); }
  catch { throw new SlideImportError('corrupt'); }
  const content = await packagePart(archive, budget, 'content.xml', 'office:document-content', signal, 16 * 1024 * 1024);
  const stylesDoc = archive.has('styles.xml')
    ? await packagePart(archive, budget, 'styles.xml', 'office:document-styles', signal, 16 * 1024 * 1024)
    : null;
  const styles = new Map();
  collectOdpStyles(content, styles);
  collectOdpStyles(stylesDoc, styles);
  const presentation = nested(content, 'office:body', 'office:presentation');
  if (!presentation) throw new SlideImportError('corrupt');
  const pages = children(presentation, 'draw:page');
  if (!pages.length) throw new SlideImportError('empty');
  if (pages.length > SLIDE_IMPORT_LIMITS.slides) throw new SlideImportError('limit');
  const layout = odpPageLayout(stylesDoc);
  const mapper = makeMapper(layout.width, layout.height);
  const skipped = skippedCounter(budget);
  const slides = pages.map(page => {
    signal?.throwIfAborted?.();
    return odpSlide(page, styles, mapper, skipped);
  });
  return { slides };
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------
function skippedCounter(budget) {
  budget.skipped = budget.skipped || { elements: 0, tables: 0, shapes: 0, media: 0 };
  return budget.skipped;
}

export async function parseSlideDeck(blob, { name = '', mimeType = '', title = '', signal = null } = {}) {
  if (!blob || typeof blob.arrayBuffer !== 'function') throw new SlideImportError('corrupt');
  const format = slideImportFormat(name, mimeType);
  if (format === 'unknown') throw new SlideImportError('unsupported');
  const budget = { elements: 500000, attributes: 1000000 };
  const parsed = format === 'pptx' ? await readPptx(blob, budget, signal) : await readOdp(blob, budget, signal);
  signal?.throwIfAborted?.();
  const deck = {
    ...(title ? { title } : {}),
    slides: parsed.slides,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(deck)).length;
  if (bytes > SLIDE_IMPORT_LIMITS.contentBytes) throw new SlideImportError('limit');
  return { deck, format, skipped: { ...budget.skipped } };
}