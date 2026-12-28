import { localDateKeyInZone, localDateTimeToUtc, localTimeKeyInZone } from './calendarFormat.js';

function deadline({ dueDate, dueTime }) {
  if (!dueDate) return Number.MAX_SAFE_INTEGER;
  if (typeof dueTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d .+$/.test(dueTime)) {
    try {
      const time = dueTime.slice(0, 5);
      const zone = dueTime.slice(6);
      const instant = localDateTimeToUtc(dueDate, time, zone);
      // A skipped wall time has no instant. Keep the date instead of moving the deadline.
      if (localDateKeyInZone(instant, zone) === dueDate && localTimeKeyInZone(instant, zone) === time) {
        return instant.getTime();
      }
    } catch {
      // An unfamiliar time zone on an older device still has a usable calendar date.
    }
  }
  // Date-only work sorts at the end of its calendar day on every device.
  return Date.parse(dueDate + 'T23:59:59.999Z');
}

export function sortByDeadline(items) {
  // Resolve each zone once per row, before sorting the collected results.
  const times = new Map(items.map(item => [item, deadline(item)]));
  return items.sort((a, b) => times.get(a) - times.get(b));
}

// Due dates are calendar days. UTC arithmetic keeps a selected date stable
// across time zones and daylight-saving changes.
export function calendarWeek(today, offset) {
  const date = new Date(today + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - date.getUTCDay() + offset * 7);
  return Array.from({ length: 7 }, (_, i) => new Date(date.getTime() + i * 86400000).toISOString().slice(0, 10));
}

export async function collect(signal, read, key, after = null) {
  const result = [];
  const cursors = new Set(after ? [after] : []);
  do {
    signal.throwIfAborted();
    const page = await read(after);
    result.push(...page[key]);
    after = page.nextAfter;
    if (cursors.has(after)) throw Error('Repeated calendar page');
    cursors.add(after);
  } while (after);
  return result;
}

export async function teacherCalendar(client, signal) {
  const rooms = await collect(signal, after => client.list(after, signal), 'items');
  const work = [];
  const classes = [];
  for (const { classId, name } of rooms) {
    const assignments = await collect(signal, after => client.detail(classId, after, signal), 'assignments');
    classes.push({ classId, name });
    for (const item of assignments) {
      if (item.version && item.dueDate) work.push({ ...item, name, classId });
    }
  }
  return { classes, work: sortByDeadline(work) };
}
