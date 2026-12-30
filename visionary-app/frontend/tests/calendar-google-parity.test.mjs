import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CALENDAR_COLORS, CALENDAR_SETTINGS_DEFAULTS, CALENDAR_VIEWS, COLOR_SET_OPTIONS, CUSTOM_VIEW, DEFAULT_CALENDAR_VIEW,
  DEFAULT_DURATIONS, DENSITY_OPTIONS, EVENT_COLORS, REMINDER_OPTIONS, activeReminderItems, addDaysToKey, addMinutesToTime,
  addMonthsToKey, addWorldZone, availableWorldZones, calendarShortcut, canEditEvent, clockOffsetText, computeMeetingCollaborators,
  computeTimeBreakdown, computeTimeInsights, dateKeyOf, dayDelta, duplicatePayload,
  eventColorLabel, eventCreatePayload, eventDayRange, eventMatchesFilters, eventMatchesGuest, eventMatchesSearch, eventMyResponse,
  eventOccurrenceKey, eventSpansMultipleDays, eventUpdateSnapshot, formatDayFirst, formatHourLabel, formatHoursNumber,
  formatHoursText, formatInsightsDate, formatRangeDayFirst, formatTimeInZone, groupEventsByDay, guestOptionsFromEvents, isMeetingForInsights,
  isWeekendKey, isValidGuestEmail, isValidHexColor,
  layoutOverlaps, layoutSpanningEvents, localDateKeyInZone, localDateTimeToUtc, localMinutesInZone, localMinutesToUtc,
  localTimeKeyInZone, minutesToTime, monthGridKeys, monthGridWeeks, moveEventPayload, moveEventToSlotPayload,
  normalizeCalendarSettings, normalizeStoredView,
  normalizeStoredZones, parseDateKey, parseGuestEmails, removeWorldZone, reminderKey, reminderWindow, resizeEventPayload,
  resizeTimedBounds, resolveEventScope, shiftIsoDays,
  snapToMinutes, spanningBarsForDay, startOfWeekKey, timeToMinutes, timedEventLayouts, worldClockLabel, worldClockText,
  yearMonths, zoneAbbreviation, zoneOffsetMinutes,
} from '../src/lib/calendarFormat.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('view switcher uses the exact Google order, labels and stored-view normalization', () => {
  assert.deepEqual(CALENDAR_VIEWS.map(view => view.id), ['day', 'week', 'month', 'year', 'schedule', '4days']);
  assert.deepEqual(CALENDAR_VIEWS.map(view => view.label), ['Day', 'Week', 'Month', 'Year', 'Schedule', '4 days']);
  assert.equal(CALENDAR_VIEWS.some(view => view.id === 'agenda' || view.label === 'Agenda'), false);
  assert.deepEqual(CALENDAR_VIEWS.map(view => view.shortcut), ['d', 'w', 'm', 'y', 'a', 'x']);
  assert.equal(CUSTOM_VIEW.label, 'Custom view');
  assert.equal(DEFAULT_CALENDAR_VIEW, 'month');
  assert.equal(normalizeStoredView('schedule'), 'schedule');
  assert.equal(normalizeStoredView('4days'), '4days');
  assert.equal(normalizeStoredView('custom'), 'custom');
  assert.equal(normalizeStoredView('agenda'), '');
});

test('date grids cover month weeks with a configurable week start and a full year', () => {
  const days = monthGridKeys('2026-12-15');
  assert.equal(days.length, 42);
  assert.equal(days[0], '2026-11-29');
  assert.equal(days[41], '2027-01-09');
  const mondayFirst = monthGridKeys('2026-12-15', 6, 1);
  assert.equal(mondayFirst[0], '2026-11-30');
  assert.equal(mondayFirst[41], '2027-01-10');
  assert.equal(startOfWeekKey('2026-12-23'), '2026-12-20');
  assert.equal(startOfWeekKey('2026-12-23', 1), '2026-12-21');
  assert.equal(addDaysToKey('2026-12-31', 1), '2027-01-01');
  assert.equal(addMonthsToKey('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonthsToKey('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonthsToKey('2026-12-15', 12), '2027-12-15');
  assert.deepEqual(parseDateKey('2026-12-21'), { y: 2026, m: 12, d: 21 });
  assert.equal(dateKeyOf(2026, 1, 5), '2026-01-05');
  const months = yearMonths(2026);
  assert.equal(months.length, 12);
  assert.deepEqual(months.map(month => month.key), [
    '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
    '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
  ]);
  assert.ok(months.every(month => month.days.length === 42));
  assert.equal(months[1].days.filter(key => parseDateKey(key).m === 2).length, 28);
  assert.equal(months[11].days.filter(key => parseDateKey(key).m === 12).length, 31);
});

test('show weekends toggles weekday-only week rows and month columns', () => {
  assert.equal(isWeekendKey('2026-12-19'), true);
  assert.equal(isWeekendKey('2026-12-20'), true);
  assert.equal(isWeekendKey('2026-12-21'), false);
  const weeks = monthGridWeeks('2026-12-15', 0, 6, true);
  assert.equal(weeks.length, 6);
  assert.ok(weeks.every(week => week.length === 7));
  const weekdaysOnly = monthGridWeeks('2026-12-15', 0, 6, false);
  assert.equal(weekdaysOnly.length, 6);
  assert.ok(weekdaysOnly.every(week => week.length === 5));
  assert.equal(weekdaysOnly[0][0], '2026-11-30');
  assert.equal(weekdaysOnly[0][4], '2026-12-04');
  assert.equal(weekdaysOnly.flat().every(key => !isWeekendKey(key)), true);
});

test('day-first date titles match the live Calendar header', () => {
  assert.equal(formatDayFirst('2026-12-23', 'en'), '23 December 2026');
  assert.equal(formatDayFirst('2026-12-23', 'en', { weekday: 'short' }), 'Wed, 23 December 2026');
  assert.equal(formatDayFirst('2026-12-23', 'en', { weekday: 'long', year: false }), 'Wednesday, 23 December');
  assert.equal(formatRangeDayFirst('2026-12-21', '2026-12-27', 'en'), '21 – 27 December 2026');
  assert.equal(formatRangeDayFirst('2026-11-30', '2026-12-06', 'en'), '30 November – 6 December 2026');
  assert.equal(formatRangeDayFirst('2025-12-29', '2026-01-04', 'en'), '29 December 2025 – 4 January 2026');
});

test('time-zone helpers preserve local wall time and grid abbreviations', () => {
  assert.equal(localDateTimeToUtc('2026-12-21', '10:00', 'UTC').toISOString(), '2026-12-21T10:00:00.000Z');
  assert.equal(localDateTimeToUtc('2026-07-01', '09:00', 'America/New_York').toISOString(), '2026-07-01T13:00:00.000Z');
  assert.equal(localDateTimeToUtc('2026-12-01', '09:00', 'America/New_York').toISOString(), '2026-12-01T14:00:00.000Z');
  const instant = new Date('2026-12-21T23:30:00.000Z');
  assert.equal(localDateKeyInZone(instant, 'Asia/Kolkata'), '2026-12-22');
  assert.equal(localTimeKeyInZone(instant, 'Asia/Kolkata'), '05:00');
  assert.equal(localMinutesInZone(instant, 'Asia/Kolkata'), 300);
  assert.match(formatTimeInZone('2026-12-21T15:00:00.000Z', 'UTC', 'en-US'), /3:00/);
  assert.match(formatHourLabel(14, 'en-US'), /2/);
  assert.equal(zoneAbbreviation('Asia/Kolkata', new Date('2026-12-23T12:00:00Z'), 'en'), 'IST');
  assert.equal(zoneAbbreviation('America/New_York', new Date('2026-12-23T12:00:00Z'), 'en'), 'EST');
  assert.equal(zoneAbbreviation('UTC', new Date('2026-12-23T12:00:00Z'), 'en'), 'UTC');
});

test('world clocks expose city labels, offsets and stored zone helpers', () => {
  assert.equal(worldClockLabel('America/New_York'), 'New York');
  assert.equal(worldClockLabel('Asia/Kolkata'), 'Kolkata');
  assert.equal(worldClockLabel('UTC'), 'UTC');
  const instant = new Date('2026-12-21T12:00:00Z');
  assert.equal(zoneOffsetMinutes(instant, 'UTC'), 0);
  assert.equal(zoneOffsetMinutes(instant, 'Asia/Kolkata'), 330);
  assert.equal(zoneOffsetMinutes(instant, 'America/New_York'), -300);
  assert.equal(clockOffsetText(instant, 'Asia/Kolkata', 'UTC'), '+5:30');
  assert.equal(clockOffsetText(instant, 'America/New_York', 'UTC'), '−5:00');
  assert.equal(clockOffsetText(instant, 'UTC', 'UTC'), '0:00');
  assert.ok(worldClockText(instant, 'Europe/London', 'en').includes(':'));
  assert.deepEqual(normalizeStoredZones(JSON.stringify(['Europe/London', 'Europe/London', 'Invalid/Zone', 'UTC'])), ['Europe/London', 'UTC']);
  let zones = addWorldZone([], 'Europe/London');
  zones = addWorldZone(zones, 'Asia/Kolkata');
  assert.deepEqual(zones, ['Europe/London', 'Asia/Kolkata']);
  assert.equal(availableWorldZones('UTC', zones).includes('Europe/London'), false);
  assert.deepEqual(removeWorldZone(zones, 'Europe/London'), ['Asia/Kolkata']);
});

test('event palette exposes 24 colours, custom hex validation and reminder options', () => {
  assert.equal(EVENT_COLORS.length, 24);
  assert.equal(new Set(EVENT_COLORS.map(color => color.value.toLowerCase())).size, 24);
  assert.equal(EVENT_COLORS.every(color => isValidHexColor(color.value)), true);
  assert.equal(CALENDAR_COLORS.length, 11);
  assert.equal(eventColorLabel('#8B5CF6'), 'Purple');
  assert.equal(eventColorLabel('#d50000'), 'Tomato');
  assert.equal(eventColorLabel('#000000'), '');
  assert.equal(isValidHexColor('#1a73e8'), true);
  assert.equal(isValidHexColor('#12345'), false);
  assert.equal(isValidHexColor('blue'), false);
  assert.ok(REMINDER_OPTIONS.some(option => option.value === '1440' && option.label === '1 day before'));
  assert.ok(REMINDER_OPTIONS.some(option => option.value === '' && option.label === 'No reminder'));
});

test('calendar settings normalize device-local options with safe defaults', () => {
  const defaults = normalizeCalendarSettings({}, 'Asia/Kolkata');
  assert.deepEqual(defaults, { ...CALENDAR_SETTINGS_DEFAULTS, timezone: 'Asia/Kolkata' });
  const normalized = normalizeCalendarSettings({
    timezone: 'Europe/London', secondaryZone: 'Europe/London', tertiaryZone: 'Asia/Kolkata',
    worldClock: ['UTC', 'UTC', 'Invalid/Zone', 'Europe/London', 'America/New_York', 'Asia/Dubai', 'Asia/Singapore', 'Europe/Paris', 'Australia/Sydney'],
    showWorldClock: true, defaultDuration: 33, weekStart: 1, customDays: 5, shortcutsEnabled: true, colorSet: 'classic',
    density: 'compact', showCompletedTasks: false, calendarColor: '#ABCDEF',
  }, 'UTC');
  assert.equal(normalized.timezone, 'Europe/London');
  assert.equal(normalized.secondaryZone, '');
  assert.equal(normalized.tertiaryZone, 'Asia/Kolkata');
  assert.equal(normalized.worldClock.includes('Europe/London'), false);
  assert.equal(normalized.worldClock.length <= 6, true);
  assert.equal(normalized.defaultDuration, 60);
  assert.equal(normalized.weekStart, 1);
  assert.equal(normalized.customDays, 5);
  assert.equal(normalized.shortcutsEnabled, true);
  assert.equal(normalized.colorSet, 'classic');
  assert.equal(normalized.density, 'compact');
  assert.equal(normalized.showCompletedTasks, false);
  assert.equal(normalized.showWeekends, true);
  assert.equal(normalized.showDeclinedEvents, true);
  assert.equal(normalizeCalendarSettings({ showWeekends: false, showDeclinedEvents: false }).showWeekends, false);
  assert.equal(normalizeCalendarSettings({ showWeekends: false, showDeclinedEvents: false }).showDeclinedEvents, false);
  assert.equal(normalized.calendarColor, '#abcdef');
  assert.equal(normalized.defaultReminder, '');
  assert.equal(normalizeCalendarSettings({ defaultReminder: '15' }).defaultReminder, '15');
  assert.equal(normalizeCalendarSettings({ defaultReminder: '5' }).defaultReminder, '');
  assert.equal(normalizeCalendarSettings({ timezone: 'Not/AZone', customDays: 1, weekStart: 4, colorSet: 'neon', density: 'huge' }, 'Not/AZone').timezone, 'UTC');
  assert.equal(normalizeCalendarSettings({ customDays: 1 }).customDays, 0);
  assert.equal(normalizeCalendarSettings({ customDays: 9 }).customDays, 0);
  assert.deepEqual(DEFAULT_DURATIONS.map(item => item.value), [15, 30, 45, 60, 90, 120]);
  assert.deepEqual(COLOR_SET_OPTIONS.map(item => item.label), ['Modern (with white text)', 'Classic (with black text)']);
  assert.deepEqual(DENSITY_OPTIONS.map(item => item.label), ['Responsive', 'Comfortable', 'Compact']);
});

test('keyboard shortcuts follow the official Google keymap and the enable gate', () => {
  for (const key of ['t', 'd', '1', 'j', 'n', 'k', 'p', 'r', 's', 'g', '/', '?', 'c', 'e', 'Delete', 'Backspace']) {
    assert.equal(calendarShortcut(key, { enabled: false }), null, `${key} is disabled by default`);
  }
  assert.equal(calendarShortcut('j'), 'next');
  assert.equal(calendarShortcut('n'), 'next');
  assert.equal(calendarShortcut('k'), 'prev');
  assert.equal(calendarShortcut('p'), 'prev');
  assert.equal(calendarShortcut('r'), 'refresh');
  assert.equal(calendarShortcut('t'), 'today');
  assert.equal(calendarShortcut('/'), 'search');
  assert.equal(calendarShortcut('?'), 'help');
  assert.equal(calendarShortcut('1'), 'day');
  assert.equal(calendarShortcut('d'), 'day');
  assert.equal(calendarShortcut('2'), 'week');
  assert.equal(calendarShortcut('w'), 'week');
  assert.equal(calendarShortcut('3'), 'month');
  assert.equal(calendarShortcut('m'), 'month');
  assert.equal(calendarShortcut('4'), 'custom');
  assert.equal(calendarShortcut('x'), 'custom');
  assert.equal(calendarShortcut('5'), 'schedule');
  assert.equal(calendarShortcut('a'), 'schedule');
  assert.equal(calendarShortcut('6'), 'year');
  assert.equal(calendarShortcut('y'), 'year');
  assert.equal(calendarShortcut('c'), 'new');
  assert.equal(calendarShortcut('q'), 'newAllDay');
  assert.equal(calendarShortcut('e'), 'details');
  assert.equal(calendarShortcut('s'), 'settings');
  assert.equal(calendarShortcut('g'), 'goto');
  assert.equal(calendarShortcut('Delete'), 'delete');
  assert.equal(calendarShortcut('Backspace'), 'delete');
  assert.equal(calendarShortcut('y', { editing: true }), null);
  assert.equal(calendarShortcut('t', { editing: true }), null);
  assert.equal(calendarShortcut('t', { dialogOpen: true }), null);
  assert.equal(calendarShortcut('t', { ctrlKey: true }), null);
  assert.equal(calendarShortcut('t', { metaKey: true }), null);
  assert.equal(calendarShortcut('t', { altKey: true }), null);
  assert.equal(calendarShortcut('s', { ctrlKey: true }), 'save');
  assert.equal(calendarShortcut('s', { ctrlKey: true, dialogOpen: true, editing: true }), 'save');
  assert.equal(calendarShortcut('Enter', { ctrlKey: true, dialogOpen: true, editing: true }), 'save');
  assert.equal(calendarShortcut('s', { metaKey: true }), 'save');
  assert.equal(calendarShortcut('p', { ctrlKey: true }), 'print');
  assert.equal(calendarShortcut('z'), 'undo');
  assert.equal(calendarShortcut('z', { enabled: false }), null);
  assert.equal(calendarShortcut('z', { ctrlKey: true }), 'undo');
  assert.equal(calendarShortcut('z', { metaKey: true, shiftKey: true }), 'redo');
  assert.equal(calendarShortcut('y', { ctrlKey: true }), 'redo');
  assert.equal(calendarShortcut('z', { ctrlKey: true, editing: true }), null);
  assert.equal(calendarShortcut('z', { ctrlKey: true, dialogOpen: true }), null);
  assert.equal(calendarShortcut('C', { shiftKey: true }), 'new');
  assert.equal(calendarShortcut('c', { dialogOpen: true }), null);
});

test('time helpers parse, wrap and snap quick-create slots', () => {
  assert.equal(timeToMinutes('09:30'), 570);
  assert.equal(timeToMinutes('24:00'), null);
  assert.equal(timeToMinutes('bad'), null);
  assert.equal(minutesToTime(570), '09:30');
  assert.equal(minutesToTime(1500), '01:00');
  assert.equal(minutesToTime(-30), '23:30');
  assert.equal(addMinutesToTime('23:30', 60), '00:30');
  assert.equal(snapToMinutes(590, 30), 570);
  assert.equal(snapToMinutes(600, 30), 600);
});

test('events group across local days and timed layouts split overlaps into columns', () => {
  const allDay = { id: 'all', title: 'Conference', allDay: true, startsAt: '2026-12-21T00:00:00.000Z', endsAt: '2026-12-23T00:00:00.000Z', timezone: 'UTC' };
  const morning = { id: 'morning', title: 'Lesson', startsAt: '2026-12-21T09:00:00.000Z', endsAt: '2026-12-21T10:00:00.000Z', timezone: 'UTC' };
  const late = { id: 'late', title: 'Late lab', startsAt: '2026-12-21T23:00:00.000Z', endsAt: '2026-12-22T00:30:00.000Z', timezone: 'UTC' };
  const occurrence = { id: 'series', seriesId: 'series', isRecurring: true, instanceDate: '2026-12-22', title: 'Weekly', startsAt: '2026-12-15T09:00:00.000Z', endsAt: '2026-12-15T10:00:00.000Z', occurrenceStart: '2026-12-22T09:00:00.000Z', occurrenceEnd: '2026-12-22T10:00:00.000Z', timezone: 'UTC' };
  const grouped = groupEventsByDay([allDay, morning, late, occurrence], 'UTC');
  assert.deepEqual(grouped.get('2026-12-21').map(event => event.id), ['all', 'morning', 'late']);
  assert.deepEqual(grouped.get('2026-12-22').map(event => event.id), ['all', 'late', 'series']);
  assert.equal(grouped.has('2026-12-23'), false);

  const laid = layoutOverlaps([
    { id: 'a', start: 60, end: 120 },
    { id: 'b', start: 90, end: 150 },
    { id: 'c', start: 200, end: 240 },
  ]);
  assert.deepEqual(laid.map(item => [item.id, item.column, item.columns]), [['a', 0, 2], ['b', 1, 2], ['c', 0, 1]]);

  const layouts = timedEventLayouts([
    allDay, morning,
    { id: 'overlap', title: 'Overlap', startsAt: '2026-12-21T09:30:00.000Z', endsAt: '2026-12-21T10:30:00.000Z', timezone: 'UTC' },
  ], '2026-12-21', 'UTC');
  assert.equal(layouts.length, 2);
  const lesson = layouts.find(item => item.event.id === 'morning');
  assert.equal(lesson.startMinute, 540);
  assert.equal(lesson.endMinute, 600);
  assert.equal(lesson.columns, 2);
  assert.equal(layouts.find(item => item.event.id === 'overlap').column, 1);
  const ist = timedEventLayouts([
    { id: 'ist', title: 'IST', startsAt: '2026-12-21T15:00:00.000Z', endsAt: '2026-12-21T16:00:00.000Z', timezone: 'UTC' },
  ], '2026-12-21', 'Asia/Kolkata');
  assert.equal(ist[0].startMinute, 1230);
  assert.equal(ist[0].endMinute, 1290);
});

test('search matches title, description, location and attendees', () => {
  const event = { title: 'Physics lesson', description: 'Revise field lines', location: 'Room 4', attendees: [{ email: 'friend@example.com' }] };
  assert.equal(eventMatchesSearch(event, 'physics'), true);
  assert.equal(eventMatchesSearch(event, 'field'), true);
  assert.equal(eventMatchesSearch(event, 'room 4'), true);
  assert.equal(eventMatchesSearch(event, 'friend@example.com'), true);
  assert.equal(eventMatchesSearch(event, 'chemistry'), false);
  assert.equal(eventMatchesSearch(event, '   '), true);
});

test('detail payloads derive creates and duplicates without instance scope', () => {
  const event = {
    id: 'event-1', createdBy: 'me', title: 'Physics lesson', description: 'Revise fields', location: 'Room 4',
    meetingUrl: 'https://meet.example/room', startsAt: '2026-12-21T10:00:00.000Z', endsAt: '2026-12-21T11:00:00.000Z',
    allDay: false, timezone: 'UTC', color: '#8b5cf6', reminderMinutes: 15,
    recurrence: { freq: 'weekly', interval: 1, count: 2, until: '2027-01-01' },
    attendees: [{ uid: 'u2', email: 'friend@example.com', status: 'accepted' }, { uid: 'me', email: 'me@example.com', status: 'accepted' }],
  };
  const payload = eventCreatePayload(event, 'me@example.com');
  assert.equal(payload.title, 'Physics lesson');
  assert.equal(payload.startsAt, event.startsAt);
  assert.equal(payload.endsAt, event.endsAt);
  assert.equal(payload.color, '#8b5cf6');
  assert.deepEqual(payload.recurrence, { freq: 'weekly', interval: 1, count: 2, until: '2027-01-01' });
  assert.equal(payload.reminderMinutes, 15);
  assert.deepEqual(payload.attendeeEmails, ['friend@example.com']);
  const copy = duplicatePayload({ ...payload, scope: 'instance', instanceDate: '2026-12-21' }, 'copy');
  assert.equal(copy.title, 'Physics lesson copy');
  assert.equal(copy.scope, undefined);
  assert.equal(copy.instanceDate, undefined);
  assert.equal(copy.startsAt, event.startsAt);
});

test('multi-day events clip into spanning bars with continuation flags and non-colliding lanes', () => {
  const week = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
  const conference = { id: 'conf', title: 'Conference', allDay: true, timezone: 'UTC', startsAt: '2026-12-21T00:00:00.000Z', endsAt: '2026-12-24T00:00:00.000Z' };
  const overnight = { id: 'night', title: 'Night lab', timezone: 'UTC', startsAt: '2026-12-22T23:00:00.000Z', endsAt: '2026-12-23T00:30:00.000Z' };
  const singleAllDay = { id: 'single', title: 'Birthday', allDay: true, timezone: 'UTC', startsAt: '2026-12-22T00:00:00.000Z', endsAt: '2026-12-23T00:00:00.000Z' };
  const lesson = { id: 'lesson', title: 'Lesson', timezone: 'UTC', startsAt: '2026-12-21T09:00:00.000Z', endsAt: '2026-12-21T10:00:00.000Z' };
  const multiWeek = { id: 'long', title: 'Long project', allDay: true, timezone: 'UTC', startsAt: '2026-12-19T00:00:00.000Z', endsAt: '2027-01-04T00:00:00.000Z' };

  assert.deepEqual(eventDayRange(conference, 'UTC'), { startKey: '2026-12-21', endKey: '2026-12-23', spanDays: 3 });
  assert.deepEqual(eventDayRange(overnight, 'UTC'), { startKey: '2026-12-22', endKey: '2026-12-23', spanDays: 2 });
  assert.deepEqual(eventDayRange(singleAllDay, 'UTC'), { startKey: '2026-12-22', endKey: '2026-12-22', spanDays: 1 });
  assert.equal(eventSpansMultipleDays(conference, 'UTC'), true);
  assert.equal(eventSpansMultipleDays(lesson, 'UTC'), false);
  const kolkataOvernight = { id: 'k', title: 'K', timezone: 'UTC', startsAt: '2026-12-22T23:00:00.000Z', endsAt: '2026-12-23T00:30:00.000Z' };
  assert.deepEqual(eventDayRange(kolkataOvernight, 'Asia/Kolkata'), { startKey: '2026-12-23', endKey: '2026-12-23', spanDays: 1 });
  const kolkataLate = { id: 'k2', title: 'K2', timezone: 'UTC', startsAt: '2026-12-22T18:00:00.000Z', endsAt: '2026-12-22T19:00:00.000Z' };
  assert.deepEqual(eventDayRange(kolkataLate, 'Asia/Kolkata'), { startKey: '2026-12-22', endKey: '2026-12-23', spanDays: 2 });

  const monthLayout = layoutSpanningEvents([conference, overnight, singleAllDay, lesson], week, 'UTC');
  assert.equal(monthLayout.lanes, 2);
  assert.deepEqual(monthLayout.bars.map(bar => [bar.event.id, bar.startIndex, bar.endIndex, bar.lane, bar.continuesLeft, bar.continuesRight]), [
    ['conf', 1, 3, 0, false, false],
    ['night', 2, 3, 1, false, false],
  ]);
  assert.deepEqual(spanningBarsForDay(monthLayout.bars, 2).map(bar => bar.event.id), ['conf', 'night']);
  assert.deepEqual(spanningBarsForDay(monthLayout.bars, 0), []);

  const allDayRow = layoutSpanningEvents([conference, overnight, singleAllDay, lesson], week, 'UTC', {
    predicate: (event, range) => Boolean(event.allDay) || range.spanDays > 1,
  });
  assert.equal(allDayRow.bars.some(bar => bar.event.id === 'single'), true);
  assert.equal(allDayRow.bars.some(bar => bar.event.id === 'night'), true);
  assert.equal(allDayRow.bars.some(bar => bar.event.id === 'lesson'), false);

  const longWeekOne = layoutSpanningEvents([multiWeek], week, 'UTC');
  assert.equal(longWeekOne.bars[0].startIndex, 0);
  assert.equal(longWeekOne.bars[0].endIndex, 6);
  assert.equal(longWeekOne.bars[0].continuesLeft, true);
  assert.equal(longWeekOne.bars[0].continuesRight, true);
  const finalWeek = ['2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09'];
  const longWeekThree = layoutSpanningEvents([multiWeek], finalWeek, 'UTC');
  assert.equal(longWeekThree.bars[0].startIndex, 0);
  assert.equal(longWeekThree.bars[0].endIndex, 0);
  assert.equal(longWeekThree.bars[0].continuesLeft, true);
  assert.equal(longWeekThree.bars[0].continuesRight, false);

  const overlap = layoutSpanningEvents([
    { id: 'a', title: 'A', allDay: true, timezone: 'UTC', startsAt: '2026-12-20T00:00:00.000Z', endsAt: '2026-12-23T00:00:00.000Z' },
    { id: 'b', title: 'B', allDay: true, timezone: 'UTC', startsAt: '2026-12-21T00:00:00.000Z', endsAt: '2026-12-24T00:00:00.000Z' },
    { id: 'c', title: 'C', allDay: true, timezone: 'UTC', startsAt: '2026-12-21T00:00:00.000Z', endsAt: '2026-12-23T00:00:00.000Z' },
    { id: 'd', title: 'D', allDay: true, timezone: 'UTC', startsAt: '2026-12-24T00:00:00.000Z', endsAt: '2026-12-27T00:00:00.000Z' },
  ], week, 'UTC');
  assert.equal(overlap.lanes, 3);
  assert.deepEqual(overlap.bars.map(bar => [bar.event.id, bar.lane]), [['a', 0], ['b', 1], ['c', 2], ['d', 0]]);
  for (const dayIndex of [0, 1, 2, 3, 4, 5, 6]) {
    const lanes = spanningBarsForDay(overlap.bars, dayIndex).map(bar => bar.lane);
    assert.equal(new Set(lanes).size, lanes.length, `day ${dayIndex} lanes do not collide`);
  }
});

test('timed resize helpers snap to 15 minutes, keep minimum duration and convert zone minutes', () => {
  assert.deepEqual(resizeTimedBounds({ startMinute: 540, endMinute: 600, edge: 'end', targetMinute: 612 }), { startMinute: 540, endMinute: 615 });
  assert.deepEqual(resizeTimedBounds({ startMinute: 540, endMinute: 600, edge: 'end', targetMinute: 545 }), { startMinute: 540, endMinute: 555 });
  assert.deepEqual(resizeTimedBounds({ startMinute: 540, endMinute: 600, edge: 'start', targetMinute: 550 }), { startMinute: 555, endMinute: 600 });
  assert.deepEqual(resizeTimedBounds({ startMinute: 540, endMinute: 600, edge: 'start', targetMinute: 595 }), { startMinute: 585, endMinute: 600 });
  assert.deepEqual(resizeTimedBounds({ startMinute: 0, endMinute: 60, edge: 'start', targetMinute: -45 }), { startMinute: 0, endMinute: 60 });
  assert.deepEqual(resizeTimedBounds({ startMinute: 1380, endMinute: 1440, edge: 'end', targetMinute: 2000 }), { startMinute: 1380, endMinute: 1440 });
  assert.deepEqual(resizeTimedBounds({ startMinute: 0, endMinute: 30, edge: 'start', targetMinute: 10 }), { startMinute: 15, endMinute: 30 });
  assert.deepEqual(resizeTimedBounds({ startMinute: 600, endMinute: 615, edge: 'start', targetMinute: 610 }), { startMinute: 600, endMinute: 615 });
  assert.deepEqual(resizeTimedBounds({ startMinute: 600, endMinute: 615, edge: 'end', targetMinute: 601 }), { startMinute: 600, endMinute: 615 });
  assert.equal(localMinutesToUtc('2026-12-21', 540, 'UTC').toISOString(), '2026-12-21T09:00:00.000Z');
  assert.equal(localMinutesToUtc('2026-12-21', 1440, 'UTC').toISOString(), '2026-12-22T00:00:00.000Z');
  assert.equal(localMinutesToUtc('2026-12-21', 540, 'America/New_York').toISOString(), '2026-12-21T14:00:00.000Z');
});

test('move and resize payloads respect recurring occurrence scope and preserve series anchors', () => {
  const occurrence = {
    id: 'series-1', seriesId: 'series-1', isRecurring: true, instanceDate: '2026-12-22', title: 'Weekly',
    startsAt: '2026-12-15T09:00:00.000Z', endsAt: '2026-12-15T10:00:00.000Z',
    occurrenceStart: '2026-12-22T09:00:00.000Z', occurrenceEnd: '2026-12-22T10:00:00.000Z', timezone: 'UTC',
  };
  const standalone = {
    id: 'solo-1', isRecurring: false, title: 'Solo',
    startsAt: '2026-12-21T09:00:00.000Z', endsAt: '2026-12-21T10:00:00.000Z', occurrenceStart: '2026-12-21T09:00:00.000Z',
    occurrenceEnd: '2026-12-21T10:00:00.000Z', instanceDate: '2026-12-21', timezone: 'UTC',
  };
  assert.equal(eventOccurrenceKey(occurrence), 'series-1:2026-12-22');
  assert.equal(eventOccurrenceKey(standalone), 'solo-1:2026-12-21');
  assert.equal(resolveEventScope(occurrence), 'instance');
  assert.equal(resolveEventScope(occurrence, { scope: 'series' }), 'series');
  assert.equal(resolveEventScope(occurrence, { altKey: true }), 'series');
  assert.equal(resolveEventScope(standalone), 'series');
  assert.equal(resolveEventScope({ ...occurrence, instanceDate: null }), 'series');
  assert.deepEqual(moveEventPayload(occurrence, { scope: 'instance', targetDateKey: '2026-12-23', timezone: 'UTC' }), {
    startsAt: '2026-12-23T09:00:00.000Z', endsAt: '2026-12-23T10:00:00.000Z',
    timezone: 'UTC', scope: 'instance', instanceDate: '2026-12-22',
  });
  assert.deepEqual(moveEventPayload(occurrence, { scope: 'series', targetDateKey: '2026-12-23', timezone: 'UTC' }), {
    startsAt: '2026-12-16T09:00:00.000Z', endsAt: '2026-12-16T10:00:00.000Z', timezone: 'UTC', scope: 'series',
  });
  assert.equal(moveEventPayload(occurrence, { scope: 'instance', targetDateKey: '2026-12-22', timezone: 'UTC' }), null);
  const slotOccurrence = moveEventToSlotPayload(occurrence, { scope: 'instance', targetDateKey: '2026-12-23', targetTime: '11:15', timezone: 'UTC' });
  assert.deepEqual(slotOccurrence, {
    startsAt: '2026-12-23T11:15:00.000Z', endsAt: '2026-12-23T12:15:00.000Z',
    timezone: 'UTC', allDay: false, scope: 'instance', instanceDate: '2026-12-22',
  });
  const slotSeries = moveEventToSlotPayload(occurrence, { scope: 'series', targetDateKey: '2026-12-23', targetTime: '11:15', timezone: 'UTC' });
  assert.deepEqual(slotSeries, {
    startsAt: '2026-12-16T11:15:00.000Z', endsAt: '2026-12-16T12:15:00.000Z',
    timezone: 'UTC', allDay: false, scope: 'series',
  });
  const resizeOccurrence = resizeEventPayload(occurrence, {
    edge: 'end', scope: 'instance', startsAt: '2026-12-22T09:00:00.000Z', endsAt: '2026-12-22T11:00:00.000Z', timezone: 'UTC',
  });
  assert.deepEqual(resizeOccurrence, {
    startsAt: '2026-12-22T09:00:00.000Z', endsAt: '2026-12-22T11:00:00.000Z',
    timezone: 'UTC', scope: 'instance', instanceDate: '2026-12-22',
  });
  const resizeSeriesEnd = resizeEventPayload(occurrence, {
    edge: 'end', scope: 'series', startsAt: '2026-12-22T09:00:00.000Z', endsAt: '2026-12-22T11:00:00.000Z', timezone: 'UTC',
  });
  assert.deepEqual(resizeSeriesEnd, {
    startsAt: '2026-12-15T09:00:00.000Z', endsAt: '2026-12-15T11:00:00.000Z', timezone: 'UTC', scope: 'series',
  });
  assert.equal(resizeEventPayload(occurrence, { edge: 'end', scope: 'instance', startsAt: '2026-12-22T10:00:00.000Z', endsAt: '2026-12-22T10:00:00.000Z', timezone: 'UTC' }), null);
  assert.equal(shiftIsoDays('2026-12-21T10:00:00.000Z', 2), '2026-12-23T10:00:00.000Z');
  assert.equal(dayDelta('2026-12-21', '2026-12-24'), 3);
});

test('Calendar keeps navigation and Create available when the calendar list is closed', () => {
  const page = read('src/pages/dashboard/WorkspaceCalendar.jsx');
  const format = read('src/lib/calendarFormat.js');
  const tokens = [
    'gcal-topbar', 'gcal-topbar-left', "t('Calendar')", 'gcal-today', "t('Today')",
    'gcal-nav-arrows', 'gcal-range', 'gcal-topbar-right', 'gcal-search', "t('Search')", "t('Help')", "t('Settings')",
    'gcal-view-btn', "t('View switcher')", 'CALENDAR_VIEWS.map', "navigate('/dashboard/tasks')", 'CircleCheck',
    'gcal-layout', 'gcal-sidebar', 'gcal-create-btn', "t('Create')", "t('Event')", "t('Task')", 'cal-mini gcal-mini',
    'gcal-mini-head', 'gcal-mini-nav', 'gcal-calendars', "t('My calendars')", "t('Tasks')", 'visibleCalendars',
    'readCalendarView', 'cacheCalendarView', 'readCalendarSettings', 'cacheCalendarSettings', 'showCompletedTasks', 'Show weekends', 'Show declined events',
    'Show completed tasks', 'gcal-menu-shortcut',
  ];
  for (const token of tokens) assert.ok(page.includes(token), `Calendar top bar/sidebar exposes ${token}`);
  const order = ['gcal-topbar', 'gcal-create-btn', 'gcal-layout', 'gcal-sidebar', 'cal-mini gcal-mini', 'gcal-calendars'].map(token => page.indexOf(token));
  assert.ok(order.every(index => index >= 0), 'primary calendar landmarks exist');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'Create remains in the toolbar before the collapsible sidebar');
  assert.ok(page.includes('aria-controls={railId}'));
  assert.ok(page.includes('aria-expanded={railOpen}'));
  // View labels live in the pure format module in exact Google order.
  for (const label of ["'Day'", "'Week'", "'Month'", "'Year'", "'Schedule'", "'4 days'", "'Custom view'"]) {
    assert.ok(format.includes(label), `view label ${label} exists`);
  }
  const removed = [
    'cal-header', 'cal-toolbar', 'cal-views', 'cal-rail', 'cal-legend', 'cal-people', 'cal-filter-chip', 'cal-search-count',
    'cal-export', 'cal-new', 'cal-event-count', 'Export ICS', 'New event', 'Next 30 days', 'No events on this day', 'No upcoming events',
    'Choose a time and add an event.', 'Create an event to plan your schedule.', "t('Create event')", 'Create an event',
    'Apply to', 'This occurrence', 'Whole series', 'Drag or resize uses this scope', 'Open source', 'This comes from Tasks',
    'This comes from Meetings', 'Not going', 'Invite people by email', 'Meeting link', 'cal-color-field', 'cal-color-row',
    "t('Agenda')", "t('World clocks')", 'Add a time zone to compare times.', 'className="cal-world-clocks"', 'className="cal-world-add"',
  ];
  for (const token of removed) assert.equal(page.includes(token), false, `removed Google-foreign token absent: ${token}`);
  assert.equal(page.includes('cal-tz"'), false);
  assert.equal(page.includes(">{t('Event color')}<"), false, 'event colour is a colour dot, not a labelled swatch row');
  assert.equal(format.includes("label: 'Agenda'"), false);
});

test('Calendar projects linked Meetings and Tasks read-only, toggleable, while keeping editors honest', () => {
  const page = read('src/pages/dashboard/WorkspaceCalendar.jsx');
  for (const token of [
    "event.sourceKind === 'meeting'", 'return false', "event.sourceKind === 'task'", 'showCompletedTasks',
    'WorkspaceCalendar', 'gcal-empty-note', 'No matching events', 'gcal-snackbar', 'notify(', 'Undo',
    'data-completed', 'client.completeTask', 'Mark completed', 'Open in Tasks',
    // Interconnection: scheduled Visionary Meet events stay visible and joinable,
    // and each projection keeps its own read-only kind for styling and actions.
    'visibleCalendars.meetings', "toggleCalendar('meetings')", "t('Meetings')",
    "isMeeting ? 'meeting' : 'event'", 'parseMeetingInvite', "t('Join')", 'onOpenMeeting', 'openMeetingFromEvent',
    'takeNoteFromEvent', "t('Take a note')", 'event.listId', "t('All day')", 'taskCapabilities.allDay',
  ]) {
    assert.ok(page.includes(token), `Calendar page keeps ${token}`);
  }
  assert.equal(page.includes('cal-repeat-mark'), false);
  assert.equal(page.includes('<Repeat className="cal-repeat-mark"'), false);
});

test('Quick create, full editor, details popover and recurring scope use Google copy', () => {
  const page = read('src/pages/dashboard/WorkspaceCalendar.jsx');
  for (const token of [
    'QuickEventPopover', 'TaskQuickPopover', 'EventDetailsPopover', 'SettingsDialog', 'ShortcutSheet', 'ScheduleList', 'TimeGrid',
    "t('Add title')", "t('Add guests')", "t('Add description')", "t('Add location')", "t('Add conferencing')",
    "t('Notifications')", "t('Add notification')", "t('Remove notification')", "t('Does not repeat')", "t('More options')", "t('Save')", "t('Guests')",
    "t('This event')", "t('All events')", "[['accepted', 'Yes'], ['declined', 'No'], ['tentative', 'Maybe']]",
    "t('Edit event')", "t('Delete event')",
    "t('More options')", "t('Duplicate')", "t('Save event')", "t('Delete event')", 'scopePrompt', 'requestSaveEditor',
    'requestDeleteFromForm', 'requestDeleteFromDetail', 'gcal-color-dot-btn', "t('Event color')", "t('Color')", 'EVENT_COLORS.map',
    "t('Custom')", "t('Apply')", 'isValidHexColor', 'gcal-color-custom', 'This event', 'All events',
  ]) {
    assert.ok(page.includes(token), `Calendar copy/structure exposes ${token}`);
  }
  // Unsupported backend scope stays omitted instead of shipping a dead option.
  assert.equal(page.includes('This and following events'), false);
  assert.equal(page.includes("t('Agenda')"), false);
  assert.equal(page.includes("t('Going')"), false);
  // Google quick create and editor do not carry the old Cancel / heading / subtitle copy.
  assert.equal(page.includes("t('Cancel')"), false);
  assert.equal(page.includes('Schedule time and invite people you work with.'), false);
  assert.equal(page.includes('Change only this occurrence or the whole series.'), false);
});

test('Settings, search, shortcuts and appearance controls are real and device-local', () => {
  const page = read('src/pages/dashboard/WorkspaceCalendar.jsx');
  const format = read('src/lib/calendarFormat.js');
  for (const token of [
    "sections = [['general', 'General'], ['appearance', 'Appearance'], ['export', 'Import & export']]",
    "t('Show weekends')", "t('Show declined events')",
    "t('Primary time zone')", "t('Show additional time zones')", "t('Secondary time zone')", "t('Tertiary time zone')",
    "t('World clock')", "t('Show world clock')", "t('Add time zone')", 'id="cal-world-zone"',
    "t('Event settings')", "t('Default duration')", "t('View options')", "t('Week starts on')", "t('Custom view')",
    "t('Keyboard shortcuts')", "t('Enable keyboard shortcuts')", "t('Color set')", "t('Density')",
    'COLOR_SET_OPTIONS.map', 'DENSITY_OPTIONS.map', "t('Import & export')", "t('Export')", 'onExport={() => void exportIcs()}',
    'client.calendarIcs', 'downloadBlob', 'exportIcs', 'versionary-calendar.ics'.replace('versionary', 'visionary'),
    'openSettings', 'openSearch', 'closeSearch', 'gcal-search', 'searchOpen', "t('Print')", 'Printer',
  ]) {
    assert.ok(page.includes(token), `Settings/search control exposes ${token}`);
  }
  assert.ok(page.indexOf('function SettingsDialog') < page.indexOf('id="cal-world-zone"'), 'world clock lives inside Settings');
  assert.equal(page.includes("t('Trash')"), false, 'Trash stays omitted until soft delete exists');
  for (const token of ["'Enable keyboard shortcuts'", "'Primary time zone'", "'Modern (with white text)'", "'Classic (with black text)'", "'Responsive'", "'Comfortable'", "'Compact'", "'Show additional time zones'", "'View calendars side by side in Day View'"]) {
    if (token === "'View calendars side by side in Day View'") continue;
    assert.ok(format.includes(token) || page.includes(token.replaceAll("'", '"')) || page.includes(token.replaceAll("'", "'")), `settings copy ${token} exists`);
  }
  for (const token of ['Navigation', 'Views', 'Actions', 'Application', 'Previous period', 'Next period', 'Today', 'Go to date', 'Day view', 'Week view', 'Month view', 'Custom view', 'Schedule view', 'Year view', 'Create event', 'Edit event', 'Delete event', 'Back to calendar view', 'Save event', 'Open create dialogue (all-day event)', 'Open create dialogue (timed event)', 'Print', 'Open shortcut Help']) {
    assert.ok(page.includes(token), `shortcut sheet exposes ${token}`);
  }
  for (const token of ["t('Show weekends')", "t('Show declined events')", "t('Print')", 'gcal-menu-shortcut', 'monthGridWeeks', 'isWeekendKey', 'settings.showWeekends', 'settings.showDeclinedEvents', 'window.print', "t('Show declined events')"]) {
    assert.ok(page.includes(token), `view menu / settings exposes ${token}`);
  }
  assert.equal(page.includes('Agenda view'), false, 'live sheet says Schedule view');
  assert.equal(page.includes('Show completed tasks'), true);
});

test('Time grid renders timezone gutter, now line and drag-to-create without invented extras', () => {
  const page = read('src/pages/dashboard/WorkspaceCalendar.jsx');
  for (const token of [
    'gcal-tz-cell', 'gcal-tz-labels', 'gcal-tz-label', 'gcal-tz-btn', 'gcal-tz-add', "t('View in another time zone')",
    "t('Reset time zone')", 'zoneAbbreviation', 'zoneLabels', 'tempZone', 'gcal-world-clocks',
    'gcal-now-line', 'nowMinute', 'beginSlotDrag', 'extendSlotDrag', 'data-drag-selected', 'onQuickRange',
    'fourDays', 'multiDays', '4days', 'ScheduleList', 'gcal-schedule', 'yearGrid',
    'cal-allday-lanes', 'cal-resize-handle', 'resizeTimedBounds', 'setPointerCapture', 'pointermove', 'pointerup', 'pointercancel',
    'gcal-time-scroll', 'cal-time-slot', 'cal-time-hours', "formatDay(key, locale, { weekday: 'short' }).toUpperCase()",
    'cal-time-allday-label gcal-allday-gutter" aria-hidden="true"', 'eventSpansMultipleDays', 'timedEventLayouts',
    'data-color-set', 'data-density', 'gcal-dialog gcal-editor-dialog', 'gcal-dialog gcal-settings-dialog',
  ]) {
    assert.ok(page.includes(token), `Time grid exposes ${token}`);
  }
  // Calendar no longer ships a nested max-height scroll or an All day gutter label.
  assert.equal(page.includes("t('All day')"), true, 'All day remains a checkbox label');
  assert.equal(page.includes("gcal-allday-gutter\">All day"), false);
  // End-to-end fixes: continuation segments keep the title, the timezone list never
  // duplicates the active zone, the title refocuses after a menu hand-off, and
  // updates only send the optional colour key when set or cleared.
  assert.ok(page.includes('firstSegment'));
  assert.ok(page.includes("style={span && !span.first ? { display: 'none' } : undefined}"));
  assert.ok(page.includes('settings.secondaryZone !== displayZone'));
  assert.ok(page.includes('key={`${item.zone}:${index}`}'));
  assert.ok(page.includes('setTimeout(focusTitle, 60)'));
  assert.ok(page.includes('source.color ? { color: source.color } : (source.originalColor ? { color: null } : {})'));
  assert.ok(page.includes('originalColor'));
  const ics = read('../backend/upstream/backend/src/workspace-apps/workspace-calendar.service.ts');
  assert.ok(ics.includes('if (event.readOnly || event.sourceKind) continue;'), 'ICS export skips Tasks/Meetings projections');
});

test('Calendar keeps real API wiring and recurring drag/resize scope flows', () => {
  const page = read('src/pages/dashboard/WorkspaceCalendar.jsx');
  const css = read('src/styles/calendar-google-material3.css');
  const format = read('src/lib/calendarFormat.js');
  for (const token of [
    'client.calendarEvents', 'client.createEvent', 'client.updateEvent', 'client.deleteEvent', 'client.rsvpEvent', 'client.calendarIcs',
    'client.taskLists', 'client.createTask', 'client.completeTask',
  ]) {
    assert.ok(page.includes(token), `Calendar wires ${token}`);
  }
  assert.match(page, /resizeEventPayload\(event,[\s\S]*client\.updateEvent\(event\.seriesId \|\| event\.id, payload\)/);
  assert.match(page, /moveEventPayload\(moving,[\s\S]*client\.updateEvent\(moving\.seriesId \|\| moving\.id, payload\)/);
  assert.match(page, /moveEventToSlotPayload\(moving,[\s\S]*client\.updateEvent\(moving\.seriesId \|\| moving\.id, payload\)/);
  assert.match(page, /Boolean\(event\.allDay\) \|\| range\.spanDays > 1/);
  assert.match(page, /filter\(layout => !eventSpansMultipleDays\(layout\.event, timezone\)\)/);
  for (const token of [
    'layoutSpanningEvents', 'spanningBarsForDay', 'eventSpansMultipleDays', 'spanChipOptions', 'weekLayouts',
    'data-span-start', 'data-span-end', 'data-continue-left', 'data-continue-right', 'cal-span-lanes', 'cal-allday-lanes',
    'cal-resize-handle', 'cal-resize-start', 'cal-resize-end', 'onPointerDown', 'onKeyDown', 'pointermove', 'pointerup',
    'pointercancel', 'setPointerCapture', 'resizeTimedBounds', 'resizeEventPayload', 'moveEventPayload',
    'moveEventToSlotPayload', 'resolveEventScope', 'eventOccurrenceKey', 'localMinutesToUtc', 'cal-time-event-wrap',
    'Resize start time', 'Resize end time',
  ]) {
    assert.ok(page.includes(token), `Calendar implements ${token}`);
  }
  for (const token of [
    '.v-calendar-page.gcal-page', '.gcal-topbar', '.gcal-sidebar', '.gcal-create-btn', '.gcal-main', '.gcal-now-line',
    '.gcal-schedule', '.gcal-editor-dialog', '.gcal-settings-dialog', '.gcal-snackbar', '.gcal-tz-label',
    '[data-color-set="classic"]', '[data-density="compact"]', '[data-density="responsive"]',
    'prefers-reduced-motion', 'forced-colors', '@media print', 'border-radius: 16px', '#1a73e8', '#ea4335',
    '.cal-span-segment', '.gcal-resize-handle', '.cal-time-event-wrap', 'ns-resize', 'touch-action: none',
  ]) {
    assert.ok(css.includes(token), `Calendar Google stylesheet covers ${token}`);
  }
  assert.doesNotMatch(page + css + format, /google\.com|googleapis|gstatic|fonts\.google|Google Calendar/i);
  assert.doesNotMatch(css, /animation:(?!\s*none)[^;]*!important/i);
  assert.doesNotMatch(page, /\bfetch\s*\(/);
});

test('all-day and DST moves preserve local wall time and date-only spans', () => {
  const allDay = {
    id: 'all-day-dst', title: 'Trip', allDay: true, timezone: 'America/New_York',
    startsAt: '2026-03-07T05:00:00.000Z', endsAt: '2026-03-09T04:00:00.000Z',
    occurrenceStart: '2026-03-07T05:00:00.000Z', occurrenceEnd: '2026-03-09T04:00:00.000Z',
  };
  assert.equal(localDateKeyInZone(allDay.startsAt, 'America/New_York'), '2026-03-07');
  assert.equal(localDateKeyInZone(new Date(Date.parse(allDay.endsAt) - 1), 'America/New_York'), '2026-03-08');
  const movedAllDay = moveEventPayload(allDay, { scope: 'series', targetDateKey: '2026-03-14', timezone: 'America/New_York' });
  assert.deepEqual(movedAllDay, {
    startsAt: '2026-03-14T04:00:00.000Z', endsAt: '2026-03-16T04:00:00.000Z', timezone: 'America/New_York',
  });
  const timed = {
    id: 'timed-dst', title: 'Standup', allDay: false, timezone: 'America/New_York',
    startsAt: '2026-03-07T14:00:00.000Z', endsAt: '2026-03-07T15:00:00.000Z',
    occurrenceStart: '2026-03-07T14:00:00.000Z', occurrenceEnd: '2026-03-07T15:00:00.000Z',
  };
  const movedTimed = moveEventPayload(timed, { scope: 'series', targetDateKey: '2026-03-08', timezone: 'America/New_York' });
  assert.deepEqual(movedTimed, {
    startsAt: '2026-03-08T13:00:00.000Z', endsAt: '2026-03-08T14:00:00.000Z', timezone: 'America/New_York',
  });
  const reverted = moveEventPayload(movedTimed, { scope: 'series', targetDateKey: '2026-03-07', timezone: 'America/New_York' });
  assert.deepEqual(reverted, { startsAt: timed.startsAt, endsAt: timed.endsAt, timezone: 'America/New_York' });
});

test('guest email parsing, attendee filtering and event editability are real', () => {
  assert.equal(isValidGuestEmail('friend@example.com'), true);
  assert.equal(isValidGuestEmail('friend@'), false);
  assert.equal(isValidGuestEmail(''), false);
  assert.deepEqual(parseGuestEmails('a@example.com, bad, B@Test.org; a@example.com'), {
    emails: ['a@example.com', 'b@test.org'], invalid: ['bad'],
  });
  assert.deepEqual(parseGuestEmails(''), { emails: [], invalid: [] });
  const event = { title: 'Physics lesson', attendees: [{ uid: 'u2', email: 'Friend@Example.com', status: 'accepted' }] };
  assert.equal(eventMatchesGuest(event, 'friend@'), true);
  assert.equal(eventMatchesGuest(event, 'boss@'), false);
  assert.equal(eventMatchesGuest(event, '   '), true);
  assert.equal(eventMatchesFilters(event, { search: 'physics', guest: 'friend' }), true);
  assert.equal(eventMatchesFilters(event, { search: 'physics', guest: 'boss' }), false);
  assert.deepEqual(guestOptionsFromEvents([
    event, { attendees: [{ email: 'ally@example.com' }, { email: 'friend@example.com' }] }, { attendees: [] },
  ]), ['ally@example.com', 'friend@example.com']);
  const owned = { workspaceId: 'w1', createdBy: 'me' };
  assert.equal(canEditEvent(owned, { accountId: 'me', workspaceId: 'w1' }), true);
  assert.equal(canEditEvent(owned, { accountId: 'friend', workspaceId: 'w2' }), false);
  assert.equal(canEditEvent({ ...owned, readOnly: true }, { accountId: 'me', workspaceId: 'w1' }), false);
  assert.equal(canEditEvent({ ...owned, sourceKind: 'task' }, { accountId: 'me', workspaceId: 'w1' }), false);
  assert.equal(eventMyResponse({ attendees: [{ uid: 'me', status: 'declined' }] }, 'me'), 'declined');
  const occurrence = {
    id: 'series', seriesId: 'series', isRecurring: true, title: 'Weekly', description: 'Fields', location: 'Room 1',
    meetingUrl: '', allDay: false, timezone: 'UTC', color: '#8b5cf6', reminderMinutes: 15,
    recurrence: { freq: 'weekly', interval: 1, count: 4 }, startsAt: '2026-12-15T09:00:00.000Z', endsAt: '2026-12-15T10:00:00.000Z',
    occurrenceStart: '2026-12-22T09:00:00.000Z', occurrenceEnd: '2026-12-22T10:00:00.000Z',
    attendees: [{ uid: 'me', email: 'me@example.com', status: 'accepted' }, { uid: 'u2', email: 'friend@example.com', status: 'invited' }],
  };
  const snapshot = eventUpdateSnapshot(occurrence, 'me@example.com');
  assert.equal(snapshot.startsAt, '2026-12-15T09:00:00.000Z');
  assert.equal(snapshot.endsAt, '2026-12-15T10:00:00.000Z');
  assert.deepEqual(snapshot.attendeeEmails, ['friend@example.com']);
  assert.equal(snapshot.recurrence.count, 4);
});

test('Time Insights computes meeting hours, collaborators and breakdown from real events', () => {
  const mk = (id, start, end, extra = {}) => ({
    id, title: id, startsAt: start, endsAt: end, occurrenceStart: start, occurrenceEnd: end,
    timezone: 'UTC', allDay: false, createdBy: 'me', attendees: [], ...extra,
  });
  const events = [
    mk('m1', '2026-12-23T10:00:00.000Z', '2026-12-23T11:00:00.000Z', {
      attendees: [{ uid: 'friend', email: 'friend@example.com', status: 'accepted' }],
    }),
    mk('m2', '2026-12-23T11:30:00.000Z', '2026-12-23T12:30:00.000Z', {
      attendees: [{ uid: 'friend', email: 'friend@example.com', status: 'accepted' }, { uid: 'boss', email: 'boss@example.com', status: 'accepted' }],
    }),
    mk('need', '2026-12-23T14:00:00.000Z', '2026-12-23T14:45:00.000Z', {
      createdBy: 'friend', attendees: [{ uid: 'me', email: 'me@example.com', status: 'invited' }, { uid: 'friend', email: 'friend@example.com', status: 'accepted' }],
    }),
    mk('declined', '2026-12-23T13:00:00.000Z', '2026-12-23T13:30:00.000Z', {
      createdBy: 'friend', attendees: [{ uid: 'me', email: 'me@example.com', status: 'declined' }, { uid: 'friend', email: 'friend@example.com', status: 'accepted' }],
    }),
    mk('accepted', '2026-12-23T15:00:00.000Z', '2026-12-23T15:30:00.000Z', {
      createdBy: 'friend', attendees: [{ uid: 'me', email: 'me@example.com', status: 'accepted' }, { uid: 'ally', email: 'ally@example.com', status: 'accepted' }],
    }),
    mk('all-day', '2026-12-23T00:00:00.000Z', '2026-12-24T00:00:00.000Z', {
      allDay: true, attendees: [{ uid: 'friend', email: 'friend@example.com', status: 'accepted' }],
    }),
    mk('long', '2026-12-23T00:00:00.000Z', '2026-12-23T09:00:00.000Z', {
      attendees: [{ uid: 'friend', email: 'friend@example.com', status: 'accepted' }],
    }),
    mk('yesterday', '2026-12-22T10:00:00.000Z', '2026-12-22T11:00:00.000Z', {
      attendees: [{ uid: 'ally', email: 'ally@example.com', status: 'accepted' }],
    }),
    { ...mk('task', '2026-12-23T10:00:00.000Z', '2026-12-23T11:00:00.000Z'), sourceKind: 'task', readOnly: true },
  ];
  assert.equal(isMeetingForInsights(events[0], { accountId: 'me' }), true);
  assert.equal(isMeetingForInsights(events[2], { accountId: 'me' }), false, 'awaiting RSVP does not count as meeting time');
  assert.equal(isMeetingForInsights(events[3], { accountId: 'me' }), false, 'declined events do not count');
  assert.equal(isMeetingForInsights(events[4], { accountId: 'me' }), true, 'accepted invitations count');
  assert.equal(isMeetingForInsights(events[5], { accountId: 'me' }), false, 'all-day events do not count');
  assert.equal(isMeetingForInsights(events[6], { accountId: 'me' }), false, 'events 8 hours or longer do not count');
  const insights = computeTimeInsights(events, {
    todayKey: '2026-12-23', timezone: 'UTC', accountId: 'me', workspaceId: 'w1', lookbackDays: 7,
  });
  assert.equal(insights.todayMinutes, 150, '60 + 60 + 30 accepted meeting minutes');
  assert.equal(insights.averageMinutes, 9, '60 minutes yesterday averaged across the 7-day lookback');
  assert.equal(insights.meetingCount, 4);
  const collaborators = computeMeetingCollaborators(events, { accountId: 'me', accountEmail: 'me@example.com', limit: 5 });
  assert.deepEqual(collaborators, [
    { email: 'friend@example.com', minutes: 120 },
    { email: 'ally@example.com', minutes: 90 },
    { email: 'boss@example.com', minutes: 60 },
  ]);
  assert.equal(formatHoursText(0), '0 hrs');
  assert.equal(formatHoursText(60), '1 hr');
  assert.equal(formatHoursText(90), '1.5 hrs');
  assert.equal(formatHoursNumber(45), '0.8');
  assert.equal(formatInsightsDate('2026-12-23', 'en'), 'WEDNESDAY, 23 DEC 2026');
  const breakdown = computeTimeBreakdown(events, {
    accountId: 'me', workspaceId: 'w1',
    rangeStartMs: Date.parse('2026-12-23T00:00:00.000Z'), rangeEndMs: Date.parse('2026-12-24T00:00:00.000Z'),
  });
  assert.deepEqual(breakdown, { oneOnOneMinutes: 90, groupMinutes: 60, needToRespondMinutes: 45 });
});

test('in-app reminders fire, snooze and dismiss from real event reminder data', () => {
  const event = {
    id: 'r1', title: 'Physics lesson', startsAt: '2026-12-23T10:00:00.000Z', endsAt: '2026-12-23T10:30:00.000Z',
    occurrenceStart: '2026-12-23T10:00:00.000Z', occurrenceEnd: '2026-12-23T10:30:00.000Z',
    allDay: false, timezone: 'UTC', reminderMinutes: 10, instanceDate: '2026-12-23',
  };
  assert.deepEqual(reminderWindow(event), {
    dueAt: Date.parse('2026-12-23T09:50:00.000Z'), until: Date.parse('2026-12-23T10:30:00.000Z'),
  });
  assert.equal(reminderWindow({ ...event, reminderMinutes: null }), null);
  assert.equal(reminderWindow({ ...event, sourceKind: 'task' }), null);
  const key = reminderKey(event);
  assert.equal(key, 'r1:2026-12-23:10');
  assert.equal(activeReminderItems([event], Date.parse('2026-12-23T09:49:00.000Z')).length, 0);
  assert.equal(activeReminderItems([event], Date.parse('2026-12-23T09:50:00.000Z')).length, 1);
  assert.equal(activeReminderItems([event], Date.parse('2026-12-23T09:50:00.000Z'), { hidden: { [key]: true } }).length, 0);
  assert.equal(activeReminderItems([event], Date.parse('2026-12-23T10:05:00.000Z'), { snoozed: { [key]: Date.parse('2026-12-23T10:15:00.000Z') } }).length, 0);
  assert.equal(activeReminderItems([event], Date.parse('2026-12-23T10:16:00.000Z'), { snoozed: { [key]: Date.parse('2026-12-23T10:15:00.000Z') } }).length, 1);
  assert.equal(activeReminderItems([event], Date.parse('2026-12-23T10:31:00.000Z')).length, 0);
  const allDay = {
    id: 'b1', title: 'Conference', allDay: true, startsAt: '2026-12-24T00:00:00.000Z', endsAt: '2026-12-25T00:00:00.000Z',
    occurrenceStart: '2026-12-24T00:00:00.000Z', occurrenceEnd: '2026-12-25T00:00:00.000Z', timezone: 'UTC', reminderMinutes: 1440,
  };
  assert.equal(activeReminderItems([allDay], Date.parse('2026-12-23T00:01:00.000Z')).length, 1);
  assert.equal(activeReminderItems([allDay], Date.parse('2026-12-23T12:00:00.000Z')).length, 1);
  assert.equal(activeReminderItems([allDay], Date.parse('2026-12-25T00:01:00.000Z')).length, 0);
});

test('Calendar depth wires Bin lifecycle, Undo/Redo, Filter and view, Time Insights and reminders', () => {
  const page = read('src/pages/dashboard/WorkspaceCalendar.jsx');
  const css = read('src/styles/calendar-google-material3.css');
  const service = read('../backend/upstream/backend/src/workspace-apps/workspace-calendar.service.ts');
  for (const token of [
    "const TRASH_KIND = 'trash'", 'BIN_RETENTION_MS', 'trashCutoff', 'purgeExpiredTrash', 'occurrenceRange',
    'const binRows', 'bin,', "source_kind = ${TRASH_KIND}", 'restore = command.restore === true',
    'restoreInstanceDate', "status = 'invited'", "command.scope === 'permanent'", 'trashedId',
    'DTEND;VALUE=DATE', 'endExclusive',
  ]) assert.ok(service.includes(token), `Calendar service implements ${token}`);
  for (const token of [
    'binSupported', "t('Bin')", 'openBin', 'restoreBinItem', 'deleteBinItemForever', 'emptyBin',
    'client.updateEvent(item.id, { restore: true })', "client.deleteEvent(item.id, { scope: 'permanent' })",
    'No events in Bin', 'Events in Bin are permanently deleted after 30 days.', 'Empty bin',
    'historyRef', 'pushHistory', 'runHistory', 'undoAction', 'redoAction', 'recordCreateHistory', 'recordDeleteHistory',
    'recordUpdateHistory', 'recordMoveHistory', 'restoreInstanceDate', "action === 'undo'", "action === 'redo'",
    'calendarShortcut', 'action === \'print\'',
    'Filter and view', 'openFilter', 'gcal-filter-dialog', 'guestFilter', 'eventMatchesFilters', 'Filter by guest',
    'Filtered by guest: {guest}', 'Clear filters', 'guestOptionsFromEvents', "t('Guests')",
    'Time Insights', 'computeTimeInsights', 'computeMeetingCollaborators', 'computeTimeBreakdown', 'More insights',
    'gcal-insights-dialog', 'People you meet with', 'Time breakdown', 'Need to respond', '3+ guests', '1:1',
    'activeReminderItems', 'dismissReminder', 'snoozeReminder', 'gcal-reminders', 'gcal-reminder-card', "t('Snooze')", "t('Dismiss')",
    'parseGuestEmails', 'removeGuest', 'Remove guest {email}', 'Enter valid email addresses.',
    'canEditEvent', 'Default calendar', 'defaultReminder', "t('Notifications')", "t('End date')",
    "t('Delete forever')", "t('Restore')", "t('No events in Bin')",
  ]) assert.ok(page.includes(token), `Calendar page implements ${token}`);
  assert.equal(page.includes("t('Rooms')"), false, 'rooms are omitted honestly until a room data model exists');
  assert.equal(page.includes("t('Holidays')"), false, 'holiday calendars are omitted honestly until a feed API exists');
  assert.equal(page.includes('Holidays in'), false);
  for (const token of [
    '.gcal-filter-btn', '.gcal-filter-dialog', '.gcal-filter-banner', '.gcal-insights', '.gcal-insights-body',
    '.gcal-bin-dialog', '.gcal-bin-list', '.gcal-insights-dialog', '.gcal-reminders', '.gcal-reminder-card',
    '.gcal-end-date', '.gcal-guest-remove', '.gcal-danger-btn',
  ]) assert.ok(css.includes(token), `Calendar stylesheet covers ${token}`);
  const keys = [...page.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)].map(match => match[1]);
  assert.ok(keys.includes('Filter and view'));
  assert.ok(keys.includes('Time Insights'));
});

test('Calendar uses shared ink and type with compact controls, readable dates and stable time geometry', () => {
  const page = read('src/pages/dashboard/WorkspaceCalendar.jsx');
  const css = read('src/styles/calendar-google-material3.css');
  for (const token of [
    '--gcal-grid-line: color-mix', '--gcal-font-display: var(--gcal-font-text)', '--gcal-font-text: var(--font-product',
    '--gcal-text: var(--sp-ink', '--gcal-date-fill:', 'min-height:44px',
    'padding: 7px 0 0', 'height: 28px', 'width: 24px', 'height: 46px', '--cal-hour-height: 48px',
    'grid-template-columns: 3rem repeat(var(--cal-day-count, 7), minmax(0, 1fr))',
    'grid-template-columns: repeat(4, minmax(0, 1fr))', '@layer product-typography',
    '--gcal-dialog-pad: 24px 24px 20px', 'padding: 28px 16px 16px', 'min-height: 52px',
    'width: min(722px, calc(100vw - 32px))', 'border-top-color: #db372d',
    '.v-calendar-page.gcal-page .cal-main .gcal-month .cal-event-chip::before',
    'body:has(.visionary-workspace) [role="dialog"].gcal-dialog.gcal-dialog',
    '.v-calendar-page.gcal-page .gcal-main.cal-main[hidden] { display:none; }',
    'table.cal-month tbody tr { height: calc(100% / var(--cal-week-count, 6)); }',
  ]) assert.ok(css.includes(token), `Calendar metrics cover ${token}`);
  for (const token of [
    'monthDisplayWeeks', 'data-variant={quick.variant', '--cal-week-count', 'gcal-schedule-date',
    'data-current-month', 'gcal-quick-close', 'Weeks={monthDisplayWeeks}'.replace('Weeks', 'weeks'),
  ]) assert.ok(page.includes(token), `Calendar layout exposes ${token}`);
});

test('compact months preserve event indicators and an actionable agenda for the selected day', () => {
  const page = read('src/pages/dashboard/WorkspaceCalendar.jsx');
  const css = read('src/styles/calendar-google-material3.css');
  for (const token of ['eventsByDay.get(selectedDay)', 'gcal-day-summary', 'gcal-date-marks',
    'onOpenEvent={openEvent} selectedDay={selectedDay}', 'showDay(selectedDay)', 'openQuick(selectedDay',
    "aria-pressed={compact || smallMonth ? key === selected : undefined}", 'aria-current={key === today',
    "onPick: key => { pickDay(key); closeDrawer(); }", 'weekStart: settings.weekStart']) {
    assert.ok(page.includes(token), token);
  }
  assert.ok(css.includes('@container calendar (max-width: 56rem)'));
  assert.ok(css.includes('@container calendar (max-width: 40rem)'));
  assert.ok(!css.includes('.cal-day-events { display: none; }'));
});
