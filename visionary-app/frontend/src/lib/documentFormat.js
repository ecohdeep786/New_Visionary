import {
  DRAWING_HEIGHT, DRAWING_WIDTH, chartMarkdown, chartPlainText, chartSvg, drawingPlainText, drawingSvg,
  newChartBlock, newDrawingBlock, normalizeChart, normalizeDrawing,
} from './documentVisuals.js';
import { readDocumentVisual } from './documentCompatibility.js';

const uid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const TEXT_BLOCKS = new Set(['paragraph', 'heading1', 'heading2', 'heading3']);
const MARK_KEYS = ['bold', 'italic', 'underline', 'strike', 'smallCaps', 'superscript', 'subscript', 'href', 'color', 'backgroundColor', 'fontFamily', 'fontSize', 'footnoteId', 'footnoteText', 'direction', 'fieldKey'];
const SAFE_FONT = /^[a-zA-Z0-9 ,"'\-\s]{1,80}$/;

export const DOC_FONTS = [
  ['', 'Arial'], ['Arial', 'Arial'], ['Calibri', 'Calibri'], ['Cambria', 'Cambria'], ['Comic Sans MS', 'Comic Sans MS'],
  ['Courier New', 'Courier New'], ['Georgia', 'Georgia'], ['Impact', 'Impact'], ['Inter', 'Inter'], ['Roboto', 'Roboto'],
  ['Times New Roman', 'Times New Roman'], ['Trebuchet MS', 'Trebuchet MS'], ['Verdana', 'Verdana'], ['system-ui', 'System'],
];
export const PARAGRAPH_STYLES = [
  ['normal', 'Normal text'], ['title', 'Title'], ['subtitle', 'Subtitle'],
  ['heading1', 'Heading 1'], ['heading2', 'Heading 2'], ['heading3', 'Heading 3'],
  ['heading4', 'Heading 4'], ['heading5', 'Heading 5'], ['heading6', 'Heading 6'],
];
export const PAGE_SIZES = {
  Letter: { width: 816, height: 1056, label: 'Letter (8.5 × 11 in)' },
  Legal: { width: 816, height: 1344, label: 'Legal (8.5 × 14 in)' },
  Tabloid: { width: 1056, height: 1632, label: 'Tabloid (11 × 17 in)' },
  Executive: { width: 696, height: 1008, label: 'Executive (7.25 × 10.5 in)' },
  A3: { width: 1123, height: 1587, label: 'A3 (297 × 420 mm)' },
  A4: { width: 794, height: 1123, label: 'A4 (210 × 297 mm)' },
  A5: { width: 559, height: 794, label: 'A5 (148 × 210 mm)' },
  B5: { width: 665, height: 945, label: 'B5 (176 × 250 mm)' },
};
export const MARGIN_PX = {
  narrow: { top: 48, right: 48, bottom: 48, left: 48 },
  normal: { top: 96, right: 96, bottom: 96, left: 96 },
  wide: { top: 144, right: 144, bottom: 144, left: 144 },
};

export function runsText(runs) { return (runs || []).map(run => run.text || '').join(''); }
export function textRuns(text) {
  return String(text || '').split('\n').flatMap((line, index) => index ? [{ text: '\n' }, { text: line }] : [{ text: line }]);
}
export function newBlock(type = 'paragraph', text = '') {
  if (type === 'table') return { id: uid(), type: 'table', rows: [['', '', ''], ['', '', '']], headerRow: true };
  if (type === 'image') return { id: uid(), type: 'image', itemId: null, src: '', caption: '', alt: '', width: 100, align: 'center', borderStyle: 'solid', recolor: 'none' };
  if (type === 'drawing') return newDrawingBlock();
  if (type === 'chart') return newChartBlock();
  if (type === 'math') return { id: uid(), type: 'math', text: text || 'E = mc^2' };
  if (type === 'code') return { id: uid(), type: 'code', language: 'javascript', code: text || '// Write code here' };
  if (type === 'chips') return { id: uid(), type: 'chips', chips: [{ id: uid(), kind: 'date', label: text || new Date().toLocaleDateString(), detail: 'Date' }] };
  if (type === 'bookmark') return { id: uid(), type: 'bookmark', url: text || 'https://example.com', title: 'Bookmark title', description: 'Add a short description.' };
  if (type === 'signature') return { id: uid(), type: 'signature', signer: '', role: '', date: new Date().toISOString().slice(0, 10), note: '' };
  if (['bullets', 'numbers', 'checklist'].includes(type)) return { id: uid(), type, items: [{ text: text || '', done: false }] };
  return { id: uid(), type, runs: [{ text }], align: 'left' };
}
export function cloneBlock(block) {
  const copy = JSON.parse(JSON.stringify(block || {}));
  copy.id = uid();
  if (Array.isArray(copy.chips)) copy.chips = copy.chips.map(chip => ({ ...chip, id: uid() }));
  if (copy.type === 'drawing' && Array.isArray(copy.elements)) {
    copy.elements = copy.elements.map(element => ({ ...element, id: uid() }));
  }
  return copy;
}
export function isTocBlock(block) {
  return Boolean(block && block.type === 'paragraph' && block.role === 'toc');
}
export function blockPlainText(block) {
  if (!block || typeof block !== 'object') return '';
  if (isTocBlock(block)) return '';
  if (block.type === 'code') return block.code || '';
  if (block.type === 'chips') return (block.chips || []).map(chip => chip.label || '').join(' · ');
  if (block.type === 'bookmark') return [block.title, block.url, block.description].filter(Boolean).join(' — ');
  if (block.type === 'signature') return [block.signer, block.role, block.date, block.note].filter(Boolean).join(' · ');
  if (block.type === 'table') return (block.rows || []).map(row => row.join(' ')).join(' ');
  if (block.type === 'image') return block.caption || block.alt || 'Image';
  if (block.type === 'drawing') return drawingPlainText(block);
  if (block.type === 'chart') return chartPlainText(block);
  if (block.type === 'math') return `$$ ${block.text || ''} $$`;
  if (Array.isArray(block.items)) return (block.items || []).map(item => typeof item === 'string' ? item : item.text || '').join('\n');
  return runsText(block.runs || []);
}

// Text-range anchors are encoded into the server's existing block_id string
// (max 120 chars) so no schema migration is required. Legacy plain block ids
// remain valid and mean "anchored to the whole block".
export function encodeCommentAnchor(blockId, start = null, end = null, quote = '') {
  if (!blockId) return null;
  if (start === null || start === undefined || end === null || end === undefined) return String(blockId).slice(0, 120);
  const clean = String(quote || '').replace(/[\r\n~]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48);
  const value = `a1~${blockId}~${Math.max(0, Number(start) || 0)}~${Math.max(0, Number(end) || 0)}~${clean}`;
  return value.length <= 120 ? value : `a1~${blockId}~${Math.max(0, Number(start) || 0)}~${Math.max(0, Number(end) || 0)}~${clean.slice(0, Math.max(0, 120 - (String(blockId).length + 10)))}`;
}
export function parseCommentAnchor(value) {
  if (!value || typeof value !== 'string') return { blockId: null, start: null, end: null, quote: '', ranged: false };
  if (value.startsWith('a1~')) {
    const [, blockId, start, end, ...rest] = value.split('~');
    const s = Number(start), e = Number(end);
    return {
      blockId: blockId || null,
      start: Number.isFinite(s) ? s : null,
      end: Number.isFinite(e) ? e : null,
      quote: rest.join('~') || '',
      ranged: Number.isFinite(s) && Number.isFinite(e),
    };
  }
  return { blockId: value, start: null, end: null, quote: '', ranged: false };
}

function clipCardText(value, limit = 180) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  return text.slice(0, Math.max(0, limit - 1)).trimEnd() + '…';
}
function marginAuthor(input = {}) {
  const uid = String(input.authorUid || '');
  const email = String(input.authorEmail || '').trim();
  const currentUid = String(input.currentUid || '');
  const currentEmail = String(input.currentEmail || '').trim().toLowerCase();
  const own = Boolean((uid && currentUid && uid === currentUid) || (email && currentEmail && email.toLowerCase() === currentEmail));
  const name = String(input.authorName || '').trim();
  const local = email ? email.split('@')[0] : '';
  const source = name || local;
  const cleaned = source.replace(/[^\p{L}\p{N}]/gu, '');
  return {
    authorKey: own ? 'you' : 'collaborator',
    authorLabelKey: own ? 'You' : 'Collaborator',
    authorInitial: (cleaned ? Array.from(cleaned)[0] : (own ? 'Y' : 'C')).toUpperCase(),
  };
}
// Shape server comment threads and local inline suggestions into the compact
// cards shown in the document margin. Filtering matches the Comments side panel:
// all, open, suggestions and resolved.
export function buildMarginCards(input = {}) {
  const comments = Array.isArray(input.comments) ? input.comments : [];
  const inlineSuggestions = Array.isArray(input.inlineSuggestions) ? input.inlineSuggestions : [];
  const filter = ['all', 'open', 'suggestions', 'resolved'].includes(input.filter) ? input.filter : 'all';
  const describe = typeof input.describeBlock === 'function' ? input.describeBlock : () => '';
  const currentUid = input.currentUid || '';
  const currentEmail = input.currentEmail || '';
  const activeBlockId = input.activeBlockId || null;
  const replyCounts = new Map();
  for (const comment of comments) if (comment && comment.parentId) replyCounts.set(comment.parentId, (replyCounts.get(comment.parentId) || 0) + 1);
  const cards = [];
  for (const comment of comments) {
    if (!comment || comment.parentId) continue;
    const kind = comment.kind === 'suggestion' ? 'suggestion' : 'comment';
    const resolved = Boolean(comment.resolvedAt);
    if (filter === 'resolved' && !resolved) continue;
    if (filter === 'open' && resolved) continue;
    if (filter === 'suggestions' && (kind !== 'suggestion' || resolved)) continue;
    const anchor = parseCommentAnchor(comment.blockId);
    const body = clipCardText(comment.body, 180);
    const snippet = anchor.blockId ? clipCardText(describe(anchor.blockId), 90) : '';
    const quote = clipCardText(anchor.quote || '', 90);
    cards.push({
      id: `comment:${comment.id}`, source: 'comment', commentId: comment.id, suggestionId: null,
      kind, resolved, collapsed: resolved, blockId: anchor.blockId, anchorStart: anchor.start, anchorEnd: anchor.end, ranged: anchor.ranged,
      quote: quote || snippet || body, snippet, body, fullBody: String(comment.body || ''),
      replyCount: replyCounts.get(comment.id) || 0, createdAt: comment.createdAt || '', edited: Boolean(comment.edited),
      activeBlock: Boolean(activeBlockId && anchor.blockId === activeBlockId), ...marginAuthor({ authorUid: comment.authorUid, authorEmail: comment.authorEmail, authorName: comment.authorName, currentUid, currentEmail }),
    });
  }
  if (filter !== 'resolved') {
    for (const suggestion of inlineSuggestions) {
      if (!suggestion || !suggestion.id || !suggestion.blockId) continue;
      const original = clipCardText(runsText(suggestion.originalRuns), 90);
      const proposed = clipCardText(runsText(suggestion.proposedRuns), 180);
      const snippet = clipCardText(describe(suggestion.blockId), 90);
      cards.push({
        id: `inline:${suggestion.id}`, source: 'inline', commentId: null, suggestionId: suggestion.id,
        kind: 'suggestion', resolved: false, collapsed: false, blockId: suggestion.blockId, anchorStart: null, anchorEnd: null, ranged: false,
        quote: snippet || original || proposed, snippet, original, body: proposed, fullBody: proposed,
        replyCount: 0, createdAt: suggestion.createdAt || '', edited: false,
        activeBlock: Boolean(activeBlockId && suggestion.blockId === activeBlockId),
        ...marginAuthor({ authorUid: suggestion.authorUid, authorEmail: suggestion.authorEmail, currentUid, currentEmail }),
      });
    }
  }
  return cards;
}
export function estimateMarginCardHeight(card = {}, width = 220) {
  const safeWidth = Math.max(120, Number(width) || 220);
  const charsPerLine = Math.max(12, Math.floor((safeWidth - 28) / 6.4));
  const quoteLines = card.quote ? Math.max(1, Math.min(2, Math.ceil((String(card.quote || '').length + 2) / charsPerLine))) : 0;
  const bodyLines = card.collapsed ? 0 : Math.max(1, Math.min(3, Math.ceil(String(card.body || '').length / charsPerLine)));
  return 38 + quoteLines * 17 + bodyLines * 17 + 30 + (card.replyCount ? 16 : 0);
}
// Push cards down the margin rail so none overlap while preserving anchor order.
export function stackMarginCards(items, options = {}) {
  const gap = Math.max(0, Number.isFinite(Number(options.gap)) ? Number(options.gap) : 10);
  const minTop = Number.isFinite(Number(options.minTop)) ? Number(options.minTop) : 0;
  const ordered = (Array.isArray(items) ? items : [])
    .filter(item => item && item.id !== undefined && item.id !== null)
    .map(item => ({
      id: String(item.id),
      anchorTop: Number.isFinite(Number(item.top)) ? Number(item.top) : 0,
      height: Math.max(1, Number.isFinite(Number(item.height)) ? Number(item.height) : 1),
    }))
    .sort((a, b) => a.anchorTop - b.anchorTop || a.id.localeCompare(b.id));
  const placed = [];
  let cursor = minTop;
  let bottom = minTop;
  for (const item of ordered) {
    const top = Math.max(item.anchorTop, cursor);
    placed.push({ id: item.id, top, height: item.height, anchorTop: item.anchorTop });
    cursor = top + item.height + gap;
    bottom = Math.max(bottom, top + item.height);
  }
  return { placed, bottom, height: Math.max(0, bottom - minTop) };
}

function rgbToHex(value) {
  const input = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(input)) return input.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(input)) return ('#' + input.slice(1).split('').map(ch => ch + ch).join('')).toLowerCase();
  const match = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(input);
  if (!match) return input && input !== 'transparent' ? input : '';
  return '#' + [match[1], match[2], match[3]].map(part => Math.max(0, Math.min(255, Number(part))).toString(16).padStart(2, '0')).join('');
}
function parseStyleDeclarations(style) {
  const out = {};
  if (!style) return out;
  for (const part of String(style).split(';')) {
    const index = part.indexOf(':');
    if (index < 0) continue;
    out[part.slice(0, index).trim().toLowerCase()] = part.slice(index + 1).trim();
  }
  return out;
}
export function runCss(run) {
  const parts = [];
  if (run.color) parts.push(`color:${run.color}`);
  if (run.backgroundColor) parts.push(`background-color:${run.backgroundColor}`);
  if (run.fontFamily) parts.push(`font-family:${String(run.fontFamily).replace(/["']/g, '')}`);
  if (run.fontSize) parts.push(`font-size:${Number(run.fontSize) || 16}px`);
  if (run.direction === 'rtl' || run.direction === 'ltr') parts.push(`direction:${run.direction};unicode-bidi:isolate`);
  return parts.join(';');
}
const escRun = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function runsToHtml(runs) {
  return (runs || []).map(run => {
    let html = escRun(run.text || '').replace(/\n/g, '<br>');
    if (run.fieldKey) html = `<span data-document-field="${escRun(run.fieldKey)}" contenteditable="false">${html}</span>`;
    if (run.footnoteId) html = `<sup class="doc-footnote-ref" data-footnote-id="${escRun(run.footnoteId)}" data-footnote-text="${escRun(run.footnoteText || '')}">${html}</sup>`;
    if (run.superscript && !run.footnoteId) html = `<sup>${html}</sup>`;
    if (run.subscript) html = `<sub>${html}</sub>`;
    if (run.strike) html = `<s>${html}</s>`;
    if (run.underline) html = `<u>${html}</u>`;
    if (run.italic) html = `<em>${html}</em>`;
    if (run.bold) html = `<strong>${html}</strong>`;
    if (run.smallCaps) html = `<span style="font-variant:small-caps">${html}</span>`;
    const css = runCss(run);
    if (css) html = `<span style="${escRun(css)}">${html}</span>`;
    if (/^(https?:|mailto:)/i.test(run.href || '')) html = `<a href="${escRun(run.href)}">${html}</a>`;
    return html;
  }).join('');
}
function markSnapshot(marks) {
  return MARK_KEYS.map(key => marks[key] ?? '').join('\u0001');
}
function appendRun(out, run) {
  if (!run.text) return;
  const last = out[out.length - 1];
  if (last && !run.fieldKey && markSnapshot(last) === markSnapshot(run)) last.text += run.text;
  else out.push(run);
}
function serializeNode(node, marks, out) {
  if (node.nodeType === 3) { appendRun(out, { ...marks, text: node.nodeValue || '' }); return; }
  if (node.nodeType !== 1) return;
  const tag = node.tagName.toLowerCase();
  if (['script', 'style'].includes(tag)) return;
  if (tag === 'br') { appendRun(out, { ...marks, text: '\n' }); return; }
  const next = { ...marks };
  if (tag === 'b' || tag === 'strong') next.bold = true;
  if (tag === 'i' || tag === 'em') next.italic = true;
  if (tag === 'u') next.underline = true;
  if (tag === 's' || tag === 'strike' || tag === 'del') next.strike = true;
  if (tag === 'sup') next.superscript = true;
  if (tag === 'sub') next.subscript = true;
  if (tag === 'mark') { const color = rgbToHex(node.style.backgroundColor || node.getAttribute('data-color')); if (color) next.backgroundColor = color; }
  if (tag === 'a') { const href = node.getAttribute('href'); if (/^(https?:|mailto:)/i.test(href || '')) next.href = href; }
  if (tag === 'font') {
    const color = rgbToHex(node.getAttribute('color')); if (color) next.color = color;
    const sizes = { 1: 10, 2: 13, 3: 16, 4: 18, 5: 24, 6: 32, 7: 48 };
    const size = sizes[node.getAttribute('size')]; if (size) next.fontSize = size;
    const face = node.getAttribute('face'); if (face && SAFE_FONT.test(face)) next.fontFamily = face;
  }
  const style = parseStyleDeclarations(node.getAttribute('style'));
  if (style.color) { const color = rgbToHex(style.color); if (color) next.color = color; }
  if (style['background-color']) { const color = rgbToHex(style['background-color']); if (color) next.backgroundColor = color; }
  if (style['font-family'] && SAFE_FONT.test(style['font-family'])) next.fontFamily = style['font-family'].replace(/["']/g, '');
  if (style['font-size']) { const size = parseFloat(style['font-size']); if (Number.isFinite(size) && size >= 6 && size <= 144) next.fontSize = Math.round(size * 10) / 10; }
  if (style['font-variant'] && /small-caps/i.test(style['font-variant'])) next.smallCaps = true;
  else if (style['font-variant'] && /normal/i.test(style['font-variant'])) delete next.smallCaps;
  const nodeDirection = String(style.direction || node.getAttribute('dir') || '').toLowerCase();
  if (nodeDirection === 'rtl' || nodeDirection === 'ltr') next.direction = nodeDirection;
  else if (nodeDirection === 'auto') delete next.direction;
  const fieldKey = node.getAttribute('data-document-field');
  if (fieldKey && /^(?:v:[\w-]{1,80}|c:[\w-]{1,80}:[^:\r\n]{0,24})$/.test(fieldKey)) next.fieldKey = fieldKey;
  const footnoteId = node.getAttribute('data-footnote-id');
  if (footnoteId) {
    next.footnoteId = footnoteId;
    next.footnoteText = node.getAttribute('data-footnote-text') || '';
    next.superscript = true;
  }
  const block = ['div', 'p'].includes(tag);
  if (block && out.length && !out[out.length - 1].text.endsWith('\n')) appendRun(out, { ...marks, text: '\n' });
  for (const child of node.childNodes) serializeNode(child, next, out);
  if (block && out.length && !out[out.length - 1].text.endsWith('\n')) appendRun(out, { ...marks, text: '\n' });
}
export function serializeEditable(element) {
  const out = [];
  if (!element) return [{ text: '' }];
  for (const child of element.childNodes) serializeNode(child, {}, out);
  const merged = [];
  for (const run of out) {
    const clean = { text: run.text };
    for (const key of MARK_KEYS) if (run[key] !== undefined && run[key] !== '') clean[key] = run[key];
    appendRun(merged, clean);
  }
  return merged.length ? merged : [{ text: '' }];
}

// Return a copy of the runs covering the character offsets [start, end).
export function sliceRuns(runs, start, end) {
  const source = Array.isArray(runs) ? runs : [];
  const from = Math.max(0, Number(start) || 0), to = Math.max(from, Number(end) || 0);
  const out = [];
  let offset = 0;
  for (const run of source) {
    const text = String(run?.text || '');
    const runStart = offset, runEnd = offset + text.length;
    offset = runEnd;
    if (runEnd <= from || runStart >= to) continue;
    const piece = text.slice(Math.max(0, from - runStart), Math.min(text.length, to - runStart));
    if (piece) out.push({ ...run, text: piece });
  }
  return out.length ? out : [{ text: '' }];
}

function diffTokens(text) { return String(text || '').match(/\s+|[\p{L}\p{N}_]+|[^\s]/gu) || []; }

// Inline suggestion rendering: unchanged text keeps its marks, removed text is
// wrapped in <del> and added text in <ins> so suggesting mode reads like Docs.
export function inlineDiffHtml(originalRuns, proposedRuns) {
  const original = runsText(originalRuns), proposed = runsText(proposedRuns);
  if (original === proposed) return runsToHtml(originalRuns);
  const a = diffTokens(original), b = diffTokens(proposed);
  if (!a.length || !b.length || a.length * b.length > 250000) {
    return `${original ? `<del class="doc-suggestion-del">${runsToHtml(originalRuns)}</del>` : ''}${proposed ? `<ins class="doc-suggestion-ins">${runsToHtml(proposedRuns)}</ins>` : ''}`;
  }
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const ops = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { ops.push(['same', a[i]]); i += 1; j += 1; }
    else if (table[i + 1][j] >= table[i][j + 1]) { ops.push(['del', a[i]]); i += 1; }
    else { ops.push(['ins', b[j]]); j += 1; }
  }
  while (i < a.length) ops.push(['del', a[i++]]);
  while (j < b.length) ops.push(['ins', b[j++]]);
  const html = [];
  let oOff = 0, pOff = 0, k = 0;
  while (k < ops.length) {
    if (ops[k][0] === 'same') {
      const startP = pOff;
      while (k < ops.length && ops[k][0] === 'same') { oOff += ops[k][1].length; pOff += ops[k][1].length; k += 1; }
      html.push(runsToHtml(sliceRuns(proposedRuns, startP, pOff)));
      continue;
    }
    const startO = oOff, startP = pOff;
    while (k < ops.length && ops[k][0] === 'del') { oOff += ops[k][1].length; k += 1; }
    const endO = oOff;
    while (k < ops.length && ops[k][0] === 'ins') { pOff += ops[k][1].length; k += 1; }
    if (endO > startO) html.push(`<del class="doc-suggestion-del">${runsToHtml(sliceRuns(originalRuns, startO, endO))}</del>`);
    if (pOff > startP) html.push(`<ins class="doc-suggestion-ins">${runsToHtml(sliceRuns(proposedRuns, startP, pOff))}</ins>`);
  }
  return html.join('');
}

function escapeMarkdown(text) {
  return String(text || '').replace(/([\\`*_{}[\]~])/g, '\\$1');
}
export function runsToMarkdown(runs) {
  return (runs || []).map(run => {
    if (!run?.text) return '';
    if (run.footnoteId) return `[^${run.footnoteId}]`;
    const text = escapeMarkdown(run.text);
    const href = /^(https?:|mailto:)/i.test(run.href || '') ? run.href : '';
    return href ? `[${text}](${href})` : text;
  }).join('');
}

function parseInlineMarkdown(text, marks = {}) {
  const source = String(text || '');
  const out = [];
  const pattern = /(\*\*|__)(.+?)\1|~~(.+?)~~|\*([^*\n]+?)\*|_([^_\n]+?)_|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
  let last = 0, match;
  while ((match = pattern.exec(source))) {
    if (match.index > last) out.push({ ...marks, text: source.slice(last, match.index) });
    if (match[2] !== undefined) out.push(...parseInlineMarkdown(match[2], { ...marks, bold: true }));
    else if (match[3] !== undefined) out.push(...parseInlineMarkdown(match[3], { ...marks, strike: true }));
    else if (match[4] !== undefined) out.push(...parseInlineMarkdown(match[4], { ...marks, italic: true }));
    else if (match[5] !== undefined) out.push(...parseInlineMarkdown(match[5], { ...marks, italic: true }));
    else if (match[6] !== undefined) {
      const href = /^(https?:|mailto:)/i.test(match[7]) ? match[7] : '';
      if (href) out.push(...parseInlineMarkdown(match[6], { ...marks, href }));
      else out.push({ ...marks, text: match[6] });
    }
    last = match.index + match[0].length;
  }
  if (last < source.length) out.push({ ...marks, text: source.slice(last) });
  const merged = [];
  for (const run of out) {
    if (!run.text) continue;
    const lastRun = merged[merged.length - 1];
    if (lastRun && markSnapshot(lastRun) === markSnapshot(run)) lastRun.text += run.text;
    else merged.push({ ...run });
  }
  return merged.length ? merged : [{ text: '' }];
}
function splitTableRow(line) {
  return String(line || '').trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(cell => cell.replace(/\\\|/g, '|').trim());
}
// Convert a Markdown clipboard payload into native document blocks.
export function markdownToBlocks(markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  let list = null, listKind = '';
  function flushParagraph() {
    if (!paragraph.length) return;
    blocks.push({ ...newBlock('paragraph'), runs: parseInlineMarkdown(paragraph.join('\n')) });
    paragraph = [];
  }
  function flushList() {
    if (list && list.items.length) blocks.push(list);
    list = null; listKind = '';
  }
  function pushItem(kind, text, extra = {}) {
    if (!list || listKind !== kind) { flushList(); listKind = kind; list = { id: uid(), type: kind, items: [] }; }
    list.items.push({ text: runsText(parseInlineMarkdown(text)), ...extra });
  }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = /^```\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flushParagraph(); flushList();
      const code = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test(lines[index])) { code.push(lines[index]); index += 1; }
      blocks.push({ id: uid(), type: 'code', language: fence[1] || 'text', code: code.join('\n') });
      continue;
    }
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph(); flushList();
      const level = heading[1].length, runs = parseInlineMarkdown(heading[2].replace(/\s+#+\s*$/, ''));
      if (level <= 3) blocks.push({ ...newBlock('heading' + level), runs });
      else blocks.push({ ...newBlock('paragraph'), paragraphStyle: 'heading' + level, runs });
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) { flushParagraph(); flushList(); blocks.push(newBlock('divider')); continue; }
    const math = /^\$\$\s*(.*?)\s*\$\$$/.exec(line.trim());
    if (math) { flushParagraph(); flushList(); blocks.push({ id: uid(), type: 'math', text: math[1] }); continue; }
    const image = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(line.trim());
    if (image) {
      flushParagraph(); flushList();
      const src = /^https?:\/\//i.test(image[2]) ? image[2] : '';
      blocks.push({ id: uid(), type: 'image', itemId: null, src, alt: image[1], caption: image[1], width: 100, align: 'center' });
      continue;
    }
    if (/^\s*\|?\s*:?-{3,}/.test(lines[index + 1] || '') && line.includes('|')) {
      flushParagraph(); flushList();
      const rows = [splitTableRow(line)];
      index += 1;
      while (index + 1 < lines.length && lines[index + 1].includes('|') && lines[index + 1].trim()) {
        index += 1; rows.push(splitTableRow(lines[index]));
      }
      blocks.push({ id: uid(), type: 'table', headerRow: true, rows });
      continue;
    }
    const check = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (check) { flushParagraph(); pushItem('checklist', check[2], { done: check[1].toLowerCase() === 'x' }); continue; }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) { flushParagraph(); pushItem('bullets', bullet[1]); continue; }
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (numbered) { flushParagraph(); pushItem('numbers', numbered[1]); continue; }
    if (line.startsWith('>')) { flushParagraph(); flushList(); paragraph.push(line.replace(/^>\s?/, '')); continue; }
    flushList();
    paragraph.push(line);
  }
  flushParagraph(); flushList();
  return blocks;
}

function normalizeMatchText(value) {
  const source = String(value ?? '');
  let normalized = '';
  const starts = [], ends = [];
  let offset = 0;
  for (const character of source) {
    const folded = character.normalize('NFD').replace(/\p{M}/gu, '');
    const codeLength = character.length;
    if (!folded) { offset += codeLength; continue; }
    for (let index = 0; index < folded.length; index += 1) {
      normalized += folded[index];
      starts.push(offset);
      ends.push(offset + codeLength);
    }
    offset += codeLength;
  }
  return { text: normalized, starts, ends };
}
function expandRegexReplacement(match, replacement) {
  const value = String(replacement ?? '');
  if (!value.includes('$')) return value;
  const source = match.input ?? '';
  return value.replace(/\$(\$|&|`|'|<([^>]+)>|\d{1,2})/g, (token, body, groupName) => {
    if (body === '$') return '$';
    if (body === '&') return match[0];
    if (body === '`') return source.slice(0, match.index);
    if (body === "'") return source.slice(match.index + match[0].length);
    if (groupName) return match.groups && match.groups[groupName] !== undefined ? String(match.groups[groupName]) : '';
    const number = Number(body);
    if (Number.isInteger(number) && number >= 1 && number <= 99) {
      const group = match[number];
      return group === undefined ? '' : String(group);
    }
    return token;
  });
}
function applyTextEditsToRuns(runs, edits) {
  if (!edits.length) return runs;
  const out = [];
  let charPos = 0, editIndex = 0, activeEdit = null;
  for (const run of runs || []) {
    const text = String(run?.text || '');
    const runStart = charPos, runEnd = charPos + text.length;
    let local = 0;
    while (local < text.length) {
      const absolute = runStart + local;
      if (activeEdit) {
        if (absolute < activeEdit.end) {
          const nextAbsolute = Math.min(runEnd, activeEdit.end);
          local = nextAbsolute - runStart;
          if (activeEdit.end <= runEnd) activeEdit = null;
          continue;
        }
        activeEdit = null;
      }
      while (editIndex < edits.length && edits[editIndex].end <= absolute) editIndex += 1;
      const edit = edits[editIndex];
      if (edit && edit.start <= absolute) {
        if (edit.start === absolute) {
          appendRun(out, { ...run, text: edit.replacement });
          activeEdit = edit;
          editIndex += 1;
          continue;
        }
        activeEdit = edit;
        editIndex += 1;
        continue;
      }
      if (edit && edit.start > absolute) {
        const segmentEnd = Math.min(runEnd, edit.start);
        appendRun(out, { ...run, text: text.slice(local, segmentEnd - runStart) });
        local = segmentEnd - runStart;
        continue;
      }
      appendRun(out, { ...run, text: text.slice(local) });
      local = text.length;
    }
    charPos = runEnd;
  }
  return out.length ? out : [{ text: '' }];
}

// Search the same editable fields we can replace. Formatting runs may split
// a word, so replacements inherit the first character's marks and leave the
// rest of each run intact. Never modify URL targets, IDs, or date fields.
export function findDocumentText(content, term, replacement, options = {}) {
  let count = 0;
  const matches = new Set();
  if (!term || !content?.tabs) return { content, count, matches };
  const { matchCase = false, wholeWord = false, regex = false, ignoreDiacritics = false, scope = 'all' } = options;
  const termText = ignoreDiacritics ? normalizeMatchText(term).text : String(term);
  if (!termText) return { content, count, matches };
  let pattern;
  try {
    const body = regex ? termText : termText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    pattern = new RegExp(wholeWord ? `\\b(?:${body})\\b` : body, matchCase ? 'gu' : 'giu');
  } catch {
    return { content, count, matches };
  }
  const replacing = replacement !== undefined;
  const activeId = content.activeTabId || content.tabs?.[0]?.id;
  const targetTabs = scope === 'current' ? content.tabs.filter(tab => tab.id === activeId) : content.tabs;

  function searchMatches(value) {
    const original = String(value ?? '');
    if (!original) return { original, matches: [] };
    const indexed = ignoreDiacritics ? normalizeMatchText(original) : { text: original, starts: null, ends: null };
    const found = [];
    for (const match of indexed.text.matchAll(pattern)) {
      if (!match[0].length) continue;
      const normalizedStart = match.index;
      const normalizedEnd = normalizedStart + match[0].length;
      const start = ignoreDiacritics ? indexed.starts[normalizedStart] : normalizedStart;
      const end = ignoreDiacritics ? indexed.ends[Math.max(0, normalizedEnd - 1)] : normalizedEnd;
      if (start === undefined || end === undefined || end <= start) continue;
      found.push({ start, end, replacement: regex ? expandRegexReplacement(match, replacement) : replacement, match });
    }
    return { original, matches: found };
  }
  function replaceMatched(value) {
    const { original, matches: found } = searchMatches(value);
    count += found.length;
    if (!replacing || !found.length) return original;
    let cursor = 0, out = '';
    for (const edit of found) {
      if (edit.start < cursor) continue;
      out += original.slice(cursor, edit.start) + edit.replacement;
      cursor = edit.end;
    }
    return out + original.slice(cursor);
  }
  function field(value) {
    if (!value) return value;
    if (!replacing) {
      const { matches: found } = searchMatches(value);
      count += found.length;
      return value;
    }
    return replaceMatched(value);
  }
  function richText(runs) {
    const text = runsText(runs);
    const { matches: found } = searchMatches(text);
    count += found.length;
    if (!replacing || !found.length) return runs;
    return applyTextEditsToRuns(runs, found);
  }
  function change(block) {
    if (block.runs) return { ...block, runs: richText(block.runs) };
    if (block.items) return { ...block, items: block.items.map(item => typeof item === 'string' ? field(item) : { ...item, text: field(item.text) }) };
    if (block.type === 'table') return { ...block, rows: block.rows.map(row => row.map(field)) };
    if (block.type === 'math') return { ...block, text: field(block.text) };
    if (block.type === 'code') return { ...block, code: field(block.code) };
    if (block.type === 'image') return { ...block, caption: field(block.caption), alt: field(block.alt) };
    if (block.type === 'bookmark') return { ...block, title: field(block.title), description: field(block.description) };
    if (block.type === 'signature') return { ...block, signer: field(block.signer), role: field(block.role), note: field(block.note) };
    if (block.type === 'chips') return { ...block, chips: block.chips.map(chip => ({ ...chip, label: field(chip.label), detail: field(chip.detail) })) };
    if (block.type === 'drawing') return { ...block, elements: normalizeDrawing(block).elements.map(element => element.kind === 'text' ? { ...element, text: field(element.text) } : element) };
    if (block.type === 'chart') {
      const chart = normalizeChart(block);
      const labelEdits = chart.labels.map(label => field(label));
      return { ...chart, id: block.id, labels: labelEdits, title: field(chart.title) };
    }
    return block;
  }
  const changedTabs = content.tabs.map(tab => ({
    ...tab,
    blocks: targetTabs.some(target => target.id === tab.id) ? (tab.blocks || []).map(block => {
      const previous = count;
      const updated = change(block);
      if (count === previous) return block;
      matches.add(block.id);
      return updated;
    }) : tab.blocks,
  }));
  if (!replacing || !count) return { content, count, matches };
  const next = { ...content, tabs: changedTabs };
  return { content: { ...content, tabs: next.tabs, blocks: activeDocumentTab(next).blocks }, count, matches };
}

export function blockLabel(block, limit = 90) {
  const text = blockPlainText(block).replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
}
export function activeDocumentTab(content) {
  const tabs = Array.isArray(content?.tabs) && content.tabs.length ? content.tabs : null;
  if (!tabs) return { id: 'tab-1', title: 'Tab 1', blocks: Array.isArray(content?.blocks) ? content.blocks : [] };
  return tabs.find(tab => tab.id === content?.activeTabId) || tabs[0];
}
export function paragraphStyleOf(block) {
  if (!block) return 'normal';
  if (['heading1', 'heading2', 'heading3'].includes(block.type)) return block.type;
  if (block.type === 'paragraph' && ['title', 'subtitle', 'heading4', 'heading5', 'heading6'].includes(block.paragraphStyle)) return block.paragraphStyle;
  return 'normal';
}
export function blockDirectionOf(block) {
  return block?.direction === 'rtl' ? 'rtl' : 'ltr';
}
export function applyBlockDirection(block, direction) {
  if (!block) return block;
  const next = { ...block, direction: direction === 'rtl' ? 'rtl' : 'ltr' };
  if (next.direction === 'rtl' && (!next.align || next.align === 'left')) next.align = 'right';
  else if (next.direction === 'ltr' && next.align === 'right') next.align = 'left';
  return next;
}
export function styleBlockType(styleId, block = {}) {
  if (['title', 'subtitle', 'heading4', 'heading5', 'heading6'].includes(styleId)) {
    return { ...block, type: 'paragraph', paragraphStyle: styleId };
  }
  const next = { ...block, type: ['heading1', 'heading2', 'heading3'].includes(styleId) ? styleId : 'paragraph' };
  delete next.paragraphStyle;
  return next;
}
function preferredHex(value, fallback = '#ffffff') {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
}
function normalizePageNumber(input) {
  const value = input && typeof input === 'object' ? input : {};
  return {
    enabled: value.enabled === true,
    position: ['header', 'footer'].includes(value.position) ? value.position : 'footer',
    align: ['left', 'center', 'right'].includes(value.align) ? value.align : 'center',
    showOnFirstPage: value.showOnFirstPage !== false,
    format: ['1', 'i', 'I', 'a', 'A'].includes(value.format) ? value.format : '1',
  };
}
function normalizeWatermark(input) {
  const value = input && typeof input === 'object' ? input : {};
  const opacity = Number(value.opacity);
  const rotation = Number(value.rotation);
  return {
    enabled: value.enabled === true && Boolean(String(value.text || '').trim()),
    text: String(value.text || '').slice(0, 80),
    opacity: Number.isFinite(opacity) ? Math.max(0.03, Math.min(0.5, opacity)) : 0.08,
    rotation: Number.isFinite(rotation) ? Math.max(-90, Math.min(90, rotation)) : -30,
    color: preferredHex(value.color, '#6e6e73'),
  };
}
function normalizePreferences(input) {
  const value = input && typeof input === 'object' ? input : {};
  return {
    smartQuotes: value.smartQuotes !== false,
    autoCapitalize: value.autoCapitalize !== false,
    detectLinks: value.detectLinks !== false,
  };
}
export const LINE_NUMBER_INTERVALS = [1, 2, 5, 10];
export function normalizeLineNumbers(input) {
  const value = input && typeof input === 'object' ? input : {};
  const every = Number(value.every);
  return {
    enabled: value.enabled === true,
    every: LINE_NUMBER_INTERVALS.includes(every) ? every : 1,
    restart: value.restart === 'page' ? 'page' : 'continuous',
  };
}
// Assign global or per-page line numbers from measured visual-line counts.
// Every visual line advances the counter; only multiples of `every` render a label.
export function sequenceLineNumbers(pageLineCounts, input) {
  const config = normalizeLineNumbers(input);
  const counts = Array.isArray(pageLineCounts) ? pageLineCounts : [];
  const pages = [];
  let counter = 0;
  for (const raw of counts) {
    const count = Math.max(0, Math.min(10000, Math.floor(Number(raw) || 0)));
    if (config.restart === 'page') counter = 0;
    const lines = [];
    for (let index = 0; index < count; index += 1) {
      counter += 1;
      const label = config.enabled && counter % config.every === 0 ? String(counter) : null;
      lines.push({ line: counter, label });
    }
    pages.push(lines);
  }
  return pages;
}
export function lineNumberLabelLeft(geometry, width = 30, gap = 8) {
  const margin = Math.max(0, Number(geometry?.margins?.left) || 0);
  const labelWidth = Math.max(12, Number(width) || 30);
  return Math.max(2, Math.round(margin - labelWidth - Math.max(0, Number(gap) || 0)));
}
// Cluster inline text fragments (Range client rects) into visual lines. Fragments
// on the same wrapped line overlap vertically even when they come from separate
// spans, links or formatting runs.
export function clusterLineRects(rects, tolerance = 0.5) {
  const ratio = Math.max(0.1, Math.min(0.95, Number(tolerance) || 0.5));
  const boxes = [];
  for (const rect of rects || []) {
    if (!rect) continue;
    const top = Number(rect.top);
    const rawHeight = Number(rect.height);
    const bottom = rect.bottom !== undefined && rect.bottom !== null ? Number(rect.bottom) : top + (Number.isFinite(rawHeight) ? rawHeight : 0);
    const left = Number(rect.left) || 0;
    const rawWidth = Number(rect.width);
    const right = rect.right !== undefined && rect.right !== null ? Number(rect.right) : left + (Number.isFinite(rawWidth) ? rawWidth : 0);
    if (![top, bottom, left, right].every(Number.isFinite)) continue;
    if (bottom <= top || right <= left) continue;
    boxes.push({ top, bottom, left, right });
  }
  boxes.sort((a, b) => a.top - b.top || a.left - b.left || a.right - b.right);
  const lines = [];
  for (const box of boxes) {
    let merged = false;
    for (let index = lines.length - 1; index >= Math.max(0, lines.length - 4); index -= 1) {
      const line = lines[index];
      const overlap = Math.min(line.bottom, box.bottom) - Math.max(line.top, box.top);
      const smaller = Math.min(line.bottom - line.top, box.bottom - box.top);
      if (smaller > 0 && overlap >= smaller * ratio) {
        line.top = Math.min(line.top, box.top);
        line.bottom = Math.max(line.bottom, box.bottom);
        line.left = Math.min(line.left, box.left);
        line.right = Math.max(line.right, box.right);
        merged = true;
        break;
      }
    }
    if (!merged) lines.push({ ...box });
  }
  return lines
    .map(line => ({ ...line, height: line.bottom - line.top, width: line.right - line.left }))
    .sort((a, b) => a.top - b.top || a.left - b.left);
}
function normalizeTextWidth(value) {
  return ['narrow', 'medium', 'wide', 'full'].includes(value) ? value : 'wide';
}
function normalizeCoverImage(input) {
  const value = input && typeof input === 'object' ? input : {};
  const itemId = typeof value.itemId === 'string' && /^[a-f0-9-]{36}$/i.test(value.itemId) ? value.itemId : null;
  const src = typeof value.src === 'string' && /^https?:\/\//i.test(value.src) ? value.src.slice(0, 2000) : '';
  const height = Number(value.height);
  const enabled = value.enabled === true && Boolean(itemId || src);
  const cover = {
    enabled,
    alt: typeof value.alt === 'string' ? value.alt.slice(0, 300) : '',
    height: Number.isFinite(height) ? Math.max(120, Math.min(420, Math.round(height))) : 220,
  };
  if (enabled) Object.assign(cover, { itemId, src });
  return cover;
}
function normalizeInlineSuggestions(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seen = new Set();
  for (const row of input.slice(0, 120)) {
    if (!row || typeof row !== 'object' || !row.id || !row.blockId || !Array.isArray(row.originalRuns) || !Array.isArray(row.proposedRuns)) continue;
    const id = String(row.id).slice(0, 80);
    if (seen.has(id)) continue;
    seen.add(id);
    const originalRuns = row.originalRuns.filter(run => run && typeof run === 'object' && typeof run.text === 'string').slice(0, 500);
    const proposedRuns = row.proposedRuns.filter(run => run && typeof run === 'object' && typeof run.text === 'string').slice(0, 500);
    out.push({
      id, blockId: String(row.blockId).slice(0, 120),
      originalRuns, proposedRuns,
      authorUid: typeof row.authorUid === 'string' ? row.authorUid.slice(0, 128) : '',
      authorEmail: typeof row.authorEmail === 'string' ? row.authorEmail.slice(0, 254) : '',
      createdAt: typeof row.createdAt === 'string' && Number.isFinite(Date.parse(row.createdAt)) ? row.createdAt : new Date().toISOString(),
    });
  }
  return out;
}
function normalizeFootnotes(input) {
  if (!Array.isArray(input)) return [];
  return input.filter(row => row && typeof row.id === 'string' && typeof row.text === 'string')
    .slice(0, 100).map(row => ({ id: row.id.slice(0, 80), text: row.text.slice(0, 2000) }));
}
function normalizeNamedVersions(input) {
  const value = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const out = {};
  for (const [key, name] of Object.entries(value)) {
    if (!/^[0-9]{1,7}$/.test(key) || typeof name !== 'string' || !name.trim()) continue;
    out[key] = name.trim().slice(0, 120);
  }
  return out;
}
export function normalizeDocumentContent(input) {
  const content = input && typeof input === 'object' ? JSON.parse(JSON.stringify(input)) : {};
  const sourceBlocks = Array.isArray(content.blocks) ? content.blocks.map(readDocumentVisual) : [];
  let tabs = Array.isArray(content.tabs) ? content.tabs.filter(tab => tab && typeof tab === 'object').map(tab => ({
    id: String(tab.id || uid()),
    title: String(tab.title || 'Tab 1'),
    icon: typeof tab.icon === 'string' ? tab.icon : '',
    ...(typeof tab.parentId === 'string' && tab.parentId && tab.parentId.length <= 100 ? { parentId: tab.parentId } : {}),
    ...(tab.showOutline === false ? { showOutline: false } : {}),
    blocks: Array.isArray(tab.blocks) ? tab.blocks.map(readDocumentVisual) : [],
  })) : [];
  const tabIds = new Set(tabs.map(tab => tab.id));
  tabs = tabs.map(tab => {
    if (!tab.parentId) return tab;
    if (tab.parentId === tab.id || !tabIds.has(tab.parentId)) { const cleaned = { ...tab }; delete cleaned.parentId; return cleaned; }
    return tab;
  });
  if (!tabs.length) tabs = [{ id: uid(), title: 'Tab 1', blocks: sourceBlocks }];
  let activeTabId = content.activeTabId && tabs.some(tab => tab.id === content.activeTabId) ? content.activeTabId : tabs[0].id;
  const active = tabs.find(tab => tab.id === activeTabId) || tabs[0];
  const custom = content.customMargins && typeof content.customMargins === 'object' ? content.customMargins : {};
  const customMargins = {
    top: Math.max(24, Math.min(200, Number(custom.top) || MARGIN_PX.normal.top)),
    right: Math.max(24, Math.min(200, Number(custom.right) || MARGIN_PX.normal.right)),
    bottom: Math.max(24, Math.min(200, Number(custom.bottom) || MARGIN_PX.normal.bottom)),
    left: Math.max(24, Math.min(200, Number(custom.left) || MARGIN_PX.normal.left)),
  };
  return {
    ...content,
    title: content.title || '',
    header: String(content.header || '').slice(0, 2000),
    footer: String(content.footer || '').slice(0, 2000),
    margins: ['narrow', 'normal', 'wide'].includes(content.margins) ? content.margins : 'normal',
    customMargins: content.customMargins ? customMargins : undefined,
    pageless: content.pageless === true,
    orientation: content.orientation === 'landscape' ? 'landscape' : 'portrait',
    paperSize: Object.prototype.hasOwnProperty.call(PAGE_SIZES, content.paperSize) ? content.paperSize : 'A4',
    pageColor: preferredHex(content.pageColor, '#ffffff'),
    pageNumberConfig: normalizePageNumber(content.pageNumberConfig),
    watermark: normalizeWatermark(content.watermark),
    differentFirstPage: content.differentFirstPage === true,
    columns: [1, 2, 3].includes(Number(content.columns)) ? Number(content.columns) : 1,
    columnGap: Number.isFinite(Number(content.columnGap)) ? Math.max(12, Math.min(96, Math.round(Number(content.columnGap)))) : 36,
    columnLine: content.columnLine === true,
    textWidth: normalizeTextWidth(content.textWidth),
    coverImage: normalizeCoverImage(content.coverImage),
    inlineSuggestions: normalizeInlineSuggestions(content.inlineSuggestions),
    footnotes: normalizeFootnotes(content.footnotes),
    namedVersions: normalizeNamedVersions(content.namedVersions),
    docPreferences: normalizePreferences(content.docPreferences),
    lineNumbers: normalizeLineNumbers(content.lineNumbers),
    language: typeof content.language === 'string' && content.language.length <= 16 ? content.language : 'en',
    tabs,
    activeTabId,
    blocks: active.blocks,
    reusableBlocks: Array.isArray(content.reusableBlocks) ? content.reusableBlocks.filter(row => row && row.id && Array.isArray(row.blocks)).map(row => ({ ...row, blocks: row.blocks.map(readDocumentVisual) })) : [],
  };
}
export function contentWithActiveBlocks(content, nextBlocks) {
  const current = content;
  const activeId = current.activeTabId || current.tabs?.[0]?.id;
  const tabs = (current.tabs || []).map(tab => tab.id === activeId ? { ...tab, blocks: nextBlocks } : tab);
  return { ...current, tabs, blocks: nextBlocks, activeTabId: activeId };
}
export function isDocumentBlank(content, tab = activeDocumentTab(content)) {
  const blocks = tab.blocks || [];
  if (!blocks.length) return true;
  return blocks.length === 1 && blocks[0].type === 'paragraph' && !blockPlainText(blocks[0]).trim() && !isTocBlock(blocks[0]);
}

export function documentStats(content, tab = null) {
  const target = tab || activeDocumentTab(content || {});
  const blocks = target?.blocks || [];
  let words = 0, chars = 0, charsNoSpaces = 0, listItems = 0, tableCells = 0;
  function countText(value) {
    const text = String(value || '');
    chars += text.length;
    charsNoSpaces += text.replace(/\s/g, '').length;
    const found = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu);
    if (found) words += found.length;
  }
  for (const block of blocks) {
    if (!block) continue;
    if (block.runs) countText(runsText(block.runs));
    else if (block.type === 'code') countText(block.code || '');
    else if (block.type === 'table') { tableCells += (block.rows || []).reduce((sum, row) => sum + row.length, 0); for (const row of block.rows || []) for (const cell of row) countText(cell); }
    else if (Array.isArray(block.items)) { listItems += block.items.length; for (const item of block.items) countText(typeof item === 'string' ? item : item.text); }
    else if (block.type === 'math') countText(block.text || '');
    else if (block.type === 'chips') for (const chip of block.chips || []) countText(chip.label || '');
    else if (block.type === 'bookmark') { countText(block.title || ''); countText(block.description || ''); }
    else if (block.type === 'signature') { countText(block.signer || ''); countText(block.role || ''); countText(block.note || ''); }
    else if (block.type === 'image') countText(block.caption || block.alt || '');
    else if (block.type === 'drawing' || block.type === 'chart') countText(blockPlainText(block));
  }
  const headings = blocks.filter(block => ['heading1', 'heading2', 'heading3'].includes(block.type) || ['title', 'subtitle', 'heading4', 'heading5', 'heading6'].includes(block.paragraphStyle)).length;
  const pages = Math.max(1, Math.ceil(words / 520) + Math.floor(blocks.filter(block => block.type === 'pageBreak').length));
  return { words, chars, charsNoSpaces, pages, blocks: blocks.length, listItems, tableCells, headings, readMinutes: Math.max(1, Math.ceil(words / 220)) };
}

export function extractFootnotes(blocks) {
  const out = [];
  const seen = new Set();
  for (const block of blocks || []) {
    for (const run of block.runs || []) {
      if (run.footnoteId && !seen.has(run.footnoteId)) {
        seen.add(run.footnoteId);
        out.push({ id: run.footnoteId, text: run.footnoteText || '', blockId: block.id });
      }
    }
  }
  return out;
}
export function collectDocumentOutline(blocks) {
  return (blocks || []).map((block, index) => ({ block, index }))
    .filter(({ block }) => ['heading1', 'heading2', 'heading3'].includes(block.type) || ['title', 'subtitle', 'heading4', 'heading5', 'heading6'].includes(block.paragraphStyle))
    .map(({ block, index }) => ({ block, index, level: paragraphStyleOf(block), label: blockLabel(block, 90) }));
}

function estimateLines(text, width, fontSize = 17) {
  const charsPerLine = Math.max(12, Math.floor(width / (fontSize * 0.52)));
  return String(text || '').split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
}
export function pageGeometry(content) {
  const base = PAGE_SIZES[content?.paperSize] || PAGE_SIZES.A4;
  const landscape = content?.orientation === 'landscape';
  const width = landscape ? base.height : base.width;
  const height = landscape ? base.width : base.height;
  const margins = content?.customMargins || MARGIN_PX[content?.margins] || MARGIN_PX.normal;
  return { width, height, margins, contentWidth: width - margins.left - margins.right, contentHeight: height - margins.top - margins.bottom - 36 };
}
export const IMAGE_WRAPS = ['inline', 'left', 'right', 'break'];
export const IMAGE_BORDER_STYLES = ['solid', 'dashed', 'dotted', 'double'];
export const IMAGE_RECOLOR_PRESETS = [
  { id: 'none', label: 'No recolour', filter: '' },
  { id: 'light1', label: 'Light 1', filter: 'brightness(1.12) saturate(0.88)' },
  { id: 'light2', label: 'Light 2', filter: 'brightness(1.26) saturate(0.72)' },
  { id: 'light3', label: 'Light 3', filter: 'brightness(1.42) saturate(0.55)' },
  { id: 'dark1', label: 'Dark 1', filter: 'brightness(0.86) saturate(1.12)' },
  { id: 'dark2', label: 'Dark 2', filter: 'brightness(0.7) saturate(1.22)' },
  { id: 'dark3', label: 'Dark 3', filter: 'brightness(0.54) saturate(1.32)' },
];
export function normalizeImageRecolor(value) {
  const id = String(value || 'none').toLowerCase();
  return IMAGE_RECOLOR_PRESETS.some(preset => preset.id === id) ? id : 'none';
}
export function imageRecolorCss(value) {
  const preset = IMAGE_RECOLOR_PRESETS.find(row => row.id === normalizeImageRecolor(value));
  return preset ? preset.filter : '';
}
export function normalizeImageBorderStyle(value) {
  return IMAGE_BORDER_STYLES.includes(value) ? value : 'solid';
}
export function imageBorderCss(block = {}) {
  const width = Math.max(0, Math.min(12, Number(block.borderWidth) || 0));
  if (!width) return '';
  const color = typeof block.borderColor === 'string' && /^#[0-9a-f]{3,6}$/i.test(block.borderColor) ? block.borderColor : '#dadce0';
  return `${width}px ${normalizeImageBorderStyle(block.borderStyle)} ${color}`;
}
export const IMAGE_CROP_MAX = 45;
export const IMAGE_CROP_MAX_TOTAL = 88;
export function imageWrapOf(block = {}) {
  const wrap = String(block?.wrap || 'inline');
  return IMAGE_WRAPS.includes(wrap) ? wrap : 'inline';
}
// Crop values are percentages of the natural image on each edge. Each side is
// capped at 45% and opposite pairs are bounded so at least 12% of each axis
// always remains visible.
export function normalizeImageCrop(input) {
  const value = input && typeof input === 'object' ? input : {};
  const side = raw => {
    const number = Number(raw);
    return Number.isFinite(number) ? Math.max(0, Math.min(IMAGE_CROP_MAX, Math.round(number))) : 0;
  };
  let top = side(value.top), right = side(value.right), bottom = side(value.bottom), left = side(value.left);
  const limitPair = (first, second) => {
    const total = first + second;
    if (total <= IMAGE_CROP_MAX_TOTAL) return [first, second];
    const scale = IMAGE_CROP_MAX_TOTAL / total;
    return [Math.min(IMAGE_CROP_MAX, Math.floor(first * scale)), Math.min(IMAGE_CROP_MAX, Math.floor(second * scale))];
  };
  [left, right] = limitPair(left, right);
  [top, bottom] = limitPair(top, bottom);
  return { top, right, bottom, left };
}
export function imageCropOf(block = {}) {
  return normalizeImageCrop(block?.crop);
}
export function imageHasCrop(block = {}) {
  const crop = imageCropOf(block);
  return crop.top > 0 || crop.right > 0 || crop.bottom > 0 || crop.left > 0;
}
export function imageCropInset(block = {}) {
  if (!imageHasCrop(block)) return '';
  const { top, right, bottom, left } = imageCropOf(block);
  return `inset(${top}% ${right}% ${bottom}% ${left}%)`;
}
export function imageCropFactors(block = {}) {
  const crop = imageCropOf(block);
  return { x: 1 - (crop.left + crop.right) / 100, y: 1 - (crop.top + crop.bottom) / 100 };
}
export function imageDisplayWidth(block = {}, options = {}) {
  const base = options.fill ? 100 : Math.max(10, Math.min(100, Number(block.width) || 100));
  return Math.max(2, Math.round(base * imageCropFactors(block).x * 100) / 100);
}
export function imageStageStyle(block = {}, options = {}) {
  return { width: `${imageDisplayWidth(block, options)}%` };
}
export function normalizeImageRotation(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(-180, Math.min(180, Math.round(number)));
}
export function imageDragOffset(start = {}, deltaX = 0, deltaY = 0) {
  const base = imageAdjustmentsOf({ offsetX: start.offsetX, offsetY: start.offsetY });
  const dx = Number(deltaX), dy = Number(deltaY);
  const next = imageAdjustmentsOf({
    offsetX: base.offsetX + (Number.isFinite(dx) ? dx : 0),
    offsetY: base.offsetY + (Number.isFinite(dy) ? dy : 0),
  });
  return { offsetX: next.offsetX, offsetY: next.offsetY };
}
export function imageRotationFromPointer(startRotation, startPointerDeg, currentPointerDeg) {
  const start = normalizeImageRotation(startRotation);
  const from = Number(startPointerDeg), to = Number(currentPointerDeg);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return start;
  let delta = (to - from) % 360;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return normalizeImageRotation(start + delta);
}
export function imageAdjustmentsOf(block = {}) {
  const bounded = (value, fallback, min, max) => {
    if (value === undefined || value === null || value === '') return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
  };
  return {
    brightness: bounded(block.brightness, 100, 0, 200),
    contrast: bounded(block.contrast, 100, 0, 200),
    saturation: bounded(block.saturation, 100, 0, 200),
    offsetX: bounded(block.offsetX, 0, -200, 200),
    offsetY: bounded(block.offsetY, 0, -200, 200),
  };
}
export function imageFilterCss(block = {}) {
  const { brightness, contrast, saturation } = imageAdjustmentsOf(block);
  const filters = [];
  if (brightness !== 100) filters.push(`brightness(${brightness}%)`);
  if (contrast !== 100) filters.push(`contrast(${contrast}%)`);
  if (saturation !== 100) filters.push(`saturate(${saturation}%)`);
  const recolor = imageRecolorCss(block.recolor);
  if (recolor) filters.push(recolor);
  return filters.join(' ');
}
export function imageTransformCss(block = {}) {
  const transforms = [];
  const rotation = Number(block.rotation) || 0;
  if (rotation) transforms.push(`rotate(${rotation}deg)`);
  const { offsetX, offsetY } = imageAdjustmentsOf(block);
  if (offsetX || offsetY) transforms.push(`translate(${offsetX}px, ${offsetY}px)`);
  return transforms.join(' ');
}
export function imageWrapStyle(block = {}) {
  const wrap = imageWrapOf(block);
  if (wrap !== 'left' && wrap !== 'right') return {};
  return { width: `${Math.max(20, Math.min(65, Number(block.width) || 100))}%` };
}
export function imageBlockStyle(block = {}, options = {}) {
  const style = { width: `${imageDisplayWidth(block, options)}%` };
  // object-view-box changes the replaced element's natural aspect ratio to
  // the trimmed view box, so the image shrinks to the cropped frame with no
  // letterboxing or empty layout space.
  if (imageHasCrop(block)) style.objectViewBox = imageCropInset(block);
  const transform = imageTransformCss(block);
  if (transform) style.transform = transform;
  const border = imageBorderCss(block);
  if (border) style.border = border;
  if (block.opacity !== undefined && Number.isFinite(Number(block.opacity))) style.opacity = Math.max(0.1, Math.min(1, Number(block.opacity)));
  const filter = imageFilterCss(block);
  if (filter) style.filter = filter;
  return style;
}
export const TABLE_BORDER_STYLES = ['solid', 'dashed', 'dotted', 'double'];
export const TABLE_BORDER_SIDES = ['top', 'right', 'bottom', 'left', 'insideH', 'insideV'];
export const TABLE_STYLE_DEFAULTS = { borderColor: '#c4c7c5', borderWidth: 1, borderStyle: 'solid', cellBackground: '#ffffff', headerBackground: '#f1f3f4', headerColor: '#1f1f1f', cellPadding: 8, verticalAlign: 'top', borders: {} };
function tableBorderColor(value, fallback) {
  return typeof value === 'string' && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(value) ? value.toLowerCase() : fallback;
}
function normalizeTableBorderSide(input, fallback) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const widthNumber = Number(input.width);
  const width = Number.isFinite(widthNumber) ? Math.max(0, Math.min(12, Math.round(widthNumber))) : fallback.width;
  const style = TABLE_BORDER_STYLES.includes(input.style) ? input.style : fallback.style;
  const color = tableBorderColor(input.color, fallback.color);
  return { width, style, color };
}
export function normalizeTableBorders(input, tableStyle = TABLE_STYLE_DEFAULTS) {
  const fallback = {
    width: tableStyle?.borderWidth ?? 1,
    style: TABLE_BORDER_STYLES.includes(tableStyle?.borderStyle) ? tableStyle.borderStyle : 'solid',
    color: tableBorderColor(tableStyle?.borderColor, TABLE_STYLE_DEFAULTS.borderColor),
  };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const out = {};
  for (const side of TABLE_BORDER_SIDES) {
    const clean = normalizeTableBorderSide(input[side], fallback);
    if (clean) out[side] = clean;
  }
  return out;
}
export function tableStyleOf(block) {
  const raw = block?.tableStyle && typeof block.tableStyle === 'object' ? block.tableStyle : {};
  const borderColor = tableBorderColor(raw.borderColor, TABLE_STYLE_DEFAULTS.borderColor);
  const borderWidth = Math.max(0, Math.min(12, Number.isFinite(Number(raw.borderWidth)) ? Number(raw.borderWidth) : 1));
  const borderStyle = TABLE_BORDER_STYLES.includes(raw.borderStyle) ? raw.borderStyle : 'solid';
  return {
    borderColor,
    borderWidth,
    borderStyle,
    cellBackground: tableBorderColor(raw.cellBackground, TABLE_STYLE_DEFAULTS.cellBackground),
    headerBackground: tableBorderColor(raw.headerBackground, TABLE_STYLE_DEFAULTS.headerBackground),
    headerColor: tableBorderColor(raw.headerColor, TABLE_STYLE_DEFAULTS.headerColor),
    cellPadding: Math.max(0, Math.min(24, Number.isFinite(Number(raw.cellPadding)) ? Number(raw.cellPadding) : 8)),
    verticalAlign: ['top', 'middle', 'bottom'].includes(raw.verticalAlign) ? raw.verticalAlign : 'top',
    borders: normalizeTableBorders(raw.borders, { borderWidth, borderStyle, borderColor }),
  };
}
export function tableBorderForSide(style, side) {
  const fallback = { width: style?.borderWidth ?? 1, style: style?.borderStyle || 'solid', color: style?.borderColor || TABLE_STYLE_DEFAULTS.borderColor };
  return style?.borders?.[side] || fallback;
}
export function tableCellBorderStyle(block, cell, tableStyle = tableStyleOf(block), cellStyle = null) {
  if (!cell) return {};
  const style = cellStyle || tableCellStyleAt(block, cell.r, cell.c);
  const rowCount = Array.isArray(block?.rows) ? block.rows.length : 0;
  const colCount = Array.isArray(block?.rows?.[0]) ? block.rows[0].length : 0;
  const sideKeys = {
    top: cell.r <= 0 ? 'top' : 'insideH',
    bottom: cell.r + (cell.rowSpan || 1) >= rowCount ? 'bottom' : 'insideH',
    left: cell.c <= 0 ? 'left' : 'insideV',
    right: cell.c + (cell.colSpan || 1) >= colCount ? 'right' : 'insideV',
  };
  const css = {};
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const override = style?.borderSides?.[side];
    if (override) {
      const width = override.width !== undefined ? override.width : (style.borderWidth ?? tableStyle.borderWidth);
      const lineStyle = override.style || style.borderStyle || tableStyle.borderStyle || 'solid';
      const color = override.color || style.borderColor || tableStyle.borderColor || TABLE_STYLE_DEFAULTS.borderColor;
      css[`border${side[0].toUpperCase()}${side.slice(1)}`] = width > 0 ? `${width}px ${lineStyle} ${color}` : '0';
      continue;
    }
    if (style?.borderWidth !== undefined || style?.borderColor || style?.borderStyle) {
      const width = style.borderWidth !== undefined ? style.borderWidth : tableStyle.borderWidth;
      const lineStyle = style.borderStyle || tableStyle.borderStyle || 'solid';
      const color = style.borderColor || tableStyle.borderColor || TABLE_STYLE_DEFAULTS.borderColor;
      css[`border${side[0].toUpperCase()}${side.slice(1)}`] = width > 0 ? `${width}px ${lineStyle} ${color}` : '0';
      continue;
    }
    const border = tableBorderForSide(tableStyle, sideKeys[side]);
    css[`border${side[0].toUpperCase()}${side.slice(1)}`] = border.width > 0 ? `${border.width}px ${border.style} ${border.color}` : '0';
  }
  return css;
}
export function hasPerSideTableBorders(block, tableStyle = tableStyleOf(block), cellStyles = null) {
  if (Object.keys(tableStyle.borders || {}).length) return true;
  const styles = cellStyles || normalizeTableCellStyles(block);
  return Object.values(styles).some(style => style && style.borderSides && Object.keys(style.borderSides).length);
}
export function distributeTableColumns(block, range = null) {
  const rows = Array.isArray(block?.rows) ? block.rows : [];
  const colCount = rows[0]?.length || 0;
  if (colCount < 2) return block;
  const widths = tableColWidths(block).slice();
  const c1 = range ? Math.max(0, Math.min(colCount - 1, Math.floor(Math.min(range.c1 ?? 0, range.c2 ?? 0)))) : 0;
  const c2 = range ? Math.max(0, Math.min(colCount - 1, Math.floor(Math.max(range.c1 ?? 0, range.c2 ?? 0)))) : colCount - 1;
  if (c2 <= c1) return block;
  const total = widths.slice(c1, c2 + 1).reduce((sum, width) => sum + width, 0);
  const each = total / (c2 - c1 + 1);
  for (let index = c1; index <= c2; index += 1) widths[index] = each;
  return { ...block, colWidths: normalizeTableColWidths(widths, colCount) };
}
export function distributeTableRows(block, range = null) {
  const rows = Array.isArray(block?.rows) ? block.rows : [];
  const rowCount = rows.length;
  if (rowCount < 2) return block;
  const heights = tableRowHeights(block).slice();
  const r1 = range ? Math.max(0, Math.min(rowCount - 1, Math.floor(Math.min(range.r1 ?? 0, range.r2 ?? 0)))) : 0;
  const r2 = range ? Math.max(0, Math.min(rowCount - 1, Math.floor(Math.max(range.r1 ?? 0, range.r2 ?? 0)))) : rowCount - 1;
  if (r2 <= r1) return block;
  const target = heights.slice(r1, r2 + 1);
  const explicit = target.filter(height => height > 0);
  const each = explicit.length ? Math.round(explicit.reduce((sum, height) => sum + height, 0) / explicit.length) : 64;
  for (let index = r1; index <= r2; index += 1) heights[index] = Math.max(TABLE_ROW_MIN_PX, Math.min(TABLE_ROW_MAX_PX, each));
  return { ...block, rowHeights: normalizeTableRowHeights(heights, rowCount) };
}
export const TABLE_COL_MIN_PERCENT = 5;
export const TABLE_ROW_MIN_PX = 40;
export const TABLE_ROW_MAX_PX = 1200;
export const TABLE_CELL_STYLE_KEYS = ['backgroundColor', 'textColor', 'bold', 'italic', 'align', 'verticalAlign', 'borderColor', 'borderWidth', 'borderStyle', 'borderSides'];
// Normalize column widths to positive percentages summing to 100. Accepts a
// block ({ rows, colWidths }) or a raw array of relative weights.
export function normalizeTableColWidths(input, colCount = null) {
  const isBlock = Boolean(input && typeof input === 'object' && !Array.isArray(input));
  const rows = isBlock && Array.isArray(input.rows) ? input.rows : null;
  const explicit = colCount === null || colCount === undefined ? (rows ? (rows[0]?.length || 0) : (Array.isArray(input) ? input.length : 0)) : colCount;
  const count = Math.max(0, Math.floor(Number(explicit) || 0));
  if (!count) return [];
  const source = Array.isArray(input) ? input : (isBlock ? input.colWidths : null);
  const values = Array.isArray(source) ? source : [];
  const weights = [];
  let validSum = 0, validCount = 0;
  for (let index = 0; index < count; index += 1) {
    const number = Number(values[index]);
    if (Number.isFinite(number) && number > 0) { weights.push(number); validSum += number; validCount += 1; }
    else weights.push(null);
  }
  const fallback = validCount ? validSum / validCount : 1;
  const filled = weights.map(weight => (weight === null ? fallback : weight));
  const total = filled.reduce((sum, weight) => sum + weight, 0) || 1;
  const out = filled.map(weight => Math.round((weight / total) * 1000) / 10);
  for (let index = 0; index < out.length; index += 1) {
    if (out[index] > 0) continue;
    out[index] = 0.1;
    let maxIndex = 0;
    for (let scan = 1; scan < out.length; scan += 1) if (out[scan] > out[maxIndex]) maxIndex = scan;
    if (maxIndex !== index) out[maxIndex] = Math.round((out[maxIndex] - 0.1) * 10) / 10;
  }
  const sum = out.reduce((acc, value) => acc + value, 0);
  const diff = Math.round((100 - sum) * 10) / 10;
  if (diff) {
    let maxIndex = 0;
    for (let scan = 1; scan < out.length; scan += 1) if (out[scan] > out[maxIndex]) maxIndex = scan;
    out[maxIndex] = Math.round((out[maxIndex] + diff) * 10) / 10;
  }
  return out;
}
export function tableColWidths(block) {
  const colCount = Array.isArray(block?.rows?.[0]) ? block.rows[0].length : 0;
  return normalizeTableColWidths(block, colCount);
}
export function normalizeTableRowHeights(input, rowCount = null) {
  const isBlock = Boolean(input && typeof input === 'object' && !Array.isArray(input));
  const rows = isBlock && Array.isArray(input.rows) ? input.rows : null;
  const explicit = rowCount === null || rowCount === undefined ? (rows ? rows.length : (Array.isArray(input) ? input.length : 0)) : rowCount;
  const count = Math.max(0, Math.floor(Number(explicit) || 0));
  if (!count) return [];
  const source = Array.isArray(input) ? input : (isBlock ? input.rowHeights : null);
  const values = Array.isArray(source) ? source : [];
  const out = [];
  for (let index = 0; index < count; index += 1) {
    const number = Number(values[index]);
    out.push(Number.isFinite(number) && number > 0 ? Math.max(TABLE_ROW_MIN_PX, Math.min(TABLE_ROW_MAX_PX, Math.round(number))) : 0);
  }
  return out;
}
export function tableRowHeights(block) {
  return normalizeTableRowHeights(block, Array.isArray(block?.rows) ? block.rows.length : 0);
}
// Drag a border between colIndex and colIndex + 1 while keeping the total
// width unchanged and both columns at least 5%.
export function resizeTableColumn(block, colIndex, deltaPct) {
  const widths = tableColWidths(block);
  const index = Math.floor(Number(colIndex));
  if (widths.length < 2 || !Number.isInteger(index) || index < 0 || index >= widths.length - 1) return block;
  const delta = Number(deltaPct);
  if (!Number.isFinite(delta)) return block;
  const pairTotal = widths[index] + widths[index + 1];
  const edge = Math.min(TABLE_COL_MIN_PERCENT, pairTotal / 2);
  const lo = Math.min(widths[index], edge);
  const hi = Math.max(widths[index], pairTotal - edge);
  const nextLeft = Math.max(lo, Math.min(hi, widths[index] + delta));
  const next = widths.slice();
  next[index] = nextLeft;
  next[index + 1] = pairTotal - nextLeft;
  return { ...block, colWidths: normalizeTableColWidths(next, widths.length) };
}
export function resetTableColumnWidths(block) {
  const next = { ...block };
  delete next.colWidths;
  return next;
}
export function setTableRowHeight(block, rowIndex, height) {
  const heights = tableRowHeights(block);
  const index = Math.floor(Number(rowIndex));
  if (!Number.isInteger(index) || index < 0 || index >= heights.length) return block;
  const number = Number(height);
  heights[index] = Number.isFinite(number) && number > 0 ? Math.max(TABLE_ROW_MIN_PX, Math.min(TABLE_ROW_MAX_PX, Math.round(number))) : 0;
  const next = { ...block };
  if (heights.some(Boolean)) next.rowHeights = heights;
  else delete next.rowHeights;
  return next;
}
export function resetTableRowHeight(block, rowIndex) {
  return setTableRowHeight(block, rowIndex, 0);
}
function tableHexColor(value) {
  if (typeof value !== 'string') return '';
  const input = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(input)) return input.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(input)) return ('#' + input.slice(1).split('').map(ch => ch + ch).join('')).toLowerCase();
  return '';
}
function normalizeTableCellStyle(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out = {};
  const background = tableHexColor(input.backgroundColor); if (background) out.backgroundColor = background;
  const textColor = tableHexColor(input.textColor); if (textColor) out.textColor = textColor;
  if (typeof input.bold === 'boolean') out.bold = input.bold;
  if (typeof input.italic === 'boolean') out.italic = input.italic;
  if (['left', 'center', 'right'].includes(input.align)) out.align = input.align;
  if (['top', 'middle', 'bottom'].includes(input.verticalAlign)) out.verticalAlign = input.verticalAlign;
  const borderColor = tableHexColor(input.borderColor); if (borderColor) out.borderColor = borderColor;
  if (input.borderWidth !== undefined && input.borderWidth !== null && input.borderWidth !== '') {
    const width = Number(input.borderWidth);
    if (Number.isFinite(width)) out.borderWidth = Math.max(0, Math.min(12, Math.round(width)));
  }
  if (TABLE_BORDER_STYLES.includes(input.borderStyle)) out.borderStyle = input.borderStyle;
  if (input.borderSides && typeof input.borderSides === 'object' && !Array.isArray(input.borderSides)) {
    const sides = {};
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const raw = input.borderSides[side];
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const clean = {};
      if (raw.width !== undefined && raw.width !== null && raw.width !== '') {
        const width = Number(raw.width);
        if (Number.isFinite(width)) clean.width = Math.max(0, Math.min(12, Math.round(width)));
      }
      if (TABLE_BORDER_STYLES.includes(raw.style)) clean.style = raw.style;
      const color = tableHexColor(raw.color); if (color) clean.color = color;
      if (Object.keys(clean).length) sides[side] = clean;
    }
    if (Object.keys(sides).length) out.borderSides = sides;
  }
  return Object.keys(out).length ? out : null;
}
function withNormalizedCellStyles(block, map) {
  const next = { ...block };
  if (map && Object.keys(map).length) next.cellStyles = map;
  else delete next.cellStyles;
  return next;
}
// cellStyles is keyed by anchor cell "r:c". Covered cells of a merged range
// resolve to their merge anchor exactly like merges themselves.
export function normalizeTableCellStyles(block) {
  const rows = Array.isArray(block?.rows) ? block.rows : [];
  const rowCount = rows.length, colCount = rows[0]?.length || 0;
  if (!rowCount || !colCount) return {};
  const merges = normalizeTableMerges(block);
  const raw = block?.cellStyles && typeof block.cellStyles === 'object' && !Array.isArray(block.cellStyles) ? block.cellStyles : {};
  const collected = {};
  const entries = [];
  for (const [key, style] of Object.entries(raw)) {
    const match = /^(\d+):(\d+)$/.exec(key);
    if (!match) continue;
    const r = Number(match[1]), c = Number(match[2]);
    if (r < 0 || c < 0 || r >= rowCount || c >= colCount) continue;
    const clean = normalizeTableCellStyle(style);
    if (!clean) continue;
    const merge = tableMergeAt(merges, r, c);
    const anchorR = merge ? merge.r : r, anchorC = merge ? merge.c : c;
    entries.push({ r: anchorR, c: anchorC, key: anchorR + ':' + anchorC, clean });
  }
  entries.sort((a, b) => a.r - b.r || a.c - b.c);
  for (const entry of entries) collected[entry.key] = { ...(collected[entry.key] || {}), ...entry.clean };
  const out = {};
  for (const key of Object.keys(collected).sort((a, b) => {
    const [ar, ac] = a.split(':').map(Number), [br, bc] = b.split(':').map(Number);
    return ar - br || ac - bc;
  })) out[key] = collected[key];
  return out;
}
function tableRangeAnchors(block, range) {
  const rows = Array.isArray(block?.rows) ? block.rows : [];
  const rowCount = rows.length, colCount = rows[0]?.length || 0;
  if (!rowCount || !colCount || !range || typeof range !== 'object') return null;
  const r1 = Math.floor(Number(range.r1)), r2 = Math.floor(Number(range.r2));
  const c1 = Math.floor(Number(range.c1)), c2 = Math.floor(Number(range.c2));
  if (![r1, r2, c1, c2].every(Number.isFinite)) return null;
  const top = Math.max(0, Math.min(rowCount - 1, Math.min(r1, r2)));
  const bottom = Math.max(0, Math.min(rowCount - 1, Math.max(r1, r2)));
  const left = Math.max(0, Math.min(colCount - 1, Math.min(c1, c2)));
  const right = Math.max(0, Math.min(colCount - 1, Math.max(c1, c2)));
  const merges = normalizeTableMerges(block);
  const keys = new Set();
  for (let r = top; r <= bottom; r += 1) for (let c = left; c <= right; c += 1) {
    const merge = tableMergeAt(merges, r, c);
    keys.add((merge ? merge.r : r) + ':' + (merge ? merge.c : c));
  }
  return { range: { r1: top, r2: bottom, c1: left, c2: right }, keys: [...keys] };
}
export function tableCellStyleAt(block, row, col) {
  const r = Math.floor(Number(row)), c = Math.floor(Number(col));
  if (!Number.isFinite(r) || !Number.isFinite(c)) return {};
  const merges = normalizeTableMerges(block);
  const merge = tableMergeAt(merges, r, c);
  const key = (merge ? merge.r : r) + ':' + (merge ? merge.c : c);
  return { ...(normalizeTableCellStyles(block)[key] || {}) };
}
// Apply a patch to every anchor cell intersecting the selected range. Passing
// null/'' removes that property; false is kept as an explicit override.
export function applyTableCellStyle(block, range, patch) {
  const resolved = tableRangeAnchors(block, range);
  if (!resolved || !patch || typeof patch !== 'object') return block;
  const map = normalizeTableCellStyles(block);
  for (const key of resolved.keys) {
    const current = { ...(map[key] || {}) };
    for (const field of TABLE_CELL_STYLE_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
      const value = patch[field];
      if (value === undefined || value === null || value === '') { delete current[field]; continue; }
      if (field === 'bold' || field === 'italic') {
        if (typeof value === 'boolean') current[field] = value; else delete current[field];
        continue;
      }
      if (field === 'backgroundColor' || field === 'textColor' || field === 'borderColor') {
        const hex = tableHexColor(value);
        if (hex) current[field] = hex; else delete current[field];
        continue;
      }
      if (field === 'align') {
        if (['left', 'center', 'right'].includes(value)) current[field] = value; else delete current[field];
        continue;
      }
      if (field === 'verticalAlign') {
        if (['top', 'middle', 'bottom'].includes(value)) current[field] = value; else delete current[field];
        continue;
      }
      if (field === 'borderWidth') {
        const width = Number(value);
        if (Number.isFinite(width)) current[field] = Math.max(0, Math.min(12, Math.round(width))); else delete current[field];
        continue;
      }
      if (field === 'borderStyle') {
        if (TABLE_BORDER_STYLES.includes(value)) current.borderStyle = value; else delete current.borderStyle;
        continue;
      }
      if (field === 'borderSides') {
        if (!value || typeof value !== 'object' || Array.isArray(value)) { delete current.borderSides; continue; }
        const merged = { ...(current.borderSides || {}) };
        for (const side of ['top', 'right', 'bottom', 'left']) {
          if (value[side] === null || value[side] === undefined) delete merged[side];
          else if (typeof value[side] === 'object') merged[side] = { ...(merged[side] || {}), ...value[side] };
        }
        if (Object.keys(merged).length) current.borderSides = merged; else delete current.borderSides;
      }
    }
    const clean = normalizeTableCellStyle(current);
    if (clean) map[key] = clean; else delete map[key];
  }
  return withNormalizedCellStyles(block, normalizeTableCellStyles({ ...block, cellStyles: map }));
}
export function clearTableCellStyles(block, range) {
  return applyTableCellStyle(block, range, Object.fromEntries(TABLE_CELL_STYLE_KEYS.map(key => [key, null])));
}
export function toggleTableCellFlag(block, range, flag) {
  if (flag !== 'bold' && flag !== 'italic') return block;
  const resolved = tableRangeAnchors(block, range);
  if (!resolved || !resolved.keys.length) return block;
  const map = normalizeTableCellStyles(block);
  let allOn = true;
  for (const key of resolved.keys) {
    const anchorRow = Number(key.split(':')[0]);
    const style = map[key] || {};
    const effective = typeof style[flag] === 'boolean' ? style[flag] : (flag === 'bold' && block?.headerRow === true && anchorRow === 0);
    if (!effective) { allOn = false; break; }
  }
  return applyTableCellStyle(block, resolved.range, { [flag]: !allOn });
}
export function tableCellInlineStyle(style = {}, tableStyle = null) {
  const out = {};
  if (!style || typeof style !== 'object') return out;
  if (style.backgroundColor) out.backgroundColor = style.backgroundColor;
  if (style.textColor) out.color = style.textColor;
  if (typeof style.bold === 'boolean') out.fontWeight = style.bold ? 700 : 400;
  if (typeof style.italic === 'boolean') out.fontStyle = style.italic ? 'italic' : 'normal';
  if (style.align) out.textAlign = style.align;
  if (style.verticalAlign) out.verticalAlign = style.verticalAlign;
  if (style.borderColor || style.borderWidth !== undefined || style.borderStyle) {
    const width = style.borderWidth !== undefined ? style.borderWidth : (tableStyle?.borderWidth ?? 1);
    const color = style.borderColor || tableStyle?.borderColor || TABLE_STYLE_DEFAULTS.borderColor;
    const lineStyle = style.borderStyle || tableStyle?.borderStyle || 'solid';
    out.border = width > 0 ? `${width}px ${lineStyle} ${color}` : '0';
  }
  return out;
}
export function tableCellInputStyle(style = {}) {
  const out = {};
  if (!style || typeof style !== 'object') return out;
  if (style.textColor) out.color = style.textColor;
  if (typeof style.bold === 'boolean') out.fontWeight = style.bold ? 700 : 400;
  if (typeof style.italic === 'boolean') out.fontStyle = style.italic ? 'italic' : 'normal';
  if (style.align) out.textAlign = style.align;
  return out;
}
// Sorting keeps the header row fixed, clears merges and carries row-level
// formatting (cell styles and row heights) with the rows they belong to.
export function sortTableBlock(block, column, direction = 'asc') {
  const rows = Array.isArray(block?.rows) ? block.rows.map(row => [...row]) : [];
  if (!rows.length) return block;
  const col = Math.max(0, Math.min(rows[0].length - 1, Math.floor(Number(column) || 0)));
  const header = block.headerRow === true ? rows.slice(0, 1) : [];
  const headerCount = header.length;
  const body = rows.slice(headerCount).map((row, index) => ({ row, oldRow: index + headerCount }));
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const sorted = [...body].sort((left, right) => {
    const result = collator.compare(String(left.row[col] || ''), String(right.row[col] || ''));
    return direction === 'desc' ? -result : result;
  });
  const rowMap = new Map();
  for (let index = 0; index < headerCount; index += 1) rowMap.set(index, index);
  sorted.forEach((entry, index) => rowMap.set(entry.oldRow, headerCount + index));
  const next = { ...block, rows: [...header, ...sorted.map(entry => entry.row)] };
  delete next.merges;
  const heights = tableRowHeights(block);
  if (heights.some(Boolean)) {
    const mapped = new Array(next.rows.length).fill(0);
    for (const [oldRow, newRow] of rowMap.entries()) mapped[newRow] = heights[oldRow] || 0;
    next.rowHeights = mapped;
  } else delete next.rowHeights;
  const styles = normalizeTableCellStyles(block);
  const mappedStyles = {};
  for (const [key, style] of Object.entries(styles)) {
    const [r, c] = key.split(':').map(Number);
    const newRow = rowMap.get(r);
    if (newRow === undefined) continue;
    mappedStyles[newRow + ':' + c] = { ...style };
  }
  if (Object.keys(mappedStyles).length) next.cellStyles = mappedStyles;
  else delete next.cellStyles;
  return next;
}
export function normalizeTableMerges(block) {
  const rows = Array.isArray(block?.rows) ? block.rows : [];
  const rowCount = rows.length, colCount = rows[0]?.length || 0;
  const source = Array.isArray(block?.merges) ? block.merges : [];
  const valid = [], used = new Set();
  for (const merge of source) {
    if (!merge || typeof merge !== 'object') continue;
    const r = Number(merge.r), c = Number(merge.c), rs = Number(merge.rs), cs = Number(merge.cs);
    if (![r, c, rs, cs].every(Number.isInteger) || r < 0 || c < 0 || rs < 1 || cs < 1 || r + rs > rowCount || c + cs > colCount) continue;
    if (rs === 1 && cs === 1) continue;
    let overlap = false;
    for (let rr = r; rr < r + rs && !overlap; rr++) for (let cc = c; cc < c + cs; cc++) if (used.has(rr + ':' + cc)) { overlap = true; break; }
    if (overlap) continue;
    for (let rr = r; rr < r + rs; rr++) for (let cc = c; cc < c + cs; cc++) used.add(rr + ':' + cc);
    valid.push({ r, c, rs, cs });
  }
  return valid.sort((a, b) => a.r - b.r || a.c - b.c);
}
export function tableMergeAt(merges, row, col) {
  return (merges || []).find(merge => merge.r <= row && row < merge.r + merge.rs && merge.c <= col && col < merge.c + merge.cs) || null;
}
export function tableRenderRows(block) {
  const rows = Array.isArray(block?.rows) ? block.rows : [];
  const merges = normalizeTableMerges(block);
  const anchors = new Map(merges.map(merge => [merge.r + ':' + merge.c, merge]));
  const covered = new Set();
  for (const merge of merges) for (let rr = merge.r; rr < merge.r + merge.rs; rr++) for (let cc = merge.c; cc < merge.c + merge.cs; cc++) if (!(rr === merge.r && cc === merge.c)) covered.add(rr + ':' + cc);
  const out = [];
  for (let r = 0; r < rows.length; r++) {
    const line = [];
    for (let c = 0; c < (rows[r]?.length || 0); c++) {
      if (covered.has(r + ':' + c)) continue;
      const merge = anchors.get(r + ':' + c);
      line.push({ r, c, rowSpan: merge?.rs || 1, colSpan: merge?.cs || 1, value: String(rows[r]?.[c] ?? ''), header: block?.headerRow === true && r === 0 });
    }
    out.push(line);
  }
  return out;
}
export function mergeTableSelection(block, start, end) {
  const rows = Array.isArray(block?.rows) ? block.rows : [];
  if (!rows.length) return block;
  const r1 = Math.min(start.r, end.r), r2 = Math.max(start.r, end.r);
  const c1 = Math.min(start.c, end.c), c2 = Math.max(start.c, end.c);
  if (r1 === r2 && c1 === c2) return block;
  const merges = normalizeTableMerges(block);
  const partial = merges.some(merge => {
    const overlaps = merge.r <= r2 && merge.r + merge.rs - 1 >= r1 && merge.c <= c2 && merge.c + merge.cs - 1 >= c1;
    if (!overlaps) return false;
    return !(merge.r >= r1 && merge.r + merge.rs - 1 <= r2 && merge.c >= c1 && merge.c + merge.cs - 1 <= c2);
  });
  if (partial) return block;
  const nextMerges = merges.filter(merge => !(merge.r >= r1 && merge.r + merge.rs - 1 <= r2 && merge.c >= c1 && merge.c + merge.cs - 1 <= c2));
  const nextRows = rows.map(row => [...row]);
  const values = [];
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      const value = String(nextRows[r]?.[c] ?? '').trim();
      if (value) values.push(value);
      nextRows[r][c] = '';
    }
  }
  nextRows[r1][c1] = values.join(' ');
  nextMerges.push({ r: r1, c: c1, rs: r2 - r1 + 1, cs: c2 - c1 + 1 });
  const styles = normalizeTableCellStyles(block);
  const mergedStyle = { ...(styles[r1 + ':' + c1] || {}) };
  for (let r = r1; r <= r2; r += 1) for (let c = c1; c <= c2; c += 1) {
    const key = r + ':' + c;
    if (r === r1 && c === c1) continue;
    const style = styles[key];
    if (!style) continue;
    for (const field of TABLE_CELL_STYLE_KEYS) if (mergedStyle[field] === undefined && style[field] !== undefined) mergedStyle[field] = style[field];
  }
  for (let r = r1; r <= r2; r += 1) for (let c = c1; c <= c2; c += 1) {
    if (r === r1 && c === c1) continue;
    delete styles[r + ':' + c];
  }
  if (Object.keys(mergedStyle).length) styles[r1 + ':' + c1] = mergedStyle; else delete styles[r1 + ':' + c1];
  const next = { ...block, rows: nextRows, merges: nextMerges };
  const normalizedStyles = normalizeTableCellStyles({ ...next, cellStyles: styles });
  if (Object.keys(normalizedStyles).length) next.cellStyles = normalizedStyles; else delete next.cellStyles;
  return next;
}
export function unmergeTableCell(block, row, col) {
  const merges = normalizeTableMerges(block);
  const found = tableMergeAt(merges, row, col);
  if (!found) return block;
  const styles = normalizeTableCellStyles(block);
  const anchorStyle = styles[found.r + ':' + found.c];
  if (anchorStyle) {
    for (let r = found.r; r < found.r + found.rs; r += 1) for (let c = found.c; c < found.c + found.cs; c += 1) styles[r + ':' + c] = { ...anchorStyle };
  }
  const next = { ...block, merges: merges.filter(merge => merge !== found) };
  const normalizedStyles = normalizeTableCellStyles({ ...next, cellStyles: styles });
  return withNormalizedCellStyles(next, normalizedStyles);
}
export function editTableStructure(block, action, row, col) {
  const rows = (block?.rows || []).map(line => [...line]);
  if (!rows.length) return null;
  let merges = normalizeTableMerges(block);
  let colWidths = tableColWidths(block);
  let rowHeights = tableRowHeights(block);
  let styles = normalizeTableCellStyles(block);
  let nextRow = row, nextCol = col;
  const shiftRows = (from, delta) => { merges = merges.map(merge => merge.r >= from ? { ...merge, r: merge.r + delta } : merge); };
  const shiftCols = (from, delta) => { merges = merges.map(merge => merge.c >= from ? { ...merge, c: merge.c + delta } : merge); };
  const shiftStyleRows = (from, delta) => {
    const nextStyles = {};
    for (const [key, style] of Object.entries(styles)) {
      const [r, c] = key.split(':').map(Number);
      nextStyles[(r >= from ? r + delta : r) + ':' + c] = style;
    }
    styles = nextStyles;
  };
  const shiftStyleCols = (from, delta) => {
    const nextStyles = {};
    for (const [key, style] of Object.entries(styles)) {
      const [r, c] = key.split(':').map(Number);
      nextStyles[r + ':' + (c >= from ? c + delta : c)] = style;
    }
    styles = nextStyles;
  };
  const originalColCount = rows[0]?.length || 0;
  if (action === 'rowAbove') {
    rows.splice(row, 0, rows[0].map(() => '')); shiftRows(row, 1); shiftStyleRows(row, 1); rowHeights.splice(row, 0, 0);
  } else if (action === 'rowBelow') {
    rows.splice(row + 1, 0, rows[0].map(() => '')); shiftRows(row + 1, 1); shiftStyleRows(row + 1, 1); rowHeights.splice(row + 1, 0, 0); nextRow = row + 1;
  } else if (action === 'colLeft') {
    rows.forEach(line => line.splice(col, 0, '')); shiftCols(col, 1); shiftStyleCols(col, 1);
    colWidths.splice(col, 0, colWidths[col] ?? (originalColCount ? 100 / originalColCount : 100));
  } else if (action === 'colRight') {
    rows.forEach(line => line.splice(col + 1, 0, '')); shiftCols(col + 1, 1); shiftStyleCols(col + 1, 1);
    colWidths.splice(col + 1, 0, colWidths[col] ?? (originalColCount ? 100 / originalColCount : 100)); nextCol = col + 1;
  } else if (action === 'deleteRow') {
    if (rows.length <= 1) return null;
    merges = merges.filter(merge => !(merge.r <= row && row < merge.r + merge.rs)).map(merge => merge.r > row ? { ...merge, r: merge.r - 1 } : merge);
    const nextStyles = {};
    for (const [key, style] of Object.entries(styles)) {
      const [r, c] = key.split(':').map(Number);
      if (r === row) continue;
      nextStyles[(r > row ? r - 1 : r) + ':' + c] = style;
    }
    styles = nextStyles;
    rowHeights.splice(row, 1);
    rows.splice(row, 1); nextRow = Math.min(row, rows.length - 1);
  } else if (action === 'deleteCol') {
    if ((rows[0]?.length || 0) <= 1) return null;
    merges = merges.filter(merge => !(merge.c <= col && col < merge.c + merge.cs)).map(merge => merge.c > col ? { ...merge, c: merge.c - 1 } : merge);
    const nextStyles = {};
    for (const [key, style] of Object.entries(styles)) {
      const [r, c] = key.split(':').map(Number);
      if (c === col) continue;
      nextStyles[r + ':' + (c > col ? c - 1 : c)] = style;
    }
    styles = nextStyles;
    colWidths.splice(col, 1);
    rows.forEach(line => line.splice(col, 1)); nextCol = Math.min(col, (rows[0]?.length || 1) - 1);
  } else return null;
  const next = { ...block, rows };
  next.merges = normalizeTableMerges({ ...next, merges });
  const colCount = rows[0]?.length || 0;
  next.colWidths = normalizeTableColWidths(colWidths, colCount);
  const heights = normalizeTableRowHeights(rowHeights, rows.length);
  if (heights.some(Boolean)) next.rowHeights = heights; else delete next.rowHeights;
  const normalizedStyles = normalizeTableCellStyles({ ...next, cellStyles: styles });
  if (Object.keys(normalizedStyles).length) next.cellStyles = normalizedStyles; else delete next.cellStyles;
  return { block: next, cell: { row: Math.max(0, nextRow), col: Math.max(0, nextCol) } };
}
export function rulerIndentPositions(geometry, indents = {}) {
  const width = Math.max(120, Number(geometry?.width) || 816);
  const leftMargin = Math.max(0, Number(geometry?.margins?.left) || 0);
  const rightMargin = Math.max(0, Number(geometry?.margins?.right) || 0);
  const contentWidth = Math.max(60, width - leftMargin - rightMargin);
  const leftIndent = Math.max(0, Math.min(Math.max(0, contentWidth - 40), Number(indents?.left) || 0));
  const rightIndent = Math.max(0, Math.min(Math.max(0, contentWidth - 40), Number(indents?.right) || 0));
  const maxFirst = Math.max(0, contentWidth - leftIndent - rightIndent - 40);
  const firstLineIndent = Math.max(-120, Math.min(maxFirst, Number(indents?.first) || 0));
  return {
    contentWidth, leftMargin, rightMargin, leftIndent, rightIndent, firstLineIndent,
    left: leftMargin + leftIndent,
    first: leftMargin + leftIndent + firstLineIndent,
    right: width - rightMargin - rightIndent,
    rightEdge: width - rightMargin,
  };
}
function estimateBlockHeight(block, contentWidth, headingsCount = 0) {
  if (!block) return 0;
  const extra = (Number(block.spaceBefore) || 0) + (Number(block.spaceAfter) || 0);
  if (isTocBlock(block)) return 46 + Math.max(1, headingsCount) * 28 + extra;
  if (block.type === 'heading1') return estimateLines(blockPlainText(block), contentWidth, 30) * 38 + 18 + extra;
  if (block.type === 'heading2') return estimateLines(blockPlainText(block), contentWidth, 24) * 32 + 14 + extra;
  if (block.type === 'heading3') return estimateLines(blockPlainText(block), contentWidth, 20) * 28 + 10 + extra;
  if (block.type === 'paragraph') {
    const style = paragraphStyleOf(block);
    const size = style === 'title' ? 38 : style === 'subtitle' ? 22 : style === 'heading4' ? 19 : style === 'heading5' ? 17 : 17;
    const line = (Number(block.lineHeight) || 1.55) * size;
    return estimateLines(blockPlainText(block), contentWidth, size) * line + 14 + extra;
  }
  if (['bullets', 'numbers', 'checklist'].includes(block.type)) {
    return (block.items || []).reduce((sum, item) => sum + estimateLines(typeof item === 'string' ? item : item.text, contentWidth - 34, 17) * 30 + 4, 12) + extra;
  }
  if (block.type === 'table') return Math.max(1, block.rows?.length || 1) * 48 + 26 + extra;
  if (block.type === 'image') return 300 + (block.caption ? 38 : 0) + extra;
  if (block.type === 'drawing') return 320 + extra;
  if (block.type === 'chart') return 280 + extra;
  if (block.type === 'math') return 86 + extra;
  if (block.type === 'code') return Math.min(360, Math.max(3, String(block.code || '').split('\n').length) * 22 + 62) + extra;
  if (block.type === 'chips') return 68 + extra;
  if (block.type === 'bookmark') return 112 + extra;
  if (block.type === 'signature') return 178 + extra;
  if (block.type === 'divider') return 28 + extra;
  if (block.type === 'pageBreak') return 0;
  return 50 + extra;
}
// Deterministic, conservative page fragmentation for the screen/print pager.
// It splits only between blocks (never through a table row or image) and
// respects explicit page breaks. Very tall blocks stay alone on a page.
export function paginateDocumentBlocks(blocks, content) {
  const source = blocks || [];
  if (!source.length) return [[]];
  const geometry = pageGeometry(content);
  const headingsCount = source.filter(block => ['heading1', 'heading2', 'heading3'].includes(block.type) || ['title', 'subtitle', 'heading4', 'heading5', 'heading6'].includes(block.paragraphStyle)).length;
  const pages = [];
  let current = [], used = 0, trailingBreak = false;
  const capacity = Math.max(260, geometry.contentHeight);
  function flush() { if (current.length) { pages.push(current); current = []; used = 0; } }
  for (const block of source) {
    if (block.type === 'pageBreak') {
      const breakType = block.breakType || 'page';
      if (breakType === 'column' || breakType === 'section-continuous') {
        current.push(block); used += 18; trailingBreak = false; continue;
      }
      flush(); trailingBreak = true; continue;
    }
    if (block.pageBreakBefore && current.length) flush();
    const height = estimateBlockHeight(block, geometry.contentWidth, headingsCount);
    if (current.length && used + height > capacity) {
      const previous = current[current.length - 1];
      if (previous?.keepWithNext) {
        if (current.length > 1) {
          current.pop(); flush(); current.push(previous);
          used = estimateBlockHeight(previous, geometry.contentWidth, headingsCount);
        }
      } else flush();
    }
    current.push(block);
    used += height;
    trailingBreak = false;
  }
  if (current.length || !pages.length || trailingBreak) pages.push(current);
  return pages;
}

export function diffDocumentContent(beforeContent, afterContent) {
  const beforeBlocks = activeDocumentTab(beforeContent || {}).blocks || [];
  const afterBlocks = activeDocumentTab(afterContent || {}).blocks || [];
  const beforeMap = new Map(beforeBlocks.map(block => [block.id, block]));
  const afterMap = new Map(afterBlocks.map(block => [block.id, block]));
  let added = 0, removed = 0, changed = 0, unchanged = 0;
  for (const block of afterBlocks) {
    const previous = beforeMap.get(block.id);
    if (!previous) added += 1;
    else if (blockPlainText(previous) === blockPlainText(block) && JSON.stringify(previous) === JSON.stringify(block)) unchanged += 1;
    else changed += 1;
  }
  for (const block of beforeBlocks) if (!afterMap.has(block.id)) removed += 1;
  const beforeStats = documentStats({ ...(beforeContent || {}), tabs: [{ id: 'x', title: 'x', blocks: beforeBlocks }] });
  const afterStats = documentStats({ ...(afterContent || {}), tabs: [{ id: 'x', title: 'x', blocks: afterBlocks }] });
  return { added, removed, changed, unchanged, wordsDelta: afterStats.words - beforeStats.words, beforeWords: beforeStats.words, afterWords: afterStats.words };
}

function tableToMarkdown(rows) {
  if (!rows?.length) return '';
  const width = Math.max(...rows.map(row => row.length));
  const lines = rows.map(row => '| ' + Array.from({ length: width }, (_, i) => String(row[i] ?? '').replace(/\|/g, '\\|')).join(' | ') + ' |');
  lines.splice(1, 0, '| ' + Array.from({ length: width }, () => '---').join(' | ') + ' |');
  return lines.join('\n');
}
export function blocksToMarkdown(blocks, options = {}) {
  const chunks = [];
  for (const block of blocks || []) {
    if (!block) continue;
    if (isTocBlock(block)) { chunks.push(collectDocumentOutline(options.allBlocks || blocks).map(item => `- ${item.label}`).join('\n')); continue; }
    if (block.type === 'heading1') chunks.push('# ' + runsToMarkdown(block.runs));
    else if (block.type === 'heading2') chunks.push('## ' + runsToMarkdown(block.runs));
    else if (block.type === 'heading3') chunks.push('### ' + runsToMarkdown(block.runs));
    else if (block.type === 'paragraph') {
      const style = paragraphStyleOf(block);
      const prefix = style === 'title' ? '# ' : style === 'subtitle' ? '## ' : style === 'heading4' ? '#### ' : style === 'heading5' ? '##### ' : style === 'heading6' ? '###### ' : '';
      chunks.push(prefix + runsToMarkdown(block.runs));
    }
    else if (['bullets', 'numbers', 'checklist'].includes(block.type)) {
      chunks.push((block.items || []).map((item, index) => {
        const text = typeof item === 'string' ? item : item.text || '';
        if (block.type === 'numbers') return `${index + 1}. ${text}`;
        if (block.type === 'checklist') return `- [${item.done ? 'x' : ' '}] ${text}`;
        return `- ${text}`;
      }).join('\n'));
    } else if (block.type === 'table') chunks.push(tableToMarkdown(block.rows));
    else if (block.type === 'image') chunks.push(`![${block.alt || block.caption || 'Image'}](${block.itemId ? 'files:' + block.itemId : block.src || ''})`);
    else if (block.type === 'drawing') chunks.push(drawingPlainText(block) ? `[Drawing: ${drawingPlainText(block)}]` : '[Drawing]');
    else if (block.type === 'chart') chunks.push(chartMarkdown(block));
    else if (block.type === 'math') chunks.push('$$ ' + (block.text || '') + ' $$');
    else if (block.type === 'divider') chunks.push('---');
    else if (block.type === 'pageBreak') chunks.push('\n---\n');
    else if (block.type === 'code') chunks.push('```' + (block.language || '') + '\n' + (block.code || '') + '\n```');
    else if (block.type === 'chips') chunks.push((block.chips || []).map(chip => `【${chip.detail || chip.kind}: ${chip.label || ''}】`).join(' '));
    else if (block.type === 'bookmark') chunks.push(`[${block.title || block.url}](${block.url})${block.description ? '\n> ' + block.description : ''}`);
    else if (block.type === 'signature') chunks.push(`Signed: ${block.signer || ''}${block.role ? ' (' + block.role + ')' : ''}${block.date ? ' · ' + block.date : ''}${block.note ? '\n' + block.note : ''}`);
    const notes = extractFootnotes([block]);
    if (notes.length) chunks.push(notes.map(note => `[^${note.id}]: ${note.text}`).join('\n'));
  }
  return chunks.filter(chunk => chunk !== undefined && chunk !== null).join('\n\n');
}
export function documentToPlainText(content) {
  const tabs = content?.tabs?.length ? content.tabs : [{ title: 'Tab 1', blocks: content?.blocks || [] }];
  const plain = blocks => (blocks || []).filter(block => !isTocBlock(block)).map(block => blockPlainText(block)).filter(Boolean).join('\n');
  if (tabs.length === 1) return plain(tabs[0].blocks);
  return tabs.map(tab => `# ${tab.title}\n\n${plain(tab.blocks)}`).join('\n\n');
}
export function documentToMarkdown(content) {
  const tabs = content?.tabs?.length ? content.tabs : [{ title: 'Tab 1', blocks: content?.blocks || [] }];
  if (tabs.length === 1) return blocksToMarkdown(tabs[0].blocks) + '\n';
  return tabs.map(tab => `# ${tab.title}\n\n${blocksToMarkdown(tab.blocks)}`).join('\n\n') + '\n';
}
const escHtml = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function blockDirAttr(block) {
  return block?.direction === 'rtl' ? ' dir="rtl"' : block?.direction === 'ltr' ? ' dir="ltr"' : '';
}
function blockStyleAttr(block) {
  const styles = [];
  if (block.direction === 'rtl' || block.direction === 'ltr') styles.push(`direction:${block.direction}`);
  if (block.align && block.align !== 'left') styles.push(`text-align:${block.align}`);
  if (block.color) styles.push(`color:${escHtml(block.color)}`);
  if (block.fontFamily) styles.push(`font-family:${escHtml(String(block.fontFamily).replace(/["']/g, ''))}`);
  if (block.fontSize) styles.push(`font-size:${Number(block.fontSize) || 16}px`);
  if (block.fontWeight) styles.push(`font-weight:${Number(block.fontWeight) || 400}`);
  if (block.lineHeight) styles.push(`line-height:${Number(block.lineHeight) || 1.5}`);
  if (block.spaceBefore) styles.push(`margin-top:${Number(block.spaceBefore) || 0}px`);
  if (block.spaceAfter) styles.push(`margin-bottom:${Number(block.spaceAfter) || 0}px`);
  if (block.indent) styles.push(`margin-inline-start:${Math.min(12, Number(block.indent) || 0) * 24}px`);
  if (block.smallCaps) styles.push('font-variant:small-caps');
  if (block.leftIndent) styles.push(`margin-left:${Math.max(0, Math.min(288, Number(block.leftIndent) || 0))}px`);
  if (block.rightIndent) styles.push(`margin-right:${Math.max(0, Math.min(288, Number(block.rightIndent) || 0))}px`);
  if (block.shading) styles.push(`background:${escHtml(block.shading)};padding:8px 10px;border-radius:4px`);
  if (block.border) {
    const width = Math.max(1, Math.min(12, Number(block.borderWidth) || 1));
    const lineStyle = ['solid', 'dashed', 'dotted', 'double'].includes(block.borderStyle) ? block.borderStyle : 'solid';
    styles.push(`border:${width}px ${lineStyle} ${escHtml(block.borderColor || '#d2d2d7')};padding:8px 10px`);
  }
  if (block.type === 'image') {
    const wrap = imageWrapOf(block);
    const rawWidth = Number(block.width) || 100;
    const frameBase = wrap === 'left' || wrap === 'right' ? Math.max(20, Math.min(65, rawWidth)) : Math.max(10, Math.min(100, rawWidth));
    const width = Math.max(2, Math.round(frameBase * imageCropFactors(block).x * 100) / 100);
    if (wrap === 'left' || wrap === 'right') {
      styles.push(`width:${width}%`);
      styles.push(`float:${wrap}`);
      styles.push(wrap === 'left' ? 'margin:4px 20px 14px 0' : 'margin:4px 0 14px 20px');
    } else {
      styles.push(`width:${width}%`);
      if (wrap === 'break') styles.push('clear:both');
    }
    const transform = imageTransformCss(block);
    if (transform) styles.push(`transform:${transform}`);
    const border = imageBorderCss(block);
    if (border) styles.push(`border:${border}`);
    if (block.opacity !== undefined && Number.isFinite(Number(block.opacity))) styles.push(`opacity:${Math.max(0.1, Math.min(1, Number(block.opacity)))}`);
    const filter = imageFilterCss(block);
    if (filter) styles.push(`filter:${filter}`);
  }
  return styles.length ? ` style="${escHtml(styles.join(';'))}"` : '';
}
export function blocksToHtml(blocks, options = {}) {
  const out = [];
  const outline = collectDocumentOutline(options.allBlocks || blocks);
  for (const block of blocks || []) {
    if (!block) continue;
    if (isTocBlock(block)) {
      out.push(`<nav class="toc"><h2>Table of contents</h2><ol>${outline.map(item => `<li data-level="${escHtml(item.level)}">${escHtml(item.label)}</li>`).join('')}</ol></nav>`);
      continue;
    }
    const style = blockStyleAttr(block);
    const dir = blockDirAttr(block);
    if (block.type === 'heading1') out.push(`<h1${dir}${style}>${runsToHtml(block.runs)}</h1>`);
    else if (block.type === 'heading2') out.push(`<h2${dir}${style}>${runsToHtml(block.runs)}</h2>`);
    else if (block.type === 'heading3') out.push(`<h3${dir}${style}>${runsToHtml(block.runs)}</h3>`);
    else if (block.type === 'paragraph') {
      const pStyle = paragraphStyleOf(block);
      if (pStyle === 'title') out.push(`<h1 class="title"${dir}${style}>${runsToHtml(block.runs)}</h1>`);
      else if (pStyle === 'subtitle') out.push(`<p class="subtitle"${dir}${style}>${runsToHtml(block.runs)}</p>`);
      else if (pStyle === 'heading4') out.push(`<h4${dir}${style}>${runsToHtml(block.runs)}</h4>`);
      else if (pStyle === 'heading5') out.push(`<h5${dir}${style}>${runsToHtml(block.runs)}</h5>`);
      else if (pStyle === 'heading6') out.push(`<h6${dir}${style}>${runsToHtml(block.runs)}</h6>`);
      else out.push(`<p${dir}${style}>${runsToHtml(block.runs) || '<br>'}</p>`);
    }
    else if (block.type === 'bullets' || block.type === 'numbers' || block.type === 'checklist') {
      const tag = block.type === 'numbers' ? 'ol' : 'ul';
      out.push(`<${tag}${dir}${style}>${(block.items || []).map(item => `<li>${block.type === 'checklist' ? (item.done ? '☑ ' : '☐ ') : ''}${escHtml(typeof item === 'string' ? item : item.text || '')}</li>`).join('')}</${tag}>`);
    } else if (block.type === 'table') {
      const merges = normalizeTableMerges(block);
      const hasCustomStyle = Boolean(block.tableStyle && typeof block.tableStyle === 'object');
      const tableStyle = tableStyleOf(block);
      const hasColWidths = Array.isArray(block.colWidths);
      const colWidths = tableColWidths(block);
      const rowHeights = tableRowHeights(block);
      const cellStyles = normalizeTableCellStyles(block);
      const perSide = hasPerSideTableBorders(block, tableStyle, cellStyles);
      const tableCss = `border-collapse:collapse;width:100%;border:${tableStyle.borderWidth}px ${tableStyle.borderStyle} ${tableStyle.borderColor}${hasColWidths ? ';table-layout:fixed' : ''}`;
      const tableAttr = hasCustomStyle || merges.length || hasColWidths || perSide
        ? ` style="${escHtml(tableCss)}"`
        : '';
      const colgroup = hasColWidths ? `<colgroup>${colWidths.map(width => `<col style="width:${width}%" />`).join('')}</colgroup>` : '';
      const renderedRows = tableRenderRows(block);
      out.push(`<table${dir}${tableAttr}>${colgroup}${renderedRows.map((line, lineIndex) => {
        const rowIndex = line[0]?.r ?? lineIndex;
        const height = rowHeights[rowIndex] || 0;
        return `<tr${height ? ` style="height:${height}px"` : ''}>${line.map(cell => {
          const header = cell.header || (block.headerRow && cell.r === 0);
          const tag = header ? 'th' : 'td';
          const attrs = `${cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : ''}${cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : ''}`;
          const custom = cellStyles[cell.r + ':' + cell.c];
          let cellAttr = '';
          if (hasCustomStyle || custom || perSide) {
            const cellStyle = custom || {};
            const parts = [];
            if (perSide) {
              const borderCss = tableCellBorderStyle(block, cell, tableStyle, cellStyle);
              for (const [key, value] of Object.entries(borderCss)) {
                const cssKey = key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
                parts.push(`${cssKey}:${value}`);
              }
            } else {
              parts.push(`border:${cellStyle.borderWidth ?? tableStyle.borderWidth}px ${cellStyle.borderStyle || tableStyle.borderStyle} ${cellStyle.borderColor || tableStyle.borderColor}`);
            }
            parts.push(
              `padding:${tableStyle.cellPadding}px`,
              `vertical-align:${cellStyle.verticalAlign || tableStyle.verticalAlign}`,
              `background:${cellStyle.backgroundColor || (header ? tableStyle.headerBackground : tableStyle.cellBackground)}`,
              `color:${cellStyle.textColor || (header ? tableStyle.headerColor : '#1f1f1f')}`,
            );
            if (typeof cellStyle.bold === 'boolean') parts.push(`font-weight:${cellStyle.bold ? 700 : 400}`);
            if (typeof cellStyle.italic === 'boolean') parts.push(`font-style:${cellStyle.italic ? 'italic' : 'normal'}`);
            if (cellStyle.align) parts.push(`text-align:${cellStyle.align}`);
            cellAttr = ` style="${escHtml(parts.join(';'))}"`;
          }
          return `<${tag}${attrs}${cellAttr}>${escHtml(cell.value)}</${tag}>`;
        }).join('')}</tr>`;
      }).join('')}</table>`);
    } else if (block.type === 'image') {
      const src = block.src || '';
      const cropCss = imageHasCrop(block) ? ` style="display:block;width:100%;height:auto;object-view-box:${imageCropInset(block)}"` : '';
      out.push(`<figure${dir}${style}>${block.itemId || src ? `<img alt="${escHtml(block.alt || block.caption || 'Image')}" src="${escHtml(src)}"${cropCss} />` : ''}<figcaption>${escHtml(block.caption || '')}</figcaption></figure>`);
    } else if (block.type === 'drawing') out.push(`<figure class="drawing"${dir}${style}>${drawingSvg({ ...block, id: block.id }, { title: block.alt || 'Drawing' })}</figure>`);
    else if (block.type === 'chart') out.push(`<figure class="chart"${dir}${style}>${chartSvg(block)}</figure>`);
    else if (block.type === 'math') out.push(`<p class="math"${dir}${style}>$$ ${escHtml(block.text || '')} $$</p>`);
    else if (block.type === 'divider') out.push('<hr />');
    else if (block.type === 'pageBreak') out.push(`<div class="page-break" data-break="${escHtml(block.breakType || 'page')}"></div>`);
    else if (block.type === 'code') out.push(`<pre${style}><code>${escHtml(block.code || '')}</code></pre>`);
    else if (block.type === 'chips') out.push(`<p class="chips"${style}>${(block.chips || []).map(chip => `<span>${escHtml(chip.label || '')}${chip.detail ? ` <small>${escHtml(chip.detail)}</small>` : ''}</span>`).join(' ')}</p>`);
    else if (block.type === 'bookmark') out.push(`<p class="bookmark"${style}><a href="${escHtml(block.url || '')}">${escHtml(block.title || block.url || '')}</a>${block.description ? `<br />${escHtml(block.description)}` : ''}</p>`);
    else if (block.type === 'signature') out.push(`<div class="signature"${style}><strong>${escHtml(block.signer || '')}</strong> ${escHtml(block.role || '')} ${escHtml(block.date || '')}${block.note ? `<br />${escHtml(block.note)}` : ''}</div>`);
    const notes = extractFootnotes([block]);
    if (notes.length) out.push(`<ol class="footnotes">${notes.map(note => `<li id="fn-${escHtml(note.id)}">${escHtml(note.text)}</li>`).join('')}</ol>`);
  }
  return out.join('\n');
}
// Inject DOM-measured line numbers into a standalone HTML document (print
// preview, exported HTML or the embedded script in documentToHtml). The helper
// is self-contained apart from the pure helpers embedded alongside it.
export function applyLineNumbersToDocument(doc, input) {
  const config = normalizeLineNumbers(input);
  if (!doc || typeof doc.querySelector !== 'function') return 0;
  const container = doc.querySelector('.line-numbers');
  if (!container) return 0;
  container.textContent = '';
  if (!config.enabled) return 0;
  const main = doc.querySelector('main') || doc.body;
  if (!main || typeof main.getBoundingClientRect !== 'function') return 0;
  const view = doc.defaultView;
  const mainRect = main.getBoundingClientRect();
  const mainStyle = view && typeof view.getComputedStyle === 'function' ? view.getComputedStyle(main) : null;
  const paddingLeft = parseFloat((mainStyle && mainStyle.paddingLeft) || '0') || 0;
  const labelWidth = 30;
  const labelLeft = Math.max(4, paddingLeft - labelWidth - 8);
  function linesFromText(element) {
    const rects = [];
    if (!doc.createTreeWalker || !doc.createRange) return [];
    const walker = doc.createTreeWalker(element, 4);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      const parent = node.parentElement;
      if (element.tagName === 'LI' && parent && parent.closest && parent.closest('li') !== element) continue;
      const range = doc.createRange();
      range.selectNodeContents(node);
      const list = range.getClientRects();
      for (let index = 0; index < list.length; index += 1) {
        const rect = list[index];
        if (rect.width > 0.5 && rect.height > 0.5) rects.push({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right });
      }
    }
    return clusterLineRects(rects);
  }
  function rectLine(element) {
    const rect = element.getBoundingClientRect();
    if (!rect || rect.height <= 0) return null;
    return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
  }
  const selector = 'p, h1, h2, h3, h4, h5, h6, li, tr, pre, .signature, .chips, .bookmark, .math, .page-break';
  const elements = typeof main.querySelectorAll === 'function' ? main.querySelectorAll(selector) : [];
  const groups = [[]];
  for (let index = 0; index < elements.length; index += 1) {
    const el = elements[index];
    if (el.closest && el.closest('.doc-header, .doc-footer, .watermark, .cover, .toc, .footnotes')) continue;
    if (el.classList && el.classList.contains('page-break')) {
      const kind = el.getAttribute('data-break') || 'page';
      if (kind === 'page' || kind === 'section') groups.push([]);
      continue;
    }
    let lines = [];
    if (el.tagName === 'TR') {
      const rect = rectLine(el);
      if (rect) lines = [rect];
    } else if (el.tagName === 'PRE') {
      const rect = el.getBoundingClientRect();
      const style = view && typeof view.getComputedStyle === 'function' ? view.getComputedStyle(el) : null;
      const lineHeight = parseFloat((style && style.lineHeight) || '0') || (parseFloat((style && style.fontSize) || '0') || 14) * 1.45;
      const padTop = parseFloat((style && style.paddingTop) || '0') || 0;
      const padBottom = parseFloat((style && style.paddingBottom) || '0') || 0;
      const codeLines = String(el.textContent || '').split('\n');
      const available = Math.max(1, Math.floor((rect.height - padTop - padBottom) / Math.max(1, lineHeight)));
      const count = Math.max(1, Math.min(codeLines.length, available));
      for (let row = 0; row < count; row += 1) {
        const top = rect.top + padTop + row * lineHeight;
        lines.push({ top, bottom: top + lineHeight, left: rect.left, right: rect.right });
      }
    } else if (el.classList && (el.classList.contains('signature') || el.classList.contains('chips') || el.classList.contains('bookmark') || el.classList.contains('math'))) {
      const rect = rectLine(el);
      if (rect) lines = [rect];
    } else {
      lines = linesFromText(el);
      if (!lines.length) {
        const rect = rectLine(el);
        if (rect) lines = [rect];
      }
    }
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      const line = lines[lineIndex];
      groups[groups.length - 1].push({
        top: line.top - mainRect.top,
        center: ((line.top + line.bottom) / 2) - mainRect.top,
        height: line.bottom - line.top,
      });
    }
  }
  const nonEmpty = groups.filter(group => group.length > 0);
  const sequenced = sequenceLineNumbers(nonEmpty.map(group => group.length), { enabled: true, every: config.every, restart: config.restart });
  let count = 0;
  for (let groupIndex = 0; groupIndex < nonEmpty.length; groupIndex += 1) {
    const group = nonEmpty[groupIndex];
    const numbering = sequenced[groupIndex] || [];
    for (let lineIndex = 0; lineIndex < group.length; lineIndex += 1) {
      const label = numbering[lineIndex] && numbering[lineIndex].label;
      if (!label) continue;
      const line = group[lineIndex];
      const span = doc.createElement('span');
      span.className = 'line-number';
      span.textContent = label;
      span.style.top = Math.round(line.center * 10) / 10 + 'px';
      span.style.left = labelLeft + 'px';
      span.style.width = labelWidth + 'px';
      container.appendChild(span);
      count += 1;
    }
  }
  return count;
}
export function lineNumbersScript(config) {
  const normalized = normalizeLineNumbers(config);
  if (!normalized.enabled) return '';
  const helpers = [normalizeLineNumbers, sequenceLineNumbers, clusterLineRects, applyLineNumbersToDocument].map(fn => fn.toString()).join('\n');
  return `<script>(function(){const LINE_NUMBER_INTERVALS=${JSON.stringify(LINE_NUMBER_INTERVALS)};${helpers}
function applyDocLineNumbers(){try{applyLineNumbersToDocument(document, ${JSON.stringify(normalized)});}catch(error){}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded', applyDocLineNumbers); else applyDocLineNumbers();
window.addEventListener('load', applyDocLineNumbers);
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(applyDocLineNumbers).catch(function(){});
})();</script>`;
}
export function documentToHtml(content, title = 'Document') {
  const normalized = content?.tabs?.length ? content : { ...(content || {}), tabs: [{ id: 'tab-1', title: 'Tab 1', blocks: content?.blocks || [] }] };
  const tabs = normalized.tabs;
  const allBlocks = tabs.flatMap(tab => tab.blocks || []);
  const rawBody = tabs.length === 1 ? blocksToHtml(tabs[0].blocks, { allBlocks }) : tabs.map(tab => `<section><h1>${escHtml(tab.title)}</h1>${blocksToHtml(tab.blocks, { allBlocks })}</section>`).join('\n');
  const columnCount = [1, 2, 3].includes(Number(normalized.columns)) ? Number(normalized.columns) : 1;
  const body = columnCount > 1
    ? `<div class="doc-columns" style="column-count:${columnCount};column-gap:${Math.max(12, Math.min(96, Number(normalized.columnGap) || 36))}px${normalized.columnLine ? ';column-rule:1px solid #dadce0' : ''}">${rawBody}</div>`
    : rawBody;
  const geometry = pageGeometry(normalized);
  const pageColor = normalized.pageColor || '#ffffff';
  const lineNumbers = normalizeLineNumbers(content?.lineNumbers);
  const showLineNumbers = lineNumbers.enabled && normalized.pageless !== true;
  const header = normalized.header ? `<header class="doc-header">${escHtml(normalized.header)}</header>` : '';
  const footer = normalized.footer || normalized.pageNumberConfig?.enabled ? `<footer class="doc-footer"><span>${escHtml(normalized.footer || '')}</span>${normalized.pageNumberConfig?.enabled ? '<span class="page-number"></span>' : ''}</footer>` : '';
  const watermark = normalized.watermark?.enabled ? `<div class="watermark">${escHtml(normalized.watermark.text)}</div>` : '';
  const lineNumberLayer = showLineNumbers ? '<div class="line-numbers" aria-hidden="true"></div>' : '';
  const lineNumberScript = showLineNumbers ? lineNumbersScript(lineNumbers) : '';
  const cover = normalized.coverImage?.enabled && normalized.coverImage.src
    ? `<div class="cover" style="height:${Math.max(120, Math.min(420, Number(normalized.coverImage.height) || 220))}px"><img alt="${escHtml(normalized.coverImage.alt || 'Cover image')}" src="${escHtml(normalized.coverImage.src)}" /></div>`
    : '';
  return `<!doctype html><html lang="${escHtml(normalized.language || 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(title)}</title><style>
:root{color-scheme:light}
*{box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",sans-serif;max-width:${geometry.width}px;margin:32px auto;padding:0 24px;color:#1d1d1f;line-height:1.6;background:#f5f5f7}
main{background:${pageColor};padding:${geometry.margins.top}px ${geometry.margins.right}px ${geometry.margins.bottom}px ${geometry.margins.left}px;border-radius:4px;box-shadow:0 12px 40px -28px rgba(0,0,0,.4);position:relative;overflow:hidden}
h1,h2,h3,h4,h5,h6{line-height:1.2;margin:1.1em 0 .45em}
h1.title{font-size:2.4em;letter-spacing:-.03em}h1{font-size:2em}p.subtitle{font-size:1.25em;color:#6e6e73;margin-top:-.4em}
p{margin:.55em 0}
table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #d2d2d7;padding:8px;text-align:left}th{background:#f5f5f7}
pre{background:#f5f5f7;padding:16px;border-radius:12px;overflow:auto}
figure.drawing,figure.chart{margin:16px 0;max-width:100%}figure.drawing svg,figure.chart svg{display:block;width:100%;height:auto;border-radius:8px}.doc-columns{column-fill:balance}
.chips span{display:inline-block;background:#f5f5f7;border-radius:999px;padding:4px 12px;margin:2px}.chips small{color:#6e6e73}
.signature{border-left:3px solid #0071e3;padding-left:12px;margin:16px 0}
.bookmark{padding:10px 12px;border:1px solid #d2d2d7;border-radius:10px;background:#f5f5f7}
.page-break{break-after:page;page-break-after:always;height:0}
.page-break[data-break="column"]{break-after:column;page-break-after:auto}
.page-break[data-break="section-continuous"]{height:12px;break-after:auto;page-break-after:auto}
.cover{overflow:hidden;border-radius:12px 12px 0 0;margin-bottom:-12px;background:#f5f5f7}.cover img{width:100%;height:100%;object-fit:cover;display:block}
.doc-header,.doc-footer{display:flex;justify-content:space-between;color:#6e6e73;font-size:12px;position:absolute;left:${geometry.margins.left}px;right:${geometry.margins.right}px}
.doc-header{top:${Math.max(20, geometry.margins.top / 2)}px}.doc-footer{bottom:${Math.max(20, geometry.margins.bottom / 2)}px}
.footnotes{font-size:.82em;color:#6e6e73;border-top:1px solid #d2d2d7;margin-top:28px;padding-top:8px}
.doc-footnote-ref{font-size:.72em;line-height:0;vertical-align:super;color:#0071e3}
.watermark{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden;font-size:clamp(48px,7vw,92px);font-weight:700;color:${escHtml(normalized.watermark?.color || '#6e6e73')};opacity:${normalized.watermark?.opacity || .08};transform:rotate(${normalized.watermark?.rotation ?? -30}deg);white-space:nowrap;pointer-events:none;z-index:1;user-select:none}
.toc{padding:10px 14px;border:1px solid #d2d2d7;border-radius:10px;background:#f5f5f7}.toc ol{list-style:none;padding:0;margin:0}.toc li{padding:3px 0}.toc li[data-level="heading2"]{padding-left:16px}.toc li[data-level="heading3"]{padding-left:32px}
.line-numbers{position:absolute;inset:0;z-index:5;pointer-events:none}.line-numbers .line-number{position:absolute;width:30px;transform:translateY(-50%);text-align:right;font:11px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#5f6368;font-variant-numeric:tabular-nums}
@media screen and (max-width:560px){body{margin:12px auto;padding:0 10px}main{padding:clamp(16px,6vw,32px);overflow:auto;overflow-wrap:anywhere}}
@media print{body{margin:0;background:#fff;max-width:none;padding:0}main{box-shadow:none;border-radius:0}.watermark{position:absolute}.doc-header,.doc-footer{position:fixed}.line-numbers .line-number{color:#444}}
</style></head><body>${cover}<main>${watermark}${lineNumberLayer}${header}${body}${footer}</main>${lineNumberScript}</body></html>`;
}

const CODE_FENCE = /^```/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{3,}/;
export function parseImportedDocument(name, rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const blocks = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }
    if (CODE_FENCE.test(line.trim())) {
      const language = line.trim().slice(3).trim() || 'text';
      index += 1;
      const code = [];
      while (index < lines.length && !CODE_FENCE.test(lines[index].trim())) { code.push(lines[index]); index += 1; }
      index += 1;
      blocks.push({ id: uid(), type: 'code', language, code: code.join('\n') });
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) { blocks.push({ id: uid(), type: 'heading' + heading[1].length, runs: textRuns(heading[2]), align: 'left' }); index += 1; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { blocks.push({ id: uid(), type: 'divider' }); index += 1; continue; }
    if (/^\s*\|.*\|\s*$/.test(line) && index + 1 < lines.length && TABLE_SEPARATOR.test(lines[index + 1])) {
      const rows = [];
      const splitRow = row => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
      rows.push(splitRow(line));
      index += 2;
      while (index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index])) { rows.push(splitRow(lines[index])); index += 1; }
      blocks.push({ id: uid(), type: 'table', rows });
      continue;
    }
    if (/^[-*+]\s+\[[ xX]\]\s+/.test(line)) {
      const items = [];
      while (index < lines.length) {
        const match = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(lines[index]);
        if (!match) break;
        items.push({ text: match[2], done: match[1].toLowerCase() === 'x' }); index += 1;
      }
      blocks.push({ id: uid(), type: 'checklist', items });
      continue;
    }
    if (/^[-*+]\s+/.test(line)) {
      const items = [];
      while (index < lines.length && /^[-*+]\s+/.test(lines[index])) { items.push({ text: lines[index].replace(/^[-*+]\s+/, ''), done: false }); index += 1; }
      blocks.push({ id: uid(), type: 'bullets', items });
      continue;
    }
    if (/^\d+[.)]\s+/.test(line)) {
      const items = [];
      while (index < lines.length && /^\d+[.)]\s+/.test(lines[index])) { items.push({ text: lines[index].replace(/^\d+[.)]\s+/, ''), done: false }); index += 1; }
      blocks.push({ id: uid(), type: 'numbers', items });
      continue;
    }
    const paragraph = [line.trim()];
    index += 1;
    while (index < lines.length && lines[index].trim() && !/^(#{1,3})\s+/.test(lines[index]) && !/^[-*+]\s+/.test(lines[index]) && !/^\d+[.)]\s+/.test(lines[index]) && !CODE_FENCE.test(lines[index].trim()) && !/^\s*\|.*\|\s*$/.test(lines[index]) && !/^\s*(-{3,}|\*{3,})\s*$/.test(lines[index])) {
      paragraph.push(lines[index].trim()); index += 1;
    }
    blocks.push({ id: uid(), type: 'paragraph', runs: textRuns(paragraph.join(' ')), align: 'left' });
  }
  if (!blocks.length) blocks.push({ id: uid(), type: 'paragraph', runs: [{ text: '' }], align: 'left' });
  const title = (String(name || 'Imported document').replace(/\.[^.]+$/, '') || 'Imported document').slice(0, 180);
  const tab = { id: uid(), title: 'Tab 1', blocks };
  return normalizeDocumentContent({ title, blocks, tabs: [tab], activeTabId: tab.id });
}

// Convert the bounded Office Word preview model (officePreview.js) into native
// Docs blocks. Text formatting, headings, lists and tables are preserved;
// embedded Word images are not imported by this text-focused conversion.
export function parseOfficePreviewDocument(preview, name = 'Imported document') {
  const blocks = [];
  const inlineRuns = runs => (Array.isArray(runs) ? runs : [])
    .filter(run => run && typeof run.text === 'string' && run.text)
    .slice(0, 500)
    .map(run => ({
      text: run.text.slice(0, 20000),
      ...(run.bold ? { bold: true } : {}),
      ...(run.italic ? { italic: true } : {}),
      ...(run.underline ? { underline: true } : {}),
    }));
  const cellText = paragraphs => (Array.isArray(paragraphs) ? paragraphs : [])
    .map(paragraph => (Array.isArray(paragraph?.runs) ? paragraph.runs : []).map(run => run?.text || '').join(''))
    .filter(Boolean).join('\n').slice(0, 2000);
  let bullets = null;
  const flushBullets = () => {
    if (bullets?.length) blocks.push({ id: uid(), type: 'bullets', items: bullets });
    bullets = null;
  };
  for (const page of Array.isArray(preview?.pages) ? preview.pages : []) {
    for (const item of Array.isArray(page?.blocks) ? page.blocks : []) {
      if (!item || item.kind === 'image') continue;
      if (item.kind === 'table') {
        flushBullets();
        const rows = (Array.isArray(item.rows) ? item.rows : []).slice(0, 200)
          .map(row => (Array.isArray(row) ? row : []).slice(0, 40).map(cellText));
        if (rows.length && rows.some(row => row.some(cell => cell))) {
          blocks.push({ id: uid(), type: 'table', headerRow: false, rows });
        }
        continue;
      }
      if (item.kind !== 'paragraph') continue;
      const runs = inlineRuns(item.runs);
      if (!runs.length) {
        flushBullets();
        continue;
      }
      if (item.bullet) {
        if (!bullets) bullets = [];
        if (bullets.length < 200) bullets.push(runs.map(run => run.text).join('').slice(0, 2000));
        continue;
      }
      flushBullets();
      const heading = Number(item.heading) || 0;
      const type = heading === 1 ? 'heading1' : heading === 2 ? 'heading2' : heading >= 3 ? 'heading3' : 'paragraph';
      const align = item.align === 'center' ? 'center' : item.align === 'end' ? 'right' : 'left';
      blocks.push({ id: uid(), type, runs, align });
    }
  }
  flushBullets();
  const limited = blocks.slice(0, 5000);
  if (!limited.length) limited.push({ id: uid(), type: 'paragraph', runs: [{ text: '' }], align: 'left' });
  const title = (String(name || 'Imported document').replace(/\.(docx|odt|rtf|html?)$/i, '') || 'Imported document').slice(0, 180);
  const tab = { id: uid(), title: 'Tab 1', blocks: limited };
  return normalizeDocumentContent({ title, blocks: limited, tabs: [tab], activeTabId: tab.id });
}

export const documentBlockTypes = ['paragraph', 'heading1', 'heading2', 'heading3', 'bullets', 'numbers', 'checklist', 'table', 'image', 'math', 'divider', 'pageBreak', 'code', 'chips', 'bookmark', 'signature', 'drawing', 'chart'];
export { TEXT_BLOCKS };
