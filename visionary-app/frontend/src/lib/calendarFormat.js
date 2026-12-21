// Pure calendar helpers: event colours, world clocks, switching days and duplicate timing.
export const CALENDAR_TIMEZONES = ['UTC', 'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];
export const EVENT_COLORS = [
  { label: 'Blue', value: '#0071e3' },
  { label: 'Green', value: '#34a853' },
  { label: 'Orange', value: '#f59e0b' },
  { label: 'Purple', value: '#8b5cf6' },
  { label: 'Red', value: '#ef4444' },
  { label: 'Pink', value: '#ec4899' },
  { label: 'Gray', value: '#6e6e73' },
];
export const REMINDER_OPTIONS = [
  { value: '', label: 'No reminder' },
  { value: '0', label: 'At start time' },
  { value: '10', label: '10 minutes before' },
  { value: '15', label: '15 minutes before' },
  { value: '30', label: '30 minutes before' },
  { value: '60', label: '1 hour before' },
  { value: '1440', label: '1 day before' },
];
export function eventColorLabel(value) {
  const match = EVENT_COLORS.find(color => color.value.toLowerCase() === String(value || '').toLowerCase());
  return match ? match.label : '';
}
export function normalizeStoredZones(raw) {
  let parsed;
  try { parsed = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { parsed = null; }
  if (!Array.isArray(parsed)) return [];
  const out = [];
  for (const zone of parsed) if (typeof zone === 'string' && CALENDAR_TIMEZONES.includes(zone) && !out.includes(zone)) out.push(zone);
  return out.slice(0, 6);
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
export function worldClockText(date, zone, locale = 'en') {
  try {
    return new Intl.DateTimeFormat(locale || 'en', { timeZone: zone, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(date instanceof Date ? date : new Date(date));
  } catch { return ''; }
}
const DAY = 86400000;
function dayKey(key) {
  const [y, m, d] = String(key || '').split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
export function dayDelta(fromKey, toKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromKey) || !/^\d{4}-\d{2}-\d{2}$/.test(toKey)) return 0;
  return Math.round((dayKey(toKey) - dayKey(fromKey)) / DAY);
}
export function shiftIsoDays(iso, days) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Date(date.getTime() + days * DAY).toISOString();
}
export function eventMatchesSearch(event, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  return [event?.title, event?.description, event?.location].some(value => String(value || '').toLowerCase().includes(needle));
}
export function duplicatePayload(payload, suffix = 'copy') {
  const copy = { ...(payload || {}) };
  delete copy.scope;
  delete copy.instanceDate;
  copy.title = `${String(copy.title || 'Event').trim()} ${suffix}`.slice(0, 200);
  return copy;
}
