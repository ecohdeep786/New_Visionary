import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlignLeft, Bell, BellRing, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleCheck, Clock, HelpCircle,
  ListFilter, MapPin, PanelLeft, MoreVertical, Palette, Pencil, Plus, Printer, Repeat, RotateCcw, Search, Settings, Trash2,
  Users, Video, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import {
  cacheCalendarReminders, cacheCalendarSettings, cacheCalendarView, readCalendarReminders, readCalendarSettings,
  readCalendarView, readCalendarZones,
} from '@/services/continuityCache';
import { StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { downloadBlob } from '@/components/dashboard/WorkspaceAppsShared';
import {
  CALENDAR_COLORS, CALENDAR_TIMEZONES as TIMEZONES, CALENDAR_VIEWS, COLOR_SET_OPTIONS, CUSTOM_VIEW, CUSTOM_VIEW_DAY_OPTIONS,
  DEFAULT_CALENDAR_VIEW, DEFAULT_DURATIONS, DENSITY_OPTIONS, EVENT_COLORS, REMINDER_OPTIONS, WEEK_START_OPTIONS, activeReminderItems, addDaysToKey, addMinutesToTime,
  addMonthsToKey, addWorldZone, availableWorldZones, calendarShortcut, calendarTarget, matchesCalendarTarget, canEditEvent, computeMeetingCollaborators, computeTimeBreakdown,
  computeTimeInsights, dateKeyOf, duplicatePayload, eventCreatePayload, eventEnd, eventMatchesFilters,
  eventOccurrenceKey, eventSpansMultipleDays, eventStart, eventUpdateSnapshot, formatDateKey as formatDay, formatDayFirst,
  formatHourLabel, formatHoursText, formatInsightsDate, formatRangeDayFirst, formatTimeInZone as formatTime, groupEventsByDay, guestOptionsFromEvents,
  isWeekendKey, isValidHexColor, layoutSpanningEvents, localDateKeyInZone, localDateTimeToUtc, localMinutesInZone, localMinutesToUtc,
  localTimeKeyInZone, minutesToTime, monthGridKeys, monthGridWeeks, moveEventPayload, moveEventToSlotPayload,
  normalizeCalendarSettings, normalizeStoredView, parseDateKey, parseGuestEmails, removeWorldZone,
  resizeEventPayload, resizeTimedBounds, resolveEventScope, snapToMinutes, spanningBarsForDay, startOfWeekKey, timeToMinutes,
  timedEventLayouts, worldClockLabel, yearMonths, zoneAbbreviation,
} from '@/lib/calendarFormat';
import { parseMeetingInvite } from '@/lib/meetingFormat';
import '@/styles/workspace-apps.css';
import '@/styles/workspace-calendar.css';
import '@/styles/calendar-google-material3.css';

const EMPTY_EVENTS = [];

function viewLabel(view, t) {
  if (view === CUSTOM_VIEW.id) return t(CUSTOM_VIEW.label);
  const found = CALENDAR_VIEWS.find(item => item.id === view);
  return found ? t(found.label) : t('Month');
}
function zoneOptions(current, settings, deviceTimezone) {
  return [...new Set([current, deviceTimezone, settings.timezone, settings.secondaryZone, settings.tertiaryZone, ...TIMEZONES].filter(Boolean))];
}

function blankForm(dateKey, timezone, reminderMinutes = '') {
  return {
    id: null, seriesId: null, instanceDate: null, title: '', description: '', location: '', meetingUrl: '', meetingId: '', joinCode: '',
    color: '', originalColor: '',
    date: dateKey, endDate: dateKey, startTime: '09:00', endTime: '10:00', allDay: false, timezone,
    recurrence: 'none', repeatEnd: 'after', repeatUntil: '', repeatCount: 52, reminderMinutes, attendeeEmails: '', status: '', attendees: [],
  };
}

function spanChipOptions(bar, dayIndex, surface) {
  const first = dayIndex === bar.startIndex;
  const last = dayIndex === bar.endIndex;
  return {
    className: surface === 'month' ? 'cal-span-segment' : 'cal-allday-chip cal-span-segment',
    style: { gridRow: bar.lane + 1 },
    span: {
      lane: bar.lane,
      first,
      last,
      continuesLeft: first && bar.continuesLeft,
      continuesRight: last && bar.continuesRight,
      eventStart: first && !bar.continuesLeft,
      eventEnd: last && !bar.continuesRight,
      multiDay: bar.spanDays > 1,
    },
  };
}

function formatWhenText(event, timezone, locale) {
  const start = new Date(eventStart(event));
  const end = new Date(eventEnd(event));
  const startKey = localDateKeyInZone(start, timezone);
  const endKey = localDateKeyInZone(new Date(Math.max(start.getTime(), end.getTime() - 1)), timezone);
  if (event.allDay) return startKey === endKey ? formatDayFirst(startKey, locale) : formatRangeDayFirst(startKey, endKey, locale);
  return `${formatDayFirst(startKey, locale, { weekday: 'short' })} · ${formatTime(start, timezone, locale)} – ${formatTime(end, timezone, locale)}`;
}

export default function WorkspaceCalendar() {
  const { ctx, workspace } = useWorkspace();
  const { account } = useAuth();
  const locale = ctx?.locale || 'en';
  const navigate = useNavigate();
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const deviceTimezone = useMemo(() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } }, []);
  const [settings, setSettings] = useState(() => normalizeCalendarSettings({ timezone: deviceTimezone }, deviceTimezone));
  const [tempZone, setTempZone] = useState(null);
  const displayZone = tempZone || settings.timezone;
  const target = useMemo(() => calendarTarget(params, displayZone), [params, displayZone]);
  const [view, setView] = useState(() => (target ? 'day' : DEFAULT_CALENDAR_VIEW));
  const [anchor, setAnchor] = useState(() => target?.day || localDateKeyInZone(new Date(), settings.timezone));
  const [selectedDay, setSelectedDay] = useState(anchor);
  const [miniAnchor, setMiniAnchor] = useState(anchor);
  const pageRef = useRef(null);
  const railId = useId();
  const railToggle = useRef(null);
  const [desktopRail, setDesktopRail] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const [compact, setCompact] = useState(false);
  const [smallMonth, setSmallMonth] = useState(false);
  const railOpen = compact ? drawer : desktopRail;
  // The workspace sidebar and text size both affect the available width.
  // Keep a student's desktop choice when the calendar becomes a single pane.
  useEffect(() => {
    const page = pageRef.current;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const width = page.clientWidth;
      setCompact(width <= 56 * rem);
      setSmallMonth(width <= 40 * rem);
      if (width > 56 * rem) setDrawer(false);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(page);
    return () => observer.disconnect();
  }, []);
  function closeDrawer() {
    if (!drawer) return;
    setDrawer(false);
    railToggle.current?.focus({ preventScroll: true });
  }
  const [myCalendarsOpen, setMyCalendarsOpen] = useState(true);
  const [timeInsightsOpen, setTimeInsightsOpen] = useState(false);
  const [colorMenuOpen, setColorMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [guestFilter, setGuestFilter] = useState('');
  const [visibleCalendars, setVisibleCalendars] = useState({ workspace: true, tasks: true, meetings: true });
  const [dialog, setDialog] = useState(null);
  const [settingsSection, setSettingsSection] = useState('general');
  const [scopePrompt, setScopePrompt] = useState(null);
  const [form, setForm] = useState(null);
  const [colorOpen, setColorOpen] = useState(false);
  const [customColor, setCustomColor] = useState('');
  const [quickCreate, setQuickCreate] = useState(null);
  const [quickError, setQuickError] = useState('');
  const [taskCreate, setTaskCreate] = useState(null);
  const [taskError, setTaskError] = useState('');
  const [detail, setDetail] = useState(null);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [clockNow, setClockNow] = useState(null);
  const [zoneChoice, setZoneChoice] = useState('');
  const [draggedEvent, setDraggedEvent] = useState(null);
  const [dragOverDay, setDragOverDay] = useState(null);
  const [dragOverSlot, setDragOverSlot] = useState(null);
  const [gotoDate, setGotoDate] = useState(anchor);
  const [binBusyId, setBinBusyId] = useState('');
  const [emptyBinConfirm, setEmptyBinConfirm] = useState(false);
  const [reminderHidden, setReminderHidden] = useState({});
  const [reminderSnoozed, setReminderSnoozed] = useState({});
  const [reminderLoaded, setReminderLoaded] = useState(false);
  const dragScopeRef = useRef('instance');
  const searchInputRef = useRef(null);
  const createButtonRef = useRef(null);
  const mainDayButton = useRef(null);
  const miniDayButton = useRef(null);
  const pendingFocus = useRef(null);
  const zonesFirstRender = useRef(true);
  const focused = useRef(null);
  const shortcutState = useRef({});
  const editorFormRef = useRef(null);
  const quickFormRef = useRef(null);
  const historyRef = useRef({ undo: [], redo: [] });
  const historyBusyRef = useRef(false);

  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const workspaceName = workspace?.name || t('Calendar');

  useEffect(() => {
    const stored = readCalendarSettings();
    const legacyZones = readCalendarZones();
    const hasZones = stored && Array.isArray(stored.worldClock);
    const merged = normalizeCalendarSettings({ ...(stored || {}), ...(hasZones ? {} : { worldClock: legacyZones }) }, deviceTimezone);
    setSettings(merged);
    setClockNow(new Date());
    const savedView = normalizeStoredView(readCalendarView());
    if (savedView && !target) setView(savedView);
    const { hidden, snoozed } = readCalendarReminders();
    const cutoff = Date.now() - 7 * 86400000;
    const prune = entries => Object.fromEntries(Object.entries(entries).filter(([, value]) => Number(value) >= cutoff || value === true));
    setReminderHidden(prune(hidden));
    setReminderSnoozed(prune(snoozed));
    setReminderLoaded(true);
    // Hydrate device-local settings after mount to keep SSR output deterministic.
  }, []);
  useEffect(() => {
    if (zonesFirstRender.current) { zonesFirstRender.current = false; return; }
    cacheCalendarSettings(settings);
  }, [settings]);
  useEffect(() => {
    if (!reminderLoaded) return;
    cacheCalendarReminders({ hidden: reminderHidden, snoozed: reminderSnoozed });
  }, [reminderHidden, reminderSnoozed, reminderLoaded]);
  useEffect(() => {
    if (target) return;
    cacheCalendarView(view);
  }, [view, target]);
  useEffect(() => { const timer = setInterval(() => setClockNow(new Date()), 30000); return () => clearInterval(timer); }, []);
  useEffect(() => { if (searchOpen) searchInputRef.current?.focus(); }, [searchOpen]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(current => current?.id === toast.id ? null : current), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const now = clockNow || new Date();
  const todayKey = localDateKeyInZone(now, displayZone);
  const nowMinute = localMinutesInZone(now, displayZone);
  const customDays = Math.min(7, Math.max(2, settings.customDays || 5));
  const multiDays = view === '4days' ? 4 : view === 'custom' ? customDays : 0;

  const miniGrid = useMemo(() => monthGridKeys(miniAnchor, 6, settings.weekStart), [miniAnchor, settings.weekStart]);
  const weekDays = useMemo(() => {
    const start = startOfWeekKey(anchor, settings.weekStart);
    const week = Array.from({ length: 7 }, (_, index) => addDaysToKey(start, index));
    return settings.showWeekends ? week : week.filter(key => !isWeekendKey(key));
  }, [anchor, settings.weekStart, settings.showWeekends]);
  const fourDays = useMemo(() => (multiDays ? Array.from({ length: multiDays }, (_, index) => addDaysToKey(anchor, index)) : []), [anchor, multiDays]);
  const monthWeeks = useMemo(() => monthGridWeeks(anchor, settings.weekStart, 6, settings.showWeekends), [anchor, settings.weekStart, settings.showWeekends]);
  const monthGrid = useMemo(() => monthWeeks.flat(), [monthWeeks]);
  const monthDisplayWeeks = useMemo(() => {
    const currentMonth = parseDateKey(anchor).m;
    let weeks = monthWeeks;
    while (weeks.length > 1 && weeks[weeks.length - 1].every(key => parseDateKey(key).m !== currentMonth)) weeks = weeks.slice(0, -1);
    return weeks;
  }, [monthWeeks, anchor]);
  const yearGrid = useMemo(() => (view === 'year' ? yearMonths(parseDateKey(anchor).y, settings.weekStart) : []), [view, anchor, settings.weekStart]);

  const range = useMemo(() => {
    if (search.trim()) {
      return { start: localDateTimeToUtc(addDaysToKey(anchor, -180), '00:00', displayZone), end: localDateTimeToUtc(addDaysToKey(anchor, 181), '00:00', displayZone) };
    }
    if (view === 'month') {
      const p = parseDateKey(anchor);
      const first = startOfWeekKey(dateKeyOf(p.y, p.m, 1), settings.weekStart);
      return { start: localDateTimeToUtc(first, '00:00', displayZone), end: localDateTimeToUtc(addDaysToKey(first, 42), '00:00', displayZone) };
    }
    if (view === 'week') {
      const first = startOfWeekKey(anchor, settings.weekStart);
      return { start: localDateTimeToUtc(first, '00:00', displayZone), end: localDateTimeToUtc(addDaysToKey(first, 7), '00:00', displayZone) };
    }
    if (view === 'day') {
      return { start: localDateTimeToUtc(anchor, '00:00', displayZone), end: localDateTimeToUtc(addDaysToKey(anchor, 1), '00:00', displayZone) };
    }
    if (view === 'year') {
      const year = parseDateKey(anchor).y;
      return { start: localDateTimeToUtc(dateKeyOf(year, 1, 1), '00:00', displayZone), end: localDateTimeToUtc(dateKeyOf(year + 1, 1, 1), '00:00', displayZone) };
    }
    if (view === '4days' || view === 'custom') {
      return { start: localDateTimeToUtc(anchor, '00:00', displayZone), end: localDateTimeToUtc(addDaysToKey(anchor, multiDays), '00:00', displayZone) };
    }
    return { start: localDateTimeToUtc(anchor, '00:00', displayZone), end: localDateTimeToUtc(addDaysToKey(anchor, 30), '00:00', displayZone) };
  }, [view, anchor, displayZone, settings.weekStart, multiDays, search]);

  const eventsQuery = useQuery({
    queryKey: ['apps-calendar', account?.id, ctx?.workspaceId, range.start.toISOString(), range.end.toISOString()],
    enabled: Boolean(account?.id && ctx?.workspaceId), retry: false, refetchInterval: 60000,
    queryFn: ({ signal }) => client.calendarEvents({ start: range.start.toISOString(), end: range.end.toISOString() }, signal),
  });
  const insightLookbackDays = view === 'month' ? 90 : 21;
  const insightRange = useMemo(() => ({
    start: localDateTimeToUtc(addDaysToKey(todayKey, -insightLookbackDays), '00:00', displayZone),
    end: localDateTimeToUtc(addDaysToKey(todayKey, 1), '00:00', displayZone),
  }), [todayKey, displayZone, insightLookbackDays]);
  const insightsQuery = useQuery({
    queryKey: ['apps-calendar', account?.id, ctx?.workspaceId, 'insights', insightRange.start.toISOString(), insightRange.end.toISOString()],
    enabled: Boolean(account?.id && ctx?.workspaceId && railOpen && timeInsightsOpen), retry: false, refetchInterval: 60000,
    queryFn: ({ signal }) => client.calendarEvents({ start: insightRange.start.toISOString(), end: insightRange.end.toISOString() }, signal),
  });
  const remindersRange = useMemo(() => ({
    start: localDateTimeToUtc(addDaysToKey(todayKey, -1), '00:00', displayZone),
    end: localDateTimeToUtc(addDaysToKey(todayKey, 4), '00:00', displayZone),
  }), [todayKey, displayZone]);
  const remindersQuery = useQuery({
    queryKey: ['apps-calendar', account?.id, ctx?.workspaceId, 'reminders', remindersRange.start.toISOString(), remindersRange.end.toISOString()],
    enabled: Boolean(account?.id && ctx?.workspaceId), retry: false, refetchInterval: 60000,
    queryFn: ({ signal }) => client.calendarEvents({ start: remindersRange.start.toISOString(), end: remindersRange.end.toISOString() }, signal),
  });
  const taskListsQuery = useQuery({
    queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'lists'],
    enabled: Boolean(account?.id && ctx?.workspaceId && taskCreate), retry: false,
    queryFn: ({ signal }) => client.taskLists(signal),
  });
  const taskCapabilities = useMemo(() => taskListsQuery.data?.capabilities || {}, [taskListsQuery.data]);
  const rawEvents = eventsQuery.data?.events ?? EMPTY_EVENTS;
  const binSupported = Array.isArray(eventsQuery.data?.bin);
  const binItems = binSupported ? eventsQuery.data.bin : EMPTY_EVENTS;
  // Real events plus Tasks deadlines and read-only Meetings projections. Meetings
  // stay visible so a scheduled Visionary Meet can be joined from the calendar;
  // the sidebar and Filter and view dialogs can hide them independently.
  const visibleEvents = useMemo(() => rawEvents.filter(event => {
    // Reveal only the directly requested event without changing saved filters.
    if (view === 'day' && anchor === target?.day && matchesCalendarTarget(event, target, displayZone)) return true;
    if (event.sourceKind === 'meeting') {
      if (visibleCalendars.meetings === false) return false;
      return visibleCalendars.workspace !== false;
    }
    if (event.sourceKind === 'task') {
      if (visibleCalendars.tasks === false) return false;
      if (event.completed && !settings.showCompletedTasks) return false;
      return true;
    }
    if (!settings.showDeclinedEvents && (event.attendees || []).some(person => person.uid === account?.id && person.status === 'declined')) return false;
    return visibleCalendars.workspace !== false;
  }), [rawEvents, anchor, displayZone, target, view, visibleCalendars, settings.showCompletedTasks, settings.showDeclinedEvents, account?.id]);
  const events = useMemo(() => visibleEvents.filter(event => eventMatchesFilters(event, { search, guest: guestFilter })), [visibleEvents, search, guestFilter]);
  const guestOptions = useMemo(() => guestOptionsFromEvents(rawEvents.filter(event => !event.sourceKind)), [rawEvents]);
  // Guest suggestions merge workspace directory people with guests seen on this
  // workspace's events, so the editor and quick form offer real addresses.
  const guestTerm = useMemo(() => {
    const active = form ? form.attendeeEmails : (quickCreate ? quickCreate.attendeeEmails : '');
    return String(active || '').split(/[\s,;]+/).pop().trim();
  }, [form, quickCreate]);
  const [directoryPeople, setDirectoryPeople] = useState([]);
  useEffect(() => {
    if (guestTerm.length < 2 || typeof client.workspaceDirectory !== 'function') { setDirectoryPeople([]); return undefined; }
    const controller = new AbortController();
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const result = await client.workspaceDirectory(guestTerm, controller.signal);
        if (cancelled) return;
        const rows = Array.isArray(result?.people) ? result.people : [];
        setDirectoryPeople(rows.filter(person => person?.email).slice(0, 8));
      } catch {
        if (!cancelled) setDirectoryPeople([]);
      }
    }, 180);
    return () => { cancelled = true; clearTimeout(timer); controller.abort(); };
  }, [guestTerm, client]);
  const guestSuggestions = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const person of directoryPeople) {
      const email = String(person.email || '').trim();
      if (!email || seen.has(email.toLowerCase())) continue;
      seen.add(email.toLowerCase());
      out.push({ email, name: String(person.displayName || '').trim() });
    }
    for (const email of guestOptions) {
      const value = String(email || '').trim();
      if (!value || seen.has(value.toLowerCase())) continue;
      seen.add(value.toLowerCase());
      out.push({ email: value, name: '' });
    }
    return out.slice(0, 12);
  }, [directoryPeople, guestOptions]);
  const insightsEvents = useMemo(() => (insightsQuery.data?.events ?? EMPTY_EVENTS).filter(event => !event.sourceKind), [insightsQuery.data]);
  const timeInsights = useMemo(() => computeTimeInsights(insightsEvents, {
    todayKey, timezone: displayZone, accountId: account?.id, workspaceId: ctx?.workspaceId, lookbackDays: insightLookbackDays,
  }), [insightsEvents, todayKey, displayZone, account?.id, ctx?.workspaceId, insightLookbackDays]);
  const meetingCollaborators = useMemo(() => computeMeetingCollaborators(rawEvents.filter(event => !event.sourceKind), {
    accountId: account?.id, accountEmail: account?.email, limit: 5,
  }), [rawEvents, account?.id, account?.email]);
  const timeBreakdown = useMemo(() => computeTimeBreakdown(rawEvents, {
    accountId: account?.id, workspaceId: ctx?.workspaceId, rangeStartMs: range.start.getTime(), rangeEndMs: range.end.getTime(),
  }), [rawEvents, account?.id, ctx?.workspaceId, range]);
  const reminderEvents = useMemo(() => (remindersQuery.data?.events ?? EMPTY_EVENTS).filter(event => {
    if (event.sourceKind || event.readOnly) return false;
    if (!settings.showDeclinedEvents && (event.attendees || []).some(person => person.uid === account?.id && person.status === 'declined')) return false;
    return true;
  }), [remindersQuery.data, settings.showDeclinedEvents, account?.id]);
  const activeReminders = useMemo(() => activeReminderItems(reminderEvents, now.getTime(), {
    hidden: reminderHidden, snoozed: reminderSnoozed,
  }), [reminderEvents, now, reminderHidden, reminderSnoozed]);
  const filterActive = Boolean(guestFilter.trim());
  const eventsByDay = useMemo(() => groupEventsByDay(events, displayZone), [events, displayZone]);
  const monthWeekLayouts = useMemo(() => {
    if (view !== 'month') return [];
    return monthDisplayWeeks.map(weekDays => layoutSpanningEvents(events, weekDays, displayZone, { minDays: 2 }));
  }, [view, events, monthDisplayWeeks, displayZone]);

  const miniMonthTitle = useMemo(() => {
    const p = parseDateKey(miniAnchor);
    return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(p.y, p.m - 1, 1)));
  }, [miniAnchor, locale]);
  const title = useMemo(() => {
    if (view === 'month') {
      const p = parseDateKey(anchor);
      return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(p.y, p.m - 1, 1)));
    }
    if (view === 'week') return formatRangeDayFirst(weekDays[0], weekDays[weekDays.length - 1], locale);
    if (view === 'day') return formatDayFirst(anchor, locale);
    if (view === 'year') return String(parseDateKey(anchor).y);
    if (view === '4days' || view === 'custom') return formatRangeDayFirst(fourDays[0], fourDays[fourDays.length - 1], locale);
    return formatRangeDayFirst(anchor, addDaysToKey(anchor, 29), locale);
  }, [view, anchor, locale, weekDays, fourDays]);

  const zoneLabels = useMemo(() => {
    const list = [{
      zone: displayZone, label: zoneAbbreviation(displayZone, now, locale) || displayZone, active: true,
      clickable: Boolean(tempZone), onClick: tempZone ? () => setTempZone(null) : undefined,
    }];
    // Never repeat the active display zone in the secondary/tertiary slots.
    if (settings.secondaryZone && settings.secondaryZone !== displayZone) {
      list.push({ zone: settings.secondaryZone, label: zoneAbbreviation(settings.secondaryZone, now, locale) || settings.secondaryZone, clickable: true, onClick: () => setTempZone(settings.secondaryZone) });
    }
    if (settings.tertiaryZone && settings.tertiaryZone !== displayZone && settings.tertiaryZone !== settings.secondaryZone) {
      list.push({ zone: settings.tertiaryZone, label: zoneAbbreviation(settings.tertiaryZone, now, locale) || settings.tertiaryZone, clickable: true, onClick: () => setTempZone(settings.tertiaryZone) });
    }
    return list;
  }, [displayZone, tempZone, settings.secondaryZone, settings.tertiaryZone, now, locale]);
  const worldClocks = useMemo(() => (settings.showWorldClock ? settings.worldClock.map(zone => ({
    zone, label: worldClockLabel(zone), time: clockNow ? formatTime(clockNow.toISOString(), zone, locale) : '',
  })) : []), [settings.showWorldClock, settings.worldClock, clockNow, locale]);
  const availableZones = useMemo(() => availableWorldZones(settings.timezone, settings.worldClock), [settings.timezone, settings.worldClock]);

  // Saved time zones hydrate after mount. Re-anchor when the same screen
  // receives a different occurrence, including another day of the same series.
  useEffect(() => {
    focused.current = null;
    if (!target) return;
    setView('day');
    setSelectedDay(target.day);
    setAnchor(target.day);
    setMiniAnchor(target.day);
    setSelectedEvent(null);
    setDetail(null);
  }, [target]);
  const linkedOccurrence = target && view === 'day' && anchor === target.day && eventsQuery.isSuccess &&
    rawEvents.find(event => matchesCalendarTarget(event, target, displayZone));
  useEffect(() => {
    if (!linkedOccurrence || focused.current === target || eventsQuery.isFetching) return;
    const button = document.getElementById('calendar-linked-event');
    if (button) { focused.current = target; button.focus(); }
  }, [target, linkedOccurrence, eventsQuery.isFetching, events]);
  useEffect(() => {
    if (!pendingFocus.current) return;
    const button = pendingFocus.current === 'mini' ? miniDayButton.current : mainDayButton.current;
    if (button) { button.focus(); pendingFocus.current = null; }
  }, [selectedDay, eventsQuery.isPending, view, anchor, miniAnchor]);

  function notify(message, undo = null) { setToast({ id: Date.now(), message, undo }); }
  function refresh() { return queryClient.invalidateQueries({ queryKey: ['apps-calendar', account?.id, ctx?.workspaceId] }); }
  function updateSetting(patch) {
    setSettings(current => normalizeCalendarSettings({ ...current, ...patch }, deviceTimezone));
    if (Object.prototype.hasOwnProperty.call(patch, 'timezone') && tempZone) setTempZone(null);
  }
  function pushHistory(entry) {
    const history = historyRef.current;
    history.undo.push(entry);
    if (history.undo.length > 50) history.undo.shift();
    history.redo = [];
  }
  async function runHistory(kind) {
    if (historyBusyRef.current) return;
    const history = historyRef.current;
    const source = kind === 'undo' ? history.undo : history.redo;
    const target = kind === 'undo' ? history.redo : history.undo;
    const entry = source.pop();
    if (!entry) { notify(t(kind === 'undo' ? 'Nothing to undo' : 'Nothing to redo')); return; }
    historyBusyRef.current = true;
    try {
      if (kind === 'undo') await entry.undo(); else await entry.redo();
      await refresh();
      target.push(entry);
      notify(t(kind === 'undo' ? 'Change undone' : 'Change redone'));
    } catch (cause) {
      source.push(entry);
      notify(cause?.message || t(kind === 'undo' ? 'Could not undo.' : 'Could not redo.'));
    } finally {
      historyBusyRef.current = false;
    }
  }
  const undoAction = () => { void runHistory('undo'); };
  const redoAction = () => { void runHistory('redo'); };
  function recordCreateHistory(created, payload, label) {
    if (!created?.id) return false;
    let currentId = created.id;
    const entry = {
      label,
      async undo() { await client.deleteEvent(currentId, { scope: 'series' }); },
      async redo() {
        if (binSupported) await client.updateEvent(currentId, { restore: true });
        else {
          const recreated = await client.createEvent(payload);
          if (recreated?.id) currentId = recreated.id;
        }
      },
    };
    pushHistory(entry);
    return true;
  }
  function recordDeleteHistory({ targetId, seriesId, instanceDate, useInstance, undoPayload, trashedId: initialTrashedId }) {
    if (useInstance) {
      if (!binSupported) return false;
      let trashedId = initialTrashedId || '';
      const masterId = seriesId || targetId;
      const entry = {
        label: t('Event deleted'),
        async undo() {
          if (trashedId) await client.deleteEvent(trashedId, { scope: 'permanent' });
          await client.updateEvent(masterId, { restoreInstanceDate: instanceDate });
        },
        async redo() {
          const result = await client.deleteEvent(masterId, { scope: 'instance', instanceDate });
          trashedId = result?.trashedId || '';
        },
      };
      pushHistory(entry);
      return true;
    }
    if (binSupported) {
      const entry = {
        label: t('Event deleted'),
        async undo() { await client.updateEvent(targetId, { restore: true }); },
        async redo() { await client.deleteEvent(targetId, { scope: 'series' }); },
      };
      pushHistory(entry);
      return true;
    }
    if (!undoPayload) return false;
    let currentId = '';
    const entry = {
      label: t('Event deleted'),
      async undo() { const recreated = await client.createEvent(undoPayload); currentId = recreated?.id || ''; },
      async redo() { if (currentId) await client.deleteEvent(currentId, { scope: 'series' }); },
    };
    pushHistory(entry);
    return true;
  }
  function recordUpdateHistory({ targetId, original, beforePayload, afterPayload, useInstance, instanceDate, result }) {
    if (useInstance) {
      if (!binSupported) return false;
      let overrideId = result?.id || '';
      const masterId = targetId;
      const entry = {
        label: t('Event updated'),
        async undo() {
          if (overrideId) await client.deleteEvent(overrideId, { scope: 'permanent' });
          await client.updateEvent(masterId, { restoreInstanceDate: instanceDate });
        },
        async redo() {
          const again = await client.updateEvent(masterId, afterPayload);
          overrideId = again?.id || '';
        },
      };
      pushHistory(entry);
      return true;
    }
    const beforeSend = { ...beforePayload, ...(original?.isRecurring ? { scope: 'series' } : {}) };
    const entry = {
      label: t('Event updated'),
      async undo() { await client.updateEvent(targetId, beforeSend); },
      async redo() { await client.updateEvent(targetId, afterPayload); },
    };
    pushHistory(entry);
    return true;
  }
  function recordMoveHistory({ event, payload, useInstance, result }) {
    if (useInstance) {
      if (!binSupported) return false;
      let overrideId = result?.id || '';
      const masterId = event.seriesId || event.id;
      const entry = {
        label: t('Event updated'),
        async undo() {
          if (overrideId) await client.deleteEvent(overrideId, { scope: 'permanent' });
          await client.updateEvent(masterId, { restoreInstanceDate: event.instanceDate });
        },
        async redo() {
          const again = await client.updateEvent(masterId, payload);
          overrideId = again?.id || '';
        },
      };
      pushHistory(entry);
      return true;
    }
    const masterId = event.seriesId || event.id;
    const beforePayload = {
      startsAt: event.startsAt || eventStart(event), endsAt: event.endsAt || eventEnd(event),
      allDay: Boolean(event.allDay), timezone: event.timezone || displayZone,
      ...(event.isRecurring ? { scope: 'series' } : {}),
    };
    const entry = {
      label: t('Event updated'),
      async undo() { await client.updateEvent(masterId, beforePayload); },
      async redo() { await client.updateEvent(masterId, payload); },
    };
    pushHistory(entry);
    return true;
  }
  function dismissReminder(key) { setReminderHidden(current => ({ ...current, [key]: Date.now() })); }
  function snoozeReminder(key, minutes = 10) { setReminderSnoozed(current => ({ ...current, [key]: Date.now() + minutes * 60000 })); }

  function syncMini(key) { setMiniAnchor(key); }
  function pickDay(key) { setSelectedDay(key); setAnchor(key); syncMini(key); }
  function moveFocus(event, key, targetGrid = 'main', { rowLength = 7, weekStart = 0 } = {}) {
    const dow = new Date(Date.UTC(parseDateKey(key).y, parseDateKey(key).m - 1, parseDateKey(key).d)).getUTCDay();
    const column = ((dow - weekStart + 7) % 7);
    const weekdays = rowLength === 5;
    const offset = {
      ArrowUp: -7, ArrowDown: 7, ArrowLeft: weekdays && dow === 1 ? -3 : -1, ArrowRight: weekdays && dow === 5 ? 3 : 1,
      Home: -column, End: rowLength - 1 - column,
    }[event.key];
    const months = { PageUp: -1, PageDown: 1 }[event.key];
    if (event.altKey || event.metaKey || event.ctrlKey || (offset == null && !months)) return;
    event.preventDefault();
    let next = months ? addMonthsToKey(key, months) : addDaysToKey(key, offset);
    if (weekdays && months) {
      while (isWeekendKey(next)) next = addDaysToKey(next, months);
    }
    if (next !== selectedDay) { pendingFocus.current = targetGrid; pickDay(next); }
  }
  function chooseView(next) {
    closeDrawer();
    setDetail(null); setQuickCreate(null); setTaskCreate(null); setError('');
    setAnchor(selectedDay); setMiniAnchor(selectedDay);
    setView(next === CUSTOM_VIEW.id || CALENDAR_VIEWS.some(item => item.id === next) ? next : 'month');
  }
  function showDay(key) {
    pickDay(key); setDetail(null); setQuickCreate(null); setTaskCreate(null); setView('day');
  }
  function movePeriod(direction) {
    closeDrawer();
    const next = view === 'month' ? addMonthsToKey(anchor, direction)
      : view === 'week' ? addDaysToKey(anchor, 7 * direction)
        : view === 'day' ? addDaysToKey(anchor, direction)
          : view === 'year' ? addMonthsToKey(anchor, 12 * direction)
            : view === '4days' || view === 'custom' ? addDaysToKey(anchor, multiDays * direction)
              : addDaysToKey(anchor, 30 * direction);
    pickDay(next);
  }
  function goToday() { closeDrawer(); pickDay(todayKey); }
  function toggleCalendar(id) { setVisibleCalendars(current => ({ ...current, [id]: current[id] === false })); }
  function openSettings(section = 'general') {
    setDetail(null); setQuickCreate(null); setTaskCreate(null); setSettingsSection(section); setDialog('settings');
  }
  function openShortcuts() {
    setDetail(null); setQuickCreate(null); setTaskCreate(null); setDialog('shortcuts');
  }
  function openGoTo() {
    setDetail(null); setQuickCreate(null); setTaskCreate(null); setGotoDate(selectedDay); setDialog('goto');
  }
  function openSearch() {
    closeDrawer();
    setDetail(null); setQuickCreate(null); setTaskCreate(null); setSearchOpen(true);
  }
  function closeSearch() { setSearchOpen(false); setSearch(''); }
  function openFilter() {
    setDetail(null); setQuickCreate(null); setTaskCreate(null); setDialog('filter');
  }
  function openBin() {
    if (!binSupported) return;
    setDetail(null); setQuickCreate(null); setTaskCreate(null); setEmptyBinConfirm(false); setDialog('bin');
  }
  function openInsights() {
    setDetail(null); setQuickCreate(null); setTaskCreate(null); setDialog('insights');
  }
  function openTaskCreate(anchorEl = null) {
    setDetail(null); setQuickCreate(null); setError(''); setTaskError('');
    setTaskCreate({ title: '', listItemId: '', date: selectedDay, notes: '', allDay: false, position: positionNear(anchorEl, 380, 340) });
  }
  function closeTaskCreate() { setTaskCreate(null); setTaskError(''); }

  function buildPayload(source) {
    const tz = source.timezone || displayZone;
    const allDay = Boolean(source.allDay);
    const startsAt = localDateTimeToUtc(source.date, allDay ? '00:00' : source.startTime, tz);
    const endDay = allDay
      ? (source.endDate && source.endDate >= source.date ? source.endDate : source.date)
      : (source.endDate || source.date);
    const endsAt = allDay
      ? localDateTimeToUtc(addDaysToKey(endDay, 1), '00:00', tz)
      : localDateTimeToUtc(endDay, source.endTime, tz);
    if (endsAt <= startsAt) throw Error(t('The end time must be after the start time.'));
    const guests = parseGuestEmails(source.attendeeEmails);
    if (guests.invalid.length) throw Error(t('Enter valid email addresses.'));
    let recurrence = null;
    if (source.recurrence && source.recurrence !== 'none') {
      recurrence = { freq: source.recurrence, interval: 1 };
      if (source.repeatEnd === 'on' && source.repeatUntil) recurrence.until = source.repeatUntil;
      else recurrence.count = Math.min(366, Math.max(1, Number(source.repeatCount) || 52));
    }
    return {
      title: String(source.title || '').trim(), description: String(source.description || '').trim(),
      location: String(source.location || '').trim(), meetingUrl: String(source.meetingUrl || '').trim(),
      // Keep an existing Visionary Meet link attached while the event is edited.
      ...(source.meetingId ? { meetingId: source.meetingId, ...(source.joinCode ? { joinCode: source.joinCode } : {}) } : {}),
      startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), allDay, timezone: tz,
      // Omit the optional colour key unless a colour is set or an existing one must be cleared.
      ...(source.color ? { color: source.color } : (source.originalColor ? { color: null } : {})),
      recurrence,
      reminderMinutes: source.reminderMinutes === '' || source.reminderMinutes == null ? null : Number(source.reminderMinutes),
      attendeeEmails: guests.emails,
    };
  }
  function formFromEvent(event) {
    const tz = event.timezone || displayZone;
    const start = new Date(eventStart(event));
    const end = new Date(eventEnd(event));
    const recurrence = event.recurrence || null;
    return {
      ...blankForm(localDateKeyInZone(start, tz), tz),
      id: event.seriesId || event.id, seriesId: event.seriesId || null, instanceDate: event.isRecurring ? event.instanceDate : null,
      title: event.title || '', description: event.description || '', location: event.location || '', meetingUrl: event.meetingUrl || '',
      meetingId: event.meetingId || parseMeetingInvite(event.meetingUrl).meetingId || '',
      joinCode: event.joinCode || parseMeetingInvite(event.meetingUrl).code || '',
      color: event.color || '', originalColor: event.color || '', date: localDateKeyInZone(start, tz),
      endDate: event.allDay ? localDateKeyInZone(new Date(end.getTime() - 1), tz) || localDateKeyInZone(start, tz) : localDateKeyInZone(end, tz),
      startTime: localTimeKeyInZone(start, tz), endTime: localTimeKeyInZone(end, tz), allDay: Boolean(event.allDay), timezone: tz,
      recurrence: recurrence?.freq || 'none', repeatEnd: recurrence?.until ? 'on' : 'after',
      repeatUntil: recurrence?.until || '', repeatCount: recurrence?.count || 52,
      reminderMinutes: event.reminderMinutes ?? '',
      attendeeEmails: (event.attendees || []).map(person => person.email)
        .filter(email => String(email || '').toLowerCase() !== String(account?.email || '').toLowerCase()).join(', '),
      status: (event.attendees || []).find(person => person.uid === account?.id)?.status || '', attendees: event.attendees || [],
    };
  }
  function positionNear(anchorEl, width, height) {
    if (typeof window === 'undefined' || !anchorEl?.getBoundingClientRect) return { left: 12, top: 12, width };
    const rect = anchorEl.getBoundingClientRect();
    const popWidth = Math.min(width, Math.max(260, window.innerWidth - 24));
    let left = Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - popWidth - 12));
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - 12) top = rect.top - height - 8;
    top = Math.min(Math.max(12, top), Math.max(12, window.innerHeight - height - 12));
    return { left, top, width: popWidth };
  }
  function openQuick(dateKey, timeKey = null, anchorEl = null, preset = {}) {
    let startMinutes;
    if (timeKey != null) startMinutes = snapToMinutes(timeToMinutes(timeKey) ?? 9 * 60, 30);
    else if (dateKey === todayKey) startMinutes = Math.min(23 * 60, Math.ceil((nowMinute + 1) / 30) * 30);
    else startMinutes = 9 * 60;
    const rawEnd = preset.endTime != null ? timeToMinutes(preset.endTime) : null;
    const endMinutes = rawEnd != null && rawEnd > startMinutes ? rawEnd : startMinutes + settings.defaultDuration;
    const endDate = endMinutes >= 1440 ? addDaysToKey(dateKey, 1) : dateKey;
    const next = {
      title: '', date: dateKey, endDate, startTime: minutesToTime(startMinutes), endTime: minutesToTime(endMinutes), allDay: false,
      description: '', location: '', attendeeEmails: '', recurrence: 'none', reminderMinutes: settings.defaultReminder ?? '',
      variant: anchorEl === createButtonRef.current ? 'dialog' : 'popover',
      position: positionNear(anchorEl, 420, 440), ...preset,
    };
    if (next.allDay) next.endDate = next.date;
    setDetail(null); setTaskCreate(null); setError(''); setQuickError('');
    setQuickCreate(next);
  }
  function closeQuick() { setQuickCreate(null); setQuickError(''); }
  function openNew() { openQuick(selectedDay, null, createButtonRef.current); }
  function openEvent(event, trigger = null) {
    setQuickCreate(null); setTaskCreate(null); setError(''); setToast(null);
    setSelectedEvent(event);
    setDetail({ event, trigger, position: positionNear(trigger, 380, 460) });
  }
  function closeDetail() {
    const trigger = detail?.trigger;
    setDetail(null); setSelectedEvent(null);
    trigger?.focus?.();
  }
  function editEvent(event) {
    if (!canEditEvent(event, { accountId: account?.id, workspaceId: ctx?.workspaceId })) return;
    setDetail(null); setSelectedEvent(null); setError('');
    const next = formFromEvent(event);
    setForm({ ...next, originalEvent: event }); setCustomColor(next.color || ''); setDialog('edit');
  }
  function updateQuick(patch) {
    setQuickCreate(current => {
      if (!current) return current;
      const next = { ...current, ...patch };
      if (next.allDay) next.endDate = next.date;
      else {
        const start = timeToMinutes(next.startTime);
        const end = timeToMinutes(next.endTime);
        next.endDate = start != null && end != null && end <= start ? addDaysToKey(next.date, 1) : next.date;
      }
      return next;
    });
  }
  function quickMoreOptions() {
    if (!quickCreate) return;
    const next = {
      ...blankForm(quickCreate.date, displayZone, quickCreate.reminderMinutes ?? (settings.defaultReminder ?? '')),
      title: quickCreate.title, date: quickCreate.date, endDate: quickCreate.endDate,
      startTime: quickCreate.startTime, endTime: quickCreate.endTime, allDay: quickCreate.allDay,
      description: quickCreate.description || '', location: quickCreate.location || '', attendeeEmails: quickCreate.attendeeEmails || '',
      recurrence: quickCreate.recurrence || 'none', reminderMinutes: quickCreate.reminderMinutes ?? (settings.defaultReminder ?? ''),
    };
    setQuickCreate(null); setError(''); setForm(next); setCustomColor(''); setDialog('edit');
  }
  async function submitQuick(event) {
    event.preventDefault();
    if (!quickCreate || busy) return;
    setBusy(true); setQuickError('');
    try {
      const payload = buildPayload({ ...quickCreate, timezone: displayZone });
      if (!payload.title) throw Error(t('Title'));
      const created = await client.createEvent(payload);
      const pushed = recordCreateHistory(created, payload, t('Event created'));
      await refresh();
      setQuickCreate(null);
      notify(t('Event created'), pushed ? undoAction : null);
    } catch (cause) { setQuickError(cause?.message || t('Event could not be saved.')); } finally { setBusy(false); }
  }
  async function submitTask(event) {
    event?.preventDefault?.();
    if (!taskCreate || busy) return;
    const lists = taskListsQuery.data?.lists || [];
    const listItemId = taskCreate.listItemId || lists[0]?.id || '';
    const title = taskCreate.title.trim();
    if (!title) { setTaskError(t('Add title')); return; }
    if (!listItemId) { setTaskError(t('Task list')); return; }
    setBusy(true); setTaskError('');
    try {
      const allDay = Boolean(taskCreate.allDay) && taskCapabilities.allDay === true;
      await client.createTask({
        listItemId, title, notes: taskCreate.notes.trim(),
        dueAt: taskCreate.date ? localDateTimeToUtc(taskCreate.date, allDay ? '00:00' : '09:00', displayZone).toISOString() : null,
        ...(allDay ? { allDay: true } : {}),
      });
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: ['apps-tasks', account?.id, ctx?.workspaceId] }),
      ]);
      setTaskCreate(null);
      notify(t('Task created'));
    } catch (cause) { setTaskError(cause?.message || t('Task could not be saved.')); } finally { setBusy(false); }
  }
  async function submitEvent(scope = 'series') {
    if (!form || busy) return;
    setBusy(true); setError('');
    try {
      const payload = buildPayload(form);
      let pushed = false;
      if (form.id) {
        const useInstance = Boolean(form.seriesId) && scope === 'instance' && Boolean(form.instanceDate);
        if (form.seriesId) {
          payload.scope = useInstance ? 'instance' : 'series';
          if (useInstance) payload.instanceDate = form.instanceDate;
        }
        const original = form.originalEvent || null;
        const beforePayload = original ? eventUpdateSnapshot(original, account?.email) : null;
        if (form.seriesId && scope === 'instance') payload.scope = 'instance';
        const result = await client.updateEvent(form.id, payload);
        pushed = recordUpdateHistory({
          targetId: form.id, original, beforePayload, afterPayload: payload,
          useInstance, instanceDate: form.instanceDate, result,
        });
      } else {
        const created = await client.createEvent(payload);
        pushed = recordCreateHistory(created, payload, t('Event created'));
      }
      await refresh(); setScopePrompt(null); setDialog(null);
      notify(form.id ? t('Event updated') : t('Event created'), pushed ? undoAction : null);
    } catch (cause) { setError(cause?.message || t('Event could not be saved.')); } finally { setBusy(false); }
  }
  function requestSaveEditor() {
    if (!form || busy) return;
    if (form.seriesId) { setScopePrompt({ title: t('Save event'), run: scope => submitEvent(scope) }); return; }
    void submitEvent('series');
  }
  async function deleteFromEditor(scope = 'series') {
    if (!form?.id || busy) return;
    setBusy(true); setError('');
    try {
      const useInstance = Boolean(form.seriesId) && scope === 'instance' && Boolean(form.instanceDate);
      const original = form.originalEvent || null;
      const undoPayload = original && !original.isRecurring ? eventCreatePayload(original, account?.email) : null;
      const result = await client.deleteEvent(form.id, { scope: useInstance ? 'instance' : 'series', instanceDate: useInstance ? form.instanceDate : null });
      const pushed = recordDeleteHistory({
        targetId: form.id, seriesId: form.seriesId || null, instanceDate: form.instanceDate, useInstance,
        undoPayload, trashedId: result?.trashedId,
      });
      await refresh(); setScopePrompt(null); setDialog(null);
      notify(t('Event deleted'), pushed ? undoAction : null);
    } catch (cause) { setError(cause?.message || t('Event could not be deleted.')); } finally { setBusy(false); }
  }
  function requestDeleteFromForm() {
    if (!form?.id || busy) return;
    if (form.seriesId) { setScopePrompt({ title: t('Delete event'), run: scope => deleteFromEditor(scope) }); return; }
    void deleteFromEditor('series');
  }
  async function duplicateEvent(event) {
    if (!event || busy) return;
    setBusy(true); setToast(null);
    try {
      const payload = duplicatePayload(eventCreatePayload(event, account?.email), t('copy'));
      const created = await client.createEvent(payload);
      const pushed = recordCreateHistory(created, payload, t('Event duplicated'));
      await refresh(); setDetail(null); setSelectedEvent(null); notify(t('Event duplicated'), pushed ? undoAction : null);
    } catch (cause) { notify(cause?.message || t('Event could not be saved.')); } finally { setBusy(false); }
  }
  async function deleteFromDetail(event, scope = 'series') {
    if (!event || busy) return;
    setBusy(true); setToast(null);
    try {
      const useInstance = Boolean(event.isRecurring) && scope === 'instance' && Boolean(event.instanceDate);
      const undoPayload = !event.isRecurring && !event.readOnly && !event.sourceKind ? eventCreatePayload(event, account?.email) : null;
      const result = await client.deleteEvent(event.seriesId || event.id, { scope: useInstance ? 'instance' : 'series', instanceDate: useInstance ? event.instanceDate : null });
      const pushed = recordDeleteHistory({
        targetId: event.seriesId || event.id, seriesId: event.seriesId || null, instanceDate: event.instanceDate, useInstance,
        undoPayload, trashedId: result?.trashedId,
      });
      await refresh(); setDetail(null); setSelectedEvent(null);
      notify(t('Event deleted'), pushed ? undoAction : null);
    } catch (cause) { notify(cause?.message || t('Event could not be deleted.')); } finally { setBusy(false); }
  }
  function requestDeleteFromDetail(event) {
    if (!event || busy) return;
    if (event.isRecurring) {
      setDetail(null); setSelectedEvent(null);
      setScopePrompt({ title: t('Delete event'), run: scope => deleteFromDetail(event, scope) });
      return;
    }
    setDetail(null); setSelectedEvent(null);
    void deleteFromDetail(event, 'series');
  }
  function deleteSelected() {
    if (dialog || !selectedEvent || !canEditEvent(selectedEvent, { accountId: account?.id, workspaceId: ctx?.workspaceId })) return;
    requestDeleteFromDetail(selectedEvent);
  }
  async function rsvpFromDetail(event, status) {
    if (busy) return;
    setBusy(true); setToast(null);
    try {
      await client.rsvpEvent(event.seriesId || event.id, status);
      await refresh(); setDetail(null); setSelectedEvent(null); notify(t('Response saved'));
    } catch (cause) { notify(cause?.message || t('Response could not be saved.')); } finally { setBusy(false); }
  }
  async function completeTaskFromDetail(event) {
    if (busy || !event?.sourceId) return;
    setBusy(true); setToast(null);
    try {
      await client.completeTask(event.sourceId, true);
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ['apps-tasks', account?.id, ctx?.workspaceId] })]);
      setDetail(null); setSelectedEvent(null); notify(t('Task completed'));
    } catch (cause) { notify(cause?.message || t('Task could not be saved.')); } finally { setBusy(false); }
  }
  function openTaskInTasks(event) {
    setDetail(null); setSelectedEvent(null);
    const list = event.listId ? `&list=${encodeURIComponent(event.listId)}` : '';
    navigate('/dashboard/tasks?task=' + encodeURIComponent(event.sourceId) + list);
  }
  // Visionary Meet invites stay in-app so the prejoin screen, waiting room and
  // host controls keep working; foreign conferencing links keep opening as URLs.
  function openMeetingFromEvent(event) {
    const invite = parseMeetingInvite(event?.meetingUrl || '');
    const meetingId = invite?.meetingId || event?.meetingId || '';
    if (!meetingId) return false;
    const code = invite?.code || event?.joinCode || '';
    setDetail(null); setSelectedEvent(null);
    navigate(code
      ? `/dashboard/meetings?meeting=${encodeURIComponent(meetingId)}&code=${encodeURIComponent(code)}`
      : `/dashboard/meetings?meeting=${encodeURIComponent(meetingId)}`);
    return true;
  }
  // Calendar-owned Notes handoff: a linked note carries the event id, title and
  // start time so Notes can show the linked-event chip and open this occurrence.
  function takeNoteFromEvent(event) {
    if (!event) return;
    setDetail(null); setSelectedEvent(null);
    const eventId = event.seriesId || event.id;
    const title = String(event.title || '').slice(0, 180);
    const query = new URLSearchParams({
      new: '1', title, linkedEventId: eventId, eventTitle: title,
      startsAt: eventStart(event), date: localDateKeyInZone(new Date(eventStart(event)), displayZone), sourceKind: 'calendar', sourceId: eventId,
    });
    navigate('/dashboard/notes?' + query.toString());
  }

  function startEventDrag(event, ev) {
    if (!canEditEvent(ev, { accountId: account?.id, workspaceId: ctx?.workspaceId })) { event.preventDefault(); return; }
    setDetail(null);
    dragScopeRef.current = resolveEventScope(ev, { scope: 'instance', altKey: Boolean(event.altKey) });
    setDraggedEvent(ev);
    try { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', ev.id); } catch { /* drag data unavailable */ }
  }
  function endEventDrag() {
    dragScopeRef.current = 'instance';
    setDraggedEvent(null); setDragOverDay(null); setDragOverSlot(null);
  }
  function dayDragOver(event, key) {
    if (!draggedEvent) return;
    event.preventDefault();
    if (dragOverDay !== key) { setDragOverDay(key); setDragOverSlot(null); }
  }
  function slotDragOver(event, key, time) {
    if (!draggedEvent) return;
    event.preventDefault();
    const slotId = `${key}|${time}`;
    if (dragOverSlot !== slotId) {
      setDragOverSlot(slotId);
      if (dragOverDay) setDragOverDay(null);
    }
  }
  function slotDragLeave(key, time) {
    const slotId = `${key}|${time}`;
    setDragOverSlot(current => current === slotId ? null : current);
  }
  async function applyMoveDay(moving, key, scope) {
    const payload = moveEventPayload(moving, { scope, targetDateKey: key, timezone: moving.timezone || displayZone });
    if (!payload) return;
    try {
      const result = await client.updateEvent(moving.seriesId || moving.id, payload);
      const pushed = recordMoveHistory({ event: moving, payload, useInstance: Boolean(moving.isRecurring) && payload.scope === 'instance', result });
      await refresh();
      notify(t('Event moved to {date}', { date: formatDayFirst(key, locale, { year: false }) }), pushed ? undoAction : null);
    } catch (cause) { notify(cause?.message || t('Event could not be moved.')); }
  }
  async function dropEventOnDay(event, key) {
    event.preventDefault();
    const moving = draggedEvent;
    const scope = dragScopeRef.current;
    dragScopeRef.current = 'instance';
    setDraggedEvent(null); setDragOverDay(null); setDragOverSlot(null);
    if (!moving) return;
    if (moving.isRecurring && scope !== 'series') {
      setScopePrompt({ title: t('Save event'), run: chosen => applyMoveDay(moving, key, chosen) });
      return;
    }
    await applyMoveDay(moving, key, scope);
  }
  async function applyMoveSlot(moving, key, time, scope) {
    const payload = moveEventToSlotPayload(moving, { scope, targetDateKey: key, targetTime: time, timezone: displayZone });
    if (!payload) return;
    try {
      const result = await client.updateEvent(moving.seriesId || moving.id, payload);
      const pushed = recordMoveHistory({ event: moving, payload, useInstance: Boolean(moving.isRecurring) && payload.scope === 'instance', result });
      await refresh();
      const targetStart = localDateTimeToUtc(key, time, displayZone);
      notify(t('Event moved to {date}', { date: `${formatDayFirst(key, locale, { weekday: 'short', year: false })} ${formatTime(targetStart.toISOString(), displayZone, locale)}` }), pushed ? undoAction : null);
    } catch (cause) { notify(cause?.message || t('Event could not be moved.')); }
  }
  async function dropEventOnSlot(event, key, time) {
    event.preventDefault();
    const moving = draggedEvent;
    const scope = dragScopeRef.current;
    dragScopeRef.current = 'instance';
    setDraggedEvent(null); setDragOverDay(null); setDragOverSlot(null);
    if (!moving) return;
    if (moving.isRecurring && scope !== 'series') {
      setScopePrompt({ title: t('Save event'), run: chosen => applyMoveSlot(moving, key, time, chosen) });
      return;
    }
    await applyMoveSlot(moving, key, time, scope);
  }
  async function applyResize(event, change, scope) {
    const payload = resizeEventPayload(event, {
      edge: change.edge, scope, startsAt: change.startsAt, endsAt: change.endsAt, timezone: event.timezone || displayZone,
    });
    if (!payload) return;
    try {
      const result = await client.updateEvent(event.seriesId || event.id, payload);
      const pushed = recordMoveHistory({ event, payload, useInstance: Boolean(event.isRecurring) && payload.scope === 'instance', result });
      await refresh();
      notify(t('Event updated'), pushed ? undoAction : null);
    } catch (cause) { notify(cause?.message || t('Event could not be saved.')); }
  }
  async function resizeEventInGrid(event, change) {
    if (event.isRecurring && change.scope !== 'series') {
      setScopePrompt({ title: t('Save event'), run: scope => applyResize(event, change, scope) });
      return;
    }
    await applyResize(event, change, change.scope);
  }
  async function exportIcs() {
    try {
      const { blob } = await client.calendarIcs({ start: range.start.toISOString(), end: range.end.toISOString() });
      downloadBlob(blob, 'visionary-calendar.ics');
    } catch (cause) { notify(cause?.message || t('Calendar could not be exported.')); }
  }
  async function restoreBinItem(item) {
    if (!item?.id || binBusyId) return;
    setBinBusyId(item.id);
    try {
      await client.updateEvent(item.id, { restore: true });
      await refresh();
      notify(t('Event restored'));
    } catch (cause) { notify(cause?.message || t('Event could not be restored.')); }
    finally { setBinBusyId(''); }
  }
  async function deleteBinItemForever(item) {
    if (!item?.id || binBusyId) return;
    setBinBusyId(item.id);
    try {
      await client.deleteEvent(item.id, { scope: 'permanent' });
      await refresh();
      notify(t('Event deleted forever'));
    } catch (cause) { notify(cause?.message || t('Event could not be deleted.')); }
    finally { setBinBusyId(''); }
  }
  async function emptyBin() {
    if (binBusyId || !binItems.length) return;
    setBinBusyId('all'); setEmptyBinConfirm(false);
    try {
      for (const item of binItems) await client.deleteEvent(item.id, { scope: 'permanent' });
      await refresh();
      notify(t('Bin emptied'));
    } catch (cause) {
      await refresh();
      notify(cause?.message || t('Event could not be deleted.'));
    } finally { setBinBusyId(''); }
  }
  function removeGuest(email) {
    setForm(current => {
      if (!current) return current;
      const remaining = parseGuestEmails(current.attendeeEmails).emails.filter(item => item !== email);
      return { ...current, attendeeEmails: remaining.join(', ') };
    });
  }
  function addZone() {
    if (!zoneChoice) return;
    updateSetting({ worldClock: addWorldZone(settings.worldClock, zoneChoice) });
    setZoneChoice('');
  }
  function removeZone(zone) { updateSetting({ worldClock: removeWorldZone(settings.worldClock, zone) }); }

  function eventChip(event, options = {}) {
    const span = options.span || null;
    const isTask = event.sourceKind === 'task';
    const time = options.time ?? (event.allDay ? t('All day') : formatTime(eventStart(event), displayZone, locale));
    const canDrag = canEditEvent(event, { accountId: account?.id, workspaceId: ctx?.workspaceId });
    const className = ['cal-event-chip', options.className, options.resizing ? 'cal-time-event-resizing' : null].filter(Boolean).join(' ');
    const linked = linkedOccurrence === event;
    const firstSegment = !span || span.first;
    const label = view === 'month' ? `${event.title}, ${time}` : `${time} ${event.title}`;
    return <button key={eventOccurrenceKey(event)} type="button" className={className}
      data-kind={event.readOnly ? event.sourceKind : 'event'} data-color={event.color || undefined}
      data-completed={event.completed || undefined}
      data-all-day={event.allDay || undefined} data-recurring={event.isRecurring || undefined}
      data-span-start={span?.eventStart || undefined} data-span-end={span?.eventEnd || undefined}
      data-continue-left={span?.continuesLeft || undefined} data-continue-right={span?.continuesRight || undefined}
      data-span-first={span?.first || undefined} data-span-last={span?.last || undefined}
      data-multi-day={span?.multiDay || undefined} data-resizing={options.resizing || undefined}
      style={{ ...(event.color ? { '--cal-event-color': event.color } : {}), ...(options.style || {}) }}
      draggable={canDrag || undefined}
      tabIndex={span && !span.first ? -1 : undefined}
      aria-hidden={span && !span.first ? 'true' : undefined}
      onFocus={() => setSelectedEvent(event)}
      onDragStart={dragEvent => startEventDrag(dragEvent, event)} onDragEnd={endEventDrag}
      onClick={clickEvent => { clickEvent.stopPropagation(); setSelectedEvent(event); openEvent(event, clickEvent.currentTarget); }}
      onDoubleClick={!canDrag || isTask ? undefined : doubleClick => { doubleClick.stopPropagation(); editEvent(event); }}
      id={linked && firstSegment ? 'calendar-linked-event' : undefined} aria-current={linked && firstSegment ? 'true' : undefined}
      aria-label={firstSegment ? label : undefined} title={firstSegment ? label : undefined}>
      <span className="cal-chip-time" style={span && !span.first ? { display: 'none' } : undefined}>{time}</span><strong>{event.title}</strong>
    </button>;
  }

  shortcutState.current = {
    dialog, detail, quickCreate, taskCreate, scopePrompt, searchOpen, shortcutsEnabled: settings.shortcutsEnabled,
    customConfigured: settings.customDays > 0,
    openShortcuts, openNew, chooseView, movePeriod, goToday, closeQuick, closeTaskCreate, closeDetail, openSettings, openGoTo,
    openSearch, closeSearch, refresh: () => { void eventsQuery.refetch(); },
    selectedEvent, openEvent, deleteSelected,
    submitEditor: () => (quickCreate ? quickFormRef.current : editorFormRef.current)?.requestSubmit(),
    openNewAllDay: () => openQuick(selectedDay, null, createButtonRef.current, { allDay: true }),
    runUndo: undoAction, runRedo: redoAction,
  };
  useEffect(() => {
    function handleKeyDown(event) {
      const state = shortcutState.current;
      if (event.key === 'Escape') {
        if (state.dialog) return;
        if (state.detail) { event.preventDefault(); state.closeDetail(); return; }
        if (state.quickCreate) { event.preventDefault(); state.closeQuick(); return; }
        if (state.taskCreate) { event.preventDefault(); state.closeTaskCreate(); return; }
        if (state.searchOpen) { event.preventDefault(); state.closeSearch(); return; }
        return;
      }
      const targetEl = event.target;
      const editing = Boolean(targetEl && (targetEl.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(targetEl.tagName || '')));
      const isDeleteKey = event.key === 'Delete' || event.key === 'Backspace';
      // Delete applies to the selected event even while its details popover is open.
      const dialogOpen = Boolean(state.dialog || state.quickCreate || state.taskCreate || state.scopePrompt || state.searchOpen || (state.detail && !isDeleteKey));
      const action = calendarShortcut(event.key, {
        ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey,
        editing, dialogOpen, enabled: state.shortcutsEnabled,
      });
      if (!action) return;
      if (action === 'save') { if (state.dialog === 'edit' || state.quickCreate) { event.preventDefault(); state.submitEditor(); } return; }
      if (action === 'undo') { event.preventDefault(); state.runUndo(); return; }
      if (action === 'redo') { event.preventDefault(); state.runRedo(); return; }
      if (action === 'print') { event.preventDefault(); if (typeof window !== 'undefined') window.print(); return; }
      if (action === 'help') { event.preventDefault(); state.openShortcuts(); return; }
      if (action === 'search') { event.preventDefault(); state.openSearch(); return; }
      if (action === 'today') { event.preventDefault(); state.goToday(); return; }
      if (action === 'refresh') { event.preventDefault(); state.refresh(); return; }
      if (action === 'settings') { event.preventDefault(); state.openSettings('general'); return; }
      if (action === 'goto') { event.preventDefault(); state.openGoTo(); return; }
      if (action === 'new') { event.preventDefault(); state.openNew(); return; }
      if (action === 'newAllDay') { event.preventDefault(); state.openNewAllDay(); return; }
      if (action === 'details') { event.preventDefault(); if (state.selectedEvent) state.openEvent(state.selectedEvent, null); return; }
      if (action === 'delete') { event.preventDefault(); state.deleteSelected(); return; }
      if (['day', 'week', 'month', 'year', 'schedule'].includes(action)) { event.preventDefault(); state.chooseView(action); return; }
      if (action === 'custom') { event.preventDefault(); state.chooseView(state.customConfigured ? 'custom' : '4days'); return; }
      if (action === 'next') { event.preventDefault(); state.movePeriod(1); return; }
      if (action === 'prev') { event.preventDefault(); state.movePeriod(-1); }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const miniProps = {
    days: miniGrid, title: miniMonthTitle, anchor: miniAnchor, selected: selectedDay, today: todayKey, locale,
    dayButton: miniDayButton, onMove: (event, key) => moveFocus(event, key, 'mini', { rowLength: 7, weekStart: settings.weekStart }),
    onPick: key => { pickDay(key); closeDrawer(); }, t, compact: true,
  };
  const monthNav = view === 'month' && !settings.showWeekends ? { rowLength: 5, weekStart: 1 } : { rowLength: 7, weekStart: settings.weekStart };
  const mainNav = view === 'month' ? monthNav : { rowLength: 7, weekStart: settings.weekStart };
  const timeGridProps = {
    events, eventsByDay, timezone: displayZone, zoneLabels, worldClocks, now, locale, t, todayKey, renderChip: eventChip,
    onQuickDay: (key, el) => openQuick(key, null, el), onQuickSlot: (key, time, el) => openQuick(key, time, el),
    onQuickRange: (key, startTime, endTime, el) => openQuick(key, startTime, el, { endTime }),
    onQuickAllDay: (key, el) => openQuick(key, '09:00', el, { allDay: true }),
    dragOverDay, dragOverSlot,
    onDayDragOver: dayDragOver,
    onDayDragLeave: key => { if (dragOverDay === key) setDragOverDay(null); },
    onDayDrop: (event, key) => void dropEventOnDay(event, key),
    onSlotDragOver: slotDragOver,
    onSlotDragLeave: slotDragLeave,
    onSlotDrop: (event, key, time) => void dropEventOnSlot(event, key, time),
    onResize: (event, change) => void resizeEventInGrid(event, change),
    canEdit: event => canEditEvent(event, { accountId: account?.id, workspaceId: ctx?.workspaceId }),
    onAddTimeZone: () => openSettings('general'),
    onResetTimeZone: tempZone ? () => setTempZone(null) : null,
  };
  const zoneList = zoneOptions(settings.timezone, settings, deviceTimezone);
  const taskLists = taskListsQuery.data?.lists || [];
  const editorGuests = form ? parseGuestEmails(form.attendeeEmails) : { emails: [], invalid: [] };
  const guestStatusByEmail = new Map((form?.attendees || []).map(person => [String(person.email || '').toLowerCase(), person.status]));

  // Year view renders 500+ day buttons; memoize it so menus and popovers do not
  // re-render the whole year on every interaction.
  const yearView = useMemo(() => {
    if (view !== 'year') return null;
    return <div className="gcal-year" role="region" aria-label={String(parseDateKey(anchor).y)}>
      {yearGrid.map(month => {
        const firstKey = `${month.key}-01`;
        const monthDate = new Date(Date.UTC(parseDateKey(firstKey).y, parseDateKey(firstKey).m - 1, 1));
        const monthName = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(monthDate);
        const monthTitleFull = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(monthDate);
        return <section key={month.key} className="gcal-year-month" data-current-month={month.month === parseDateKey(anchor).m || undefined} aria-label={monthTitleFull}>
          <header><button type="button" onClick={() => { pickDay(firstKey); setView('month'); }}>{monthName}</button></header>
          <div className="gcal-year-grid">
            {month.days.slice(0, 7).map(key => <span key={key} className="gcal-year-dow" aria-hidden="true">{formatDay(key, locale, { weekday: 'narrow' })}</span>)}
            {month.days.map(key => {
              const inMonth = parseDateKey(key).m === month.month;
              if (!inMonth) return <span key={key} className="gcal-year-day gcal-year-blank" aria-hidden="true" />;
              const dayEvents = eventsByDay.get(key) || [];
              const count = dayEvents.length;
              return <button key={key} type="button" className="gcal-year-day" data-today={key === todayKey || undefined}
                aria-label={`${formatDayFirst(key, locale)}${count ? `, ${t(count === 1 ? '{count} event' : '{count} events', { count })}` : ''}`}
                onClick={() => { pickDay(key); setView('day'); }}>
                <span>{parseDateKey(key).d.toLocaleString(locale)}</span>
                <span className="gcal-year-dots" aria-hidden="true">
                  {dayEvents.slice(0, 3).map((event, index) => <i key={eventOccurrenceKey(event) + index}
                    data-kind={event.readOnly ? event.sourceKind : 'event'} data-color={event.color || undefined}
                    style={event.color ? { '--cal-event-color': event.color } : undefined} />)}
                </span>
              </button>;
            })}
          </div>
        </section>;
      })}
    </div>;
  }, [view, yearGrid, eventsByDay, todayKey, anchor, locale, t]);

  const selectedEvents = eventsByDay.get(selectedDay) || EMPTY_EVENTS;
  function selectMonthDate(key, event) {
    setSelectedDay(key);
    if (!smallMonth) openQuick(key, null, event.currentTarget);
  }

  return <div ref={pageRef} className="v-page v-apps-page v-calendar-page gcal-page" lang={locale}
    data-compact={compact || undefined} data-search={searchOpen || undefined}
    onKeyDown={event => {
      if (drawer && event.key === 'Escape' && !event.defaultPrevented && !dialog && !colorMenuOpen) {
        event.stopPropagation(); closeDrawer();
      }
    }}
    data-color-set={settings.colorSet} data-density={settings.density}
    style={{ '--gcal-calendar-color': settings.calendarColor }}>
    <header className="gcal-topbar">
      <h1 className="sr-only">{t('Calendar')}</h1>
      <div className="gcal-topbar-left">
        <button ref={railToggle} type="button" className="gcal-icon-btn" onClick={() => compact ? setDrawer(!drawer) : setDesktopRail(!desktopRail)}
          aria-controls={railId} aria-label={t('Calendar navigation')} aria-expanded={railOpen} title={t('Calendar navigation')}>
          <PanelLeft size={20} aria-hidden="true" />
        </button>
        <h2 className="gcal-range" title={title} aria-live="polite" aria-atomic="true">{title}</h2>
        <div className="gcal-nav-arrows">
          <button type="button" className="gcal-icon-btn" onClick={() => movePeriod(-1)} aria-label={t('Previous')} title={t('Previous')}><ChevronLeft size={20} aria-hidden="true" /></button>
          <button type="button" className="gcal-today" onClick={goToday}>{t('Today')}</button>
          <button type="button" className="gcal-icon-btn" onClick={() => movePeriod(1)} aria-label={t('Next')} title={t('Next')}><ChevronRight size={20} aria-hidden="true" /></button>
        </div>
      </div>
      <div className="gcal-topbar-right">
        {searchOpen ? (
          <div className="gcal-search" role="search">
            <Search size={18} aria-hidden="true" />
            <input ref={searchInputRef} type="search" value={search} placeholder={t('Search')} aria-label={t('Search')}
              autoComplete="off" onChange={event => setSearch(event.target.value)} />
            <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={closeSearch} aria-label={t('Close search')} title={t('Close')}><X size={18} aria-hidden="true" /></button>
          </div>
        ) : <>
          <button type="button" className="gcal-icon-btn" onClick={openSearch} aria-label={t('Search')} title={t('Search')}><Search size={20} aria-hidden="true" /></button>
          <button type="button" className="gcal-icon-btn gcal-filter-btn" data-active={filterActive || undefined} onClick={openFilter}
            aria-label={t('Filter and view')} aria-pressed={filterActive} title={t('Filter and view')}><ListFilter size={20} aria-hidden="true" /></button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="gcal-icon-btn" aria-label={t('Settings')} title={t('Settings')}><Settings size={20} aria-hidden="true" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="gcal-menu">
              <DropdownMenuItem className="gcal-menu-item" onSelect={() => openSettings('general')}><Settings size={16} aria-hidden="true" /><span>{t('Settings')}</span></DropdownMenuItem>
              <DropdownMenuItem className="gcal-menu-item" onSelect={() => openSettings('appearance')}><Palette size={16} aria-hidden="true" /><span>{t('Appearance')}</span></DropdownMenuItem>
              {smallMonth && <DropdownMenuItem className="gcal-menu-item" onSelect={openFilter}><ListFilter size={16} aria-hidden="true" /><span>{t('Filter and view')}</span></DropdownMenuItem>}
              <DropdownMenuItem className="gcal-menu-item" onSelect={openShortcuts}><HelpCircle size={16} aria-hidden="true" /><span>{t('Help')}</span></DropdownMenuItem>
              <DropdownMenuItem className="gcal-menu-item" onSelect={() => navigate('/dashboard/tasks')}><CircleCheck size={16} aria-hidden="true" /><span>{t('Tasks')}</span></DropdownMenuItem>
              <DropdownMenuItem className="gcal-menu-item" onSelect={() => { if (typeof window !== 'undefined') window.print(); }}><Printer size={16} aria-hidden="true" /><span>{t('Print')}</span></DropdownMenuItem>
              {binSupported && <>
                <DropdownMenuSeparator className="gcal-menu-sep" />
                <DropdownMenuItem className="gcal-menu-item" onSelect={openBin}><Trash2 size={16} aria-hidden="true" /><span>{t('Bin')}</span></DropdownMenuItem>
              </>}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="gcal-view-btn" aria-label={t('View switcher')} aria-description={viewLabel(view, t)} title={t('View switcher')}>
                <span>{viewLabel(view, t)}</span><ChevronDown size={16} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="gcal-menu gcal-view-menu">
              {CALENDAR_VIEWS.map(item => <DropdownMenuItem key={item.id} className="gcal-menu-item gcal-view-option" onSelect={() => chooseView(item.id)}>
                <span className="gcal-menu-check">{view === item.id && <Check size={16} aria-hidden="true" />}</span>
                <span>{t(item.label)}</span>
                {item.shortcut && <span className="gcal-menu-shortcut" aria-hidden="true">{item.shortcut.toUpperCase()}</span>}
              </DropdownMenuItem>)}
              {(settings.customDays > 0 || view === 'custom') && <DropdownMenuItem className="gcal-menu-item gcal-view-option" onSelect={() => chooseView('custom')}>
                <span className="gcal-menu-check">{view === 'custom' && <Check size={16} aria-hidden="true" />}</span>
                <span>{t('Custom view')}</span>
                <span className="gcal-menu-shortcut" aria-hidden="true">X</span>
              </DropdownMenuItem>}
              <DropdownMenuSeparator className="gcal-menu-sep" />
              <DropdownMenuItem className="gcal-menu-item gcal-view-option" onSelect={() => updateSetting({ showWeekends: !settings.showWeekends })}>
                <span className="gcal-menu-check">{settings.showWeekends && <Check size={16} aria-hidden="true" />}</span>
                <span>{t('Show weekends')}</span>
              </DropdownMenuItem>
              <DropdownMenuItem className="gcal-menu-item gcal-view-option" onSelect={() => updateSetting({ showDeclinedEvents: !settings.showDeclinedEvents })}>
                <span className="gcal-menu-check">{settings.showDeclinedEvents && <Check size={16} aria-hidden="true" />}</span>
                <span>{t('Show declined events')}</span>
              </DropdownMenuItem>
              <DropdownMenuItem className="gcal-menu-item gcal-view-option" onSelect={() => updateSetting({ showCompletedTasks: !settings.showCompletedTasks })}>
                <span className="gcal-menu-check">{settings.showCompletedTasks && <Check size={16} aria-hidden="true" />}</span>
                <span>{t('Show completed tasks')}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button ref={createButtonRef} type="button" className="gcal-create-btn" aria-label={t('Create')} title={t('Create')}>
                <Plus size={19} aria-hidden="true" /><span>{t('Create')}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="gcal-menu gcal-create-menu">
              <DropdownMenuItem className="gcal-menu-item" onSelect={() => openQuick(selectedDay, null, createButtonRef.current)}>
                <span className="gcal-menu-check"><CalendarDays size={16} aria-hidden="true" /></span><span>{t('Event')}</span>
              </DropdownMenuItem>
              <DropdownMenuItem className="gcal-menu-item" onSelect={() => openTaskCreate(createButtonRef.current)}>
                <span className="gcal-menu-check"><CircleCheck size={16} aria-hidden="true" /></span><span>{t('Task')}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>}
      </div>
    </header>

    <div className="gcal-layout" data-rail={railOpen ? 'open' : 'closed'}>
      <aside className="gcal-sidebar" id={railId} aria-label={t('Calendar navigation')} hidden={!railOpen}>
        <section className="cal-mini gcal-mini" aria-label={t('Mini calendar')}>
          <header className="gcal-mini-head">
            <strong aria-live="polite">{miniMonthTitle}</strong>
            <div className="gcal-mini-nav">
              <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => setMiniAnchor(current => addMonthsToKey(current, -1, 1))} aria-label={t('Previous month')}><ChevronLeft size={18} aria-hidden="true" /></button>
              <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => setMiniAnchor(current => addMonthsToKey(current, 1, 1))} aria-label={t('Next month')}><ChevronRight size={18} aria-hidden="true" /></button>
            </div>
          </header>
          <DateTable {...miniProps} />
        </section>

        <section className="gcal-insights" aria-label={t('Time Insights')}>
          <button type="button" className="gcal-side-toggle" aria-expanded={timeInsightsOpen} onClick={() => setTimeInsightsOpen(open => !open)}>
            <span>{t('Time Insights')}</span><ChevronUp size={18} aria-hidden="true" />
          </button>
          {timeInsightsOpen && <div className="gcal-insights-body">
            <p className="gcal-insights-date">{formatInsightsDate(todayKey, locale)}</p>
            <p className="gcal-insights-hours">
              {t('{hours} in meetings (avg: {average})', {
                hours: formatHoursText(timeInsights.todayMinutes, t),
                average: formatHoursText(timeInsights.averageMinutes, t),
              })}
            </p>
            <button type="button" className="gcal-link-btn gcal-insights-more" onClick={openInsights}>{t('More insights')}</button>
          </div>}
        </section>

        <section className="gcal-calendars" aria-label={t('My calendars')}>
          <button type="button" className="gcal-side-toggle" aria-expanded={myCalendarsOpen} onClick={() => setMyCalendarsOpen(open => !open)}>
            <span>{t('My calendars')}</span><ChevronUp size={18} aria-hidden="true" />
          </button>
          {myCalendarsOpen && <ul className="gcal-cal-list">
            <li className="gcal-cal-row">
              <button type="button" role="checkbox" aria-checked={visibleCalendars.workspace !== false} className="gcal-cal-toggle" onClick={() => toggleCalendar('workspace')}>
                <span className="gcal-color-box" style={{ '--gcal-box-color': settings.calendarColor }} aria-hidden="true">{visibleCalendars.workspace !== false && <Check size={13} strokeWidth={3} />}</span>
                <span className="gcal-cal-name">{workspaceName}</span>
              </button>
              <DropdownMenu open={colorMenuOpen} onOpenChange={setColorMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="gcal-cal-options" aria-label={t('Options for {name}', { name: workspaceName })} title={t('Options')}><MoreVertical size={16} aria-hidden="true" /></button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="gcal-menu gcal-color-menu">
                  <DropdownMenuLabel className="gcal-menu-label">{t('Color')}</DropdownMenuLabel>
                  <div className="gcal-color-grid">
                    {CALENDAR_COLORS.map(color => <button key={color.value} type="button" className="gcal-color-dot" style={{ '--gcal-dot': color.value }}
                      aria-label={t(color.label)} aria-pressed={settings.calendarColor.toLowerCase() === color.value.toLowerCase()}
                      onClick={() => { updateSetting({ calendarColor: color.value }); setColorMenuOpen(false); }}>
                      {settings.calendarColor.toLowerCase() === color.value.toLowerCase() && <Check size={14} aria-hidden="true" />}
                    </button>)}
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
            <li className="gcal-cal-row">
              <button type="button" role="checkbox" aria-checked={visibleCalendars.tasks !== false} className="gcal-cal-toggle" onClick={() => toggleCalendar('tasks')}>
                <span className="gcal-color-box" style={{ '--gcal-box-color': '#1a73e8' }} aria-hidden="true">{visibleCalendars.tasks !== false && <Check size={13} strokeWidth={3} />}</span>
                <span className="gcal-cal-name">{t('Tasks')}</span>
              </button>
            </li>
            <li className="gcal-cal-row">
              <button type="button" role="checkbox" aria-checked={visibleCalendars.meetings !== false} className="gcal-cal-toggle" onClick={() => toggleCalendar('meetings')}>
                <span className="gcal-color-box" style={{ '--gcal-box-color': '#0b8043' }} aria-hidden="true">{visibleCalendars.meetings !== false && <Check size={13} strokeWidth={3} />}</span>
                <span className="gcal-cal-name">{t('Meetings')}</span>
              </button>
            </li>
          </ul>}
        </section>
      </aside>

      <section className="cal-main gcal-main" hidden={compact && drawer} aria-label={t('Calendar')} aria-busy={eventsQuery.isPending || undefined}>
        {eventsQuery.isPending && <div className="gcal-state"><WorkspaceSkeleton label={t('Loading…')} rows={6} /></div>}
        {eventsQuery.isError && <div className="gcal-state">
          <StateMessage title={t('Calendar could not be loaded.')} tone="error" icon={CalendarDays}>
            <button type="button" className="gcal-btn" onClick={() => eventsQuery.refetch()}>{t('Try again')}</button>
          </StateMessage>
        </div>}
        {eventsQuery.isSuccess && <>
          {tempZone && !['day', 'week', '4days', 'custom'].includes(view) && !search.trim() && <div className="gcal-tz-banner" role="status">
            <span>{zoneAbbreviation(tempZone, now, locale) || tempZone}</span>
            <button type="button" className="gcal-link-btn" onClick={() => setTempZone(null)}>{t('Back to {zone}', { zone: zoneAbbreviation(settings.timezone, now, locale) || settings.timezone })}</button>
          </div>}
          {guestFilter.trim() && !search.trim() && <div className="gcal-filter-banner" role="status">
            <span>{t('Filtered by guest: {guest}', { guest: guestFilter.trim() })}</span>
            <button type="button" className="gcal-link-btn" onClick={() => setGuestFilter('')}>{t('Clear')}</button>
          </div>}
          {guestFilter.trim() && !search.trim() && !events.length && view !== 'schedule' &&
            <p className="gcal-empty-note" role="status">{t('No matching events')}</p>}
          {search.trim() ? (
            events.length
              ? <ScheduleList events={events} timezone={displayZone} locale={locale} t={t} todayKey={todayKey} onOpenEvent={openEvent} />
              : <p className="gcal-empty-note" role="status">{t('No matching events')}</p>
          ) : view === 'month' ? (<>
            <DateTable
              days={monthGrid} weeks={monthDisplayWeeks} title={title} anchor={anchor} selected={selectedDay} today={todayKey} locale={locale}
              dayButton={mainDayButton} onMove={(event, key) => moveFocus(event, key, 'main', mainNav)}
              onPick={selectMonthDate} onCellPick={selectMonthDate} eventsByDay={eventsByDay} smallMonth={smallMonth}
              t={t} weekLayouts={monthWeekLayouts}
              dayProps={key => ({
                'data-drag-over': dragOverDay === key || undefined,
                onDragOver: event => dayDragOver(event, key),
                onDragLeave: () => { if (dragOverDay === key) setDragOverDay(null); },
                onDrop: event => void dropEventOnDay(event, key),
              })}
              renderEvents={(key, context = {}) => {
                const onDay = eventsByDay.get(key) || [];
                const bars = context.bars || [];
                const lanes = context.lanes || 0;
                if (smallMonth || (!onDay.length && !bars.length)) return null;
                const count = onDay.length;
                const barKeys = new Set(bars.map(bar => bar.key));
                const singleDay = onDay.filter(event => !barKeys.has(eventOccurrenceKey(event)));
                const maxChips = Math.max(0, 3 - bars.length);
                const shown = singleDay.slice(0, maxChips);
                const hidden = Math.max(0, count - bars.length - shown.length);
                return <>
                  <div className="cal-day-events">
                    {lanes > 0 && <div className="cal-span-lanes" style={{ gridTemplateRows: `repeat(${lanes}, 22px)` }}>
                      {bars.map(bar => eventChip(bar.event, spanChipOptions(bar, context.dayIndex, 'month')))}
                    </div>}
                    {shown.map(event => eventChip(event))}
                    {hidden > 0 && <button type="button" className="cal-more" onClick={() => showDay(key)}>+{hidden.toLocaleString(locale)} {t('more')}</button>}
                  </div>
                </>;
              }}
            />
            {smallMonth && <section className="gcal-day-summary" aria-label={formatDayFirst(selectedDay, locale)}>
              <button type="button" className="gcal-summary-heading" onClick={() => showDay(selectedDay)}>
                <span aria-live="polite">{formatDayFirst(selectedDay, locale, { weekday:'long', year:false })}</span>
                <ChevronRight size={16} aria-hidden="true"/>
              </button>
              {selectedEvents.length
                ? <ScheduleList events={selectedEvents} timezone={displayZone} locale={locale} t={t} todayKey={todayKey} onOpenEvent={openEvent} selectedDay={selectedDay}/>
                : <button type="button" className="gcal-add-on-date" onClick={event => openQuick(selectedDay, null, event.currentTarget)}
                  aria-label={t('Add event on {date}', { date: formatDayFirst(selectedDay, locale, { weekday: 'long' }) })}>
                  <Plus aria-hidden="true" size={17}/>{t('Add event')}
                </button>}
            </section>}
          </>) : view === 'week' ? (
            <div className="cal-week-view gcal-week-view"><TimeGrid days={weekDays} {...timeGridProps} /></div>
          ) : view === 'day' ? (
            <div className="cal-day-view gcal-day-view">
              {target && !search && eventsQuery.isSuccess && !eventsQuery.isFetching && !linkedOccurrence && target.day === anchor &&
                <p role="status" className="gcal-empty-note">{t('This event is no longer available.')}</p>}
              <TimeGrid days={[anchor]} {...timeGridProps} />
            </div>
          ) : view === '4days' || view === 'custom' ? (
            <div className="cal-week-view gcal-week-view"><TimeGrid days={fourDays} {...timeGridProps} /></div>
          ) : view === 'schedule' ? (
            guestFilter.trim() && !events.length
              ? <p className="gcal-empty-note" role="status">{t('No matching events')}</p>
              : <ScheduleList events={events} timezone={displayZone} locale={locale} t={t} todayKey={todayKey} onOpenEvent={openEvent} />
          ) : view === 'year' ? (yearView) : null}
        </>}
      </section>
    </div>

    {activeReminders.length > 0 && <div className="gcal-reminders" aria-live="assertive" aria-label={t('Reminders')}>
      {activeReminders.map(({ key, event }) => <section key={key} className="gcal-reminder-card" role="alertdialog" aria-label={t('Reminder')}>
        <header className="gcal-reminder-head">
          <span className="gcal-reminder-dot" style={event.color ? { '--cal-event-color': event.color } : undefined} aria-hidden="true" />
          <BellRing size={17} aria-hidden="true" />
          <strong>{event.title}</strong>
          <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => dismissReminder(key)} aria-label={t('Close')} title={t('Close')}><X size={16} aria-hidden="true" /></button>
        </header>
        <p className="gcal-reminder-when">{formatWhenText(event, displayZone, locale)}</p>
        {event.location && <p className="gcal-reminder-meta"><MapPin size={14} aria-hidden="true" />{event.location}</p>}
        <footer className="gcal-reminder-actions">
          <button type="button" className="gcal-btn gcal-btn-ghost gcal-btn-small" onClick={() => snoozeReminder(key, 10)}>{t('Snooze')}</button>
          <button type="button" className="gcal-btn gcal-btn-small" onClick={() => dismissReminder(key)}>{t('Dismiss')}</button>
        </footer>
      </section>)}
    </div>}

    {toast && <div className="gcal-snackbar" role="status" aria-live="polite">
      <span>{toast.message}</span>
      {toast.undo && <button type="button" className="gcal-snackbar-action" onClick={() => { const undo = toast.undo; setToast(null); void undo(); }}>{t('Undo')}</button>}
    </div>}

    {dialog === 'edit' && <div className="gcal-dialog gcal-editor-dialog" role="dialog" aria-label={form?.id ? t('Edit event') : t('Event')}
      onKeyDown={event => { if (event.key === 'Escape' && !busy) { event.stopPropagation(); setDialog(null); setScopePrompt(null); } }}>
        {form && <form ref={editorFormRef} className="gcal-editor" onSubmit={event => { event.preventDefault(); requestSaveEditor(); }}>
          <header className="gcal-editor-bar">
            <button type="button" className="gcal-icon-btn" onClick={() => setDialog(null)} aria-label={t('Close')} title={t('Close')}><X size={20} aria-hidden="true" /></button>
            <input className="gcal-editor-title" autoFocus required maxLength={200} placeholder={t('Add title')} aria-label={t('Add title')}
              value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} />
            <div className="gcal-editor-bar-actions">
              {form.id && <button type="button" className="gcal-icon-btn gcal-danger" onClick={requestDeleteFromForm} aria-label={t('Delete event')} title={t('Delete event')} disabled={busy}><Trash2 size={19} aria-hidden="true" /></button>}
              <button type="submit" className="gcal-btn gcal-btn-primary" disabled={busy || !form.title.trim() || !form.date}>{busy ? t('Saving…') : t('Save')}</button>
            </div>
          </header>
          <div className="gcal-editor-body">
            <div className="gcal-editor-main">
              <div className="gcal-editor-row">
                <Clock size={18} aria-hidden="true" />
                <div className="gcal-editor-stack">
                  <div className="gcal-editor-inline">
                    <input type="date" required className="gcal-input" aria-label={t('Date')} value={form.date}
                      onChange={event => {
                        const date = event.target.value;
                        const endDate = form.endDate && form.endDate >= date ? form.endDate : date;
                        setForm({ ...form, date, endDate, repeatUntil: form.repeatEnd === 'on' ? date : form.repeatUntil });
                      }} />
                    {!form.allDay && <>
                      <input type="time" required className="gcal-input" aria-label={t('Starts')} value={form.startTime}
                        onChange={event => {
                          const startTime = event.target.value;
                          const nextDay = addDaysToKey(form.date, 1);
                          const startMinutes = timeToMinutes(startTime);
                          const endMinutes = timeToMinutes(form.endTime);
                          const autoDate = !form.endDate || form.endDate === form.date || form.endDate === nextDay;
                          const endDate = autoDate && startMinutes != null && endMinutes != null && endMinutes <= startMinutes ? nextDay : form.endDate;
                          setForm({ ...form, startTime, endDate });
                        }} />
                      <span aria-hidden="true">–</span>
                      <input type="time" required className="gcal-input" aria-label={t('Ends')} value={form.endTime}
                        onChange={event => {
                          const endTime = event.target.value;
                          const nextDay = addDaysToKey(form.date, 1);
                          const startMinutes = timeToMinutes(form.startTime);
                          const endMinutes = timeToMinutes(endTime);
                          const autoDate = !form.endDate || form.endDate === form.date || form.endDate === nextDay;
                          const endDate = autoDate && startMinutes != null && endMinutes != null && endMinutes <= startMinutes ? nextDay : (autoDate ? form.date : form.endDate);
                          setForm({ ...form, endTime, endDate });
                        }} />
                      <input type="date" required min={form.date} className="gcal-input gcal-end-date" aria-label={t('End date')} title={t('End date')}
                        value={form.endDate || form.date} onChange={event => setForm({ ...form, endDate: event.target.value })} />
                    </>}
                    <label className="gcal-check"><input type="checkbox" checked={form.allDay} onChange={event => {
                      const allDay = event.target.checked;
                      setForm({ ...form, allDay, endDate: allDay && form.endDate && form.endDate < form.date ? form.date : form.endDate });
                    }} />{t('All day')}</label>
                  </div>
                  {form.allDay && <div className="gcal-editor-inline">
                    <label className="gcal-field-inline"><span>{t('Ends')}</span><input type="date" required min={form.date} className="gcal-input" value={form.endDate || form.date} onChange={event => setForm({ ...form, endDate: event.target.value })} /></label>
                  </div>}
                  <label className="gcal-field-inline gcal-tz-field"><span>{t('Time zone')}</span>
                    <select className="gcal-input" value={form.timezone} onChange={event => setForm({ ...form, timezone: event.target.value })}>
                      {zoneOptions(form.timezone, settings, deviceTimezone).map(zone => <option key={zone} value={zone}>{zone}</option>)}
                    </select>
                  </label>
                </div>
              </div>
              <div className="gcal-editor-row">
                <Repeat size={18} aria-hidden="true" />
                <div className="gcal-editor-stack">
                  <select className="gcal-input gcal-repeat-select" aria-label={t('Repeat')} value={form.recurrence}
                    onChange={event => setForm({ ...form, recurrence: event.target.value })}>
                    <option value="none">{t('Does not repeat')}</option>
                    <option value="daily">{t('Daily')}</option>
                    <option value="weekly">{t('Weekly')}</option>
                    <option value="monthly">{t('Monthly')}</option>
                  </select>
                  {form.recurrence !== 'none' && <div className="gcal-editor-inline">
                    <label className="gcal-field-inline"><span>{t('Ends')}</span>
                      <select className="gcal-input" value={form.repeatEnd} onChange={event => setForm({ ...form, repeatEnd: event.target.value })}>
                        <option value="after">{t('After')}</option>
                        <option value="on">{t('On')}</option>
                      </select>
                    </label>
                    {form.repeatEnd === 'after'
                      ? <input type="number" className="gcal-input gcal-count" min="1" max="366" aria-label={t('Repeat count')} value={form.repeatCount} onChange={event => setForm({ ...form, repeatCount: event.target.value })} />
                      : <input type="date" className="gcal-input" min={form.date} aria-label={t('On')} value={form.repeatUntil || form.date} onChange={event => setForm({ ...form, repeatUntil: event.target.value })} />}
                  </div>}
                </div>
              </div>
              <div className="gcal-editor-row">
                <Users size={18} aria-hidden="true" />
                <div className="gcal-editor-stack">
                  <input className="gcal-input" placeholder={t('Add guests')} aria-label={t('Add guests')} value={form.attendeeEmails}
                    list="gcal-guest-suggestions" autoComplete="off"
                    onChange={event => setForm({ ...form, attendeeEmails: event.target.value })} />
                  <datalist id="gcal-guest-suggestions">
                    {guestSuggestions.map(suggestion => <option key={suggestion.email} value={suggestion.email}>{suggestion.name}</option>)}
                  </datalist>
                  {editorGuests.emails.length > 0 && <div className="gcal-detail-guests gcal-editor-guests">
                    <h3>{t('Guests')}</h3>
                    <ul>{editorGuests.emails.map(email => {
                      const status = guestStatusByEmail.get(email);
                      return <li key={email}>
                        <span className="gcal-avatar" aria-hidden="true">{email.slice(0, 1).toUpperCase()}</span>
                        <span className="gcal-person-email">{email}</span>
                        {status && <em>{t(status === 'accepted' ? 'Accepted' : status === 'declined' ? 'Declined' : status === 'tentative' ? 'Tentative' : 'Invited')}</em>}
                        <button type="button" className="gcal-icon-btn gcal-icon-sm gcal-guest-remove" onClick={() => removeGuest(email)}
                          aria-label={t('Remove guest {email}', { email })} title={t('Remove guest {email}', { email })}><X size={14} aria-hidden="true" /></button>
                      </li>;
                    })}</ul>
                  </div>}
                  {editorGuests.invalid.length > 0 && <p className="gcal-error gcal-guest-error" role="alert">{t('Enter valid email addresses.')}</p>}
                </div>
              </div>
              <div className="gcal-editor-row">
                <AlignLeft size={18} aria-hidden="true" />
                <textarea className="gcal-input gcal-textarea" rows={3} maxLength={10000} placeholder={t('Add description')} aria-label={t('Add description')}
                  value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} />
              </div>
              <div className="gcal-editor-row">
                <MapPin size={18} aria-hidden="true" />
                <input className="gcal-input" placeholder={t('Add location')} aria-label={t('Add location')} maxLength={300} value={form.location}
                  onChange={event => setForm({ ...form, location: event.target.value })} />
              </div>
              <div className="gcal-editor-row">
                <Video size={18} aria-hidden="true" />
                <input type="url" className="gcal-input" placeholder={t('Add conferencing')} aria-label={t('Add conferencing')} value={form.meetingUrl}
                  onChange={event => setForm({ ...form, meetingUrl: event.target.value })} />
              </div>
              <div className="gcal-editor-row">
                <Bell size={18} aria-hidden="true" />
                <div className="gcal-editor-stack">
                  <span className="gcal-row-caption">{t('Notifications')}</span>
                  {form.reminderMinutes === '' ? (
                    <button type="button" className="gcal-add-notification" onClick={() => setForm({ ...form, reminderMinutes: '10' })}>
                      <Plus size={16} aria-hidden="true" /><span>{t('Add notification')}</span>
                    </button>
                  ) : (
                    <div className="gcal-notification-row">
                      <select className="gcal-input" aria-label={t('Notifications')} value={form.reminderMinutes} onChange={event => setForm({ ...form, reminderMinutes: event.target.value })}>
                        {REMINDER_OPTIONS.filter(option => option.value !== '').map(option => <option key={option.label} value={option.value}>{t(option.label)}</option>)}
                      </select>
                      <button type="button" className="gcal-icon-btn gcal-icon-sm" aria-label={t('Remove notification')} title={t('Remove')} onClick={() => setForm({ ...form, reminderMinutes: '' })}><X size={16} aria-hidden="true" /></button>
                    </div>
                  )}
                </div>
              </div>
              {error && <p className="files-dialog-error gcal-error" role="alert">{error}</p>}
            </div>
            <aside className="gcal-editor-side">
              <div className="gcal-editor-calendar-row">
                <span className="gcal-editor-cal-name"><CalendarDays size={16} aria-hidden="true" /><span>{workspaceName}</span></span>
                <DropdownMenu open={colorOpen} onOpenChange={setColorOpen}>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className="gcal-color-dot-btn" aria-label={t('Event color')} title={t('Color')} style={{ '--gcal-dot': form.color || settings.calendarColor }}><span /></button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="gcal-menu gcal-color-menu">
                    <DropdownMenuLabel className="gcal-menu-label">{t('Color')}</DropdownMenuLabel>
                    <div className="gcal-color-grid">
                      <button type="button" className="gcal-color-dot gcal-color-default" style={{ '--gcal-dot': settings.calendarColor }} aria-label={t('Default')} aria-pressed={!form.color}
                        onClick={() => { setForm({ ...form, color: '' }); setColorOpen(false); }}>{!form.color && <Check size={14} aria-hidden="true" />}</button>
                      {EVENT_COLORS.map(option => <button key={option.value} type="button" className="gcal-color-dot" style={{ '--gcal-dot': option.value }}
                        aria-label={t(option.label)} aria-pressed={form.color === option.value}
                        onClick={() => { setForm({ ...form, color: option.value }); setColorOpen(false); }}>
                        {form.color === option.value && <Check size={14} aria-hidden="true" />}
                      </button>)}
                    </div>
                    <form className="gcal-color-custom" onSubmit={event => { event.preventDefault(); event.stopPropagation(); if (isValidHexColor(customColor)) { setForm({ ...form, color: customColor.trim().toLowerCase() }); setColorOpen(false); } }}>
                      <label><span>{t('Custom')}</span>
                        <input type="text" className="gcal-input" placeholder="#1a73e8" maxLength={7} value={customColor}
                          onChange={event => setCustomColor(event.target.value)} onKeyDown={event => event.stopPropagation()} />
                      </label>
                      <button type="submit" className="gcal-btn gcal-btn-small" disabled={!isValidHexColor(customColor)}>{t('Apply')}</button>
                    </form>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </aside>
          </div>
        </form>}
    </div>}

    {/* Time zone, World clocks, view options, shortcuts and export live in Settings. */}
    <SettingsDialog
      open={dialog === 'settings'} section={settingsSection} onSection={setSettingsSection}
      settings={settings} onChange={updateSetting} onClose={() => setDialog(null)} workspaceName={workspaceName}
      onExport={() => void exportIcs()} t={t} locale={locale} timezones={zoneList}
      zoneChoice={zoneChoice} onZoneChoice={setZoneChoice} onAddZone={addZone} onRemoveZone={removeZone} availableZones={availableZones}
    />

    <Dialog open={dialog === 'filter'} onOpenChange={open => { if (!open) setDialog(null); }}>
      <DialogContent lang={locale} className="gcal-dialog gcal-filter-dialog">
        <div className="gcal-dialog-head">
          <DialogHeader>
            <DialogTitle>{t('Filter and view')}</DialogTitle>
            <DialogDescription>{t('Choose which events to show.')}</DialogDescription>
          </DialogHeader>
          <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => setDialog(null)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button>
        </div>
        <div className="gcal-filter-body">
          <section className="gcal-filter-group">
            <h3>{t('Guests')}</h3>
            <label className="gcal-settings-field"><span>{t('Guest email')}</span>
              <input className="gcal-input" type="search" list="gcal-guest-options" value={guestFilter} placeholder={t('Filter by guest')}
                aria-label={t('Filter by guest')} autoComplete="off" onChange={event => setGuestFilter(event.target.value)} />
            </label>
            <datalist id="gcal-guest-options">{guestOptions.map(email => <option key={email} value={email} />)}</datalist>
            <p className="gcal-settings-note">{t('Show only events with a matching guest.')}</p>
          </section>
          <section className="gcal-filter-group">
            <h3>{t('Calendars')}</h3>
            <label className="gcal-check"><input type="checkbox" checked={visibleCalendars.workspace !== false} onChange={() => toggleCalendar('workspace')} />{workspaceName}</label>
            <label className="gcal-check"><input type="checkbox" checked={visibleCalendars.tasks !== false} onChange={() => toggleCalendar('tasks')} />{t('Tasks')}</label>
            <label className="gcal-check"><input type="checkbox" checked={visibleCalendars.meetings !== false} onChange={() => toggleCalendar('meetings')} />{t('Meetings')}</label>
          </section>
          <section className="gcal-filter-group">
            <h3>{t('Show')}</h3>
            <label className="gcal-check"><input type="checkbox" checked={settings.showDeclinedEvents} onChange={event => updateSetting({ showDeclinedEvents: event.target.checked })} />{t('Show declined events')}</label>
            <label className="gcal-check"><input type="checkbox" checked={settings.showCompletedTasks} onChange={event => updateSetting({ showCompletedTasks: event.target.checked })} />{t('Show completed tasks')}</label>
            <label className="gcal-check"><input type="checkbox" checked={settings.showWeekends} onChange={event => updateSetting({ showWeekends: event.target.checked })} />{t('Show weekends')}</label>
          </section>
        </div>
        <div className="gcal-dialog-actions gcal-filter-actions">
          <button type="button" className="gcal-btn gcal-btn-ghost" onClick={() => {
            setGuestFilter('');
            updateSetting({ showDeclinedEvents: true, showCompletedTasks: true });
            setVisibleCalendars({ workspace: true, tasks: true, meetings: true });
          }}>{t('Clear filters')}</button>
          <button type="button" className="gcal-btn gcal-btn-primary" onClick={() => setDialog(null)}>{t('Done')}</button>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={dialog === 'bin'} onOpenChange={open => { if (!open && !binBusyId) { setDialog(null); setEmptyBinConfirm(false); } }}>
      <DialogContent lang={locale} className="gcal-dialog gcal-bin-dialog">
        <div className="gcal-dialog-head">
          <DialogHeader>
            <DialogTitle>{t('Bin')}</DialogTitle>
            <DialogDescription>{t('Events in Bin are permanently deleted after 30 days.')}</DialogDescription>
          </DialogHeader>
          <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => { setDialog(null); setEmptyBinConfirm(false); }} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button>
        </div>
        {binItems.length === 0 ? <p className="gcal-empty-note" role="status">{t('No events in Bin')}</p> : <>
          <div className="gcal-bin-toolbar">
            {emptyBinConfirm ? <>
              <span className="gcal-bin-confirm-text">{t('Permanently delete all events in Bin?')}</span>
              <button type="button" className="gcal-btn gcal-btn-small gcal-danger-btn" disabled={Boolean(binBusyId)} onClick={() => void emptyBin()}>{t('Delete forever')}</button>
              <button type="button" className="gcal-btn gcal-btn-small" disabled={Boolean(binBusyId)} onClick={() => setEmptyBinConfirm(false)}>{t('Close')}</button>
            </> : <button type="button" className="gcal-btn gcal-btn-small" disabled={Boolean(binBusyId)} onClick={() => setEmptyBinConfirm(true)}><Trash2 size={15} aria-hidden="true" />{t('Empty bin')}</button>}
          </div>
          <ul className="gcal-bin-list">{binItems.map(item => <li key={item.id} className="gcal-bin-item" data-color={item.color || undefined}
            style={item.color ? { '--cal-event-color': item.color } : undefined}>
            <span className="gcal-bin-dot" aria-hidden="true" />
            <div className="gcal-bin-info">
              <strong>{item.title}</strong>
              <span className="gcal-bin-when">{formatWhenText(item, displayZone, locale)}</span>
              {item.deletedAt && Number.isFinite(Date.parse(item.deletedAt)) && <small className="gcal-bin-deleted">
                {t('Deleted on {date}', { date: formatDayFirst(localDateKeyInZone(new Date(item.deletedAt), displayZone), locale) })}
              </small>}
            </div>
            <div className="gcal-bin-actions">
              <button type="button" className="gcal-btn gcal-btn-small" disabled={Boolean(binBusyId)} onClick={() => void restoreBinItem(item)}>
                <RotateCcw size={14} aria-hidden="true" />{t('Restore')}
              </button>
              <button type="button" className="gcal-icon-btn gcal-icon-sm gcal-danger" disabled={Boolean(binBusyId)} onClick={() => void deleteBinItemForever(item)}
                aria-label={`${t('Delete forever')}: ${item.title}`} title={t('Delete forever')}><Trash2 size={16} aria-hidden="true" /></button>
            </div>
          </li>)}</ul>
        </>}
        <div className="gcal-dialog-actions">
          <button type="button" className="gcal-btn gcal-btn-primary" onClick={() => { setDialog(null); setEmptyBinConfirm(false); }}>{t('Done')}</button>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={dialog === 'insights'} onOpenChange={open => { if (!open) setDialog(null); }}>
      <DialogContent lang={locale} className="gcal-dialog gcal-insights-dialog">
        <div className="gcal-dialog-head">
          <DialogHeader>
            <DialogTitle>{t('Time Insights')}</DialogTitle>
            <DialogDescription className="sr-only">{t('Time Insights')}</DialogDescription>
          </DialogHeader>
          <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => setDialog(null)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button>
        </div>
        <div className="gcal-insights-dialog-body">
          <section className="gcal-insights-section">
            <h3>{t('Time in meetings')}</h3>
            <p className="gcal-insights-hours">{t('{hours} in meetings (avg: {average})', {
              hours: formatHoursText(timeInsights.todayMinutes, t), average: formatHoursText(timeInsights.averageMinutes, t),
            })}</p>
          </section>
          <section className="gcal-insights-section">
            <h3>{t('Time breakdown')}</h3>
            <dl className="gcal-insights-breakdown">
              <div><dt>{t('1:1')}</dt><dd>{formatHoursText(timeBreakdown.oneOnOneMinutes, t)}</dd></div>
              <div><dt>{t('3+ guests')}</dt><dd>{formatHoursText(timeBreakdown.groupMinutes, t)}</dd></div>
              <div><dt>{t('Need to respond')}</dt><dd>{formatHoursText(timeBreakdown.needToRespondMinutes, t)}</dd></div>
            </dl>
          </section>
          <section className="gcal-insights-section">
            <h3>{t('People you meet with')}</h3>
            {meetingCollaborators.length ? <ul className="gcal-insights-people">{meetingCollaborators.map(person => <li key={person.email}>
              <span className="gcal-avatar" aria-hidden="true">{person.email.slice(0, 1).toUpperCase()}</span>
              <span className="gcal-person-email">{person.email}</span>
              <em>{formatHoursText(person.minutes, t)}</em>
            </li>)}</ul> : <p className="gcal-settings-note">{t('No meeting time in this range.')}</p>}
          </section>
        </div>
        <div className="gcal-dialog-actions">
          <button type="button" className="gcal-btn gcal-btn-primary" onClick={() => setDialog(null)}>{t('Done')}</button>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={dialog === 'shortcuts'} onOpenChange={open => { if (!open) setDialog(null); }}>
      <DialogContent lang={locale} className="gcal-dialog gcal-shortcuts-dialog">
        <div className="gcal-dialog-head">
          <DialogHeader>
            <DialogTitle>{t('Keyboard shortcuts')}</DialogTitle>
            <DialogDescription className="sr-only">{t('Keyboard shortcuts')}</DialogDescription>
          </DialogHeader>
          <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => setDialog(null)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button>
        </div>
        {!settings.shortcutsEnabled && <p className="gcal-shortcuts-hint">{t('Turn on keyboard shortcuts in Settings.')}</p>}
        <ShortcutSheet t={t} />
        <div className="gcal-dialog-actions">
          <button type="button" className="gcal-btn gcal-btn-primary" onClick={() => setDialog(null)}>{t('Close')}</button>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={dialog === 'goto'} onOpenChange={open => { if (!open) setDialog(null); }}>
      <DialogContent lang={locale} className="gcal-dialog gcal-goto-dialog">
        <div className="gcal-dialog-head">
          <DialogHeader>
            <DialogTitle>{t('Go to date')}</DialogTitle>
            <DialogDescription className="sr-only">{t('Go to date')}</DialogDescription>
          </DialogHeader>
          <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => setDialog(null)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button>
        </div>
        <form className="gcal-goto-form" onSubmit={event => { event.preventDefault(); if (/^\d{4}-\d{2}-\d{2}$/.test(gotoDate)) { pickDay(gotoDate); setDialog(null); } }}>
          <input type="date" required className="gcal-input" aria-label={t('Date')} value={gotoDate} onChange={event => setGotoDate(event.target.value)} />
          <button type="submit" className="gcal-btn gcal-btn-primary">{t('Go')}</button>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(scopePrompt)} onOpenChange={open => { if (!open) setScopePrompt(null); }}>
      <DialogContent lang={locale} className="gcal-dialog gcal-scope-dialog">
        <div className="gcal-dialog-head">
          <DialogHeader>
            <DialogTitle>{scopePrompt?.title || t('Save event')}</DialogTitle>
            <DialogDescription className="sr-only">{scopePrompt?.title || t('Save event')}</DialogDescription>
          </DialogHeader>
          <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => setScopePrompt(null)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button>
        </div>
        <div className="gcal-scope-options">
          <button type="button" className="gcal-scope-option" onClick={() => { const prompt = scopePrompt; setScopePrompt(null); void prompt?.run('instance'); }}>{t('This event')}</button>
          <button type="button" className="gcal-scope-option" onClick={() => { const prompt = scopePrompt; setScopePrompt(null); void prompt?.run('series'); }}>{t('All events')}</button>
        </div>
      </DialogContent>
    </Dialog>

    {detail && createPortal(
      <EventDetailsPopover
        key={detail.event.id + ':' + (detail.event.instanceDate || '')}
        detail={detail} timezone={displayZone} locale={locale} t={t} account={account} busy={busy}
        canEdit={canEditEvent(detail.event, { accountId: account?.id, workspaceId: ctx?.workspaceId })}
        onClose={closeDetail} onEdit={editEvent} onDuplicate={event => void duplicateEvent(event)}
        onDelete={requestDeleteFromDetail} onRsvp={(event, status) => void rsvpFromDetail(event, status)}
        onCompleteTask={event => void completeTaskFromDetail(event)} onOpenTask={openTaskInTasks}
        onOpenMeeting={openMeetingFromEvent} onTakeNote={takeNoteFromEvent}
      />, document.body)}
    {quickCreate && createPortal(
      <QuickEventPopover quick={quickCreate} guestSuggestions={guestSuggestions} t={t} busy={busy} error={quickError} defaultDuration={settings.defaultDuration}
        formRef={quickFormRef} onChange={updateQuick} onClose={closeQuick} onSubmit={submitQuick} onMore={quickMoreOptions}
      />, document.body)}
    {taskCreate && createPortal(
      <TaskQuickPopover task={taskCreate} lists={taskLists} loadingLists={taskListsQuery.isPending} canAllDay={taskCapabilities.allDay === true}
        t={t} busy={busy} error={taskError}
        onChange={patch => setTaskCreate(current => current ? { ...current, ...patch } : current)} onClose={closeTaskCreate} onSubmit={submitTask}
      />, document.body)}
  </div>;
}

function EventDetailsPopover({ detail, timezone, locale, t, account, busy, canEdit, onClose, onEdit, onDuplicate, onDelete, onRsvp, onCompleteTask, onOpenTask, onOpenMeeting, onTakeNote }) {
  const { event } = detail;
  const titleId = useId();
  const popoverRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const node = popoverRef.current;
    node?.focus({ preventScroll: true });
    function onPointerDown(pointerEvent) {
      if (pointerEvent.target?.closest?.('[data-radix-popper-content-wrapper], [role="menu"]')) return;
      if (node && !node.contains(pointerEvent.target) && !detail.trigger?.contains?.(pointerEvent.target)) closeRef.current();
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [event.id, event.instanceDate, detail.trigger]);
  const when = formatWhenText(event, timezone, locale);
  const myStatus = (event.attendees || []).find(person => person.uid === account?.id)?.status || '';
  const isTask = event.sourceKind === 'task';
  const isMeeting = event.sourceKind === 'meeting';
  const internalMeeting = Boolean(parseMeetingInvite(event.meetingUrl || '').meetingId || event.meetingId);
  const recurringLabel = event.isRecurring ? t(event.recurrence?.freq === 'daily' ? 'Daily' : event.recurrence?.freq === 'monthly' ? 'Monthly' : 'Weekly') : '';
  const style = {
    '--cal-pop-left': `${detail.position?.left ?? 12}px`,
    '--cal-pop-top': `${detail.position?.top ?? 12}px`,
    '--cal-pop-width': `${detail.position?.width ?? 380}px`,
    ...(event.color ? { '--cal-event-color': event.color } : {}),
  };
  return <section ref={popoverRef} tabIndex={-1} role="dialog" aria-modal="false" aria-labelledby={titleId}
    className="cal-detail-popover gcal-detail-popover" data-kind={isTask ? 'task' : isMeeting ? 'meeting' : 'event'} data-color={event.color || undefined} style={style}>
    <header className="gcal-detail-head">
      <span className="gcal-detail-swatch" aria-hidden="true" />
      <div className="gcal-detail-title">
        <h2 id={titleId}>{event.title}</h2>
        <p className="gcal-detail-when">{when}</p>
        {recurringLabel && <p className="gcal-detail-repeat">{recurringLabel}</p>}
        {isTask && event.completed && <p className="gcal-detail-repeat">{t('Completed')}</p>}
      </div>
      <div className="gcal-detail-icons">
        {!isTask && canEdit && <>
          <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => onEdit(event)} disabled={busy} aria-label={t('Edit event')} title={t('Edit event')}><Pencil size={17} aria-hidden="true" /></button>
          <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => onDelete(event)} disabled={busy} aria-label={t('Delete event')} title={t('Delete event')}><Trash2 size={17} aria-hidden="true" /></button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="gcal-icon-btn gcal-icon-sm" aria-label={t('More options')} title={t('More options')}><MoreVertical size={17} aria-hidden="true" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="gcal-menu">
              <DropdownMenuItem className="gcal-menu-item" onSelect={() => onDuplicate(event)} disabled={busy}><span>{t('Duplicate')}</span></DropdownMenuItem>
              <DropdownMenuItem className="gcal-menu-item" onSelect={() => onTakeNote(event)} disabled={busy}><span>{t('Take a note')}</span></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>}
        <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={onClose} aria-label={t('Close')} title={t('Close')}><X size={17} aria-hidden="true" /></button>
      </div>
    </header>
    {!isTask && (event.location || event.meetingUrl) && <dl className="gcal-detail-meta">
      {event.location && <div><dt><MapPin size={16} aria-hidden="true" /><span className="sr-only">{t('Location')}</span></dt><dd>{event.location}</dd></div>}
      {event.meetingUrl && <div><dt><Video size={16} aria-hidden="true" /><span className="sr-only">{t('Add conferencing')}</span></dt>
        <dd>{internalMeeting
          ? <button type="button" className="gcal-link-btn" disabled={busy} onClick={() => onOpenMeeting(event)}>{t('Join')}</button>
          : <a href={event.meetingUrl} target="_blank" rel="noreferrer">{event.meetingUrl}</a>}</dd></div>}
    </dl>}
    {!isTask && event.description && <p className="gcal-detail-description">{event.description}</p>}
    {!isTask && event.attendees?.length > 0 && <section className="gcal-detail-guests">
      <h3><Users size={14} aria-hidden="true" />{t('Guests')}</h3>
      <ul>{event.attendees.map(person => <li key={person.uid || person.email}>
        <span className="gcal-avatar" aria-hidden="true">{(person.email || '?').slice(0, 1).toUpperCase()}</span>
        <span className="gcal-person-email">{person.email}</span>
        <em>{t(person.status === 'accepted' ? 'Accepted' : person.status === 'declined' ? 'Declined' : person.status === 'tentative' ? 'Tentative' : 'Invited')}</em>
      </li>)}</ul>
    </section>}
    {!isTask && myStatus && <div className="gcal-rsvp" role="group" aria-label={t('Your response')}>
      {[['accepted', 'Yes'], ['declined', 'No'], ['tentative', 'Maybe']].map(([status, label]) => <button key={status} type="button" aria-pressed={myStatus === status} disabled={busy} onClick={() => onRsvp(event, status)}>{t(label)}</button>)}
    </div>}
    {isTask && <footer className="gcal-detail-footer">
      {!event.completed && <button type="button" className="gcal-btn gcal-btn-primary" disabled={busy} onClick={() => onCompleteTask(event)}>{t('Mark completed')}</button>}
      <button type="button" className="gcal-btn" onClick={() => onOpenTask(event)}>{t('Open in Tasks')}</button>
    </footer>}
    {isMeeting && !event.meetingUrl && <footer className="gcal-detail-footer">
      <button type="button" className="gcal-btn gcal-btn-primary" disabled={busy || !event.meetingId} onClick={() => onOpenMeeting(event)}>{t('Join')}</button>
    </footer>}
  </section>;
}

function QuickEventPopover({ quick, guestSuggestions, t, busy, error, defaultDuration, formRef, onChange, onClose, onSubmit, onMore }) {
  const titleId = useId();
  const popoverRef = useRef(null);
  const inputRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const focusTitle = () => inputRef.current?.focus({ preventScroll: true });
    focusTitle();
    // Radix returns focus to the Create trigger when its menu closes, so focus
    // the title once more after that hand-off.
    const timer = setTimeout(focusTitle, 60);
    const node = popoverRef.current;
    function onPointerDown(pointerEvent) {
      if (node && !node.contains(pointerEvent.target)) closeRef.current();
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => { clearTimeout(timer); document.removeEventListener('mousedown', onPointerDown); };
  }, []);
  const style = {
    '--cal-pop-left': `${quick.position?.left ?? 12}px`,
    '--cal-pop-top': `${quick.position?.top ?? 12}px`,
    '--cal-pop-width': `${quick.position?.width ?? 420}px`,
  };
  return <section ref={popoverRef} role="dialog" aria-modal="false" aria-labelledby={titleId} className="cal-quick-popover gcal-quick-popover" data-variant={quick.variant || 'popover'} style={style}>
    <form ref={formRef} className="gcal-quick-form" onSubmit={onSubmit}>
      <h2 id={titleId} className="sr-only">{t('Event')}</h2>
      <div className="gcal-quick-head">
        <button type="button" className="gcal-icon-btn gcal-icon-sm gcal-quick-close" onClick={onClose} aria-label={t('Close')} title={t('Close')}><X size={17} aria-hidden="true" /></button>
      </div>
      <input ref={inputRef} required maxLength={200} className="gcal-quick-title" aria-label={t('Add title')} placeholder={t('Add title')}
        value={quick.title} onChange={event => onChange({ title: event.target.value })} />
      <div className="gcal-quick-when">
        <Clock size={18} aria-hidden="true" />
        <input type="date" required className="gcal-quick-date" aria-label={t('Date')} value={quick.date} onChange={event => onChange({ date: event.target.value })} />
        {!quick.allDay && <>
          <input type="time" required className="gcal-quick-time" aria-label={t('Starts')} value={quick.startTime}
            onChange={event => { const value = event.target.value; onChange({ startTime: value, endTime: addMinutesToTime(value, defaultDuration) }); }} />
          <span aria-hidden="true">–</span>
          <input type="time" required className="gcal-quick-time" aria-label={t('Ends')} value={quick.endTime} onChange={event => onChange({ endTime: event.target.value })} />
        </>}
      </div>
      <label className="gcal-check gcal-quick-check"><input type="checkbox" checked={quick.allDay} onChange={event => onChange({ allDay: event.target.checked })} />{t('All day')}</label>
      <div className="gcal-quick-fields">
        <label className="gcal-quick-field"><Users size={17} aria-hidden="true" /><input type="text" aria-label={t('Add guests')} placeholder={t('Add guests')} value={quick.attendeeEmails}
          list="gcal-guest-suggestions" autoComplete="off" onChange={event => onChange({ attendeeEmails: event.target.value })} /></label>
        <datalist id="gcal-guest-suggestions">
          {(guestSuggestions || []).map(suggestion => <option key={suggestion.email} value={suggestion.email}>{suggestion.name}</option>)}
        </datalist>
        <label className="gcal-quick-field"><AlignLeft size={17} aria-hidden="true" /><input type="text" aria-label={t('Add description')} placeholder={t('Add description')} value={quick.description} onChange={event => onChange({ description: event.target.value })} /></label>
        <label className="gcal-quick-field"><MapPin size={17} aria-hidden="true" /><input type="text" aria-label={t('Add location')} placeholder={t('Add location')} value={quick.location} onChange={event => onChange({ location: event.target.value })} /></label>
        <label className="gcal-quick-field"><Repeat size={17} aria-hidden="true" />
          <select aria-label={t('Repeat')} value={quick.recurrence} onChange={event => onChange({ recurrence: event.target.value })}>
            <option value="none">{t('Does not repeat')}</option>
            <option value="daily">{t('Daily')}</option>
            <option value="weekly">{t('Weekly')}</option>
            <option value="monthly">{t('Monthly')}</option>
          </select>
        </label>
      </div>
      {error && <p className="files-dialog-error gcal-error" role="alert">{error}</p>}
      <footer className="gcal-quick-actions">
        <button type="button" className="gcal-btn gcal-btn-ghost" disabled={busy} onClick={onMore}>{t('More options')}</button>
        <button type="submit" className="gcal-btn gcal-btn-primary" disabled={busy || !quick.title.trim() || !quick.date}>{t('Save')}</button>
      </footer>
    </form>
  </section>;
}

function TaskQuickPopover({ task, lists, loadingLists, canAllDay, t, busy, error, onChange, onClose, onSubmit }) {
  const titleId = useId();
  const popoverRef = useRef(null);
  const inputRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const focusTitle = () => inputRef.current?.focus({ preventScroll: true });
    focusTitle();
    const timer = setTimeout(focusTitle, 60);
    const node = popoverRef.current;
    function onPointerDown(pointerEvent) {
      if (node && !node.contains(pointerEvent.target)) closeRef.current();
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => { clearTimeout(timer); document.removeEventListener('mousedown', onPointerDown); };
  }, []);
  const style = {
    '--cal-pop-left': `${task.position?.left ?? 12}px`,
    '--cal-pop-top': `${task.position?.top ?? 12}px`,
    '--cal-pop-width': `${task.position?.width ?? 380}px`,
  };
  const listValue = task.listItemId || lists[0]?.id || '';
  return <section ref={popoverRef} role="dialog" aria-modal="false" aria-labelledby={titleId} className="cal-quick-popover gcal-quick-popover gcal-task-popover" style={style}>
    <form className="gcal-quick-form" onSubmit={onSubmit}>
      <div className="gcal-quick-head">
        <h2 id={titleId} className="sr-only">{t('Task')}</h2>
        <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={onClose} aria-label={t('Close')} title={t('Close')}><X size={17} aria-hidden="true" /></button>
      </div>
      <input ref={inputRef} required maxLength={200} className="gcal-quick-title" aria-label={t('Add title')} placeholder={t('Add title')}
        value={task.title} onChange={event => onChange({ title: event.target.value })} />
      <div className="gcal-quick-fields">
        <label className="gcal-quick-field"><Clock size={17} aria-hidden="true" />
          <select aria-label={t('Task list')} value={listValue} disabled={loadingLists || !lists.length} onChange={event => onChange({ listItemId: event.target.value })}>
            {!lists.length && <option value="">{loadingLists ? t('Loading…') : t('Task list')}</option>}
            {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
          </select>
        </label>
        <label className="gcal-quick-field"><CalendarDays size={17} aria-hidden="true" />
          <input type="date" aria-label={t('Deadline')} value={task.date} onChange={event => onChange({ date: event.target.value })} />
        </label>
        <label className="gcal-quick-field"><AlignLeft size={17} aria-hidden="true" />
          <input type="text" aria-label={t('Add description')} placeholder={t('Add description')} value={task.notes} onChange={event => onChange({ notes: event.target.value })} />
        </label>
      </div>
      {canAllDay && <label className="gcal-check gcal-quick-check"><input type="checkbox" checked={Boolean(task.allDay)} onChange={event => onChange({ allDay: event.target.checked })} />{t('All day')}</label>}
      {error && <p className="files-dialog-error gcal-error" role="alert">{error}</p>}
      <footer className="gcal-quick-actions">
        <button type="submit" className="gcal-btn gcal-btn-primary" disabled={busy || !task.title.trim() || !listValue}>{t('Save')}</button>
      </footer>
    </form>
  </section>;
}

function ScheduleList({ events, timezone, locale, t, todayKey, onOpenEvent, selectedDay }) {
  const groups = useMemo(() => {
    const sorted = [...events].sort((a, b) => new Date(eventStart(a)) - new Date(eventStart(b)) || String(a.title || '').localeCompare(String(b.title || '')));
    const map = new Map();
    for (const event of sorted) {
      const key = selectedDay || localDateKeyInZone(new Date(eventStart(event)), timezone);
      const list = map.get(key) || [];
      list.push(event);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [events, timezone, selectedDay]);
  if (!groups.length) return <p className="gcal-empty-note" role="status">{t('{count} events', { count: 0 })}</p>;
  return <div className="gcal-schedule">
    {groups.map(([key, list]) => {
      const parts = parseDateKey(key);
      const dateObj = new Date(Date.UTC(parts.y, parts.m - 1, parts.d));
      const monthShort = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(dateObj).replace(/[.\u0964]/g, '');
      const weekdayShort = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(dateObj);
      const dateLabel = `${monthShort}, ${weekdayShort}`.toLocaleUpperCase(locale);
      return <section key={key} className="gcal-schedule-day" data-today={key === todayKey || undefined}>
        <ul>{list.map((event, index) => {
          const isTask = event.sourceKind === 'task';
          const isMeeting = event.sourceKind === 'meeting';
          const timeText = event.allDay
            ? t('All day')
            : `${formatTime(eventStart(event), timezone, locale)} – ${formatTime(eventEnd(event), timezone, locale)}`;
          return <li key={eventOccurrenceKey(event)} data-kind={isTask ? 'task' : isMeeting ? 'meeting' : 'event'} data-completed={event.completed || undefined}>
            {!selectedDay && <div className="gcal-schedule-date">{index === 0 && <>
              <strong>{parts.d.toLocaleString(locale)}</strong><span>{dateLabel}</span>
            </>}</div>}
            <span className="gcal-schedule-time">{timeText}</span>
            <button type="button" className="gcal-schedule-row" style={event.color ? { '--cal-event-color': event.color } : undefined}
              data-color={event.color || undefined} onClick={clickEvent => onOpenEvent(event, clickEvent.currentTarget)}>
              <span className="gcal-schedule-dot" aria-hidden="true" />
              <span className="gcal-schedule-title">{event.title}</span>
              {isMeeting && <span className="gcal-schedule-meta gcal-schedule-meeting"><Video size={13} aria-hidden="true" />{t('Meetings')}</span>}
              {event.location && <span className="gcal-schedule-meta">{event.location}</span>}
            </button>
          </li>;
        })}</ul>
      </section>;
    })}
  </div>;
}

const SHORTCUT_GROUPS = [
  ['Navigation', [
    [['p', 'k'], 'Previous period'],
    [['n', 'j'], 'Next period'],
    [['t'], 'Today'],
    [['g'], 'Go to date'],
  ]],
  ['Views', [
    [['1', 'd'], 'Day view'],
    [['2', 'w'], 'Week view'],
    [['3', 'm'], 'Month view'],
    [['4', 'x'], 'Custom view'],
    [['5', 'a'], 'Schedule view'],
    [['6', 'y'], 'Year view'],
  ]],
  ['Actions', [
    [['c'], 'Create event'],
    [['e'], 'Edit event'],
    [['Backspace', 'Delete'], 'Delete event'],
    [['Esc'], 'Back to calendar view'],
    [['Ctrl', 'S'], 'Save event'],
    [['Ctrl', 'Enter'], 'Save event'],
    [['z'], 'Undo'],
    [['Ctrl', 'Z'], 'Undo'],
    [['Ctrl', 'Y'], 'Redo'],
  ]],
  ['Application', [
    [['/'], 'Search'],
    [['q'], 'Open create dialogue (all-day event)'],
    [['Shift', 'C'], 'Open create dialogue (timed event)'],
    [['Ctrl', 'P'], 'Print'],
    [['s'], 'Settings'],
    [['?'], 'Open shortcut Help'],
    [['r'], 'Refresh calendar'],
  ]],
];

function ShortcutSheet({ t }) {
  return <div className="gcal-shortcuts">
    {SHORTCUT_GROUPS.map(([title, rows]) => <section key={title} className="gcal-shortcut-group">
      <h3>{t(title)}</h3>
      <dl>{rows.map(([keys, label], rowIndex) => <div key={label + rowIndex} className="gcal-shortcut-row">
        <dt>{keys.map((key, index) => {
          const combo = ['Ctrl', 'Shift', 'Alt', 'Cmd'].includes(keys[0]);
          const joiner = keys.length > 2 ? '+' : combo ? '+' : t('or');
          return <span key={key}>{index > 0 && <em>{joiner}</em>}<kbd>{t(key)}</kbd></span>;
        })}</dt>
        <dd>{t(label)}</dd>
      </div>)}</dl>
    </section>)}
  </div>;
}

function SettingsDialog({ open, section, onSection, settings, onChange, onClose, onExport, workspaceName, t, locale, timezones, zoneChoice, onZoneChoice, onAddZone, onRemoveZone, availableZones }) {
  const sections = [['general', 'General'], ['appearance', 'Appearance'], ['export', 'Import & export']];
  const titleId = useId();
  return <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
    <DialogContent lang={locale} className="gcal-dialog gcal-settings-dialog">
      <DialogTitle className="sr-only">{t('Settings')}</DialogTitle>
      <div className="gcal-settings">
        <aside className="gcal-settings-nav">
          <h2 id={titleId}>{t('Settings')}</h2>
          <nav aria-label={t('Settings')}>
            {sections.map(([id, label]) => <button key={id} type="button" className="gcal-settings-nav-item" aria-current={section === id ? 'page' : undefined} onClick={() => onSection(id)}>{t(label)}</button>)}
          </nav>
        </aside>
        <section className="gcal-settings-body">
          <div className="gcal-settings-bar">
            <h3>{t(sections.find(([id]) => id === section)?.[1] || 'General')}</h3>
            <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={onClose} aria-label={t('Close')} title={t('Close')}><X size={18} aria-hidden="true" /></button>
          </div>
          <DialogDescription className="sr-only">{t('Settings')}</DialogDescription>
          {section === 'general' && <>
            <div className="gcal-settings-group">
              <h4>{t('Time zone')}</h4>
              <label className="gcal-settings-field"><span>{t('Primary time zone')}</span>
                <select className="gcal-input" value={settings.timezone} onChange={event => onChange({ timezone: event.target.value })}>
                  {timezones.map(zone => <option key={zone} value={zone}>{zone}</option>)}
                </select>
              </label>
              <label className="gcal-check"><input type="checkbox" checked={Boolean(settings.secondaryZone)} onChange={event => onChange({ secondaryZone: event.target.checked ? (timezones.find(zone => zone !== settings.timezone) || '') : '' })} />{t('Show additional time zones')}</label>
              {settings.secondaryZone && <>
                <label className="gcal-settings-field"><span>{t('Secondary time zone')}</span>
                  <select className="gcal-input" value={settings.secondaryZone} onChange={event => onChange({ secondaryZone: event.target.value })}>
                    {timezones.filter(zone => zone !== settings.timezone && zone !== settings.tertiaryZone).map(zone => <option key={zone} value={zone}>{zone}</option>)}
                  </select>
                </label>
                <label className="gcal-settings-field"><span>{t('Tertiary time zone')}</span>
                  <select className="gcal-input" value={settings.tertiaryZone} onChange={event => onChange({ tertiaryZone: event.target.value })}>
                    <option value="">{t('None')}</option>
                    {timezones.filter(zone => zone !== settings.timezone && zone !== settings.secondaryZone).map(zone => <option key={zone} value={zone}>{zone}</option>)}
                  </select>
                </label>
              </>}
            </div>
            <div className="gcal-settings-group">
              <h4>{t('World clock')}</h4>
              <label className="gcal-check"><input type="checkbox" checked={settings.showWorldClock} onChange={event => onChange({ showWorldClock: event.target.checked })} />{t('Show world clock')}</label>
              {settings.showWorldClock && <>
                {settings.worldClock.length > 0 && <ul className="gcal-world-list">
                  {settings.worldClock.map(zone => <li key={zone}>
                    <span><strong>{worldClockLabel(zone)}</strong> <small>{zone}</small></span>
                    <button type="button" className="gcal-icon-btn gcal-icon-sm" onClick={() => onRemoveZone(zone)} aria-label={t('Remove {zone}', { zone })} title={t('Remove')}><X size={16} aria-hidden="true" /></button>
                  </li>)}
                </ul>}
                {settings.worldClock.length < 6 && <div className="gcal-world-add">
                  <label className="gcal-settings-field"><span>{t('Add time zone')}</span>
                    <select id="cal-world-zone" className="gcal-input" value={zoneChoice} onChange={event => onZoneChoice(event.target.value)}>
                      <option value="">{t('Add time zone')}</option>
                      {availableZones.map(zone => <option key={zone} value={zone}>{zone}</option>)}
                    </select>
                  </label>
                  <button type="button" className="gcal-btn" disabled={!zoneChoice} onClick={onAddZone}>{t('Add')}</button>
                </div>}
              </>}
            </div>
            <div className="gcal-settings-group">
              <h4>{t('Event settings')}</h4>
              <div className="gcal-settings-field"><span>{t('Default calendar')}</span><strong className="gcal-settings-value">{workspaceName}</strong></div>
              <label className="gcal-settings-field"><span>{t('Default duration')}</span>
                <select className="gcal-input" value={settings.defaultDuration} onChange={event => onChange({ defaultDuration: Number(event.target.value) })}>
                  {DEFAULT_DURATIONS.map(option => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
                </select>
              </label>
              <label className="gcal-settings-field"><span>{t('Notifications')}</span>
                <select className="gcal-input" value={settings.defaultReminder} onChange={event => onChange({ defaultReminder: event.target.value })}>
                  {REMINDER_OPTIONS.map(option => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
                </select>
              </label>
            </div>
            <div className="gcal-settings-group">
              <h4>{t('View options')}</h4>
              <label className="gcal-settings-field"><span>{t('Week starts on')}</span>
                <select className="gcal-input" value={settings.weekStart} onChange={event => onChange({ weekStart: Number(event.target.value) })}>
                  {WEEK_START_OPTIONS.map(option => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
                </select>
              </label>
              <label className="gcal-settings-field"><span>{t('Custom view')}</span>
                <select className="gcal-input" value={settings.customDays} onChange={event => onChange({ customDays: Number(event.target.value) })}>
                  <option value={0}>{t('Off')}</option>
                  {CUSTOM_VIEW_DAY_OPTIONS.map(days => <option key={days} value={days}>{days} {t('days')}</option>)}
                </select>
              </label>
              <label className="gcal-check"><input type="checkbox" checked={settings.showWeekends} onChange={event => onChange({ showWeekends: event.target.checked })} />{t('Show weekends')}</label>
              <label className="gcal-check"><input type="checkbox" checked={settings.showDeclinedEvents} onChange={event => onChange({ showDeclinedEvents: event.target.checked })} />{t('Show declined events')}</label>
              <label className="gcal-check"><input type="checkbox" checked={settings.showCompletedTasks} onChange={event => onChange({ showCompletedTasks: event.target.checked })} />{t('Show completed tasks')}</label>
            </div>
            <div className="gcal-settings-group">
              <h4>{t('Keyboard shortcuts')}</h4>
              <label className="gcal-check"><input type="checkbox" checked={settings.shortcutsEnabled} onChange={event => onChange({ shortcutsEnabled: event.target.checked })} />{t('Enable keyboard shortcuts')}</label>
            </div>
          </>}
          {section === 'appearance' && <>
            <div className="gcal-settings-group">
              <h4>{t('Color set')}</h4>
              <div className="gcal-settings-radios" role="radiogroup" aria-label={t('Color set')}>
                {COLOR_SET_OPTIONS.map(option => <label key={option.value} className="gcal-radio">
                  <input type="radio" name="gcal-color-set" checked={settings.colorSet === option.value} onChange={() => onChange({ colorSet: option.value })} />
                  <span>{t(option.label)}</span>
                </label>)}
              </div>
            </div>
            <div className="gcal-settings-group">
              <h4>{t('Density')}</h4>
              <div className="gcal-settings-radios" role="radiogroup" aria-label={t('Density')}>
                {DENSITY_OPTIONS.map(option => <label key={option.value} className="gcal-radio">
                  <input type="radio" name="gcal-density" checked={settings.density === option.value} onChange={() => onChange({ density: option.value })} />
                  <span>{t(option.label)}</span>
                </label>)}
              </div>
            </div>
          </>}
          {section === 'export' && <>
            <div className="gcal-settings-group">
              <h4>{t('Import & export')}</h4>
              <p className="gcal-settings-note">{t('Export your calendar as an ICS file.')}</p>
              <button type="button" className="gcal-btn" onClick={onExport}>{t('Export')}</button>
            </div>
          </>}
        </section>
      </div>
    </DialogContent>
  </Dialog>;
}

function TimeGrid({ days, events, timezone, zoneLabels, worldClocks, now, locale, t, todayKey, renderChip, onQuickDay, onQuickSlot, onQuickRange, onQuickAllDay, dragOverDay, dragOverSlot, onDayDragOver, onDayDragLeave, onDayDrop, onSlotDragOver, onSlotDragLeave, onSlotDrop, onResize, canEdit, onAddTimeZone, onResetTimeZone }) {
  const hours = useMemo(() => Array.from({ length: 24 }, (_, hour) => hour), []);
  const slots = useMemo(() => Array.from({ length: 48 }, (_, index) => {
    const minutes = index * 30;
    return { minutes, time: minutesToTime(minutes), hourStart: minutes % 60 === 0 };
  }), []);
  const slotLabel = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
    return minutes => formatter.format(new Date(Date.UTC(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)));
  }, [locale]);
  const allDayLayout = useMemo(() => layoutSpanningEvents(events, days, timezone, {
    predicate: (event, range) => Boolean(event.allDay) || range.spanDays > 1,
  }), [events, days, timezone]);
  const nowMinute = useMemo(() => localMinutesInZone(now, timezone), [now, timezone]);
  const [resize, setResize] = useState(null);
  const resizeRef = useRef(null);
  const onResizeRef = useRef(onResize);
  onResizeRef.current = onResize;
  const onQuickRangeRef = useRef(onQuickRange);
  onQuickRangeRef.current = onQuickRange;
  const activePointer = resize?.pointerId ?? null;
  const dragRef = useRef(null);
  const suppressClickRef = useRef(false);
  const [dragPreview, setDragPreview] = useState(null);
  const timeline = useRef(null);
  const firstDay = days[0];
  useEffect(() => {
    const grid = timeline.current;
    const scroll = grid?.closest('.gcal-main');
    const hour = grid?.querySelector('.cal-time-hour');
    if (!hour || !scroll) return;
    // Start at a useful hour. Leave earlier events reachable and preserve
    // manual scrolling through background refreshes and time updates.
    const first = [...grid.querySelectorAll('.cal-time-event-wrap')].reduce((top, item) => Math.min(top, item.offsetTop), 8 * hour.offsetHeight);
    scroll.scrollTop = Math.max(0, first - hour.offsetHeight);
    const today = grid.querySelector('.cal-time-col[data-today]');
    if (today && scroll.scrollWidth > scroll.clientWidth) {
      const left = today.getBoundingClientRect().left - scroll.getBoundingClientRect().left;
      scroll.scrollLeft += left + (today.offsetWidth - scroll.clientWidth) / 2;
    }
  }, [firstDay]);

  useEffect(() => {
    if (activePointer == null) return undefined;
    function boundsFor(clientY) {
      const current = resizeRef.current;
      if (!current) return null;
      const column = document.querySelector(`.gcal-time-col[data-date="${current.dayKey}"]`);
      const rect = column?.getBoundingClientRect();
      if (!rect || rect.height <= 0) return null;
      const rawMinute = ((clientY - rect.top) / rect.height) * 1440;
      return resizeTimedBounds({
        startMinute: current.originalStartMinute, endMinute: current.originalEndMinute,
        edge: current.edge, targetMinute: rawMinute, minDuration: 15, step: 15,
      });
    }
    function handleMove(moveEvent) {
      const current = resizeRef.current;
      if (!current || moveEvent.pointerId !== current.pointerId) return;
      const bounds = boundsFor(moveEvent.clientY);
      if (!bounds) return;
      const moved = current.moved || Math.abs(moveEvent.clientY - current.startClientY) >= 2;
      const next = { ...current, ...bounds, moved };
      resizeRef.current = next;
      setResize(next);
    }
    function handleUp(upEvent) {
      const current = resizeRef.current;
      if (!current || upEvent.pointerId !== current.pointerId) return;
      const moved = current.moved || Math.abs(upEvent.clientY - current.startClientY) >= 2;
      const bounds = moved ? boundsFor(upEvent.clientY) : null;
      const final = bounds ? { ...current, ...bounds, moved: true } : { ...current, moved };
      resizeRef.current = null;
      setResize(null);
      if (!final.moved) return;
      if (final.startMinute === final.originalStartMinute && final.endMinute === final.originalEndMinute) return;
      const startsAt = localMinutesToUtc(final.dayKey, final.startMinute, timezone).toISOString();
      const endsAt = localMinutesToUtc(final.dayKey, final.endMinute, timezone).toISOString();
      onResizeRef.current?.(final.event, {
        edge: final.edge, startsAt, endsAt, scope: final.scope,
        startMinute: final.startMinute, endMinute: final.endMinute,
      });
    }
    function handleCancel(cancelEvent) {
      const current = resizeRef.current;
      if (current && cancelEvent.pointerId !== current.pointerId) return;
      resizeRef.current = null;
      setResize(null);
    }
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
    };
  }, [activePointer, timezone]);

  useEffect(() => {
    function finishDrag() {
      const current = dragRef.current;
      if (!current) return;
      dragRef.current = null;
      if (current.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 0);
        onQuickRangeRef.current?.(current.dayKey, minutesToTime(current.startMinute), minutesToTime(current.endMinute), current.anchorEl);
      }
      setDragPreview(null);
    }
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, []);

  function beginSlotDrag(pointerEvent, key, slot) {
    if (pointerEvent.pointerType === 'mouse' && pointerEvent.button !== 0) return;
    dragRef.current = { dayKey: key, anchorMinute: slot.minutes, startMinute: slot.minutes, endMinute: slot.minutes + 30, moved: false, anchorEl: pointerEvent.currentTarget };
    setDragPreview({ dayKey: key, startMinute: slot.minutes, endMinute: slot.minutes + 30 });
  }
  function extendSlotDrag(key, slot) {
    const current = dragRef.current;
    if (!current || current.dayKey !== key) return;
    const startMinute = Math.min(current.anchorMinute, slot.minutes);
    const endMinute = Math.max(current.anchorMinute + 30, slot.minutes + 30);
    if (startMinute === current.startMinute && endMinute === current.endMinute) return;
    current.startMinute = startMinute;
    current.endMinute = endMinute;
    current.moved = current.moved || startMinute !== current.anchorMinute || endMinute > current.anchorMinute + 30;
    setDragPreview({ dayKey: key, startMinute, endMinute });
  }

  function beginResize(pointerEvent, layout, dayKey, edge) {
    if (pointerEvent.pointerType === 'mouse' && pointerEvent.button !== 0) return;
    pointerEvent.preventDefault();
    pointerEvent.stopPropagation();
    try { pointerEvent.currentTarget?.setPointerCapture?.(pointerEvent.pointerId); } catch { /* capture optional */ }
    const next = {
      pointerId: pointerEvent.pointerId, event: layout.event, eventKey: eventOccurrenceKey(layout.event), edge, dayKey,
      originalStartMinute: layout.startMinute, originalEndMinute: layout.endMinute,
      startMinute: layout.startMinute, endMinute: layout.endMinute,
      scope: resolveEventScope(layout.event, { altKey: Boolean(pointerEvent.altKey) }),
      startClientY: pointerEvent.clientY, moved: false,
    };
    resizeRef.current = next;
    setResize(next);
  }
  function handleResizeKey(keyEvent, layout, dayKey, edge) {
    if (keyEvent.key !== 'ArrowUp' && keyEvent.key !== 'ArrowDown') return;
    keyEvent.preventDefault();
    keyEvent.stopPropagation();
    const direction = keyEvent.key === 'ArrowUp' ? -15 : 15;
    const targetMinute = (edge === 'start' ? layout.startMinute : layout.endMinute) + direction;
    const bounds = resizeTimedBounds({
      startMinute: layout.startMinute, endMinute: layout.endMinute, edge, targetMinute, minDuration: 15, step: 15,
    });
    if (bounds.startMinute === layout.startMinute && bounds.endMinute === layout.endMinute) return;
    const scope = resolveEventScope(layout.event, { altKey: Boolean(keyEvent.altKey) });
    onResizeRef.current?.(layout.event, {
      edge, scope,
      startsAt: localMinutesToUtc(dayKey, bounds.startMinute, timezone).toISOString(),
      endsAt: localMinutesToUtc(dayKey, bounds.endMinute, timezone).toISOString(),
      startMinute: bounds.startMinute, endMinute: bounds.endMinute,
    });
  }

  return <div ref={timeline} className="cal-time-grid gcal-time-grid" data-days={days.length} data-resizing={resize ? 'true' : undefined} data-dragging={dragPreview ? 'true' : undefined}>
    <div className="cal-time-inner gcal-time-inner" style={{ '--cal-day-count': days.length }}>
      <div className="gcal-day-headings">
      <div className="cal-time-head gcal-time-head">
        <div className="cal-time-gutter gcal-tz-cell">
          {worldClocks.length > 0 && <div className="gcal-world-clocks">
            {worldClocks.map(clock => <span key={clock.zone} className="gcal-world-clock" title={clock.zone}><b>{clock.label}</b> {clock.time}</span>)}
          </div>}
          <div className="gcal-tz-labels">
            {zoneLabels.map((item, index) => item.clickable
              ? <button key={`${item.zone}:${index}`} type="button" className="gcal-tz-btn" data-active={item.active || undefined} title={item.zone} onClick={item.onClick}>{item.label}</button>
              : <span key={`${item.zone}:${index}`} className="gcal-tz-label" title={item.zone}>{item.label}</span>)}
            {onAddTimeZone && <button type="button" className="gcal-tz-add" onClick={onAddTimeZone} aria-label={t('View in another time zone')} title={t('View in another time zone')}><Plus size={14} aria-hidden="true" /></button>}
            {onResetTimeZone && <button type="button" className="gcal-tz-add" onClick={onResetTimeZone} aria-label={t('Reset time zone')} title={t('Reset time zone')}><X size={14} aria-hidden="true" /></button>}
          </div>
        </div>
        {days.map(key => <div key={key} className="cal-time-day-head gcal-day-head" data-today={key === todayKey || undefined}>
          <button type="button" onClick={clickEvent => onQuickDay(key, clickEvent.currentTarget)}
            aria-label={t('Add event on {date}', { date: formatDay(key, locale) })} aria-haspopup="dialog">
            <span>{formatDay(key, locale, { weekday: 'short' }).toUpperCase()}</span>
            <strong>{parseDateKey(key).d.toLocaleString(locale)}</strong>
          </button>
        </div>)}
      </div>
      <div className="cal-time-allday gcal-allday" style={{ '--cal-allday-lanes': allDayLayout.lanes }}>
        <div className="cal-time-allday-label gcal-allday-gutter" aria-hidden="true" />
        {days.map((key, dayIndex) => {
          const bars = spanningBarsForDay(allDayLayout.bars, dayIndex);
          return <div key={key} className="cal-time-allday-cell gcal-allday-cell" data-date={key} data-today={key === todayKey || undefined}
            data-drag-over={dragOverDay === key || undefined}
            onClick={clickEvent => { if (clickEvent.target === clickEvent.currentTarget) onQuickAllDay(key, clickEvent.currentTarget); }}
            onDragOver={dragEvent => onDayDragOver(dragEvent, key)}
            onDragLeave={() => onDayDragLeave(key)}
            onDrop={dropEvent => onDayDrop(dropEvent, key)}>
            {allDayLayout.lanes > 0 && <div className="cal-allday-lanes" style={{ gridTemplateRows: `repeat(${allDayLayout.lanes}, 22px)` }}>
              {bars.map(bar => renderChip(bar.event, spanChipOptions(bar, dayIndex, 'allday')))}
            </div>}
          </div>;
        })}
      </div>
      </div>
      <div className="cal-time-scroll gcal-time-scroll">
        <div className="cal-time-body gcal-time-body">
          <div className="cal-time-hours gcal-time-hours" aria-hidden="true">
            {hours.map(hour => <div key={hour} className="cal-time-hour gcal-time-hour"><span>{formatHourLabel(hour, locale)}</span></div>)}
          </div>
          <div className="cal-time-columns gcal-time-columns">
            {days.map(key => <div key={key} className="cal-time-col gcal-time-col" data-date={key} data-today={key === todayKey || undefined}>
              {key === todayKey && Number.isFinite(nowMinute) && <div className="gcal-now-line" style={{ top: `${(Math.min(1440, Math.max(0, nowMinute)) / 1440) * 100}%` }} aria-hidden="true"><span /></div>}
              <div className="cal-time-slots gcal-time-slots">
                {slots.map(slot => {
                  const selected = dragPreview && dragPreview.dayKey === key && slot.minutes >= dragPreview.startMinute && slot.minutes < dragPreview.endMinute;
                  return <div key={slot.time} className="cal-time-slot gcal-time-slot" data-time={slot.time} data-hour-start={slot.hourStart || undefined}
                    data-drag-over={dragOverSlot === `${key}|${slot.time}` || undefined}
                    data-drag-selected={selected || undefined}
                    title={slotLabel(slot.minutes)}
                    onPointerDown={pointerEvent => beginSlotDrag(pointerEvent, key, slot)}
                    onPointerEnter={() => extendSlotDrag(key, slot)}
                    onClick={clickEvent => {
                      if (suppressClickRef.current) { suppressClickRef.current = false; return; }
                      onQuickSlot(key, slot.time, clickEvent.currentTarget);
                    }}
                    onDragOver={dragEvent => onSlotDragOver(dragEvent, key, slot.time)}
                    onDragLeave={() => onSlotDragLeave(key, slot.time)}
                    onDrop={dropEvent => onSlotDrop(dropEvent, key, slot.time)} />;
                })}
              </div>
              <div className="cal-time-events gcal-time-events">
                {timedEventLayouts(events, key, timezone).filter(layout => !eventSpansMultipleDays(layout.event, timezone)).map(layout => {
                  const eventKey = eventOccurrenceKey(layout.event);
                  const active = resize && resize.eventKey === eventKey && resize.dayKey === key ? resize : null;
                  const startMinute = active ? active.startMinute : layout.startMinute;
                  const endMinute = active ? active.endMinute : layout.endMinute;
                  const layoutStyle = {
                    '--cal-top': `${(startMinute / 1440) * 100}%`,
                    '--cal-height': `${((endMinute - startMinute) / 1440) * 100}%`,
                    '--cal-left': `${(layout.column / layout.columns) * 100}%`,
                    '--cal-width': `${100 / layout.columns}%`,
                  };
                  const canResize = Boolean(canEdit?.(layout.event)) && !layout.event.allDay;
                  const previewTime = active
                    ? `${formatTime(localMinutesToUtc(key, startMinute, timezone).toISOString(), timezone, locale)} – ${formatTime(localMinutesToUtc(key, endMinute, timezone).toISOString(), timezone, locale)}`
                    : undefined;
                  return <div key={`${eventKey}:${layout.column}`} className="cal-time-event-wrap gcal-time-event-wrap" style={layoutStyle} data-resizing={active ? 'true' : undefined}>
                    {renderChip(layout.event, { className: 'cal-time-event', time: previewTime, resizing: Boolean(active) })}
                    {canResize && <>
                      <button type="button" className="cal-resize-handle cal-resize-start gcal-resize-handle" tabIndex={0}
                        aria-label={`${t('Resize start time')}: ${layout.event.title}`} title={t('Resize start time')}
                        onPointerDown={pointerEvent => beginResize(pointerEvent, layout, key, 'start')}
                        onKeyDown={keyEvent => handleResizeKey(keyEvent, layout, key, 'start')}
                        onClick={clickEvent => clickEvent.stopPropagation()} onDoubleClick={doubleClick => doubleClick.stopPropagation()} />
                      <button type="button" className="cal-resize-handle cal-resize-end gcal-resize-handle" tabIndex={0}
                        aria-label={`${t('Resize end time')}: ${layout.event.title}`} title={t('Resize end time')}
                        onPointerDown={pointerEvent => beginResize(pointerEvent, layout, key, 'end')}
                        onKeyDown={keyEvent => handleResizeKey(keyEvent, layout, key, 'end')}
                        onClick={clickEvent => clickEvent.stopPropagation()} onDoubleClick={doubleClick => doubleClick.stopPropagation()} />
                    </>}
                  </div>;
                })}
              </div>
            </div>)}
          </div>
        </div>
      </div>
    </div>
  </div>;
}

// Native rows and headings give screen readers date context. Only the selected
// day enters the tab sequence. Event buttons keep their own keyboard stops.
function DateTable({ days, weeks = null, title, anchor, selected, today, locale, dayButton, onMove, onPick, t, dayProps, renderEvents, weekLayouts, compact = false, onCellPick, smallMonth, eventsByDay }) {
  const helpId = useId();
  const visible = weeks ? weeks.flat() : days;
  const current = visible.includes(selected) ? selected : visible.includes(anchor) ? anchor : visible[0];
  return <>
    <span id={helpId} className="sr-only">{t('Use the arrow keys to move between dates.')}</span>
    <table className={compact ? 'cal-mini-grid gcal-mini-grid' : 'cal-month gcal-month'} aria-label={title} aria-describedby={compact ? undefined : helpId}
      style={weeks ? { '--cal-week-count': weeks.length } : undefined}>
      <thead><tr>{(weeks ? weeks[0] || [] : days.slice(0, 7)).map(key => <th key={key} scope="col" className={compact ? 'cal-mini-dow gcal-mini-dow' : 'cal-weekday gcal-weekday'}
        abbr={formatDay(key, locale, { weekday: 'long' })}>{formatDay(key, locale, { weekday: compact ? 'narrow' : 'short' })}</th>)}</tr></thead>
      <tbody>
        {(weeks || Array.from({ length: 6 }, (_, week) => days.slice(week * 7, week * 7 + 7))).map((weekDays, week) => {
          const layout = weekLayouts?.[week] || null;
          return <tr key={weekDays[0]}>
            {weekDays.map((key, dayIndex) => {
              const dayEvents = eventsByDay?.get(key) || EMPTY_EVENTS;
              const count = dayEvents.length;
              const label = formatDayFirst(key, locale, { weekday: 'long' }) +
                (count ? ', ' + t(count === 1 ? '{count} event' : '{count} events', { count }) : '');
              const bars = layout ? spanningBarsForDay(layout.bars, dayIndex) : [];
              const context = { week, dayIndex, layout, bars, lanes: layout?.lanes || 0 };
              return <td key={key} className={compact ? 'cal-mini-day gcal-mini-day' : 'cal-day gcal-day-cell'} data-date={key}
                data-outside={parseDateKey(key).m !== parseDateKey(anchor).m || undefined}
                data-today={key === today || undefined} data-selected={key === selected || undefined}
                onClick={!compact && onCellPick ? clickEvent => { if (clickEvent.target === clickEvent.currentTarget) onCellPick(key, clickEvent); } : undefined}
                {...dayProps?.(key)}>
                <button type="button" className={compact ? 'cal-mini-number gcal-mini-number' : 'cal-day-number gcal-day-number'}
                  ref={key === current ? dayButton : null} tabIndex={key === current ? 0 : -1}
                  aria-current={key === today ? 'date' : undefined}
                  aria-label={label}
                  aria-describedby={!compact && key === current ? helpId : undefined}
                  aria-pressed={compact || smallMonth ? key === selected : undefined}
                  aria-haspopup={!compact && !smallMonth ? 'dialog' : undefined}
                  onKeyDown={event => onMove(event, key)} onClick={clickEvent => { clickEvent.stopPropagation(); onPick(key, clickEvent); }}>
                  <span>{parseDateKey(key).d.toLocaleString(locale)}</span>
                  {smallMonth && <span className="gcal-date-marks" aria-hidden="true">
                    {dayEvents.slice(0,3).map((event,index)=><i key={index} style={{backgroundColor:event.color || 'var(--gcal-calendar-color)'}}/>)}
                  </span>}
                </button>
                {renderEvents?.(key, context)}
              </td>;
            })}
          </tr>;
        })}
      </tbody>
    </table>
  </>;
}
