import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Copy, Download, Globe, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import ProductAction from '@/components/ui/ProductAction';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { downloadBlob, formatWhen } from '@/components/dashboard/WorkspaceAppsShared';
import {
  CALENDAR_TIMEZONES as TIMEZONES, EVENT_COLORS, REMINDER_OPTIONS, addWorldZone, availableWorldZones, dayDelta, duplicatePayload, eventMatchesSearch,
  removeWorldZone, shiftIsoDays, worldClockText,
} from '@/lib/calendarFormat';
import { cacheCalendarZones, readCalendarZones } from '@/services/continuityCache';
import '@/styles/workspace-apps.css';

const DAY = 86400000;
const parseKey = key => { const [y, m, d] = key.split('-').map(Number); return { y, m, d }; };
const keyOf = (y, m, d) => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const keyDate = key => { const p = parseKey(key); return new Date(Date.UTC(p.y, p.m - 1, p.d)); };
const addDays = (key, days) => { const date = new Date(keyDate(key).getTime() + days * DAY); return keyOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()); };
const addMonths = (key, months, day = null) => { const p = parseKey(key); const total = p.y * 12 + (p.m - 1) + months; const y = Math.floor(total / 12), m = total % 12 + 1; const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return keyOf(y, m, Math.min(day || p.d, last)); };
const startOfWeek = key => { const d = keyDate(key); return addDays(key, -d.getUTCDay()); };
const fmtCache = new Map();
function zoneParts(date, tz) {
  let fmt = fmtCache.get(tz);
  if (!fmt) { fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }); fmtCache.set(tz, fmt); }
  const out = {}; for (const part of fmt.formatToParts(date)) if (part.type !== 'literal') out[part.type] = Number(part.value); return out;
}
function localDateKey(date, tz) { const p = zoneParts(date, tz); return keyOf(p.year, p.month, p.day); }
function localTimeKey(date, tz) { const p = zoneParts(date, tz); return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`; }
function localToUtc(dateKey, timeKey, tz) {
  const p = parseKey(dateKey); const [h, m] = String(timeKey || '00:00').split(':').map(Number);
  const target = Date.UTC(p.y, p.m - 1, p.d, h, m, 0); let candidate = target;
  for (let i = 0; i < 4; i++) {
    const parts = zoneParts(new Date(candidate), tz);
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const next = target - (asUtc - candidate); if (next === candidate) break; candidate = next;
  }
  return new Date(candidate);
}
function formatTime(iso, tz, locale) { return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(new Date(iso)); }
function formatDay(key, locale, options = { dateStyle: 'full' }) { return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(keyDate(key)); }
const eventStart = event => event.occurrenceStart || event.startsAt;
const eventEnd = event => event.occurrenceEnd || event.endsAt;
function blankForm(dateKey, timezone) {
  return { id: null, seriesId: null, instanceDate: null, scope: 'series', isRecurring: false, readOnly: false, sourceKind: null, sourceId: null, title: '', description: '', location: '', meetingUrl: '', color: '', date: dateKey, endDate: dateKey, startTime: '09:00', endTime: '10:00', allDay: false, timezone, recurrence: 'none', repeatCount: 1, reminderMinutes: '', attendeeEmails: '', status: '', attendees: [] };
}

export default function WorkspaceCalendar() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en'; const navigate = useNavigate();
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const eventTime = params.get('date');
  const target = /^[\da-f-]{36}$/i.test(params.get('event') || '') && /^\d{4}-/.test(eventTime) && Number.isFinite(Date.parse(eventTime))
    ? params.get('event') : null;
  const [view, setView] = useState(target ? 'day' : 'month');
  const [timezone, setTimezone] = useState(() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } });
  const [anchor, setAnchor] = useState(() => localDateKey(target ? new Date(eventTime) : new Date(), timezone));
  const [selectedDay, setSelectedDay] = useState(anchor);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dismissedReminders, setDismissed] = useState({});
  const [extraZones, setExtraZones] = useState([]);
  const [zoneChoice, setZoneChoice] = useState('');
  const [clockNow, setClockNow] = useState(null);
  const [draggedEvent, setDraggedEvent] = useState(null);
  const [dragOverDay, setDragOverDay] = useState(null);
  useEffect(() => {
    setExtraZones(readCalendarZones());
    setClockNow(new Date());
  }, []);
  useEffect(() => { const timer = setInterval(() => setClockNow(new Date()), 60000); return () => clearInterval(timer); }, []);
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const range = useMemo(() => {
    if (view === 'month') { const first = startOfWeek(keyOf(parseKey(anchor).y, parseKey(anchor).m, 1)); return { start: localToUtc(first, '00:00', timezone), end: localToUtc(addDays(first, 42), '00:00', timezone) }; }
    if (view === 'week') { const first = startOfWeek(anchor); return { start: localToUtc(first, '00:00', timezone), end: localToUtc(addDays(first, 7), '00:00', timezone) }; }
    if (view === 'day') return { start: localToUtc(anchor, '00:00', timezone), end: localToUtc(addDays(anchor, 1), '00:00', timezone) };
    return { start: localToUtc(anchor, '00:00', timezone), end: localToUtc(addDays(anchor, 30), '00:00', timezone) };
  }, [view, anchor, timezone]);
  const eventsQuery = useQuery({
    queryKey: ['apps-calendar', account?.id, ctx?.workspaceId, range.start.toISOString(), range.end.toISOString()],
    enabled: Boolean(account?.id && ctx?.workspaceId), retry: false, refetchInterval: 60000,
    queryFn: ({ signal }) => client.calendarEvents({ start: range.start.toISOString(), end: range.end.toISOString() }, signal),
  });
  const events = (eventsQuery.data?.events || []).filter(event => eventMatchesSearch(event, search));
  const availableZones = useMemo(() => availableWorldZones(timezone, extraZones), [timezone, extraZones]);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['apps-calendar', account?.id, ctx?.workspaceId] });
  const reminders = events.filter(event => !event.readOnly && event.reminderMinutes !== null && event.reminderMinutes !== undefined && !dismissedReminders[event.id] && new Date(eventStart(event)).getTime() > Date.now() && new Date(eventStart(event)).getTime() - Date.now() <= event.reminderMinutes * 60000);
  const monthGrid = useMemo(() => { if (view !== 'month') return []; const first = keyOf(parseKey(anchor).y, parseKey(anchor).m, 1); const start = startOfWeek(first); return Array.from({ length: 42 }, (_, i) => addDays(start, i)); }, [view, anchor]);
  const weekDays = useMemo(() => { const start = startOfWeek(anchor); return Array.from({ length: 7 }, (_, i) => addDays(start, i)); }, [anchor]);
  useEffect(() => { setForm(blankForm(selectedDay, timezone)); }, [timezone]);
  function movePeriod(direction) {
    const next = view === 'month' ? addMonths(anchor, direction) : view === 'week' ? addDays(anchor, 7 * direction) : view === 'day' ? addDays(anchor, direction) : addDays(anchor, 30 * direction);
    setAnchor(next); setSelectedDay(next);
  }
  // A Home link may only focus an occurrence returned to the active account.
  const focused = useRef(null);
  const linkedOccurrence = target && view === 'day' && eventsQuery.isSuccess &&
    eventsQuery.data.events.find(event => !event.readOnly && (event.id === target || event.seriesId === target) &&
      Date.parse(eventStart(event)) === Date.parse(eventTime));
  useEffect(() => {
    if (linkedOccurrence && focused.current !== target && !eventsQuery.isFetching) {
      focused.current = target;
      document.getElementById('calendar-linked-event')?.focus();
    }
  }, [target, linkedOccurrence, eventsQuery.isFetching]);
  function openNew(dateKey = selectedDay) { setError(''); setForm(blankForm(dateKey, timezone)); setDialog('edit'); }
  function openEvent(event) {
    const tz = event.timezone || timezone; const start = new Date(eventStart(event)), end = new Date(eventEnd(event));
    setError(''); setNotice('');
    setForm({
      id: event.seriesId || event.id, seriesId: event.seriesId || null, instanceDate: event.isRecurring ? event.instanceDate : null,
      scope: event.isRecurring ? 'instance' : 'series', isRecurring: Boolean(event.isRecurring), readOnly: Boolean(event.readOnly), sourceKind: event.sourceKind || null, sourceId: event.sourceId || null,
      meetingId: event.meetingId || null, title: event.title || '', description: event.description || '', location: event.location || '', meetingUrl: event.meetingUrl || '', color: event.color || '',
      date: localDateKey(start, tz), endDate: localDateKey(new Date(end.getTime() - 1), tz) || localDateKey(start, tz),
      startTime: localTimeKey(start, tz), endTime: localTimeKey(end, tz), allDay: Boolean(event.allDay), timezone: tz,
      recurrence: event.recurrence?.freq || 'none', repeatCount: event.recurrence?.count || 1, reminderMinutes: event.reminderMinutes ?? '',
      attendeeEmails: (event.attendees || []).map(person => person.email).filter(email => email !== account?.email).join(', '),
      status: (event.attendees || []).find(person => person.uid === account?.id)?.status || '', attendees: event.attendees || [], instanceDateValue: event.instanceDate,
    });
    setDialog('edit');
  }
  function buildPayload(source) {
    const tz = source.timezone || timezone;
    const allDay = Boolean(source.allDay);
    const startsAt = localToUtc(source.date, allDay ? '00:00' : source.startTime, tz);
    const endsAt = allDay ? localToUtc(addDays(source.date, 1), '00:00', tz) : localToUtc(source.endDate || source.date, source.endTime, tz);
    if (endsAt <= startsAt) throw Error(t('The end time must be after the start time.'));
    const payload = {
      title: source.title.trim(), description: source.description.trim(), location: source.location.trim(), meetingUrl: source.meetingUrl.trim(),
      startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), allDay, timezone: tz, color: source.color || null,
      recurrence: source.recurrence === 'none' ? null : { freq: source.recurrence, interval: 1, ...(source.repeatCount > 1 ? { count: Math.min(366, Number(source.repeatCount) || 1) } : { count: 52 }) },
      reminderMinutes: source.reminderMinutes === '' ? null : Number(source.reminderMinutes),
      attendeeEmails: source.attendeeEmails.split(',').map(value => value.trim()).filter(Boolean),
    };
    if (source.scope === 'instance' && source.instanceDate) { payload.scope = 'instance'; payload.instanceDate = source.instanceDate; }
    return payload;
  }
  async function submitEvent(event) {
    event.preventDefault(); if (!form || busy) return;
    setBusy(true); setError('');
    try {
      const payload = buildPayload(form);
      if (form.id) await client.updateEvent(form.id, payload); else await client.createEvent(payload);
      await refresh(); setDialog(null); setNotice(form.id ? t('Event updated') : t('Event created'));
    } catch (cause) { setError(cause?.message || t('Event could not be saved.')); } finally { setBusy(false); }
  }
  async function duplicateEvent() {
    if (!form || busy) return;
    setBusy(true); setError('');
    try {
      await client.createEvent(duplicatePayload(buildPayload(form), t('copy')));
      await refresh(); setDialog(null); setNotice(t('Event duplicated'));
    } catch (cause) { setError(cause?.message || t('Event could not be saved.')); } finally { setBusy(false); }
  }
  function startEventDrag(event, ev) {
    if (ev.readOnly || ev.isRecurring || ev.sourceKind) { event.preventDefault(); return; }
    setDraggedEvent(ev);
    try { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', ev.id); } catch { /* drag data unavailable */ }
  }
  function endEventDrag() { setDraggedEvent(null); setDragOverDay(null); }
  function dayDragOver(event, key) {
    if (!draggedEvent) return;
    event.preventDefault();
    if (dragOverDay !== key) setDragOverDay(key);
  }
  async function dropEventOnDay(event, key) {
    event.preventDefault();
    const moving = draggedEvent; setDraggedEvent(null); setDragOverDay(null);
    if (!moving) return;
    const fromKey = localDateKey(new Date(moving.startsAt), moving.timezone || timezone);
    const delta = dayDelta(fromKey, key);
    if (!delta) return;
    try {
      await client.updateEvent(moving.id, { startsAt: shiftIsoDays(moving.startsAt, delta), endsAt: shiftIsoDays(moving.endsAt, delta), timezone: moving.timezone || timezone });
      await refresh();
      setNotice(t('Event moved to {date}', { date: formatDay(key, locale, { month: 'short', day: 'numeric' }) }));
    } catch (cause) { setNotice(cause?.message || t('Event could not be moved.')); }
  }
  function updateZones(zones) {
    setExtraZones(zones);
    cacheCalendarZones(zones);
  }
  function addZone() { if (!zoneChoice) return; updateZones(addWorldZone(extraZones, zoneChoice)); setZoneChoice(''); }
  function removeZone(zone) { updateZones(removeWorldZone(extraZones, zone)); }
  async function deleteThisEvent() {
    if (!form?.id || busy) return;
    setBusy(true); setError('');
    try {
      await client.deleteEvent(form.id, { scope: form.scope === 'instance' && form.instanceDate ? 'instance' : 'series', instanceDate: form.scope === 'instance' ? form.instanceDate : null });
      await refresh(); setDialog(null); setNotice(t('Event deleted'));
    } catch (cause) { setError(cause?.message || t('Event could not be deleted.')); } finally { setBusy(false); }
  }
  async function rsvp(status) {
    if (!form?.id || busy) return;
    setBusy(true); setError('');
    try { await client.rsvpEvent(form.id, status); await refresh(); setNotice(t('Response saved')); setDialog(null); }
    catch (cause) { setError(cause?.message || t('Response could not be saved.')); } finally { setBusy(false); }
  }
  async function exportIcs() {
    try { const { blob } = await client.calendarIcs({ start: range.start.toISOString(), end: range.end.toISOString() }); downloadBlob(blob, 'visionary-calendar.ics'); }
    catch (cause) { setNotice(cause?.message || t('Calendar could not be exported.')); }
  }
  const eventsByDay = useMemo(() => { const map = new Map(); for (const event of events) { const key = localDateKey(new Date(eventStart(event)), timezone); const list = map.get(key) || []; list.push(event); map.set(key, list); } for (const list of map.values()) list.sort((a, b) => new Date(eventStart(a)) - new Date(eventStart(b))); return map; }, [events, timezone]);
  const todayKey = localDateKey(new Date(), timezone);
  const monthTitle = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(keyDate(keyOf(parseKey(anchor).y, parseKey(anchor).m, 1)));
  const title = view === 'month' ? monthTitle : view === 'week' ? `${formatDay(weekDays[0], locale, { month: 'short', day: 'numeric' })} – ${formatDay(weekDays[6], locale, { month: 'short', day: 'numeric', year: 'numeric' })}` : view === 'day' ? formatDay(anchor, locale, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : t('Next 30 days');

  function EventChip({ event }) {
    const time = event.allDay ? t('All day') : formatTime(eventStart(event), timezone, locale);
    const canDrag = !event.readOnly && !event.isRecurring && !event.sourceKind;
    return <button type="button" className="cal-event-chip" data-kind={event.readOnly ? event.sourceKind : 'event'} data-color={event.color || undefined}
      style={event.color ? { '--cal-event-color': event.color } : undefined} draggable={canDrag || undefined}
      onDragStart={dragEvent => startEventDrag(dragEvent, event)} onDragEnd={endEventDrag}
      onClick={stop => { stop.stopPropagation(); openEvent(event); }} title={`${time} ${event.title}`}>
      <span>{time}</span><strong>{event.title}</strong>
      {event.isRecurring && <em className="cal-repeat-mark" aria-hidden="true">↻</em>}
    </button>;
  }

  return <div className="v-page v-apps-page v-calendar-page" lang={locale}>
    <header className="cal-header">
      <div className="cal-heading"><span className="apps-app-icon" aria-hidden="true"><CalendarDays size={23} strokeWidth={1.75} /></span><h1>{t('Calendar')}</h1></div>
      <div className="cal-nav">
        <button type="button" className="apps-icon-btn" onClick={() => movePeriod(-1)} aria-label={t('Previous period')}><ChevronLeft size={19} aria-hidden="true" /></button>
        <ProductAction variant="secondary" onClick={() => { const today = localDateKey(new Date(), timezone); setAnchor(today); setSelectedDay(today); }}>{t('Today')}</ProductAction>
        <button type="button" className="apps-icon-btn" onClick={() => movePeriod(1)} aria-label={t('Next period')}><ChevronRight size={19} aria-hidden="true" /></button>
        <h2>{title}</h2>
      </div>
      <div className="cal-actions">
        <label className="apps-search compact"><Search size={16} aria-hidden="true" /><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('Search events')} aria-label={t('Search events')} /></label>
        <ProductAction variant="primary" onClick={() => openNew(selectedDay)}><Plus size={16} aria-hidden="true" />{t('New event')}</ProductAction>
      </div>
    </header>
    {notice && <div className="apps-notice" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    {reminders.map(event => <div key={event.id} className="cal-reminder" role="status"><Clock size={16} aria-hidden="true" /><span>{t('{title} starts {when}', { title: event.title, when: formatWhen(eventStart(event), locale) })}</span><button type="button" onClick={() => setDismissed(prev => ({ ...prev, [event.id]: true }))} aria-label={t('Dismiss reminder')}><X size={15} aria-hidden="true" /></button></div>)}
    <div className="cal-toolbar">
      <div className="cal-views" role="group" aria-label={t('Calendar view')}>
        {['month', 'week', 'day', 'agenda'].map(item => <button key={item} type="button" aria-pressed={view === item} onClick={() => setView(item)}>{t(item === 'month' ? 'Month' : item === 'week' ? 'Week' : item === 'day' ? 'Day' : 'Agenda')}</button>)}
      </div>
      <label className="cal-tz"><span>{t('Time zone')}</span><select className="v-field" value={timezone} onChange={event => setTimezone(event.target.value)} aria-label={t('Time zone')}>
        {[...new Set([timezone, ...TIMEZONES])].map(zone => <option key={zone} value={zone}>{zone}</option>)}
      </select></label>
      <ProductAction variant="quiet" onClick={exportIcs}><Download size={15} aria-hidden="true" />{t('Export ICS')}</ProductAction>
    </div>
    <div className="cal-layout">
      <aside className="cal-rail" aria-label={t('Calendar navigation')}>
        <MiniMonth anchor={anchor} selected={selectedDay} timezone={timezone} locale={locale} onPick={key => { setSelectedDay(key); setAnchor(key); if (view === 'agenda') setView('day'); }} onMove={direction => setAnchor(addMonths(anchor, direction))} t={t} />
        <section className="cal-legend" aria-label={t('Calendars')}>
          <h3>{t('Calendars')}</h3>
          <p><span data-dot="event" />{t('Personal')}</p>
          <p><span data-dot="invited" />{t('Invited')}</p>
          <p><span data-dot="task" />{t('Task deadlines')}</p>
          <p><span data-dot="meeting" />{t('Meetings')}</p>
        </section>
        <section className="cal-world-clocks" aria-label={t('World clocks')}>
          <h3><Globe size={14} aria-hidden="true" />{t('World clocks')}</h3>
          {extraZones.length === 0 && <p>{t('Add a time zone to compare times.')}</p>}
          {extraZones.length > 0 && <ul>{extraZones.map(zone => <li key={zone} className="cal-world-clock">
            <div><strong>{zone}</strong><span>{clockNow ? worldClockText(clockNow, zone, locale) : ''}</span></div>
            <button type="button" onClick={() => removeZone(zone)} aria-label={t('Remove {zone}', { zone })}><X size={14} aria-hidden="true" /></button>
          </li>)}</ul>}
          <div className="cal-world-add">
            <label className="sr-only" htmlFor="cal-world-zone">{t('Add time zone')}</label>
            <select id="cal-world-zone" className="v-field" value={zoneChoice} onChange={event => setZoneChoice(event.target.value)}>
              <option value="">{t('Choose a time zone')}</option>
              {availableZones.map(zone => <option key={zone} value={zone}>{zone}</option>)}
            </select>
            <ProductAction variant="secondary" disabled={!zoneChoice} onClick={addZone}><Plus size={14} aria-hidden="true" />{t('Add')}</ProductAction>
          </div>
        </section>
      </aside>
      <section className="cal-main" aria-busy={eventsQuery.isPending || undefined}>
        {eventsQuery.isPending && <div className="apps-library-state" role="status">{t('Loading…')}</div>}
        {eventsQuery.isError && <div className="apps-library-state" role="alert"><p>{eventsQuery.error?.message || t('Calendar could not be loaded.')}</p><ProductAction onClick={() => eventsQuery.refetch()}>{t('Try again')}</ProductAction></div>}
        {!eventsQuery.isPending && !eventsQuery.isError && view === 'month' && <div className="cal-month" role="grid" aria-label={monthTitle}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => <div key={day} className="cal-weekday" role="columnheader">{t(day)}</div>)}
          {monthGrid.map(key => <div key={key} role="gridcell" className="cal-day" data-date={key} data-outside={parseKey(key).m !== parseKey(anchor).m || undefined} data-today={key === todayKey || undefined} data-selected={key === selectedDay || undefined} data-drag-over={dragOverDay === key || undefined}
            onDragOver={event => dayDragOver(event, key)} onDragLeave={() => { if (dragOverDay === key) setDragOverDay(null); }} onDrop={event => void dropEventOnDay(event, key)}
            onClick={() => { setSelectedDay(key); if (parseKey(key).m !== parseKey(anchor).m) setAnchor(key); }}>
            <button type="button" className="cal-day-number" onClick={event => { event.stopPropagation(); setSelectedDay(key); openNew(key); }} aria-label={t('Add event on {date}', { date: formatDay(key, locale, { dateStyle: 'long' }) })}>{parseKey(key).d}</button>
            <div className="cal-day-events">{(eventsByDay.get(key) || []).slice(0, 4).map(event => <EventChip key={event.id + (event.instanceDate || '')} event={event} />)}
              {(eventsByDay.get(key) || []).length > 4 && <span className="cal-more">+{(eventsByDay.get(key) || []).length - 4} {t('more')}</span>}</div>
          </div>)}
        </div>}
        {!eventsQuery.isPending && !eventsQuery.isError && view === 'week' && <div className="cal-week">
          {weekDays.map(key => <div key={key} className="cal-week-col" data-date={key} data-today={key === todayKey || undefined} data-drag-over={dragOverDay === key || undefined}
            onDragOver={event => dayDragOver(event, key)} onDragLeave={() => { if (dragOverDay === key) setDragOverDay(null); }} onDrop={event => void dropEventOnDay(event, key)}>
            <header><button type="button" onClick={() => { setSelectedDay(key); openNew(key); }}><span>{formatDay(key, locale, { weekday: 'short' })}</span><strong>{parseKey(key).d}</strong></button></header>
            <div className="cal-week-events">{(eventsByDay.get(key) || []).map(event => <EventChip key={event.id + (event.instanceDate || '')} event={event} />)}</div>
          </div>)}
        </div>}
        {!eventsQuery.isPending && !eventsQuery.isError && view === 'day' && <div className="cal-day-view">
          <header><h3>{formatDay(anchor, locale, { weekday: 'long', month: 'long', day: 'numeric' })}</h3><ProductAction variant="secondary" onClick={() => openNew(anchor)}><Plus size={15} aria-hidden="true" />{t('New event')}</ProductAction></header>
          {target && !search && !eventsQuery.isFetching && !linkedOccurrence && localDateKey(new Date(eventTime), timezone) === anchor &&
            <p role="status">{t('This event is no longer available.')}</p>}
          {(eventsByDay.get(anchor) || []).length === 0 && <div className="apps-library-empty compact"><h2>{t('No events on this day')}</h2><p>{t('Choose a time and add an event.')}</p></div>}
          <ul className="cal-day-agenda">{(eventsByDay.get(anchor) || []).map(event => <li key={event.id + (event.instanceDate || '')}>
            <time>{event.allDay ? t('All day') : `${formatTime(eventStart(event), timezone, locale)} - ${formatTime(eventEnd(event), timezone, locale)}`}</time>
            <button type="button" id={linkedOccurrence === event ? 'calendar-linked-event' : undefined}
              aria-current={linkedOccurrence === event ? 'true' : undefined} onClick={() => openEvent(event)}><strong>{event.title}</strong><span>{event.location || event.description || (event.readOnly ? t(event.sourceKind === 'task' ? 'Task deadline' : 'Meeting') : '')}</span></button>
          </li>)}</ul>
        </div>}
        {!eventsQuery.isPending && !eventsQuery.isError && view === 'agenda' && <div className="cal-agenda">
          {events.length === 0 && <div className="apps-library-empty compact"><h2>{t('No upcoming events')}</h2><p>{t('Create an event to plan your schedule.')}</p></div>}
          {[...new Set(events.map(event => localDateKey(new Date(eventStart(event)), timezone)))].map(key => <section key={key}>
            <h3>{formatDay(key, locale, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
            <ul>{(eventsByDay.get(key) || []).map(event => <li key={event.id + (event.instanceDate || '')}>
              <time>{event.allDay ? t('All day') : formatTime(eventStart(event), timezone, locale)}</time>
              <button type="button" onClick={() => openEvent(event)}><strong>{event.title}</strong><span>{event.readOnly ? t(event.sourceKind === 'task' ? 'Task deadline' : 'Meeting') : event.location || event.description}</span></button>
            </li>)}</ul>
          </section>)}
        </div>}
      </section>
    </div>
    <Dialog open={dialog === 'edit'} onOpenChange={open => { if (!open && !busy) setDialog(null); }}>
      <DialogContent className="files-dialog cal-dialog">
        {form && <form className="cal-form" onSubmit={submitEvent}>
          <DialogHeader>
            <DialogTitle>{form.readOnly ? form.title : form.id ? t('Edit event') : t('New event')}</DialogTitle>
            <DialogDescription>{form.readOnly ? t(form.sourceKind === 'task' ? 'This comes from Tasks and updates there.' : 'This comes from Meetings and updates there.') : form.isRecurring && form.scope === 'instance' ? t('Change only this occurrence or the whole series.') : t('Schedule time and invite people you work with.')}</DialogDescription>
          </DialogHeader>
          {form.readOnly ? <div className="cal-readonly">
            <dl><div><dt>{t('When')}</dt><dd>{formatWhen(`${form.date}T${form.startTime}:00`, locale)}</dd></div>{form.location && <div><dt>{t('Location')}</dt><dd>{form.location}</dd></div>}<div><dt>{t('Details')}</dt><dd>{form.description || t('No additional details')}</dd></div></dl>
            <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" onClick={() => setDialog(null)}>{t('Close')}</ProductAction>
              <ProductAction variant="primary" onClick={() => navigate(form.sourceKind === 'task' ? '/dashboard/tasks' : '/dashboard/meetings' + (form.meetingId ? '?meeting=' + encodeURIComponent(form.meetingId) : ''))}>{t('Open source')}</ProductAction></DialogFooter>
          </div> : <>
            <label className="apps-field">{t('Title')}<input autoFocus required maxLength={200} className="v-field" value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /></label>
            <div className="apps-field"><span>{t('Event color')}</span>
              <div className="cal-color-row" role="group" aria-label={t('Event color')}>
                {EVENT_COLORS.map(option => <button key={option.value} type="button" className="cal-color-swatch" style={{ '--cal-swatch': option.value }} data-color={option.value}
                  aria-label={t(option.label)} aria-pressed={form.color === option.value}
                  onClick={() => setForm({ ...form, color: form.color === option.value ? '' : option.value })} />)}
              </div>
            </div>
            <div className="cal-form-row">
              <label className="apps-field">{t('Date')}<input type="date" required className="v-field" value={form.date} onChange={event => setForm({ ...form, date: event.target.value, endDate: event.target.value })} /></label>
              <label className="apps-field">{t('Time zone')}<select className="v-field" value={form.timezone} onChange={event => setForm({ ...form, timezone: event.target.value })}>{[...new Set([form.timezone, ...TIMEZONES])].map(zone => <option key={zone}>{zone}</option>)}</select></label>
            </div>
            <label className="cal-check"><input type="checkbox" checked={form.allDay} onChange={event => setForm({ ...form, allDay: event.target.checked })} />{t('All day')}</label>
            {!form.allDay && <div className="cal-form-row">
              <label className="apps-field">{t('Starts')}<input type="time" required className="v-field" value={form.startTime} onChange={event => setForm({ ...form, startTime: event.target.value })} /></label>
              <label className="apps-field">{t('Ends')}<input type="time" required className="v-field" value={form.endTime} onChange={event => setForm({ ...form, endTime: event.target.value, endDate: form.date })} /></label>
            </div>}
            <div className="cal-form-row">
              <label className="apps-field">{t('Repeat')}<select className="v-field" value={form.recurrence} onChange={event => setForm({ ...form, recurrence: event.target.value })}>
                <option value="none">{t('Does not repeat')}</option><option value="daily">{t('Daily')}</option><option value="weekly">{t('Weekly')}</option><option value="monthly">{t('Monthly')}</option>
              </select></label>
              {form.recurrence !== 'none' && <label className="apps-field">{t('Repeat count')}<input type="number" min="1" max="366" className="v-field" value={form.repeatCount} onChange={event => setForm({ ...form, repeatCount: event.target.value })} /></label>}
              {form.seriesId && <label className="apps-field">{t('Apply to')}<select className="v-field" value={form.scope} onChange={event => setForm({ ...form, scope: event.target.value })}><option value="instance">{t('This occurrence')}</option><option value="series">{t('Whole series')}</option></select></label>}
            </div>
            <div className="cal-form-row">
              <label className="apps-field">{t('Reminder')}<select className="v-field" value={form.reminderMinutes} onChange={event => setForm({ ...form, reminderMinutes: event.target.value })}>
                {REMINDER_OPTIONS.map(option => <option key={option.label} value={option.value}>{t(option.label)}</option>)}
              </select></label>
              <label className="apps-field">{t('Location')}<input className="v-field" maxLength={300} value={form.location} onChange={event => setForm({ ...form, location: event.target.value })} placeholder={t('Room or address')} /></label>
            </div>
            <label className="apps-field">{t('Meeting link')}<input type="url" className="v-field" value={form.meetingUrl} onChange={event => setForm({ ...form, meetingUrl: event.target.value })} placeholder="https://" /></label>
            <label className="apps-field">{t('Invite people by email')}<input className="v-field" value={form.attendeeEmails} onChange={event => setForm({ ...form, attendeeEmails: event.target.value })} placeholder={t('name@example.com, colleague@example.com')} /></label>
            {form.attendees?.length > 0 && <div className="cal-attendees"><h3><Users size={15} aria-hidden="true" />{t('People')}</h3><ul>{form.attendees.map(person => <li key={person.uid}><span>{person.email}</span><em>{t(person.status === 'accepted' ? 'Accepted' : person.status === 'declined' ? 'Declined' : person.status === 'tentative' ? 'Tentative' : 'Invited')}</em></li>)}</ul>
              {form.status && <div className="cal-rsvp" role="group" aria-label={t('Your response')}>
                {['accepted', 'tentative', 'declined'].map(status => <button key={status} type="button" aria-pressed={form.status === status} disabled={busy} onClick={() => rsvp(status)}>{t(status === 'accepted' ? 'Going' : status === 'tentative' ? 'Maybe' : 'Not going')}</button>)}
              </div>}</div>}
            <label className="apps-field">{t('Description')}<textarea className="v-field" rows={3} maxLength={10000} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></label>
            {error && <p className="files-dialog-error" role="alert">{error}</p>}
            <DialogFooter className="files-dialog-actions">
              {form.id && <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => void duplicateEvent()}><Copy size={15} aria-hidden="true" />{t('Duplicate')}</ProductAction>}
              {form.id && <ProductAction variant="quiet" type="button" className="files-danger" disabled={busy} onClick={deleteThisEvent}><Trash2 size={15} aria-hidden="true" />{t('Delete')}</ProductAction>}
              <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
              <ProductAction variant="primary" type="submit" busy={busy} disabled={!form.title.trim() || !form.date}>{form.id ? t('Save event') : t('Create event')}</ProductAction>
            </DialogFooter>
          </>}
        </form>}
      </DialogContent>
    </Dialog>
  </div>;
}

function MiniMonth({ anchor, selected, timezone, locale, onPick, onMove, t }) {
  const p = parseKey(anchor);
  const first = keyOf(p.y, p.m, 1); const start = startOfWeek(first);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const today = localDateKey(new Date(), timezone);
  return <section className="cal-mini" aria-label={t('Mini calendar')}>
    <header><button type="button" className="apps-icon-btn" onClick={() => onMove(-1)} aria-label={t('Previous month')}><ChevronLeft size={16} aria-hidden="true" /></button>
      <strong>{new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(keyDate(first))}</strong>
      <button type="button" className="apps-icon-btn" onClick={() => onMove(1)} aria-label={t('Next month')}><ChevronRight size={16} aria-hidden="true" /></button></header>
    <div className="cal-mini-grid">
      {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i} className="cal-mini-dow">{d}</span>)}
      {days.map(key => <button key={key} type="button" data-outside={parseKey(key).m !== p.m || undefined} data-today={key === today || undefined} data-selected={key === selected || undefined} onClick={() => onPick(key)} aria-label={formatDay(key, locale, { dateStyle: 'long' })}>{parseKey(key).d}</button>)}
    </div>
  </section>;
}
