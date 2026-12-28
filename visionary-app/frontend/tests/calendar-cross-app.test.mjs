import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarLinkDay, calendarTarget, matchesCalendarTarget } from '../src/lib/calendarFormat.js';
import { noteCalendarHref, normalizeNote } from '../src/lib/noteFormat.js';

const id = 'a45f82b8-1995-4855-91d1-f2e7c00b5c30';
const zone = 'America/Los_Angeles';
const start = '2026-12-25T02:00:00.000Z';
const targetFor = (fields, timezone = zone) => calendarTarget(new URLSearchParams(fields), timezone);

test('Calendar keeps a civil date stable and converts an explicit instant to the calendar timezone', () => {
  assert.equal(calendarLinkDay('2026-12-25', zone), '2026-12-25');
  assert.equal(calendarLinkDay(start, zone), '2026-12-24');
  assert.equal(calendarLinkDay(start, 'Asia/Kolkata'), '2026-12-25');
  assert.equal(calendarLinkDay('2024-02-29', zone), '2024-02-29');
  for (const date of ['2026-02-29', '2026-12-25T02:00', '2026-12-25bad', '', null]) {
    assert.equal(targetFor({ event: id, date }), null);
  }
  assert.equal(targetFor({ event: '-'.repeat(36), date: start }), null);
});

test('changing a reminder does not move the Calendar occurrence linked to a note', () => {
  const note = normalizeNote({ linkedEventId: id, linkedEventStartsAt: start, eventDate: '2026-12-25' });
  for (const reminderAt of ['2027-01-15T13:10:00Z', null]) {
    const link = new URL(noteCalendarHref(normalizeNote({ ...note, reminderAt })), 'https://example.org');
    const target = calendarTarget(link.searchParams, zone);
    assert.deepEqual(target, { id, day: '2026-12-24', kind: 'event' });
    const occurrence = { id: 'instance', seriesId: id, startsAt: '2026-11-11T01:00:00Z', occurrenceStart: start };
    assert.ok(matchesCalendarTarget(occurrence, target, zone));
    assert.equal(matchesCalendarTarget({ ...occurrence, occurrenceStart: '2026-12-26T02:00:00Z' }, target, zone), false);
  }
});

test('Calendar isolates task IDs from meeting projections and regular events', () => {
  const event = targetFor({ event: id, date: start });
  const task = targetFor({ task: id, date: start });
  const meeting = { sourceKind: 'meeting', meetingId: id, startsAt: start };
  const due = { sourceKind: 'task', sourceId: id, startsAt: start };
  assert.ok(matchesCalendarTarget(meeting, event, zone));
  assert.ok(matchesCalendarTarget(due, task, zone));
  assert.equal(matchesCalendarTarget(meeting, task, zone), false);
  assert.equal(matchesCalendarTarget(due, event, zone), false);
  assert.equal(matchesCalendarTarget({ ...due, sourceId: 'another' }, task, zone), false);
});
