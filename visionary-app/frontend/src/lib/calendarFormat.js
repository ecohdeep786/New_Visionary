// Pure calendar helpers: colours, world clocks, date grids, keyboard shortcuts,
// time-grid layout, event grouping, search and duplicate timing.
import { CALENDAR_TIMEZONES, normalizeStoredZones } from './calendarZones.ts';
export { CALENDAR_TIMEZONES, normalizeStoredZones };

export const DEFAULT_EVENT_COLOR = '#1a73e8';

// 24 event colours + custom hex input. The first block follows the classic
// Google event palette; the legacy Visionary swatches stay addressable so
// previously saved events keep a named swatch.
export const EVENT_COLORS = [
  { label: 'Tomato', value: '#d50000' },
  { label: 'Flamingo', value: '#e67c73' },
  { label: 'Tangerine', value: '#f4511e' },
  { label: 'Banana', value: '#f6bf26' },
  { label: 'Sage', value: '#33b679' },
  { label: 'Basil', value: '#0b8043' },
  { label: 'Peacock', value: '#039be5' },
  { label: 'Blueberry', value: '#3f51b5' },
  { label: 'Lavender', value: '#7986cb' },
  { label: 'Grape', value: '#8e24aa' },
  { label: 'Graphite', value: '#616161' },
  { label: 'Blue', value: '#0071e3' },
  { label: 'Green', value: '#34a853' },
  { label: 'Orange', value: '#f59e0b' },
  { label: 'Purple', value: '#8b5cf6' },
  { label: 'Red', value: '#ef4444' },
  { label: 'Pink', value: '#ec4899' },
  { label: 'Gray', value: '#6e6e73' },
  { label: 'Teal', value: '#00897b' },
  { label: 'Cyan', value: '#00acc1' },
  { label: 'Indigo', value: '#3949ab' },
  { label: 'Magenta', value: '#d81b60' },
  { label: 'Lime', value: '#7cb342' },
  { label: 'Brown', value: '#8d6e63' },
];
export const CALENDAR_COLORS = EVENT_COLORS.slice(0, 11);

export const REMINDER_OPTIONS = [
  { value: '', label: 'No reminder' },
  { value: '0', label: 'At start time' },
  { value: '10', label: '10 minutes before' },
  { value: '15', label: '15 minutes before' },
  { value: '30', label: '30 minutes before' },
  { value: '60', label: '1 hour before' },
  { value: '1440', label: '1 day before' },
];

// Exact view-switcher order and labels.
export const CALENDAR_VIEWS = [
  { id: 'day', label: 'Day', shortcut: 'd', key: '1' },
  { id: 'week', label: 'Week', shortcut: 'w', key: '2' },
  { id: 'month', label: 'Month', shortcut: 'm', key: '3' },
  { id: 'year', label: 'Year', shortcut: 'y', key: '6' },
  { id: 'schedule', label: 'Schedule', shortcut: 'a', key: '5' },
  { id: '4days', label: '4 days', shortcut: 'x', key: '' },
];
export const CUSTOM_VIEW = { id: 'custom', label: 'Custom view', shortcut: 'x', key: '4' };
export const DEFAULT_CALENDAR_VIEW = 'month';
export const VIEW_STORAGE_KEY = 'visionary-calendar-view';
export const SETTINGS_STORAGE_KEY = 'visionary-calendar-settings';
export const LEGACY_ZONES_STORAGE_KEY = 'visionary-calendar-zones';
export const REMINDER_STORAGE_KEY = 'visionary-calendar-reminders';

export const DEFAULT_DURATIONS = [
  { value: 15, label: '15 minutes' },
  { value: 30, label: '30 minutes' },
  { value: 45, label: '45 minutes' },
  { value: 60, label: '1 hour' },
  { value: 90, label: '1 hour 30 minutes' },
  { value: 120, label: '2 hours' },
];
export const WEEK_START_OPTIONS = [
  { value: 0, label: 'Sunday' },
  { value: 1, label: 'Monday' },
];
export const CUSTOM_VIEW_DAY_OPTIONS = [2, 3, 4, 5, 6, 7];
export const COLOR_SET_OPTIONS = [
  { value: 'modern', label: 'Modern (with white text)' },
  { value: 'classic', label: 'Classic (with black text)' },
];
export const DENSITY_OPTIONS = [
  { value: 'responsive', label: 'Responsive' },
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'compact', label: 'Compact' },
];

export const CALENDAR_SETTINGS_DEFAULTS = {
  timezone: '',
  secondaryZone: '',
  tertiaryZone: '',
  worldClock: [],
  showWorldClock: false,
  defaultDuration: 60,
  weekStart: 0,
  customDays: 0,
  shortcutsEnabled: false,
  colorSet: 'modern',
  density: 'responsive',
  showWeekends: true,
  showDeclinedEvents: true,
  showCompletedTasks: true,
  defaultReminder: '',
  calendarColor: DEFAULT_EVENT_COLOR,
};

export function isValidHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim());
}
export function isValidTimeZone(value) {
  if (typeof value !== 'string' || !value) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: value }).format(new Date()); return true; } catch { return false; }
}
export function normalizeStoredView(value) {
  const allowed = new Set([...CALENDAR_VIEWS.map(item => item.id), CUSTOM_VIEW.id]);
  return allowed.has(value) ? value : '';
}
export function normalizeCalendarSettings(raw, fallbackTimezone = 'UTC') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fallback = isValidTimeZone(fallbackTimezone) ? fallbackTimezone : 'UTC';
  const timezone = isValidTimeZone(src.timezone) ? src.timezone : fallback;
  const secondaryRaw = isValidTimeZone(src.secondaryZone) && src.secondaryZone !== timezone ? src.secondaryZone : '';
  const tertiaryRaw = isValidTimeZone(src.tertiaryZone) && src.tertiaryZone !== timezone && src.tertiaryZone !== secondaryRaw ? src.tertiaryZone : '';
  const duration = Number(src.defaultDuration);
  const customDays = Number(src.customDays);
  const defaultReminder = String(src.defaultReminder ?? '');
  return {
    defaultReminder: REMINDER_OPTIONS.some(option => option.value === defaultReminder) ? defaultReminder : '',
    timezone,
    secondaryZone: secondaryRaw,
    tertiaryZone: tertiaryRaw,
    worldClock: normalizeStoredZones(src.worldClock).filter(zone => zone !== timezone).slice(0, 6),
    showWorldClock: src.showWorldClock === true,
    defaultDuration: DEFAULT_DURATIONS.some(item => item.value === duration) ? duration : CALENDAR_SETTINGS_DEFAULTS.defaultDuration,
    weekStart: src.weekStart === 1 ? 1 : 0,
    customDays: Number.isInteger(customDays) && customDays >= 2 && customDays <= 7 ? customDays : 0,
    shortcutsEnabled: src.shortcutsEnabled === true,
    colorSet: src.colorSet === 'classic' ? 'classic' : 'modern',
    density: DENSITY_OPTIONS.some(item => item.value === src.density) ? src.density : 'responsive',
    showWeekends: src.showWeekends !== false,
    showDeclinedEvents: src.showDeclinedEvents !== false,
    showCompletedTasks: src.showCompletedTasks !== false,
    calendarColor: isValidHexColor(src.calendarColor) ? src.calendarColor.toLowerCase() : DEFAULT_EVENT_COLOR,
  };
}

export function eventColorLabel(value) {
  const match = EVENT_COLORS.find(color => color.value.toLowerCase() === String(value || '').toLowerCase());
  return match ? match.label : '';
}

export function addWorldZone(zones, zone) {
  const base = normalizeStoredZones(zones || []);
  if (!CALENDAR_TIMEZONES.includes(zone) || base.includes(zone) || base.length >= 6) return base;
  return [...base, zone];
}
export function removeWorldZone(zones, zone) { return normalizeStoredZones(zones || []).filter(item => item !== zone); }
export function availableWorldZones(currentTimezone, extraZones) {
  const extras = normalizeStoredZones(extraZones || []);
  return CALENDAR_TIMEZONES.filter(zone => zone !== currentTimezone && !extras.includes(zone));
}
export function worldClockLabel(zone) {
  const leaf = String(zone || '').split('/').filter(Boolean).pop() || 'UTC';
  return leaf.replace(/_/g, ' ');
}
export function worldClockText(date, zone, locale = 'en') {
  try {
    return new Intl.DateTimeFormat(locale || 'en', { timeZone: zone, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(date instanceof Date ? date : new Date(date));
  } catch { return ''; }
}

const fmtCache = new Map();
function formatterFor(tz) {
  let fmt = fmtCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    fmtCache.set(tz, fmt);
  }
  return fmt;
}
export function zoneDateParts(date, tz) {
  const value = date instanceof Date ? date : new Date(date);
  const out = {};
  for (const part of formatterFor(tz).formatToParts(value)) if (part.type !== 'literal') out[part.type] = Number(part.value);
  return out;
}
export function zoneOffsetMinutes(date, zone) {
  try {
    const value = date instanceof Date ? date : new Date(date);
    if (!Number.isFinite(value.getTime())) return null;
    const parts = zoneDateParts(value, zone);
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    return Math.round((asUtc - (value.getTime() - value.getMilliseconds())) / 60000);
  } catch { return null; }
}
export function clockOffsetText(date, zone, referenceZone) {
  const target = zoneOffsetMinutes(date, zone);
  const reference = zoneOffsetMinutes(date, referenceZone);
  if (target == null || reference == null) return '';
  const diff = target - reference;
  if (!diff) return '0:00';
  const sign = diff < 0 ? '−' : '+';
  const abs = Math.abs(diff);
  return `${sign}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, '0')}`;
}

// Locale-aware abbreviation shown in the grid time-zone column (e.g. IST).
// Intl returns raw GMT offsets for several zones in "en"; India's locale
// returns the familiar abbreviation, so fall back to it when needed.
export function zoneAbbreviation(zone, date = new Date(), locale = 'en') {
  try {
    const value = date instanceof Date ? date : new Date(date);
    const pick = lang => new Intl.DateTimeFormat(lang, { timeZone: zone, timeZoneName: 'short' }).formatToParts(value).find(item => item.type === 'timeZoneName')?.value || '';
    let part = pick(locale || 'en');
    const offsetLike = text => !text || text === 'GMT' || /^GMT[+\-−]/.test(text);
    if (offsetLike(part)) {
      const alt = pick('en-IN');
      if (!offsetLike(alt)) part = alt;
    }
    return part.replace(/\s+/g, ' ').trim();
  } catch { return ''; }
}

const DAY = 86400000;
export function parseDateKey(key) {
  const [y, m, d] = String(key || '').split('-').map(Number);
  return { y, m, d };
}
export function dateKeyOf(y, m, d) {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export function dateKeyToUtc(key) {
  const p = parseDateKey(key);
  return new Date(Date.UTC(p.y, p.m - 1, p.d));
}
export function addDaysToKey(key, days) {
  const date = new Date(dateKeyToUtc(key).getTime() + days * DAY);
  return dateKeyOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}
export function addMonthsToKey(key, months, day = null) {
  const p = parseDateKey(key);
  const total = p.y * 12 + (p.m - 1) + months;
  const y = Math.floor(total / 12), m = total % 12 + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return dateKeyOf(y, m, Math.min(day || p.d, last));
}
export function startOfWeekKey(key, weekStart = 0) {
  const d = dateKeyToUtc(key);
  const start = weekStart === 1 ? 1 : 0;
  const offset = (d.getUTCDay() - start + 7) % 7;
  return addDaysToKey(key, -offset);
}
export function monthGridKeys(anchorKey, weeks = 6, weekStart = 0) {
  const p = parseDateKey(anchorKey);
  const first = dateKeyOf(p.y, p.m, 1);
  const start = startOfWeekKey(first, weekStart);
  return Array.from({ length: weeks * 7 }, (_, index) => addDaysToKey(start, index));
}
export function isWeekendKey(key) {
  const day = dateKeyToUtc(key).getUTCDay();
  return day === 0 || day === 6;
}
// Month grid as rows so "Show weekends" can drop Saturday/Sunday columns.
export function monthGridWeeks(anchorKey, weekStart = 0, weeks = 6, showWeekends = true) {
  const days = monthGridKeys(anchorKey, weeks, weekStart);
  return Array.from({ length: weeks }, (_, week) => {
    const row = days.slice(week * 7, week * 7 + 7);
    return showWeekends ? row : row.filter(key => !isWeekendKey(key));
  });
}
export function yearMonths(year, weekStart = 0) {
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const key = dateKeyOf(year, month, 1);
    return { month, key: key.slice(0, 7), days: monthGridKeys(key, 6, weekStart) };
  });
}
export function localDateKeyInZone(date, tz) {
  const p = zoneDateParts(date, tz);
  return dateKeyOf(p.year, p.month, p.day);
}
export function localTimeKeyInZone(date, tz) {
  const p = zoneDateParts(date, tz);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}
export function localMinutesInZone(date, tz) {
  const p = zoneDateParts(date, tz);
  return p.hour * 60 + p.minute;
}
export function localDateTimeToUtc(dateKey, timeKey, tz) {
  const p = parseDateKey(dateKey);
  const [h, m] = String(timeKey || '00:00').split(':').map(Number);
  const target = Date.UTC(p.y, p.m - 1, p.d, h, m, 0);
  let candidate = target;
  for (let i = 0; i < 4; i++) {
    const parts = zoneDateParts(new Date(candidate), tz);
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const next = target - (asUtc - candidate);
    if (next === candidate) break;
    candidate = next;
  }
  return new Date(candidate);
}
export function formatTimeInZone(iso, tz, locale = 'en') {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(new Date(iso));
}
export function formatDateKey(key, locale = 'en', options = { dateStyle: 'full' }) {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(dateKeyToUtc(key));
}
// Day-first date text matching the live Calendar header: "23 December 2026".
export function formatDayFirst(key, locale = 'en', { year = true, weekday = null } = {}) {
  const p = parseDateKey(key);
  if (!Number.isFinite(p.y) || !Number.isFinite(p.m) || !Number.isFinite(p.d)) return '';
  const lang = locale || 'en';
  const date = dateKeyToUtc(key);
  const month = new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' }).format(date);
  const base = `${p.d} ${month}${year ? ` ${p.y}` : ''}`;
  if (!weekday) return base;
  const dayName = new Intl.DateTimeFormat(lang, { weekday, timeZone: 'UTC' }).format(date);
  return `${dayName}, ${base}`;
}
export function formatRangeDayFirst(startKey, endKey, locale = 'en') {
  if (!startKey || !endKey || startKey === endKey) return formatDayFirst(startKey || endKey || '', locale);
  const a = parseDateKey(startKey);
  const b = parseDateKey(endKey);
  const lang = locale || 'en';
  const monthOf = key => new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' }).format(dateKeyToUtc(key));
  if (a.y === b.y && a.m === b.m) return `${a.d} – ${b.d} ${monthOf(startKey)} ${a.y}`;
  if (a.y === b.y) return `${a.d} ${monthOf(startKey)} – ${b.d} ${monthOf(endKey)} ${a.y}`;
  return `${a.d} ${monthOf(startKey)} ${a.y} – ${b.d} ${monthOf(endKey)} ${b.y}`;
}
export function formatHourLabel(hour, locale = 'en') {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, 0, 1, Number(hour) || 0)));
}

export function timeToMinutes(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  const hours = Number(match[1]), minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}
export function minutesToTime(minutes) {
  const total = ((Math.round(Number(minutes) || 0) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
export function snapToMinutes(minutes, step = 30) {
  const size = Math.max(1, Number(step) || 30);
  return Math.max(0, Math.floor((Number(minutes) || 0) / size) * size);
}
export function addMinutesToTime(timeKey, minutes) {
  const base = timeToMinutes(timeKey);
  return base == null ? '' : minutesToTime(base + Number(minutes || 0));
}

export function dayDelta(fromKey, toKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromKey) || !/^\d{4}-\d{2}-\d{2}$/.test(toKey)) return 0;
  return Math.round((dateKeyToUtc(toKey) - dateKeyToUtc(fromKey)) / DAY);
}
export function shiftIsoDays(iso, days) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Date(date.getTime() + days * DAY).toISOString();
}
// A civil day is already in the viewer's calendar. Parse an instant only when
// the source supplied an explicit timezone, including UTC.
export function calendarLinkDay(value, zone) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)) return '';
  const day = value.slice(0, 10);
  const date = new Date(day);
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== day) return '';
  if (day === value) return day;
  if (!/(?:Z|[+-]\d\d:\d\d)$/.test(value)) return '';
  const instant = new Date(value);
  return Number.isFinite(+instant) ? localDateKeyInZone(instant, zone) : '';
}

export function calendarTarget(params, zone) {
  const task = params.get('task');
  const id = task || params.get('event');
  const day = calendarLinkDay(params.get('date'), zone);
  if (!day || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id || '')) return null;
  return { id, day, kind: task ? 'task' : 'event' };
}

// Only match rows from the authenticated calendar query. A task projection and
// a calendar event may have the same source ID but are different records.
export function matchesCalendarTarget(event, target, zone) {
  if (!target || !event) return false;
  const match = target.kind === 'task'
    ? event.sourceKind === 'task' && event.sourceId === target.id
    : event.sourceKind !== 'task' && [event.id, event.seriesId, event.meetingId].includes(target.id);
  return match && calendarLinkDay(eventStart(event), zone) === target.day;
}

export function eventStart(event) { return event?.occurrenceStart || event?.startsAt; }
export function eventEnd(event) { return event?.occurrenceEnd || event?.endsAt; }

export function eventMatchesSearch(event, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  const attendees = Array.isArray(event?.attendees) ? event.attendees.map(person => person?.email) : [];
  return [event?.title, event?.description, event?.location, ...attendees].some(value => String(value || '').toLowerCase().includes(needle));
}

// Real guest/attendee filter used by the "Filter and view" dialog.
export function eventMatchesGuest(event, guest) {
  const needle = String(guest || '').trim().toLowerCase();
  if (!needle) return true;
  return (Array.isArray(event?.attendees) ? event.attendees : [])
    .some(person => String(person?.email || '').toLowerCase().includes(needle));
}
export function eventMatchesFilters(event, { search = '', guest = '' } = {}) {
  return eventMatchesGuest(event, guest) && eventMatchesSearch(event, search);
}
export function guestOptionsFromEvents(events = []) {
  const emails = new Set();
  for (const event of events || []) {
    for (const person of event?.attendees || []) {
      const email = String(person?.email || '').trim().toLowerCase();
      if (email) emails.add(email);
    }
  }
  return [...emails].sort((a, b) => a.localeCompare(b));
}

const GUEST_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function isValidGuestEmail(value) {
  return GUEST_EMAIL_PATTERN.test(String(value || '').trim());
}
// Split comma/semicolon/whitespace separated guest input into valid and invalid
// addresses, mirroring the server's verified-account invitation validation.
export function parseGuestEmails(value) {
  const raw = Array.isArray(value) ? value : String(value || '').split(/[\s,;]+/);
  const emails = [];
  const invalid = [];
  const seen = new Set();
  for (const item of raw) {
    const email = String(item || '').trim().toLowerCase();
    if (!email) continue;
    if (!GUEST_EMAIL_PATTERN.test(email)) {
      if (!invalid.includes(email)) invalid.push(email);
      continue;
    }
    if (!seen.has(email)) { seen.add(email); emails.push(email); }
  }
  return { emails, invalid };
}

// Events from another workspace (guest invitations) or read-only projections
// cannot be edited or deleted by the current actor.
export function canEditEvent(event, { accountId = '', workspaceId = '' } = {}) {
  if (!event || event.readOnly || event.sourceKind) return false;
  if (workspaceId && event.workspaceId && event.workspaceId !== workspaceId) return false;
  if (!workspaceId && accountId && event.createdBy && event.createdBy !== accountId) return false;
  return true;
}

export function eventMyResponse(event, accountId = '') {
  if (!accountId) return '';
  return (event?.attendees || []).find(person => person?.uid === accountId)?.status || '';
}

// Full editable snapshot of the series/master row used for server-backed undo
// and redo of editor changes (unlike eventCreatePayload which uses the
// expanded occurrence timing).
export function eventUpdateSnapshot(event, accountEmail = '') {
  const self = String(accountEmail || '').toLowerCase();
  const recurrence = event?.recurrence
    ? {
        freq: event.recurrence.freq,
        interval: event.recurrence.interval || 1,
        ...(event.recurrence.count ? { count: event.recurrence.count } : {}),
        ...(event.recurrence.until ? { until: event.recurrence.until } : {}),
      }
    : null;
  return {
    title: event?.title || '',
    description: event?.description || '',
    location: event?.location || '',
    meetingUrl: event?.meetingUrl || '',
    startsAt: event?.startsAt || eventStart(event),
    endsAt: event?.endsAt || eventEnd(event),
    allDay: Boolean(event?.allDay),
    timezone: event?.timezone || 'UTC',
    color: event?.color || null,
    recurrence,
    reminderMinutes: event?.reminderMinutes ?? null,
    attendeeEmails: (event?.attendees || []).map(person => person?.email).filter(email => email && email.toLowerCase() !== self),
  };
}

// ---------- Time Insights (computed from real events) ----------
export function isMeetingForInsights(event, { accountId = '' } = {}) {
  if (!event || event.sourceKind || event.readOnly || event.allDay) return false;
  const start = new Date(eventStart(event));
  const end = new Date(eventEnd(event));
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return false;
  const duration = end.getTime() - start.getTime();
  if (duration <= 0 || duration > 8 * 60 * 60000) return false;
  const attendees = Array.isArray(event.attendees) ? event.attendees : [];
  const others = accountId ? attendees.filter(person => person?.uid !== accountId) : attendees;
  if (!others.length) return false;
  const mine = eventMyResponse(event, accountId);
  if (mine) return mine === 'accepted';
  return Boolean(accountId && event.createdBy === accountId);
}
function unionMilliseconds(intervals) {
  const sorted = intervals.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0]);
  let total = 0;
  let currentStart = null;
  let currentEnd = null;
  for (const [start, end] of sorted) {
    if (currentEnd == null || start > currentEnd) {
      if (currentEnd != null) total += currentEnd - currentStart;
      currentStart = start;
      currentEnd = end;
    } else if (end > currentEnd) currentEnd = end;
  }
  if (currentEnd != null) total += currentEnd - currentStart;
  return total;
}
export function meetingMinutesBetween(events, startMs, endMs, options = {}) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  const intervals = [];
  for (const event of events || []) {
    if (!isMeetingForInsights(event, options)) continue;
    const start = Math.max(new Date(eventStart(event)).getTime(), startMs);
    const end = Math.min(new Date(eventEnd(event)).getTime(), endMs);
    if (end > start) intervals.push([start, end]);
  }
  return Math.round(unionMilliseconds(intervals) / 60000);
}
export function insightDayBounds(dateKey, timezone = 'UTC') {
  const zone = timezone || 'UTC';
  return {
    start: localDateTimeToUtc(dateKey, '00:00', zone).getTime(),
    end: localDateTimeToUtc(addDaysToKey(dateKey, 1), '00:00', zone).getTime(),
  };
}
export function computeTimeInsights(events = [], { todayKey, timezone = 'UTC', accountId = '', workspaceId = '', lookbackDays = 21 } = {}) {
  const meetings = (events || []).filter(event => isMeetingForInsights(event, { accountId, workspaceId }));
  const today = insightDayBounds(todayKey, timezone);
  const todayMinutes = meetingMinutesBetween(meetings, today.start, today.end, { accountId, workspaceId });
  let sum = 0;
  let days = 0;
  for (let offset = Math.max(1, Number(lookbackDays) || 21); offset >= 1; offset--) {
    const bounds = insightDayBounds(addDaysToKey(todayKey, -offset), timezone);
    sum += meetingMinutesBetween(meetings, bounds.start, bounds.end, { accountId, workspaceId });
    days += 1;
  }
  return { todayMinutes, averageMinutes: days ? Math.round(sum / days) : 0, meetingCount: meetings.length };
}
export function computeMeetingCollaborators(events = [], { accountId = '', accountEmail = '', limit = 5, maxOthers = 15 } = {}) {
  const selfEmail = String(accountEmail || '').toLowerCase();
  const totals = new Map();
  for (const event of events || []) {
    if (!isMeetingForInsights(event, { accountId })) continue;
    const start = new Date(eventStart(event)).getTime();
    const end = new Date(eventEnd(event)).getTime();
    const minutes = Math.max(0, Math.round((end - start) / 60000));
    if (!minutes) continue;
    const attendees = (Array.isArray(event.attendees) ? event.attendees : [])
      .filter(person => person && person.uid !== accountId && person.email && person.email.toLowerCase() !== selfEmail && person.status !== 'declined');
    if (attendees.length > maxOthers) continue;
    for (const person of attendees) {
      const email = String(person.email).trim().toLowerCase();
      if (!email) continue;
      totals.set(email, (totals.get(email) || 0) + minutes);
    }
  }
  return [...totals.entries()]
    .map(([email, minutes]) => ({ email, minutes }))
    .sort((a, b) => b.minutes - a.minutes || a.email.localeCompare(b.email))
    .slice(0, Math.max(1, Number(limit) || 5));
}
export function computeTimeBreakdown(events = [], { accountId = '', workspaceId = '', rangeStartMs = null, rangeEndMs = null } = {}) {
  let oneOnOneMinutes = 0;
  let groupMinutes = 0;
  let needToRespondMinutes = 0;
  for (const event of events || []) {
    if (!event || event.sourceKind || event.readOnly || event.allDay) continue;
    const start = new Date(eventStart(event));
    const end = new Date(eventEnd(event));
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) continue;
    const duration = end.getTime() - start.getTime();
    if (duration <= 0 || duration > 8 * 60 * 60000) continue;
    const attendees = Array.isArray(event.attendees) ? event.attendees : [];
    const others = accountId ? attendees.filter(person => person?.uid !== accountId) : attendees;
    if (!others.length) continue;
    const startMs = rangeStartMs == null ? start.getTime() : Math.max(start.getTime(), rangeStartMs);
    const endMs = rangeEndMs == null ? end.getTime() : Math.min(end.getTime(), rangeEndMs);
    const minutes = Math.max(0, Math.round((endMs - startMs) / 60000));
    if (!minutes) continue;
    const mine = eventMyResponse(event, accountId);
    if (mine === 'invited') { needToRespondMinutes += minutes; continue; }
    if (mine && mine !== 'accepted') continue;
    if (!mine && event.createdBy !== accountId) continue;
    if (others.length === 1) oneOnOneMinutes += minutes;
    else if (others.length >= 2) groupMinutes += minutes;
  }
  return { oneOnOneMinutes, groupMinutes, needToRespondMinutes };
}
// "WEDNESDAY, 23 DEC 2026" — day-first uppercase heading shown by Time Insights.
export function formatInsightsDate(key, locale = 'en') {
  const p = parseDateKey(key);
  if (!Number.isFinite(p.y) || !Number.isFinite(p.m) || !Number.isFinite(p.d)) return '';
  const lang = locale || 'en';
  try {
    const parts = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
      .formatToParts(dateKeyToUtc(key));
    const pick = type => parts.find(part => part.type === type)?.value || '';
    return `${pick('weekday')}, ${pick('day')} ${pick('month')} ${pick('year')}`.toLocaleUpperCase(lang);
  } catch { return ''; }
}
export function formatHoursNumber(minutes) {
  const hours = Math.max(0, Number(minutes) || 0) / 60;
  const rounded = Math.round(hours * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
export function formatHoursText(minutes, t = key => key) {
  const value = formatHoursNumber(minutes);
  const unit = formatHoursNumber(minutes) === '1' ? t('hr') : t('hrs');
  return `${value} ${unit}`;
}

// ---------- In-app reminder notifications (while the calendar is open) ----------
export function reminderWindow(event) {
  if (!event || event.sourceKind || event.readOnly) return null;
  if (event.reminderMinutes === null || event.reminderMinutes === undefined || event.reminderMinutes === '') return null;
  const minutes = Number(event.reminderMinutes);
  if (!Number.isFinite(minutes) || minutes < 0) return null;
  const start = new Date(eventStart(event)).getTime();
  const end = new Date(eventEnd(event)).getTime();
  if (!Number.isFinite(start)) return null;
  return {
    dueAt: start - minutes * 60000,
    until: Math.max(Number.isFinite(end) ? end : start, start + 15 * 60000),
  };
}
export function reminderKey(event) {
  return `${eventOccurrenceKey(event)}:${event.reminderMinutes ?? ''}`;
}
export function activeReminderItems(events = [], nowMs, { hidden = {}, snoozed = {} } = {}) {
  const out = [];
  for (const event of events || []) {
    const window = reminderWindow(event);
    if (!window) continue;
    const key = reminderKey(event);
    if (hidden[key]) continue;
    const snoozeUntil = Number(snoozed[key] || 0);
    if (snoozeUntil && nowMs < snoozeUntil) continue;
    const limit = snoozeUntil ? Math.max(window.until, snoozeUntil + 15 * 60000) : window.until;
    if (nowMs < window.dueAt && !(snoozeUntil && nowMs >= snoozeUntil)) continue;
    if (nowMs > limit) continue;
    out.push({ key, event, dueAt: window.dueAt, snoozed: Boolean(snoozeUntil) });
  }
  return out;
}

export function groupEventsByDay(events, timeZone) {
  const map = new Map();
  const push = (key, event) => {
    const list = map.get(key) || [];
    if (!list.includes(event)) list.push(event);
    map.set(key, list);
  };
  for (const event of events || []) {
    const start = new Date(eventStart(event));
    const end = new Date(eventEnd(event));
    if (!Number.isFinite(start.getTime())) continue;
    const startKey = localDateKeyInZone(start, timeZone);
    const endValue = Number.isFinite(end.getTime()) && end > start ? new Date(end.getTime() - 1) : start;
    const endKey = localDateKeyInZone(endValue, timeZone);
    const span = Math.min(366, Math.max(0, dayDelta(startKey, endKey)));
    for (let index = 0; index <= span; index++) push(addDaysToKey(startKey, index), event);
  }
  for (const list of map.values()) {
    list.sort((a, b) => new Date(eventStart(a)) - new Date(eventStart(b)) || String(a.title || '').localeCompare(String(b.title || '')));
  }
  return map;
}

export function layoutOverlaps(intervals = []) {
  const rows = intervals.map((item, index) => ({ ...item, index, start: Number(item.start), end: Number(item.end) }));
  rows.sort((a, b) => a.start - b.start || b.end - a.end || String(a.id ?? a.index).localeCompare(String(b.id ?? b.index)));
  const placed = new Map();
  let cluster = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    if (!cluster.length) return;
    const columnEnds = [];
    for (const item of cluster) {
      let column = 0;
      while (column < columnEnds.length && columnEnds[column] > item.start) column++;
      if (column === columnEnds.length) columnEnds.push(item.end);
      else columnEnds[column] = item.end;
      item.column = column;
    }
    const columns = columnEnds.length;
    for (const item of cluster) placed.set(item.index, { ...item, column: item.column, columns });
    cluster = [];
    clusterEnd = -Infinity;
  };
  for (const row of rows) {
    if (cluster.length && row.start >= clusterEnd) flush();
    cluster.push(row);
    clusterEnd = Math.max(clusterEnd, row.end);
  }
  flush();
  return intervals.map((item, index) => {
    const value = placed.get(index);
    return { ...item, column: value?.column ?? 0, columns: value?.columns ?? 1 };
  });
}

export function timedEventLayouts(events = [], dayKey, timeZone) {
  const items = [];
  for (const event of events) {
    if (!event || event.allDay) continue;
    const start = new Date(eventStart(event));
    const end = new Date(eventEnd(event));
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) continue;
    const safeEnd = end > start ? end : new Date(start.getTime() + 30 * 60000);
    const startKey = localDateKeyInZone(start, timeZone);
    const lastKey = localDateKeyInZone(new Date(safeEnd.getTime() - 1), timeZone);
    if (dayKey < startKey || dayKey > lastKey) continue;
    const startMinute = dayKey === startKey ? localMinutesInZone(start, timeZone) : 0;
    const endMinute = dayKey === lastKey ? localMinutesInZone(new Date(safeEnd.getTime() - 1), timeZone) + 1 : 1440;
    if (endMinute <= startMinute) continue;
    items.push({ id: `${event.id}:${event.instanceDate || ''}`, start: startMinute, end: Math.min(1440, endMinute), event });
  }
  return layoutOverlaps(items).map(item => ({
    event: item.event,
    startMinute: item.start,
    endMinute: Math.max(item.start + 1, Math.min(1440, item.end)),
    column: item.column,
    columns: item.columns,
  }));
}

export function eventOccurrenceKey(event) {
  return `${event?.seriesId || event?.id || ''}:${event?.instanceDate || ''}`;
}

// Occupied local calendar days for an event. Timed events ending at midnight
// release the next day, while 23:00-00:30-style events occupy both days.
export function eventDayRange(event, timeZone = 'UTC') {
  const start = new Date(eventStart(event));
  const end = new Date(eventEnd(event));
  if (!Number.isFinite(start.getTime())) return null;
  const zone = timeZone || 'UTC';
  const startKey = localDateKeyInZone(start, zone);
  const endValue = Number.isFinite(end.getTime()) && end > start ? new Date(end.getTime() - 1) : start;
  const endKey = localDateKeyInZone(endValue, zone);
  if (!startKey || !endKey) return null;
  return { startKey, endKey, spanDays: Math.max(1, dayDelta(startKey, endKey) + 1) };
}

export function eventSpansMultipleDays(event, timeZone = 'UTC') {
  const range = eventDayRange(event, timeZone);
  return Boolean(range && range.spanDays > 1);
}

export function spanningBarsForDay(bars = [], dayIndex) {
  return (bars || []).filter(bar => dayIndex >= bar.startIndex && dayIndex <= bar.endIndex);
}

// Continuous multi-day bars clipped to the visible day window (a week row in
// Month or the Week/Day all-day row) with greedy lane assignment so overlapping
// bars stack without colliding. Single-day chips are left to the caller.
export function layoutSpanningEvents(events = [], days = [], timeZone = 'UTC', options = {}) {
  const { minDays = 2, predicate = null } = options || {};
  if (!Array.isArray(days) || !days.length) return { bars: [], lanes: 0 };
  const first = days[0], last = days[days.length - 1];
  const indexByKey = new Map(days.map((key, index) => [key, index]));
  const bars = [];
  for (const event of events || []) {
    if (!event) continue;
    const range = eventDayRange(event, timeZone);
    if (!range) continue;
    const include = typeof predicate === 'function' ? Boolean(predicate(event, range)) : range.spanDays >= minDays;
    if (!include || range.endKey < first || range.startKey > last) continue;
    const clippedStartKey = range.startKey < first ? first : range.startKey;
    const clippedEndKey = range.endKey > last ? last : range.endKey;
    const startIndex = indexByKey.get(clippedStartKey);
    const endIndex = indexByKey.get(clippedEndKey);
    if (startIndex == null || endIndex == null || endIndex < startIndex) continue;
    bars.push({
      key: eventOccurrenceKey(event),
      event,
      startIndex,
      endIndex,
      lane: 0,
      actualStartKey: range.startKey,
      actualEndKey: range.endKey,
      spanDays: range.spanDays,
      continuesLeft: range.startKey < clippedStartKey,
      continuesRight: range.endKey > clippedEndKey,
    });
  }
  bars.sort((a, b) => a.startIndex - b.startIndex
    || (b.endIndex - b.startIndex) - (a.endIndex - a.startIndex)
    || new Date(eventStart(a.event)).getTime() - new Date(eventStart(b.event)).getTime()
    || String(a.event.title || '').localeCompare(String(b.event.title || ''))
    || a.key.localeCompare(b.key));
  const laneEnds = [];
  for (const bar of bars) {
    let lane = laneEnds.findIndex(endIndex => endIndex < bar.startIndex);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(bar.endIndex);
    } else {
      laneEnds[lane] = bar.endIndex;
    }
    bar.lane = lane;
  }
  return { bars, lanes: laneEnds.length };
}

// Recurring instances default to a single occurrence; selecting "All events"
// in the scope prompt widens the scope to the series.
export function resolveEventScope(event, { scope, altKey = false } = {}) {
  if (!event?.isRecurring || !event?.instanceDate) return 'series';
  if (altKey) return 'series';
  return scope === 'series' ? 'series' : 'instance';
}

function eventZone(event, fallback) {
  return event?.timezone || fallback || 'UTC';
}
function positiveDuration(start, end, fallback = 60 * 60000) {
  const duration = end.getTime() - start.getTime();
  return Number.isFinite(duration) && duration > 0 ? duration : fallback;
}

export function moveEventPayload(event, { scope = 'instance', targetDateKey, timezone = 'UTC' } = {}) {
  if (!event || !/^\d{4}-\d{2}-\d{2}$/.test(String(targetDateKey || ''))) return null;
  const sourceTz = eventZone(event, timezone);
  const occurrenceStart = new Date(eventStart(event));
  const occurrenceEnd = new Date(eventEnd(event));
  if (!Number.isFinite(occurrenceStart.getTime()) || !Number.isFinite(occurrenceEnd.getTime())) return null;
  const startKey = localDateKeyInZone(occurrenceStart, sourceTz);
  const deltaDays = dayDelta(startKey, targetDateKey);
  if (!deltaDays) return null;
  const resolvedScope = resolveEventScope(event, { scope });
  if (event.allDay) {
    // Date-only events keep local calendar dates across DST boundaries.
    const spanEnd = occurrenceEnd.getTime() > occurrenceStart.getTime() ? new Date(occurrenceEnd.getTime() - 1) : occurrenceStart;
    const spanDays = Math.max(1, dayDelta(startKey, localDateKeyInZone(spanEnd, sourceTz)) + 1);
    const isSeries = event.isRecurring && resolvedScope === 'series';
    const masterStart = isSeries ? new Date(event.startsAt || occurrenceStart) : occurrenceStart;
    const masterStartKey = localDateKeyInZone(masterStart, sourceTz);
    const newStartKey = addDaysToKey(isSeries ? masterStartKey : startKey, deltaDays);
    const startsAt = localDateTimeToUtc(newStartKey, '00:00', sourceTz);
    const endsAt = localDateTimeToUtc(addDaysToKey(newStartKey, spanDays), '00:00', sourceTz);
    const payload = { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), timezone: sourceTz };
    if (event.isRecurring) {
      if (isSeries) payload.scope = 'series';
      else { payload.scope = 'instance'; payload.instanceDate = event.instanceDate; }
    }
    return payload;
  }
  if (!event.isRecurring || resolvedScope === 'instance') {
    const endKey = localDateKeyInZone(occurrenceEnd, sourceTz);
    const shiftedStart = localDateTimeToUtc(addDaysToKey(startKey, deltaDays), localTimeKeyInZone(occurrenceStart, sourceTz), sourceTz);
    const shiftedEnd = localDateTimeToUtc(addDaysToKey(endKey, deltaDays), localTimeKeyInZone(occurrenceEnd, sourceTz), sourceTz);
    const payload = {
      startsAt: shiftedStart.toISOString(),
      endsAt: shiftedEnd.toISOString(),
      timezone: sourceTz,
    };
    if (event.isRecurring) {
      payload.scope = 'instance';
      payload.instanceDate = event.instanceDate;
    }
    return payload;
  }
  const masterStart = new Date(event.startsAt || occurrenceStart);
  const masterEnd = new Date(event.endsAt || occurrenceEnd);
  if (!Number.isFinite(masterStart.getTime())) return null;
  const duration = positiveDuration(masterStart, masterEnd);
  const nextMasterStart = localDateTimeToUtc(
    addDaysToKey(localDateKeyInZone(masterStart, sourceTz), deltaDays),
    localTimeKeyInZone(masterStart, sourceTz),
    sourceTz,
  );
  return {
    startsAt: nextMasterStart.toISOString(),
    endsAt: new Date(nextMasterStart.getTime() + duration).toISOString(),
    timezone: sourceTz,
    scope: 'series',
  };
}

export function moveEventToSlotPayload(event, { scope = 'instance', targetDateKey, targetTime, timezone = 'UTC' } = {}) {
  if (!event || !/^\d{4}-\d{2}-\d{2}$/.test(String(targetDateKey || ''))) return null;
  if (timeToMinutes(targetTime) == null) return null;
  const viewTz = timezone || 'UTC';
  const targetStart = localDateTimeToUtc(targetDateKey, targetTime, viewTz);
  const occurrenceStart = new Date(eventStart(event));
  const occurrenceEnd = new Date(eventEnd(event));
  if (!Number.isFinite(occurrenceStart.getTime()) || !Number.isFinite(occurrenceEnd.getTime())) return null;
  let duration = occurrenceEnd.getTime() - occurrenceStart.getTime();
  if (!Number.isFinite(duration) || duration <= 0 || event.allDay) duration = 60 * 60000;
  const resolvedScope = resolveEventScope(event, { scope });
  if (!event.isRecurring || resolvedScope === 'instance') {
    const payload = {
      startsAt: targetStart.toISOString(),
      endsAt: new Date(targetStart.getTime() + duration).toISOString(),
      timezone: viewTz,
      allDay: false,
    };
    if (event.isRecurring) {
      payload.scope = 'instance';
      payload.instanceDate = event.instanceDate;
    }
    return payload;
  }
  const masterStart = new Date(event.startsAt || occurrenceStart);
  const masterEnd = new Date(event.endsAt || occurrenceEnd);
  if (!Number.isFinite(masterStart.getTime())) return null;
  const eventTz = eventZone(event, viewTz);
  const dayShift = dayDelta(localDateKeyInZone(occurrenceStart, eventTz), localDateKeyInZone(targetStart, eventTz));
  const newTimeKey = localTimeKeyInZone(targetStart, eventTz);
  const masterBaseKey = localDateKeyInZone(masterStart, eventTz);
  const newMasterStart = localDateTimeToUtc(addDaysToKey(masterBaseKey, dayShift), newTimeKey, eventTz);
  const masterDuration = positiveDuration(masterStart, masterEnd, duration);
  return {
    startsAt: newMasterStart.toISOString(),
    endsAt: new Date(newMasterStart.getTime() + masterDuration).toISOString(),
    timezone: eventTz,
    allDay: false,
    scope: 'series',
  };
}

export function resizeTimedBounds({ startMinute = 0, endMinute = 60, edge = 'end', targetMinute = 0, minDuration = 15, step = 15, dayMinutes = 1440 } = {}) {
  const day = Math.max(1, Number(dayMinutes) || 1440);
  const minimum = Math.max(1, Number(minDuration) || 15);
  const increment = Math.max(1, Number(step) || 15);
  let start = Math.min(Math.max(0, Number(startMinute) || 0), day);
  let end = Math.min(Math.max(start, Number(endMinute) || 0), day);
  if (end - start < minimum) end = Math.min(day, start + minimum);
  const rawTarget = Math.min(day, Math.max(0, Number(targetMinute) || 0));
  const snapped = Math.min(day, Math.max(0, Math.round(rawTarget / increment) * increment));
  if (edge === 'start') {
    start = Math.min(snapped, end - minimum);
    if (start < 0) start = 0;
    if (end - start < minimum) end = Math.min(day, start + minimum);
  } else {
    end = Math.min(day, Math.max(start + minimum, snapped));
  }
  return { startMinute: start, endMinute: end };
}

export function localMinutesToUtc(dateKey, minutes, tz) {
  const total = Number(minutes);
  if (!Number.isFinite(total)) return new Date(NaN);
  const dayOffset = Math.floor(total / 1440);
  const within = ((Math.round(total) % 1440) + 1440) % 1440;
  const key = dayOffset ? addDaysToKey(dateKey, dayOffset) : dateKey;
  return localDateTimeToUtc(key, minutesToTime(within), tz);
}

export function resizeEventPayload(event, { edge = 'end', scope = 'instance', startsAt, endsAt, timezone = 'UTC' } = {}) {
  if (!event || !startsAt || !endsAt) return null;
  const nextStart = new Date(startsAt);
  const nextEnd = new Date(endsAt);
  if (!Number.isFinite(nextStart.getTime()) || !Number.isFinite(nextEnd.getTime()) || nextEnd <= nextStart) return null;
  const resolvedScope = resolveEventScope(event, { scope });
  const eventTz = eventZone(event, timezone);
  if (!event.isRecurring || resolvedScope === 'instance') {
    const payload = { startsAt: nextStart.toISOString(), endsAt: nextEnd.toISOString(), timezone: eventTz };
    if (event.isRecurring) {
      if (!event.instanceDate) return null;
      payload.scope = 'instance';
      payload.instanceDate = event.instanceDate;
    }
    return payload;
  }
  const occurrenceStart = new Date(eventStart(event));
  const masterStart = new Date(event.startsAt || occurrenceStart);
  if (!Number.isFinite(masterStart.getTime()) || !Number.isFinite(occurrenceStart.getTime())) return null;
  const nextDuration = nextEnd.getTime() - nextStart.getTime();
  let newMasterStart;
  if (edge === 'start') {
    const masterBaseKey = localDateKeyInZone(masterStart, eventTz);
    const newTimeKey = localTimeKeyInZone(nextStart, eventTz);
    newMasterStart = localDateTimeToUtc(masterBaseKey, newTimeKey, eventTz);
  } else {
    newMasterStart = masterStart;
  }
  return {
    startsAt: newMasterStart.toISOString(),
    endsAt: new Date(newMasterStart.getTime() + nextDuration).toISOString(),
    timezone: eventTz,
    scope: 'series',
  };
}

// Official calendar desktop keymap. Single-key shortcuts stay disabled until
// the user enables them in Settings > Keyboard shortcuts, while standard
// editing chords (Ctrl/Cmd+S save, Ctrl/Cmd+Z undo, Ctrl/Cmd+Y redo, Ctrl+P
// print) remain available outside text fields.
export function calendarShortcut(key, { ctrlKey = false, metaKey = false, altKey = false, shiftKey = false, editing = false, dialogOpen = false, enabled = true } = {}) {
  const value = String(key || '');
  if ((ctrlKey || metaKey) && !altKey) {
    const lower = value.toLowerCase();
    if (lower === 's' || value === 'Enter') return 'save';
    if (editing || dialogOpen) return null;
    if (lower === 'z') return shiftKey ? 'redo' : 'undo';
    if (lower === 'y') return 'redo';
    if (lower === 'p') return 'print';
    return null;
  }
  if (!enabled) return null;
  if (editing || dialogOpen || altKey) return null;
  if (value === '/') return 'search';
  if (value === '?') return 'help';
  if (value === 'Delete' || value === 'Backspace') return 'delete';
  if (!shiftKey && value.toLowerCase() === 'z') return 'undo';
  switch (value.toLowerCase()) {
    case 'j': case 'n': return 'next';
    case 'k': case 'p': return 'prev';
    case 'r': return 'refresh';
    case 't': return 'today';
    case '1': case 'd': return 'day';
    case '2': case 'w': return 'week';
    case '3': case 'm': return 'month';
    case '4': case 'x': return 'custom';
    case '5': case 'a': return 'schedule';
    case '6': case 'y': return 'year';
    case 'c': return 'new';
    case 'q': return 'newAllDay';
    case 'e': return 'details';
    case 's': return 'settings';
    case 'g': return 'goto';
    default: return null;
  }
}

export function eventCreatePayload(event, accountEmail = '') {
  const self = String(accountEmail || '').toLowerCase();
  const payload = {
    title: event?.title || '',
    description: event?.description || '',
    location: event?.location || '',
    meetingUrl: event?.meetingUrl || '',
    startsAt: eventStart(event),
    endsAt: eventEnd(event),
    allDay: Boolean(event?.allDay),
    timezone: event?.timezone || 'UTC',
    color: event?.color || null,
    recurrence: event?.recurrence
      ? {
          freq: event.recurrence.freq,
          interval: event.recurrence.interval || 1,
          ...(event.recurrence.count ? { count: event.recurrence.count } : {}),
          ...(event.recurrence.until ? { until: event.recurrence.until } : {}),
        }
      : null,
    reminderMinutes: event?.reminderMinutes ?? null,
    attendeeEmails: (event?.attendees || []).map(person => person?.email).filter(email => email && email.toLowerCase() !== self),
  };
  return payload;
}
export function duplicatePayload(payload, suffix = 'copy') {
  const copy = { ...(payload || {}) };
  delete copy.scope;
  delete copy.instanceDate;
  copy.title = `${String(copy.title || 'Event').trim()} ${suffix}`.slice(0, 200);
  return copy;
}
