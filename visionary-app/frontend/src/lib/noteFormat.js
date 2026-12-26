// Pure note helpers: normalization, the 12 note backgrounds, list conversion,
// rich-text runs, plain text/Markdown export, search and reminder presets.
// Live Keep (en-GB, 2026) background gallery: 12 named swatches.
export const NOTE_COLORS = Object.freeze([
  { id: 'default', label: 'Default', swatch: '#ffffff' },
  { id: 'coral', label: 'Coral', swatch: '#faafa8' },
  { id: 'peach', label: 'Peach', swatch: '#f39f76' },
  { id: 'sand', label: 'Sand', swatch: '#fff8b8' },
  { id: 'mint', label: 'Mint', swatch: '#e2f6d3' },
  { id: 'sage', label: 'Sage', swatch: '#b4ddd3' },
  { id: 'fog', label: 'Fog', swatch: '#d4e4ed' },
  { id: 'storm', label: 'Storm', swatch: '#aeccdc' },
  { id: 'dusk', label: 'Dusk', swatch: '#d3bfdb' },
  { id: 'blossom', label: 'Blossom', swatch: '#f6e2dd' },
  { id: 'clay', label: 'Clay', swatch: '#e9e3d4' },
  { id: 'chalk', label: 'Chalk', swatch: '#efeff1' },
]);
// Earlier Visionary builds stored the old ten or twelve colour ids. Map them to the closest live colour.
export const NOTE_COLOR_ALIASES = Object.freeze({
  white: 'default', red: 'coral', orange: 'peach', yellow: 'sand', green: 'mint', teal: 'sage',
  blue: 'fog', darkBlue: 'storm', purple: 'dusk', pink: 'blossom', brown: 'clay', gray: 'chalk',
  lavender: 'dusk', blush: 'blossom',
});
const NOTE_COLOR_IDS = new Set(NOTE_COLORS.map(color => color.id));
// Live Keep "2 of 2: Background" gallery: Default + nine themed note backgrounds.
export const NOTE_THEMES = Object.freeze([
  { id: 'default', label: 'Default' },
  { id: 'groceries', label: 'Groceries' },
  { id: 'food', label: 'Food' },
  { id: 'music', label: 'Music' },
  { id: 'recipes', label: 'Recipes' },
  { id: 'notes', label: 'Notes' },
  { id: 'places', label: 'Places' },
  { id: 'travel', label: 'Travel' },
  { id: 'video', label: 'Video' },
  { id: 'celebration', label: 'Celebration' },
]);
const NOTE_THEME_IDS = new Set(NOTE_THEMES.map(theme => theme.id));
export const NOTE_HEADINGS = Object.freeze(['normal', 'h1', 'h2']);
export const DRAWING_VIEWBOX = Object.freeze({ width: 1000, height: 750 });
export const DRAWING_TOOLS = Object.freeze([
  { id: 'pen', label: 'Pen', opacity: 1, widthScale: 1 },
  { id: 'marker', label: 'Marker', opacity: 0.9, widthScale: 1.8 },
  { id: 'highlighter', label: 'Highlighter', opacity: 0.35, widthScale: 3 },
  { id: 'eraser', label: 'Eraser', opacity: 1, widthScale: 1 },
]);
const DRAWING_STROKE_TOOLS = new Set(['pen', 'marker', 'highlighter']);
// Live Keep ink palette (seven primary swatches plus "More colors").
export const DRAWING_COLORS = Object.freeze([
  { id: 'black', label: 'Black', hex: '#202124', primary: true },
  { id: 'red', label: 'Red', hex: '#d93025', primary: true },
  { id: 'yellow', label: 'Yellow', hex: '#f9ab00', primary: true },
  { id: 'green', label: 'Green', hex: '#1e8e3e', primary: true },
  { id: 'cyan', label: 'Cyan', hex: '#00acc1', primary: true },
  { id: 'purple', label: 'Purple', hex: '#9334e6', primary: true },
  { id: 'brown', label: 'Brown', hex: '#795548', primary: true },
  { id: 'white', label: 'White', hex: '#ffffff' },
  { id: 'crimson', label: 'Crimson', hex: '#c2185b' },
  { id: 'amber', label: 'Amber', hex: '#ffa000' },
  { id: 'avocado-green', label: 'Avocado green', hex: '#7cb342' },
  { id: 'cobalt-blue', label: 'Cobalt blue', hex: '#1a73e8' },
  { id: 'deep-purple', label: 'Deep purple', hex: '#5e35b1' },
  { id: 'dark-brown', label: 'Dark brown', hex: '#5d4037' },
  { id: 'dark-grey', label: 'Dark grey', hex: '#616161' },
  { id: 'hot-pink', label: 'Hot pink', hex: '#ff4081' },
  { id: 'orange', label: 'Orange', hex: '#ff6d00' },
  { id: 'lime', label: 'Lime', hex: '#aeea00' },
  { id: 'blue', label: 'Blue', hex: '#2962ff' },
  { id: 'violet', label: 'Violet', hex: '#7c4dff' },
  { id: 'teal', label: 'Teal', hex: '#009688' },
  { id: 'light-grey', label: 'Light grey', hex: '#bdbdbd' },
  { id: 'light-pink', label: 'Light pink', hex: '#f8bbd0' },
  { id: 'light-orange', label: 'Light orange', hex: '#ffcc80' },
  { id: 'light-green', label: 'Light green', hex: '#aed581' },
  { id: 'light-blue', label: 'Light blue', hex: '#90caf9' },
  { id: 'lavender', label: 'Lavender', hex: '#b39ddb' },
  { id: 'light-teal', label: 'Light teal', hex: '#80deea' },
]);
export const TRASH_RETENTION_DAYS = 7;
export const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 86400000;
export const NOTE_MAX_ATTACHMENTS = 20;
export const NOTE_IMAGE_MAX_BYTES = 25 * 1024 * 1024;
const NOTE_IMAGE_UPLOAD_MIMES = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' });
const NOTE_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isImageMimeType(mimeType) {
  return String(mimeType || '').toLowerCase().startsWith('image/');
}

export function validateNoteImageUpload(file, { maxBytes = NOTE_IMAGE_MAX_BYTES } = {}) {
  const name = String(file?.name || '');
  const extension = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  const expected = NOTE_IMAGE_UPLOAD_MIMES[extension];
  if (!expected) return { ok: false, error: 'type' };
  const declared = String(file?.type || file?.mimeType || '').split(';')[0].trim().toLowerCase();
  if (declared && declared !== 'application/octet-stream' && declared !== expected) return { ok: false, error: 'type' };
  const size = Number(file?.size);
  if (!Number.isFinite(size) || size < 1) return { ok: false, error: 'empty' };
  if (size > maxBytes) return { ok: false, error: 'size', maxBytes };
  return { ok: true, mimeType: expected, size };
}

function localDateStamp(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function noteEventLink(content) {
  const eventId = typeof content?.linkedEventId === 'string' ? content.linkedEventId.trim() : '';
  if (!NOTE_UUID_PATTERN.test(eventId)) return null;
  const title = typeof content?.eventTitle === 'string' ? content.eventTitle.trim().slice(0, 180) : '';
  const explicitDate = typeof content?.eventDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(content.eventDate) ? content.eventDate : '';
  const startsAt = content?.linkedEventStartsAt || content?.eventStartsAt || content?.startsAt || content?.reminderAt || '';
  return { eventId, title, date: explicitDate || localDateStamp(startsAt) };
}

export function noteCalendarHref(content) {
  const link = noteEventLink(content);
  if (!link) return '';
  const base = `/dashboard/calendar?event=${encodeURIComponent(link.eventId)}`;
  const instant = content.linkedEventStartsAt || content.eventStartsAt;
  const date = instant && Number.isFinite(Date.parse(instant)) ? new Date(instant).toISOString() : link.date;
  return `${base}${date ? `&date=${encodeURIComponent(date)}` : ''}&view=day`;
}
// Time-of-day choices inside "Select date and time" (live Keep hours: 8, 13, 18, 20).
export const REMINDER_PRESETS = Object.freeze([
  { id: 'morning', label: 'Morning', hour: 8 },
  { id: 'afternoon', label: 'Afternoon', hour: 13 },
  { id: 'evening', label: 'Evening', hour: 18 },
  { id: 'night', label: 'Night', hour: 20 },
]);
export const REMINDER_QUICK_PRESETS = Object.freeze([
  { id: 'laterToday', label: 'Later today' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'nextWeek', label: 'Next week' },
]);

export function normalizeNoteColor(value) {
  if (typeof value !== 'string') return 'default';
  if (NOTE_COLOR_IDS.has(value)) return value;
  return NOTE_COLOR_ALIASES[value] || 'default';
}
export function noteColorSwatch(value) {
  const id = normalizeNoteColor(value);
  return (NOTE_COLORS.find(color => color.id === id) || NOTE_COLORS[0]).swatch;
}
export function normalizeNoteTheme(value) {
  if (typeof value !== 'string') return 'default';
  const id = value.trim().toLowerCase();
  if (NOTE_THEME_IDS.has(id)) return id;
  if (id === 'grocery') return 'groceries';
  if (id === 'recipe') return 'recipes';
  return 'default';
}
function normalizeDrawingColor(value, fallback = '#202124') {
  if (typeof value !== 'string') return fallback;
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return fallback;
  const raw = match[1].length === 3 ? match[1].split('').map(char => char + char).join('') : match[1];
  return '#' + raw.toLowerCase();
}
export function drawingColorHex(value) { return normalizeDrawingColor(value); }
export function drawingTool(id) {
  return DRAWING_TOOLS.find(tool => tool.id === id) || DRAWING_TOOLS[0];
}
export function drawingToolOpacity(tool) {
  return drawingTool(tool).opacity;
}
function clampDrawingPoint(value, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.round(Math.min(max, Math.max(0, parsed)) * 10) / 10;
}
export function normalizeDrawingStrokes(raw) {
  if (!Array.isArray(raw)) return [];
  const strokes = [];
  for (const stroke of raw) {
    if (strokes.length >= 400) break;
    if (!stroke || typeof stroke !== 'object') continue;
    const tool = DRAWING_STROKE_TOOLS.has(stroke.tool) ? stroke.tool : 'pen';
    const points = [];
    if (Array.isArray(stroke.points)) {
      for (const point of stroke.points) {
        if (points.length >= 1500) break;
        if (!Array.isArray(point) || point.length < 2) continue;
        const x = clampDrawingPoint(point[0], DRAWING_VIEWBOX.width);
        const y = clampDrawingPoint(point[1], DRAWING_VIEWBOX.height);
        if (x === null || y === null) continue;
        const last = points[points.length - 1];
        if (last && last[0] === x && last[1] === y) continue;
        points.push([x, y]);
      }
    }
    if (!points.length) continue;
    const rawSize = Number(stroke.size);
    const size = Number.isFinite(rawSize) ? Math.round(Math.min(64, Math.max(1, rawSize)) * 10) / 10 : 6;
    strokes.push({
      id: String(stroke.id || crypto.randomUUID()), tool,
      color: normalizeDrawingColor(stroke.color), size, points,
    });
  }
  return strokes;
}
export function normalizeNoteDrawings(raw) {
  if (!Array.isArray(raw)) return [];
  const drawings = [];
  for (const drawing of raw) {
    if (drawings.length >= 20) break;
    if (!drawing || typeof drawing !== 'object') continue;
    const strokes = normalizeDrawingStrokes(drawing.strokes);
    if (!strokes.length) continue;
    drawings.push({ id: String(drawing.id || crypto.randomUUID()), strokes });
  }
  return drawings;
}
export function createNoteDrawing(strokes = []) {
  return { id: crypto.randomUUID(), strokes: normalizeDrawingStrokes(strokes) };
}
export function drawingPath(points) {
  if (!Array.isArray(points) || !points.length) return '';
  const clean = points.filter(point => Array.isArray(point) && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1])));
  if (!clean.length) return '';
  if (clean.length === 1) return `M ${clean[0][0]} ${clean[0][1]} L ${clean[0][0]} ${clean[0][1]}`;
  if (clean.length === 2) return `M ${clean[0][0]} ${clean[0][1]} L ${clean[1][0]} ${clean[1][1]}`;
  let path = `M ${clean[0][0]} ${clean[0][1]}`;
  for (let index = 1; index < clean.length - 1; index += 1) {
    const [cx, cy] = clean[index];
    const [nx, ny] = clean[index + 1];
    const mx = Math.round(((cx + nx) / 2) * 10) / 10;
    const my = Math.round(((cy + ny) / 2) * 10) / 10;
    path += ` Q ${cx} ${cy} ${mx} ${my}`;
  }
  const last = clean[clean.length - 1];
  path += ` L ${last[0]} ${last[1]}`;
  return path;
}
function pointSegmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  if (!dx && !dy) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
export function strokeHitByPoint(stroke, x, y, radius = 24) {
  if (!stroke || !Array.isArray(stroke.points) || !stroke.points.length) return false;
  const limit = Math.max(8, Number(radius) || 24) + Math.max(0, Number(stroke.size) || 4) / 2;
  const points = stroke.points;
  if (points.length === 1) return Math.hypot(x - points[0][0], y - points[0][1]) <= limit;
  for (let index = 1; index < points.length; index += 1) {
    if (pointSegmentDistance(x, y, points[index - 1][0], points[index - 1][1], points[index][0], points[index][1]) <= limit) return true;
  }
  return false;
}
export function eraseDrawingStrokes(strokes, x, y, radius = 24) {
  const source = Array.isArray(strokes) ? strokes : [];
  const kept = source.filter(stroke => !strokeHitByPoint(stroke, x, y, radius));
  return { strokes: kept, removed: source.length - kept.length };
}
export function reorderNoteIds(ids, draggedId, targetId) {
  const source = Array.isArray(ids) ? [...ids] : [];
  const from = source.indexOf(draggedId);
  const to = source.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return source;
  const [item] = source.splice(from, 1);
  source.splice(to, 0, item);
  return source;
}
export function sequenceNoteOrders(ids, step = 10) {
  return (Array.isArray(ids) ? ids : []).map((id, index) => ({ id, order: (index + 1) * step }));
}
export function trashRetention(trashedAt, now = Date.now()) {
  const start = Date.parse(trashedAt || '');
  if (!Number.isFinite(start)) return null;
  const purgeAt = start + TRASH_RETENTION_MS;
  const remainingMs = purgeAt - Number(now);
  return {
    purgeAt: new Date(purgeAt).toISOString(), remainingMs,
    daysLeft: Math.max(0, Math.ceil(remainingMs / 86400000)), expired: remainingMs <= 0,
  };
}
export function reminderState(reminderAt, now = Date.now()) {
  const due = Date.parse(reminderAt || '');
  if (!Number.isFinite(due)) return null;
  return { dueAt: new Date(due).toISOString(), overdue: due <= Number(now), remainingMs: due - Number(now) };
}
export function reminderNotificationKey(noteId, reminderAt) {
  return `${String(noteId || '')}|${String(reminderAt || '')}`;
}
export function splitReminderCards(cards, now = Date.now()) {
  const overdue = [];
  const upcoming = [];
  for (const card of Array.isArray(cards) ? cards : []) {
    const reminderAt = card?.content?.reminderAt || card?.reminderAt || null;
    const state = reminderState(reminderAt, now);
    if (!state) continue;
    if (state.overdue) overdue.push(card); else upcoming.push(card);
  }
  const byDue = (a, b) => Date.parse(a?.content?.reminderAt || a?.reminderAt || '') - Date.parse(b?.content?.reminderAt || b?.reminderAt || '');
  return { overdue: overdue.sort(byDue), upcoming: upcoming.sort(byDue) };
}
export function dueReminderAlerts(cards, now = Date.now(), fired = new Set()) {
  const alerts = [];
  for (const card of Array.isArray(cards) ? cards : []) {
    const reminderAt = card?.content?.reminderAt;
    const state = reminderState(reminderAt, now);
    if (!state?.overdue) continue;
    const noteId = card?.note?.id || card?.id || '';
    const key = reminderNotificationKey(noteId, reminderAt);
    if (fired && typeof fired.has === 'function' && fired.has(key)) continue;
    alerts.push({ card, noteId, reminderAt, key });
  }
  return alerts.sort((a, b) => Date.parse(a.reminderAt) - Date.parse(b.reminderAt));
}
export function parseNoteTags(value) {
  const tags = [];
  const seen = new Set();
  for (const part of String(value ?? '').split(',')) {
    const tag = part.trim().slice(0, 40).trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= 30) break;
  }
  return tags;
}
export function noteBodyText(content) {
  return (content?.blocks || []).map(block => (block.runs || [{ text: block.text || '' }]).map(run => run.text || '').join('')).filter(Boolean).join('\n');
}
export function noteRunsToMarkdown(runs) {
  return (runs || []).map(run => {
    let text = String(run.text || '');
    if (!text) return '';
    if (run.bold && run.italic) text = `***${text}***`;
    else if (run.bold) text = `**${text}**`;
    else if (run.italic) text = `*${text}*`;
    if (run.underline) text = `<u>${text}</u>`;
    return text;
  }).join('');
}
export function notePlainText(content) {
  const parts = [noteBodyText(content)];
  const checklist = (content?.checklist || []).map(item => `${item.done ? '[x]' : '[ ]'} ${item.text || ''}`.trim()).filter(item => item !== '[ ]');
  if (checklist.length) parts.push(checklist.join('\n'));
  return parts.filter(Boolean).join('\n\n');
}
function docBlockId() {
  return globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function trimDocRuns(runs) {
  const out = runs.map(run => ({ ...run }));
  let start = 0;
  while (start < out.length) {
    const text = out[start].text.replace(/^\s+/, '');
    if (text) { out[start].text = text; break; }
    out[start].text = '';
    start += 1;
  }
  let end = out.length - 1;
  while (end >= start) {
    const text = out[end].text.replace(/\s+$/, '');
    if (text) { out[end].text = text; break; }
    out[end].text = '';
    end -= 1;
  }
  return out.filter(run => run.text);
}

function noteBlockLines(blocks) {
  const lines = [];
  let current = [];
  function pushCurrent() {
    const trimmed = trimDocRuns(current);
    if (trimmed.length) lines.push(trimmed);
    current = [];
  }
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const rawRuns = Array.isArray(block?.runs) && block.runs.length ? block.runs : [{ text: block?.text || '' }];
    for (const raw of rawRuns) {
      const text = String(raw?.text || '');
      if (!text) continue;
      const marks = {};
      if (raw?.bold) marks.bold = true;
      if (raw?.italic) marks.italic = true;
      if (raw?.underline) marks.underline = true;
      const parts = text.split('\n');
      parts.forEach((part, index) => {
        if (index > 0) pushCurrent();
        if (!part) return;
        const last = current[current.length - 1];
        if (last && ['bold', 'italic', 'underline'].every(key => Boolean(last[key]) === Boolean(marks[key]))) last.text += part;
        else current.push({ text: part, ...marks });
      });
    }
    pushCurrent();
  }
  pushCurrent();
  return lines;
}

// Copy to Docs block builder: title heading, formatted body runs, checklist and image
// attachments by original Files item reference. Drawings stay in Notes (Docs drawing schema differs).
export function noteToDocBlocks(content, { title = '' } = {}) {
  const resolvedTitle = String(title || content?.title || noteDisplayTitle(content) || 'Untitled note').trim().slice(0, 180) || 'Untitled note';
  const blocks = [{ id: docBlockId(), type: 'heading1', runs: [{ text: resolvedTitle }], align: 'left' }];
  for (const runs of noteBlockLines(content?.blocks)) {
    blocks.push({ id: docBlockId(), type: 'paragraph', runs, align: 'left' });
  }
  const checklist = Array.isArray(content?.checklist) ? content.checklist : [];
  if (checklist.length) {
    blocks.push({
      id: docBlockId(), type: 'checklist',
      items: checklist.map(item => ({ text: String(item?.text || ''), done: Boolean(item?.done) })),
    });
  }
  const attachments = Array.isArray(content?.attachments) ? content.attachments : [];
  for (const file of attachments) {
    if (!file?.itemId || !NOTE_UUID_PATTERN.test(String(file.itemId))) continue;
    if (!isImageMimeType(file.mimeType) && !isImageMimeType(file.type)) continue;
    const name = String(file.name || 'Image').slice(0, 200);
    blocks.push({
      id: docBlockId(), type: 'image', itemId: file.itemId, src: '', caption: name, alt: name,
      width: 100, align: 'center', borderStyle: 'solid', recolor: 'none',
    });
  }
  return blocks;
}

export function noteMarkdown(content) {
  const lines = [];
  const title = String(content?.title || 'Untitled note').trim() || 'Untitled note';
  lines.push(`# ${title}`, '');
  const body = (content?.blocks || []).map(block => noteRunsToMarkdown(block.runs || [{ text: block.text || '' }])).filter(Boolean).join('\n\n');
  if (body) lines.push(body, '');
  if ((content?.checklist || []).length) {
    lines.push('## Checklist', '');
    for (const item of content.checklist) lines.push(`${item.indent ? '  ' : ''}- [${item.done ? 'x' : ' '}] ${item.text || ''}`.trimEnd());
    lines.push('');
  }
  const meta = [];
  if (content?.notebook) meta.push(`Notebook: ${content.notebook}`);
  if (Array.isArray(content?.tags) && content.tags.length) meta.push(`Tags: ${content.tags.join(', ')}`);
  if (content?.reminderAt) meta.push(`Reminder: ${content.reminderAt}`);
  if (Array.isArray(content?.linkedNotes) && content.linkedNotes.length) meta.push(`Linked notes: ${content.linkedNotes.map(link => link.title || link.id).join(', ')}`);
  if (Array.isArray(content?.attachments) && content.attachments.length) meta.push(`Attachments: ${content.attachments.map(file => file.name || file.itemId).join(', ')}`);
  if (Array.isArray(content?.drawings) && content.drawings.length) meta.push(`Drawings: ${content.drawings.length}`);
  if (typeof content?.eventTitle === 'string' && content.eventTitle.trim()) meta.push(`Event: ${content.eventTitle.trim()}`);
  if (meta.length) lines.push('---', '', ...meta.map(line => `- ${line}`));
  return lines.join('\n').trimEnd() + '\n';
}
export function noteWordCount(content) {
  const text = `${noteBodyText(content)} ${(content?.checklist || []).map(item => item.text || '').join(' ')}`.trim();
  return text ? text.split(/\s+/).filter(Boolean).length : 0;
}
export function checklistProgress(content) {
  const items = content?.checklist || [];
  return { done: items.filter(item => item.done).length, total: items.length };
}
export function checklistPercent(content) {
  const { done, total } = checklistProgress(content);
  return total ? Math.round((done / total) * 100) : 0;
}
export function isListNote(content) {
  return Array.isArray(content?.checklist) && content.checklist.length > 0 && !noteBodyText(content).trim();
}
// "Show checkboxes": turn the note's text lines into list items (legacy mixed notes keep their existing rows).
export function noteToChecklist(content) {
  if (isListNote(content)) return content;
  const lines = noteBodyText(content).split('\n').map(line => line.trim()).filter(Boolean).slice(0, 300);
  const existing = Array.isArray(content?.checklist) ? content.checklist : [];
  const created = lines.map(text => ({ id: crypto.randomUUID(), text: text.slice(0, 1000), done: false, indent: 0 }));
  const checklist = [...created, ...existing].slice(0, 300);
  if (!checklist.length) checklist.push({ id: crypto.randomUUID(), text: '', done: false, indent: 0 });
  return {
    ...content,
    checklist,
    blocks: [{ id: content?.blocks?.[0]?.id || crypto.randomUUID(), type: 'paragraph', runs: [{ text: '' }], align: 'left' }],
  };
}
// "Hide checkboxes": merge list items back into the note body.
export function checklistToNote(content) {
  const items = Array.isArray(content?.checklist) ? content.checklist : [];
  const text = items.map(item => item.text || '').join('\n').replace(/\n+$/, '');
  return {
    ...content,
    checklist: [],
    blocks: [{ id: content?.blocks?.[0]?.id || crypto.randomUUID(), type: 'paragraph', runs: [{ text }], align: 'left' }],
  };
}
export function addChecklistItem(checklist, { toBottom = false, afterId = null, text = '' } = {}) {
  const item = { id: crypto.randomUUID(), text: String(text).slice(0, 1000), done: false, indent: 0 };
  const items = Array.isArray(checklist) ? [...checklist] : [];
  if (afterId) {
    const index = items.findIndex(row => row.id === afterId);
    items.splice(index >= 0 ? index + 1 : items.length, 0, item);
  } else if (toBottom) items.push(item);
  else items.unshift(item);
  return { checklist: items, id: item.id };
}
export function removeChecklistItem(checklist, id) {
  return (Array.isArray(checklist) ? checklist : []).filter(item => item.id !== id);
}
export function moveChecklistItem(checklist, id, offset) {
  const items = Array.isArray(checklist) ? [...checklist] : [];
  const index = items.findIndex(item => item.id === id);
  const next = index + offset;
  if (index < 0 || next < 0 || next >= items.length) return items;
  const [item] = items.splice(index, 1);
  items.splice(next, 0, item);
  return items;
}
export function toggleChecklistIndent(checklist, id) {
  const items = (Array.isArray(checklist) ? checklist : []).map(item => ({ ...item }));
  const index = items.findIndex(item => item.id === id);
  if (index <= 0) return items; // The first list item cannot be indented.
  items[index].indent = items[index].indent === 1 ? 0 : 1;
  return items;
}
export function sortCheckedToBottom(checklist) {
  const items = Array.isArray(checklist) ? checklist : [];
  return [...items.filter(item => !item.done), ...items.filter(item => item.done)];
}
export function noteCardPreview(content) {
  const title = String(content?.title || '').trim();
  const body = noteBodyText(content).trim();
  if (isListNote(content)) return { title, text: '' };
  if (title) return { title, text: body };
  if (!body) return { title: '', text: '' };
  const [first = '', ...rest] = body.split('\n');
  return { title: first.trim(), text: rest.join('\n').trim() };
}
export function noteDisplayTitle(content) {
  const preview = noteCardPreview(content);
  if (preview.title) return preview.title;
  if (isListNote(content)) {
    const first = content.checklist.find(item => String(item.text || '').trim());
    if (first) return String(first.text).trim();
  }
  return '';
}
export function noteFileName(content) {
  return noteDisplayTitle(content) || 'Untitled note';
}
export function noteIsEmpty(content) {
  if (!content) return true;
  return !String(content.title || '').trim()
    && !noteBodyText(content).trim()
    && !(content.checklist || []).some(item => String(item.text || '').trim())
    && !(content.attachments || []).length
    && !(content.drawings || []).length
    && !(content.tags || []).length
    && !content.reminderAt
    && !content.linkedEventId
    && normalizeNoteColor(content.color) === 'default'
    && normalizeNoteTheme(content.theme) === 'default'
    && content.archived !== true;
}
export function noteMatchesQuery(content, query) {
  const tokens = String(query ?? '').toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const haystack = [
    content?.title || '',
    noteBodyText(content),
    ...(content?.checklist || []).map(item => item?.text || ''),
    ...(content?.tags || []),
    ...(content?.attachments || []).map(file => file?.name || ''),
    content?.eventTitle || '',
  ].join('\n').toLocaleLowerCase();
  return tokens.every(token => haystack.includes(token));
}
// Quick reminder picks (Later today, Tomorrow, Next week) and time-of-day choices.
export function reminderPreset(kind, base = new Date()) {
  const now = new Date(base);
  if (Number.isNaN(now.getTime())) return null;
  const date = new Date(now);
  if (kind === 'laterToday' || kind === 'later-today') {
    date.setHours(20, 0, 0, 0);
    if (date.getTime() <= now.getTime()) {
      // After 8 PM: next whole hour, or tomorrow morning when today is spent.
      date.setTime(now.getTime());
      date.setMinutes(0, 0, 0);
      date.setHours(date.getHours() + 1);
      if (date.getDate() !== now.getDate()) { date.setDate(now.getDate() + 1); date.setHours(8, 0, 0, 0); }
    }
    return date.toISOString();
  }
  if (kind === 'tomorrow') {
    date.setDate(date.getDate() + 1);
    date.setHours(8, 0, 0, 0);
    return date.toISOString();
  }
  if (kind === 'nextWeek' || kind === 'nextweek') {
    const add = ((8 - date.getDay()) % 7) || 7; // next Monday morning
    date.setDate(date.getDate() + add);
    date.setHours(8, 0, 0, 0);
    return date.toISOString();
  }
  const preset = REMINDER_PRESETS.find(row => row.id === kind);
  if (!preset) return null;
  date.setHours(preset.hour, 0, 0, 0);
  if (date.getTime() <= now.getTime()) date.setDate(date.getDate() + 1);
  return date.toISOString();
}
// "Edited at 21:59" today, otherwise a short date/time label.
export function noteEditedLabel(iso, locale = 'en', base = new Date()) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date(base);
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  return new Intl.DateTimeFormat(locale, sameDay ? { hour: '2-digit', minute: '2-digit', hour12: false } : { day: 'numeric', month: 'short' }).format(date);
}
export function normalizeNote(content, fallbackTitle = '') {
  const source = content && typeof content === 'object' ? JSON.parse(JSON.stringify(content)) : {};
  const {
    attachment: legacyAttachment, linkedEventId: rawLinkedEventId, eventTitle: rawEventTitle, linkedEventTitle: rawLinkedEventTitle,
    copiedDocId: rawCopiedDocId, ...rest
  } = source;
  const blocks = Array.isArray(source.blocks) && source.blocks.length
    ? source.blocks.map(block => ({ ...block, id: String(block?.id || crypto.randomUUID()), runs: Array.isArray(block?.runs) && block.runs.length ? block.runs : [{ text: String(block?.text || '') }] }))
    : [{ id: crypto.randomUUID(), type: 'paragraph', runs: [{ text: '' }], align: 'left' }];
  const tags = [];
  const seenTags = new Set();
  for (const raw of Array.isArray(source.tags) ? source.tags : []) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim().slice(0, 40).trim();
    if (!tag || seenTags.has(tag)) continue;
    seenTags.add(tag);
    tags.push(tag);
    if (tags.length >= 30) break;
  }
  const checklist = Array.isArray(source.checklist) ? source.checklist.filter(item => item && typeof item === 'object').map(item => ({
    id: String(item.id || crypto.randomUUID()), text: String(item.text || '').slice(0, 1000), done: Boolean(item.done), indent: item.indent === 1 ? 1 : 0,
  })).slice(0, 300) : [];
  const attachments = [];
  const seen = new Set();
  const pushAttachment = file => {
    if (!file || !file.itemId || seen.has(file.itemId)) return;
    const text = String(file.itemId);
    if (!/^[a-f0-9-]{36}$/i.test(text)) return;
    seen.add(text);
    const size = Number(file.size);
    attachments.push({
      itemId: text, name: String(file.name || 'Attachment').slice(0, 200),
      mimeType: String(file.mimeType || 'application/octet-stream').slice(0, 120),
      ...(Number.isFinite(size) && size >= 0 ? { size } : {}),
    });
  };
  if (Array.isArray(source.attachments)) source.attachments.forEach(pushAttachment);
  if (legacyAttachment?.itemId) pushAttachment(legacyAttachment);
  const linkedNotes = Array.isArray(source.linkedNotes)
    ? source.linkedNotes.filter(link => link && typeof link === 'object' && typeof link.id === 'string' && link.id).map(link => ({ id: link.id, title: String(link.title || 'Note').slice(0, 180) })).slice(0, 30)
    : [];
  const reminderAt = typeof source.reminderAt === 'string' && source.reminderAt && !Number.isNaN(Date.parse(source.reminderAt)) ? source.reminderAt : null;
  const drawings = normalizeNoteDrawings(source.drawings);
  const order = typeof source.order === 'number' && Number.isFinite(source.order) ? Math.max(-1_000_000_000, Math.min(1_000_000_000, source.order)) : null;
  const linkedEventId = typeof rawLinkedEventId === 'string' && NOTE_UUID_PATTERN.test(rawLinkedEventId.trim()) ? rawLinkedEventId.trim() : null;
  const eventTitleSource = typeof rawEventTitle === 'string' && rawEventTitle.trim() ? rawEventTitle : rawLinkedEventTitle;
  const eventTitle = typeof eventTitleSource === 'string' ? eventTitleSource.trim().slice(0, 180) : '';
  const copiedDocId = typeof rawCopiedDocId === 'string' && NOTE_UUID_PATTERN.test(rawCopiedDocId.trim()) ? rawCopiedDocId.trim() : '';
  return {
    ...rest,
    title: typeof source.title === 'string' ? source.title : (typeof fallbackTitle === 'string' ? fallbackTitle : ''),
    blocks, checklist, tags, attachments, linkedNotes, reminderAt, drawings, order,
    linkedEventId, ...(eventTitle ? { eventTitle } : {}), ...(copiedDocId ? { copiedDocId } : {}),
    pinned: source.pinned === true,
    archived: source.archived === true,
    color: normalizeNoteColor(source.color),
    theme: normalizeNoteTheme(source.theme),
    heading: source.heading === 'h1' || source.heading === 'h2' ? source.heading : 'normal',
    notebook: typeof source.notebook === 'string' && source.notebook ? source.notebook : '',
  };
}
export function toDateTimeLocal(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function fromDateTimeLocal(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// The editor models an unsorted position as null. The API accepts finite positions only.
export function notePayload(note) {
  return note.order === null ? { ...note, order: undefined } : note;
}
