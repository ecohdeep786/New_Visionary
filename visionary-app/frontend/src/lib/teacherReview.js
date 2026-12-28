import { collect } from './teacherCalendar.js';

export function insightDestination({ pendingReviews, learners, assignments }) {
  if (pendingReviews > 0) return 'review';
  return learners > 0 && assignments > 0 ? 'gradebook' : null;
}

// Do not replace existing grades, a partial page, a saved filter or a conflict
// with a first-use prompt, even if the class no longer has active students.
export function gradebookStart({ rows, after, filters, preference, conflict, learnerCount, options, optionAfter }) {
  if (rows.length || after || conflict || filters.assignmentId || filters.status !== 'all' ||
      preference.assignmentId || preference.status !== 'all') return null;
  if (learnerCount === 0) return 'invite';
  return !options.length && !optionAfter ? 'assign' : null;
}

// Older classrooms expose released reviews in Gradebook, without a Reviewed
// filter on the submission inbox. Both readers enforce the teacher's scope.
export async function reviewGroups(client, room, reviewed, signal) {
  const id = room.classId;
  const rows = reviewed
    ? await collect(signal, after => client.gradebook(id, after, signal, { status: 'all', assignmentId: null }), 'items')
    : await collect(signal, after => client.reviewQueue(id, { after, reviewed: false }, signal), 'items');
  const groups = new Map();
  const seen = new Set();
  for (const item of rows) {
    if (seen.has(item.submissionId) || (reviewed && !['graded', 'returned'].includes(item.state))) continue;
    seen.add(item.submissionId);
    if (!groups.has(item.assignmentId)) groups.set(item.assignmentId, {
      assignmentId: item.assignmentId, title: item.title, items: [],
    });
    groups.get(item.assignmentId).items.push(item);
  }
  return [...groups.values()];
}

export function filterAssignments(items, query, topic, locale) {
  const normalize = value => value.normalize('NFC').toLocaleLowerCase(locale);
  const text = normalize(query.trim());
  return items.filter(item => (!topic || item.topic === topic) &&
    (!text || normalize(item.title ?? '').includes(text) || normalize(item.topic || '').includes(text)));
}

// One percentage per released grade. No inferred zeros for ungraded work.
export function gradeSummary(rows) {
  const grades = rows.filter(row => row.state === 'graded' && row.points != null && row.maxPoints > 0);
  return {
    count: grades.length,
    average: grades.length ? grades.reduce((sum, row) => sum + row.points / row.maxPoints, 0) / grades.length : null,
  };
}

// Limit concurrent classroom reads even when the teacher has many classes.
// A failed class must remain visible, never count as an empty inbox.
export async function collectReviews(client, rooms, reviewed, signal) {
  const output = new Array(rooms.length);
  let index = 0;
  async function read() {
    while (index < rooms.length) {
      signal.throwIfAborted();
      const i = index++;
      const room = rooms[i];
      try {
        const groups = await reviewGroups(client, room, reviewed, signal);
        output[i] = { room, groups };
      } catch {
        signal.throwIfAborted();
        output[i] = { room, failed: true };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, rooms.length) }, read));
  signal.throwIfAborted();
  return output.filter(result => result.failed || result.groups.length);
}

// A grade row has no enrollment id. Only the authorized submission queues
// supply it. Never merge people by display name, including on older servers.
export function studentGrades(rows, submissions, locale) {
  const lookup = new Map(submissions.map(item => [item.submissionId, item]));
  const learners = new Map();
  const titles = new Map();
  for (const row of rows) {
    const item = lookup.get(row.submissionId);
    if (!item?.enrollmentId || row.assignmentId !== item.assignmentId ||
        row.revision !== item.revision || row.state !== item.state) return null;
    if (!learners.has(item.enrollmentId)) learners.set(item.enrollmentId, {
      id: item.enrollmentId, name: item.learnerName, work: new Map(),
    });
    const student = learners.get(item.enrollmentId);
    if (student.work.has(row.assignmentId)) return null;
    student.work.set(row.assignmentId, row);
    titles.set(row.assignmentId, row.title);
  }
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  return {
    students: [...learners.values()].sort((a, b) => collator.compare(a.name, b.name)),
    assignments: [...titles].sort((a, b) => collator.compare(a[1], b[1])),
  };
}

export async function gradeIdentities(client, classId, signal) {
  const read = reviewed => collect(signal, after =>
    client.reviewQueue(classId, { reviewed, after }, signal), 'items');
  return (await Promise.all([read(false), read(true)])).flat();
}
