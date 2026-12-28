const placeholders = { chapter: 'Chapter 1', topic: 'Topic 1', concept: 'Concept 1' };
const reference = /^[A-Za-z0-9:._~-]{1,180}$/;
type Labels = { chapter: string; topic: string; concept: string };
type Selection = { board: string; classLevel: string; subject: string };
export type DeviceCurriculumDraft = { id: string; selection: Selection; labels: Labels; recordedAt: string; mappedConcept?: string };

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const text = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && Boolean(value.trim()) && value === value.trim() && value.length <= limit &&
  !/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(value);
const same = (actual: unknown, expected: unknown): boolean => {
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length && expected.every((value, index) => same(actual[index], value));
  }
  const left = record(actual);
  const right = record(expected);
  if (!left || !right) return actual === expected;
  return Object.keys(left).length === Object.keys(right).length &&
    Object.entries(right).every(([key, value]) => Object.hasOwn(left, key) && same(left[key], value));
};

export function earlierOutlineId(selection: Selection) {
  // Match the ID assigned when the previous Learn repository created the outline.
  let hash = 14695981039346656037n;
  for (const byte of new TextEncoder().encode(JSON.stringify(selection))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1099511628211n);
  }
  return 'provisional:' + hash.toString(16).padStart(16, '0');
}

export function curriculumGraphId(value: unknown) {
  return record(record(value)?.syllabus)?.id;
}

export function reviewCurriculumGraph(value: unknown, uid: string, gaps: readonly unknown[], aliases: Record<string, unknown>):
  'cache' | DeviceCurriculumDraft | null {
  const graph = record(value);
  const syllabus = record(graph?.syllabus);
  if (!graph || !syllabus || typeof syllabus.id !== 'string') return null;
  const { id, status, board, classLevel, subject, provenance } = syllabus;
  if (status === 'sample' && ['sample:math', 'sample:library', 'sample:professional'].includes(id)) return 'cache';
  const source = record(provenance);
  if (status === 'official' && !id.startsWith('provisional:') && source &&
      [source.provider, source.sourceId, source.version].every(value => typeof value === 'string' && value.trim())) return 'cache';
  if (status !== 'provisional' || !text(board, 100) || !text(classLevel, 100) || !text(subject, 100)) return null;
  const selection = { board, classLevel, subject };
  if (id !== earlierOutlineId(selection)) return null;
  const chapter = record(Array.isArray(syllabus.chapters) ? syllabus.chapters[0] : undefined)?.title;
  const topic = record(Array.isArray(graph.topics) ? graph.topics[0] : undefined)?.title;
  const concept = record(Array.isArray(graph.concepts) ? graph.concepts[0] : undefined)?.title;
  if (!text(chapter, 120) || !text(topic, 120) || !text(concept, 120)) return null;
  const labels = { chapter, topic, concept };
  const bookId = id + ':textbook';
  const chapterId = id + ':chapter:1';
  const topicId = id + ':topic:1';
  const conceptId = id + ':concept:1';
  if (!same(graph, {
    syllabus: { ...selection, id, status, availableLocales: [],
      textbooks: [{ id: bookId, title: 'Your learning outline', chapterIds: [chapterId] }],
      chapters: [{ id: chapterId, textbookId: bookId, title: chapter, topicIds: [topicId], status }] },
    topics: [{ id: topicId, chapterId, title: topic, conceptIds: [conceptId], status }],
    concepts: [{ id: conceptId, topicId, title: concept, prerequisiteIds: [], status, representations: [], availableLocales: [] }],
  })) return null;
  const mappedConcept = Object.hasOwn(aliases, conceptId) ? aliases[conceptId] : undefined;
  if (mappedConcept !== undefined && (typeof mappedConcept !== 'string' || !reference.test(mappedConcept) ||
      mappedConcept.startsWith('provisional:') || Object.values(aliases).filter(value => value === mappedConcept).length !== 1)) return null;
  const contexts = gaps.map(record).filter(gap => gap?.syllabusId === id);
  if (contexts.length !== 1) return null;
  const context = contexts[0];
  if (!context || context.user_id !== uid || context.board !== board || context.classLevel !== classLevel || context.subject !== subject) return null;
  const recordedAt = context.timestamp;
  if (typeof recordedAt !== 'string' || recordedAt.length !== 24 || !Number.isFinite(Date.parse(recordedAt)) ||
      new Date(recordedAt).toISOString() !== recordedAt) return null;
  if (!mappedConcept && chapter === placeholders.chapter && topic === placeholders.topic && concept === placeholders.concept) return 'cache';
  return { id, selection, labels, recordedAt, ...(typeof mappedConcept === 'string' && { mappedConcept }) };
}
