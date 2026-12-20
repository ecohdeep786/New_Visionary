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
  return { classes, work: work.sort((a, b) => a.dueDate.localeCompare(b.dueDate)) };
}
