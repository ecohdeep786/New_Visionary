// Pure helpers for Docs cross-app interconnections: smart chips, calendar/task
// drafts, link targets and search filtering. Kept free of DOM/React code so the
// editor UI and regression tests share one behaviour model.
import { blockPlainText } from './documentFormat.js';
import { localDateTimeToUtc } from './calendarFormat.js';

const UUID = /^[a-f0-9-]{36}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EMAIL_SCAN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;

export const CHIP_APP_ROUTES = {
  document: 'documents',
  sheet: 'sheets',
  slide: 'slides',
  form: 'forms',
  note: 'notes',
  canvas: 'canvas',
  project: 'projects',
  tasklist: 'tasks',
};

export function routeForItemKind(kind) {
  return CHIP_APP_ROUTES[String(kind || '')] || 'files';
}

export function safeHttpUrl(value) {
  const text = String(value || '').trim();
  if (!/^https?:\/\//i.test(text)) return '';
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString().slice(0, 2000) : '';
  } catch {
    return '';
  }
}

export function validTimeZone(value) {
  const zone = String(value || '').trim();
  if (!zone || zone.length > 80) return '';
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone }).format(new Date());
    return zone;
  } catch {
    return '';
  }
}

export function localDateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function validDateKey(value) {
  const key = String(value || '').trim();
  if (!DATE_KEY.test(key)) return '';
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? key : '';
}

export function calendarEventWindow(now = new Date()) {
  const base = now instanceof Date ? now.getTime() : Date.parse(now);
  const safe = Number.isFinite(base) ? base : Date.now();
  return {
    start: new Date(safe - 30 * DAY).toISOString(),
    end: new Date(safe + 90 * DAY).toISOString(),
  };
}

export function calendarEventWhen(event, locale = 'en') {
  const startIso = event?.occurrenceStart || event?.startsAt;
  const start = new Date(startIso);
  if (!Number.isFinite(start.getTime())) return '';
  const language = locale || 'en';
  const zone = validTimeZone(event?.timezone);
  const options = event?.allDay
    ? { dateStyle: 'medium' }
    : { dateStyle: 'medium', timeStyle: 'short' };
  if (zone) options.timeZone = zone;
  try {
    return new Intl.DateTimeFormat(language, options).format(start);
  } catch {
    try {
      delete options.timeZone;
      return new Intl.DateTimeFormat(language, options).format(start);
    } catch {
      return start.toISOString().slice(0, 16).replace('T', ' ');
    }
  }
}

export function calendarEventPath(eventId, eventDate) {
  if (typeof eventId !== 'string' || !eventId.trim()) return '';
  const date = Number.isFinite(Date.parse(eventDate)) ? new Date(eventDate).toISOString() : new Date().toISOString();
  return `/dashboard/calendar?event=${encodeURIComponent(eventId.trim())}&date=${encodeURIComponent(date)}&view=day`;
}

export function taskPath(taskId, listId = '') {
  const params = new URLSearchParams();
  if (taskId) params.set('task', String(taskId));
  if (listId) params.set('list', String(listId));
  return '/dashboard/tasks' + (params.size ? `?${params.toString()}` : '');
}

export function chipFromFile(file, detail = 'File') {
  const id = typeof file?.id === 'string' && UUID.test(file.id) ? file.id : null;
  return {
    kind: 'file',
    label: String(file?.name || 'File').slice(0, 200),
    detail: String(detail || 'File').slice(0, 300),
    itemId: id,
    itemKind: String(file?.kind || 'file').slice(0, 40),
  };
}

export function chipFromEvent(event, locale = 'en') {
  const eventDate = [event?.occurrenceStart, event?.startsAt].find(value => typeof value === 'string' && Number.isFinite(Date.parse(value))) || '';
  const location = String(event?.location || '').trim().slice(0, 200);
  const detail = [
    calendarEventWhen(event, locale),
    location,
  ].filter(Boolean).join(' \u00b7 ').slice(0, 300);
  return {
    kind: 'event',
    label: (String(event?.title || '').trim() || 'Event').slice(0, 200),
    detail: detail || 'Calendar event',
    eventId: typeof event?.id === 'string' ? event.id.slice(0, 100) : '',
    eventDate,
    meetingUrl: safeHttpUrl(event?.meetingUrl),
    location,
    timezone: validTimeZone(event?.timezone),
  };
}

export function formatTaskDueCompact(dueAt, locale = 'en') {
  const date = new Date(dueAt);
  if (!Number.isFinite(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale || 'en', { dateStyle: 'medium' }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function chipFromTask(task, listName = '', locale = 'en') {
  const due = formatTaskDueCompact(task?.dueAt, locale);
  const detail = [
    String(listName || '').trim().slice(0, 120),
    due || (task?.completedAt ? 'Completed' : ''),
  ].filter(Boolean).join(' \u00b7 ').slice(0, 300);
  return {
    kind: 'task',
    label: (String(task?.title || '').trim() || 'Task').slice(0, 200),
    detail: detail || 'Task',
    taskId: typeof task?.id === 'string' ? task.id.slice(0, 100) : '',
    listId: typeof task?.listItemId === 'string' ? task.listItemId.slice(0, 100) : '',
    dueAt: typeof task?.dueAt === 'string' && Number.isFinite(Date.parse(task.dueAt)) ? task.dueAt : '',
    completed: Boolean(task?.completedAt),
  };
}

export function chipFromPerson(person) {
  const email = String(person?.email || '').trim().toLowerCase();
  const validEmail = EMAIL.test(email) && email.length <= 254 ? email : '';
  const displayName = String(person?.displayName || person?.name || '').trim().slice(0, 200);
  return {
    kind: 'person',
    label: (displayName || validEmail || 'Person').slice(0, 200),
    detail: (validEmail || String(person?.role || '').trim() || 'Person').slice(0, 300),
    uid: typeof person?.uid === 'string' ? person.uid.slice(0, 128) : '',
    email: validEmail,
    displayName,
  };
}

export function chipExternalHref(chip) {
  if (!chip || typeof chip !== 'object') return '';
  if (chip.kind === 'person' && EMAIL.test(String(chip.email || ''))) return `mailto:${String(chip.email).trim().toLowerCase()}`;
  if (chip.kind === 'event') {
    if (safeHttpUrl(chip.meetingUrl)) return safeHttpUrl(chip.meetingUrl);
    if (chip.eventId) return calendarEventPath(chip.eventId, chip.eventDate);
  }
  if (chip.kind === 'task' && chip.taskId) return taskPath(chip.taskId, chip.listId);
  if (chip.kind === 'file' && chip.itemId && UUID.test(chip.itemId)) {
    const route = routeForItemKind(chip.itemKind);
    return `/dashboard/${route}?item=${encodeURIComponent(chip.itemId)}`;
  }
  return '';
}

export function filterCalendarChoices(events = [], query = '') {
  const term = String(query || '').trim().toLowerCase();
  return (Array.isArray(events) ? events : [])
    .filter(event => event && !event.sourceKind && !event.readOnly)
    .filter(event => {
      if (!term) return true;
      const haystack = [
        event.title,
        event.description,
        event.location,
        ...(Array.isArray(event.attendees) ? event.attendees.map(person => person?.email || '') : []),
        calendarEventWhen(event, 'en'),
      ].join(' ').toLowerCase();
      return haystack.includes(term);
    });
}

export function filterTaskChoices(tasks = [], query = '') {
  const term = String(query || '').trim().toLowerCase();
  return (Array.isArray(tasks) ? tasks : [])
    .filter(task => task && typeof task.id === 'string' && typeof task.title === 'string')
    .filter(task => !term || [task.title, task.notes, task.dueAt].filter(Boolean).join(' ').toLowerCase().includes(term));
}

export function filterPeopleChoices(people = [], query = '') {
  const term = String(query || '').trim().toLowerCase();
  return (Array.isArray(people) ? people : [])
    .filter(person => person && typeof person === 'object' && (person.uid || person.email))
    .filter(person => !term || [person.displayName, person.name, person.email, person.role].filter(Boolean).join(' ').toLowerCase().includes(term));
}

export function chipDateValue(chip, now = new Date()) {
  if (!chip || chip.kind !== 'date') return '';
  const explicit = validDateKey(chip.date);
  if (explicit) return explicit;
  const parsed = Date.parse(String(chip.label || ''));
  if (Number.isFinite(parsed)) return localDateKey(new Date(parsed));
  return localDateKey(now);
}

function parseClock(value) {
  const match = /^(\d{1,2}):(\d{2})\s*(am|pm)?$/i.exec(String(value || '').trim());
  if (!match) return '';
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = (match[3] || '').toLowerCase();
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return '';
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function textLines(blocks) {
  const lines = [];
  for (const block of blocks || []) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'chips') {
      for (const chip of block.chips || []) {
        if (chip?.label) lines.push(String(chip.label));
        if (chip?.detail) lines.push(String(chip.detail));
      }
    } else if (block.type === 'table') {
      for (const row of block.rows || []) lines.push((Array.isArray(row) ? row : []).map(cell => String(cell ?? '')).join(' '));
    } else {
      const text = blockPlainText(block);
      if (text) lines.push(...String(text).split(/\r?\n/));
    }
  }
  return lines.map(line => line.trim()).filter(Boolean);
}

function collectEmails(blocks) {
  const found = new Set();
  for (const block of blocks || []) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'chips') {
      for (const chip of block.chips || []) {
        if (chip?.kind === 'person' && EMAIL.test(String(chip.email || '').trim().toLowerCase())) {
          found.add(String(chip.email).trim().toLowerCase());
        }
      }
    }
    const text = blockPlainText(block);
    for (const match of String(text || '').matchAll(EMAIL_SCAN)) {
      const email = match[0].toLowerCase();
      if (EMAIL.test(email) && email.length <= 254) found.add(email);
    }
  }
  return [...found].slice(0, 50);
}

function selectDateChip(blocks, activeBlockId) {
  const active = (blocks || []).find(block => block?.id === activeBlockId);
  if (active?.type === 'chips') {
    const chip = (active.chips || []).find(row => row?.kind === 'date');
    if (chip) return chip;
  }
  const dates = [];
  for (const block of blocks || []) {
    if (block?.type !== 'chips') continue;
    for (const chip of block.chips || []) if (chip?.kind === 'date') dates.push(chip);
  }
  return dates.length === 1 ? dates[0] : null;
}

export function parseMeetingEventDraft({
  blocks = [], activeBlockId = null, documentTitle = '', timezone = 'UTC', now = new Date(),
} = {}) {
  const lines = textLines(blocks);
  const zone = validTimeZone(timezone) || 'UTC';
  const titleLine = lines.map(line => /^Title\s*:\s*(.+)$/i.exec(line)).find(Boolean);
  const locationLine = lines.map(line => /^Location\s*:\s*(.+)$/i.exec(line)).find(Boolean);
  const timeLine = lines.map(line => /^(?:Time|Starts)\s*:\s*([0-9: ]+(?:am|pm)?)\s*$/i.exec(line)).find(Boolean);
  const endLine = lines.map(line => /^Ends?\s*:\s*([0-9: ]+(?:am|pm)?)\s*$/i.exec(line)).find(Boolean);
  const dateChip = selectDateChip(blocks, activeBlockId);
  const dateKey = (dateChip && chipDateValue(dateChip, now)) || localDateKey(now) || new Date().toISOString().slice(0, 10);
  const startTime = (timeLine && parseClock(timeLine[1])) || '09:00';
  const start = localDateTimeToUtc(dateKey, startTime, zone);
  const explicitEnd = endLine && parseClock(endLine[1]);
  let end;
  if (explicitEnd) end = localDateTimeToUtc(dateKey, explicitEnd, zone);
  if (!end || end.getTime() <= start.getTime()) end = new Date(start.getTime() + 60 * 60000);
  const title = String((titleLine && titleLine[1]) || documentTitle || '').trim().slice(0, 200) || 'Meeting';
  return {
    title,
    description: lines.join('\n').slice(0, 10000),
    location: String((locationLine && locationLine[1]) || '').trim().slice(0, 300),
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    allDay: false,
    timezone: zone,
    attendeeEmails: collectEmails(blocks),
    dateKey,
  };
}

export function parseTaskDraftFromBlocks({
  blocks = [], activeBlockId = null, selectionText = '', documentTitle = '', timezone = 'UTC', now = new Date(),
} = {}) {
  const target = (blocks || []).find(block => block?.id === activeBlockId) || null;
  let title = String(selectionText || '').trim();
  if (!title && target && target.type !== 'chips') title = blockPlainText(target).trim();
  if (!title) title = String(documentTitle || '').trim() || 'Task';
  title = title.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Task';
  const dateChip = selectDateChip(blocks, activeBlockId);
  const dateKey = dateChip ? chipDateValue(dateChip, now) : '';
  const zone = validTimeZone(timezone) || 'UTC';
  const dueAt = dateKey ? localDateTimeToUtc(dateKey, '09:00', zone).toISOString() : null;
  const name = String(documentTitle || '').trim().slice(0, 160);
  return {
    title,
    notes: name ? `From ${name}`.slice(0, 4000) : '',
    dueAt,
    dateKey,
  };
}

export function headingHref(origin, itemId, blockId) {
  const base = String(origin || '').replace(/\/+$/, '');
  return `${base}/dashboard/documents?item=${encodeURIComponent(itemId)}#doc-heading-${encodeURIComponent(blockId)}`;
}

export function linkRouteForItem(item) {
  if (!item || typeof item !== 'object') return '';
  if (item.kind === 'folder') return `/dashboard/files?folder=${encodeURIComponent(item.id)}`;
  const route = routeForItemKind(item.kind);
  return `/dashboard/${route}?item=${encodeURIComponent(item.id)}`;
}
