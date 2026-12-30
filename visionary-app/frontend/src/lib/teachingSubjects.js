import { sameCurriculum, validCurriculumMaterial } from '../services/classroomCurriculum.js';

export const denied = error => [401, 403, 409].includes(error?.status) || error?.code === 'workspace_unavailable';
const clean = text => typeof text === 'string' ? text.trim() : '';
const topicKey = ref => JSON.stringify([ref.releaseId, ref.topicId]);

export function lessonRetryAt({ classes, insights, rows }, lessons, links, data) {
  return Math.max(data?.retryAt || 0, ...[classes, insights, lessons, links, ...rows].map(q => q?.error?.retryAt || 0));
}

export function lessonRecovery(home, lessons, links, data) {
  const retryAt = lessonRetryAt(home, lessons, links, data);
  const failed = [];
  if (home.failed || home.insights.isError) failed.push(home);
  if (lessons.isError || data?.failed) failed.push(lessons);
  if (links && (links.isError || data?.failed)) failed.push(links);
  // A partial result is still query data. Keep it visible but do not restart
  // its reads while recovering, even on two activations before React renders.
  const retrying = failed.some(query => query.isFetching || query.refreshing);
  const retry = async () => {
    if (retrying || retryAt > Date.now()) return;
    await Promise.all(failed.map(query => query.refetch({ cancelRefetch: false })));
  };
  return { retryAt, retrying, retry };
}

// Use the verified classroom list for labels. Class counts come from a
// complete detail page or the per-class insight, never a truncated page.
export function teachingClasses(classes, rows, insights) {
  const details = new Map(rows.map(row => [row.classId, row]));
  const totals = new Map(insights.map(row => [row.classId, row.assignments]));
  return classes.flatMap(room => {
    const row = details.get(room.classId);
    if (room.archived || (row?.failed && (denied(row.error) || [400, 404, 410].includes(row.error?.status)))) return [];
    const detail = !row?.failed && row?.detail;
    const complete = detail && detail.nextAfter === null;
    const published = (detail?.assignments || []).filter(item => item.version !== null);
    const assignmentCount = complete ? detail.assignments.length : totals.get(room.classId) ?? null;
    return [{
      classId: room.classId, className: clean(room.name), title: clean(room.subject), assignmentCount,
      publishedCount: complete ? published.length : assignmentCount === 0 ? 0 : null,
      published: published.map(item => [item.assignmentId, item.version]),
    }];
  });
}

// The library and preparation lists use opaque ID cursors, not dates.
// Keep these extra reads bounded. The summary explicitly reports any
// remaining pages and never treats the sample as a syllabus denominator.
export async function readTeachingLinks(client, { rooms, classAfter, preparations }, signal) {
  const extra = [], links = [], removed = new Set();
  let partial = false, failed = false, retryAt = 0, revoked = null;
  async function read(load) {
    signal.throwIfAborted();
    if (revoked) throw revoked;
    if (retryAt > Date.now()) return null;
    try {
      const page = await load();
      signal.throwIfAborted();
      return page;
    } catch (error) {
      signal.throwIfAborted();
      if (denied(error)) { revoked = error; throw error; }
      retryAt = Math.max(retryAt, error?.retryAt || (error?.status === 429 ? Date.now() + 30_000 : 0));
      partial = failed = true;
      return null;
    }
  }
  async function pages(after, max, load, visit) {
    const seen = new Set();
    while (after && seen.size < max && !seen.has(after)) {
      seen.add(after);
      const page = await read(() => load(after));
      if (!page) return;
      visit(page);
      after = page.nextAfter;
    }
    if (after) partial = true;
  }
  const drafts = new Map();
  const addDrafts = page => {
    for (const item of page.items) drafts.set(item.id, item);
  };
  if (preparations) addDrafts(preparations);
  await Promise.all([
    pages(classAfter, 9, after => client.list(after, signal),
      page => extra.push(...teachingClasses(page.items, [], []))),
    pages(preparations?.nextAfter, 2, after => client.preparations(after, signal), addDrafts),
  ]);

  function link(material, classId, draft) {
    if (!material) return;
    if (material.status !== 'ready' || !validCurriculumMaterial(material)) { partial = true; return; }
    const { release, topic, reference } = material;
    links.push({ release, title: topic.subject, reference, classId,
      ...(draft && { draftId: draft.id, updatedAt: draft.updatedAt }) });
  }
  const recent = [...drafts.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const published = rooms.filter(room => room.published.length);
  if (recent.length > 4 || published.length > 4 || rooms.some(room => room.publishedCount === null) ||
      extra.length) partial = true;
  const jobs = recent.slice(0, 4).map(row => async () => {
    const page = await read(() => client.preparation(row.id, signal));
    if (!page) return;
    if (page.id !== row.id || page.draft.revision !== row.revision || page.draft.updatedAt !== row.updatedAt ||
        !sameCurriculum(page.draft.value.curriculum, page.curriculum?.reference ?? null)) {
      partial = failed = true;
      return;
    }
    link(page.curriculum, null, row);
  });
  for (const room of published.slice(0, 4)) jobs.push(async () => {
    const versions = new Map(room.published);
    const load = async after => {
      try { return await client.classLibrary(room.classId, after, signal); }
      catch (error) {
        if ([404, 410].includes(error?.status)) removed.add(room.classId);
        throw error;
      }
    };
    const accept = page => {
      for (const item of page.items) {
        if (page.classId === room.classId && versions.get(item.assignmentId) === item.version) link(item.curriculum, room.classId);
        else partial = true;
      }
    };
    const first = await read(() => load(null));
    if (!first) return;
    accept(first);
    await pages(first.nextAfter, 1, load, accept);
  });
  async function worker() {
    while (jobs.length) await jobs.shift()();
  }
  await Promise.all([worker(), worker()]);
  return { extra, removed: [...removed], links, partial, failed, retryAt };
}

export function teachingSubjects(rooms, preferences, { extra = [], links = [], removed = [] } = {}) {
  const drafts = new Map(), dates = new Map();
  const subjects = [], topics = new Map(), groups = new Map(), covered = new Set(), titles = new Set();
  const classes = new Map([...extra, ...rooms].filter(room => !removed.includes(room.classId)).map(room => [room.classId, room]));
  const empty = { release: null, classId: null, topicCount: 0, assignedCount: 0, assignmentCount: null, publishedCount: null };
  // Resolve status by release and topic identity, independent of read order.
  for (const { release, title, reference, classId, draftId, updatedAt } of links) {
    if (classId && !classes.has(classId)) continue;
    const id = topicKey(reference);
    // Details can finish in either order. Reopen the most recently edited
    // draft for this exact topic, independent of the response order.
    if (draftId && (!drafts.has(id) || updatedAt > dates.get(id) ||
        (updatedAt === dates.get(id) && draftId < drafts.get(id)))) {
      drafts.set(id, draftId);
      dates.set(id, updatedAt);
    }
    const key = JSON.stringify([release.id, title]);
    if (classId && classes.get(classId).title === title) covered.add(classId);
    if (topics.has(id) && (!classId || topics.get(id) === 'assigned')) continue;
    if (!groups.has(key)) groups.set(key, { ...empty, key, title, release, firstTopicId: reference.topicId });
    const subject = groups.get(key);
    if (!topics.has(id)) subject.topicCount++;
    if (classId) subject.assignedCount++;
    topics.set(id, classId ? 'assigned' : 'draft');
    titles.add(title);
  }
  // A draft without an assignment is a useful next step. Use the latest
  // verified edit to break ties, independently of request completion order.
  const byEdit = new Map();
  for (const { release, title, reference, updatedAt } of links) {
    if (!updatedAt || topics.get(topicKey(reference)) !== 'draft') continue;
    const key = JSON.stringify([release.id, title]);
    if (!byEdit.has(key) || updatedAt > byEdit.get(key)) byEdit.set(key, updatedAt);
  }
  subjects.push(...[...groups.values()].sort((a, b) =>
    (byEdit.get(b.key) || '').localeCompare(byEdit.get(a.key) || '') || a.key.localeCompare(b.key)));
  for (const { classId, className, title, assignmentCount, publishedCount } of classes.values()) {
    if (!title || covered.has(classId)) continue;
    subjects.push({ ...empty, key: JSON.stringify(['class', classId]), title, classId, className, assignmentCount, publishedCount });
    titles.add(title);
  }
  for (const title of preferences.map(clean)) {
    if (!title || titles.has(title)) continue;
    subjects.push({ ...empty, key: JSON.stringify(['profile', title]), title });
    titles.add(title);
  }
  return { subjects, topics, drafts };
}
