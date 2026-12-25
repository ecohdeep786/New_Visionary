import { cacheCalendarZones, readCalendarZones } from '../src/services/continuityCache.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EVENT_COLORS, REMINDER_OPTIONS, addWorldZone, availableWorldZones, dayDelta, duplicatePayload, eventColorLabel, eventMatchesSearch, normalizeStoredZones,
  removeWorldZone, shiftIsoDays, worldClockText,
} from '../src/lib/calendarFormat.js';

test('calendar event colors and reminder options are bounded and labeled', () => {
  assert.equal(EVENT_COLORS.length, 24);
  assert.equal(new Set(EVENT_COLORS.map(color => color.label)).size, 24);
  assert.equal(eventColorLabel('#8B5CF6'), 'Purple');
  assert.equal(eventColorLabel('#000000'), '');
  assert.ok(REMINDER_OPTIONS.some(item => item.value === '10' && item.label === '10 minutes before'));
  assert.ok(REMINDER_OPTIONS.some(item => item.value === '1440' && item.label === '1 day before'));
  assert.ok(REMINDER_OPTIONS.some(item => item.value === '' && item.label === 'No reminder'));
});

test('world clocks add, remove and normalize stored time zones', () => {
  assert.deepEqual(normalizeStoredZones('not json'), []);
  assert.deepEqual(normalizeStoredZones(JSON.stringify(['Europe/London', 'Europe/London', 'Invalid/Zone', 'UTC'])), ['Europe/London', 'UTC']);
  let zones = addWorldZone([], 'Europe/London');
  assert.deepEqual(zones, ['Europe/London']);
  zones = addWorldZone(zones, 'Europe/London');
  assert.deepEqual(zones, ['Europe/London']);
  zones = addWorldZone(zones, 'Invalid/Zone');
  assert.deepEqual(zones, ['Europe/London']);
  zones = addWorldZone(zones, 'Asia/Kolkata');
  assert.deepEqual(zones, ['Europe/London', 'Asia/Kolkata']);
  assert.deepEqual(availableWorldZones('UTC', zones).includes('Europe/London'), false);
  assert.deepEqual(availableWorldZones('UTC', zones).includes('UTC'), false);
  assert.deepEqual(removeWorldZone(zones, 'Europe/London'), ['Asia/Kolkata']);
  assert.ok(worldClockText(new Date('2026-12-21T10:00:00Z'), 'UTC', 'en').includes(':'));
});

test('moving and duplicating events preserves time durations and strips instance scope', () => {
  assert.equal(dayDelta('2026-12-21', '2026-12-24'), 3);
  assert.equal(dayDelta('2026-12-24', '2026-12-21'), -3);
  assert.equal(dayDelta('bad', '2026-12-21'), 0);
  const start = '2026-12-21T10:00:00.000Z', end = '2026-12-21T11:00:00.000Z';
  assert.equal(shiftIsoDays(start, 2), '2026-12-23T10:00:00.000Z');
  assert.equal(shiftIsoDays(end, 2), '2026-12-23T11:00:00.000Z');
  const copy = duplicatePayload({ title: 'Physics lesson', startsAt: start, endsAt: end, scope: 'instance', instanceDate: '2026-12-21', color: '#8b5cf6' }, 'copy');
  assert.equal(copy.title, 'Physics lesson copy');
  assert.equal(copy.scope, undefined);
  assert.equal(copy.instanceDate, undefined);
  assert.equal(copy.color, '#8b5cf6');
});

test('calendar search checks title, description and location', () => {
  const event = { title: 'Physics lesson', description: 'Revise field lines', location: 'Room 4' };
  assert.equal(eventMatchesSearch(event, 'physics'), true);
  assert.equal(eventMatchesSearch(event, 'field'), true);
  assert.equal(eventMatchesSearch(event, 'room 4'), true);
  assert.equal(eventMatchesSearch(event, 'chemistry'), false);
  assert.equal(eventMatchesSearch(event, '   '), true);
});

test('world clocks keep only supported display zones and tolerate disabled device storage', () => {
  const before = globalThis.window;
  try {
    const values = new Map([['visionary-calendar-zones', '["UTC","UTC","unsupported"]']]);
    globalThis.window = { localStorage: {
      getItem: name => values.get(name), setItem: (name, value) => values.set(name, value),
    } };
    assert.deepEqual(readCalendarZones(), ['UTC']);
    assert.equal(cacheCalendarZones(['Europe/London', 'private', { title: 'event' }]), true);
    assert.deepEqual([...values], [['visionary-calendar-zones', '["Europe/London"]']]);
    globalThis.window = { get localStorage() { throw new Error('blocked'); } };
    assert.deepEqual(readCalendarZones(), []);
    assert.equal(cacheCalendarZones(['UTC']), false);
  } finally {
    if (before === undefined) delete globalThis.window;
    else globalThis.window = before;
  }
});
