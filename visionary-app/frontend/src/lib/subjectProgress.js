// Practice is a count of answered questions in the current round. It says
// nothing about correctness or mastery. An incomplete catalogue has no total.
export function practiceIndex(pages, edition) {
  const subjects = new Map(), topics = new Map();
  if (!edition || !pages?.length || pages.at(-1).nextCursor !== null) return null;
  for (const page of pages) {
    if (page.edition !== edition) return null;
    for (const track of page.tracks) {
      if (topics.has(track.topicId)) return null;
      const { subjectId, total, round = 0 } = track;
      const group = subjects.get(subjectId) || { value: 0, max: 0 };
      group.value += round;
      group.max += total;
      subjects.set(subjectId, group);
      topics.set(track.topicId, { value: round, max: total });
    }
  }
  return { subjects, topics };
}

// Only the current and three most recent saved places are available. Resolve
// the most recent chapter in each represented book against the same edition.
export function recentBooks(place) {
  const books = new Map();
  for (const item of [place?.progress, ...(place?.previous ?? [])]) {
    const [subject, book, chapter] = item?.trail ?? [];
    if (chapter && !books.has(subject.id)) books.set(subject.id, { subject, book, chapter });
  }
  return [...books.values()];
}

// Keep Learn and search in curriculum order. Only Home brings back subjects
// the student has actually worked on, in order of their saved places.
export function homeSubjects(subjects, place, practice) {
  const remaining = new Map(subjects.map(item => [item.id, item]));
  const preview = [];
  function include(id) {
    const item = remaining.get(id);
    if (!item || preview.length >= 4) return;
    preview.push(item);
    remaining.delete(id);
  }
  for (const { subject } of recentBooks(place)) include(subject.id);
  for (const item of subjects) {
    const track = practice?.subjects.get(item.id);
    if (track?.value > 0 && track.value < track.max) include(item.id);
  }
  for (const item of subjects) if (item.preferred) include(item.id);
  for (const item of subjects) include(item.id);
  return preview;
}

export function chapterPosition(saved, outline, edition) {
  if (!edition || outline?.release?.manifestDigest !== edition || outline.node?.kind !== 'book' ||
    outline.node.id !== saved.book.id || outline.trail[0].id !== saved.subject.id) return null;
  const index = outline.children.findIndex(row => row.id === saved.chapter.id);
  return index < 0 ? null : { value: index + 1, max: outline.children.length };
}

// Source-only lessons expose Understand, Practice and Build. This is the
// position of the saved view, never a count of completed tasks.
export function studyPosition(saved, catalogueAvailable) {
  if (!catalogueAvailable) return null;
  const steps = ['explain', 'practice', 'build'];
  const value = saved ? steps.indexOf(saved.step) + 1 : 0;
  return saved && !value ? null : { value, max: steps.length };
}
