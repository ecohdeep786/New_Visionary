import { createHash } from 'node:crypto';
import { curriculumClassLevel, curriculumReleaseSelection, curriculumSelectionKey } from './curriculum-selection';
import { normalizePublishedStudy } from './published-study.content';

const ID = /^[a-z0-9][a-z0-9-]{0,179}$/;
const POINT = /^[0-9]+(?:\.[0-9]+){0,3}$/;
const MEDIUM = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const SHA256 = /^[a-f0-9]{64}$/;
const GLOBAL_ID = /^[a-z0-9][a-z0-9-]{0,179}(?::[a-z]+:[a-z0-9][a-z0-9-]{0,179}){2,5}$/;
const MAX_NODES = 100_000;

export class CurriculumBundleError extends Error {
  constructor(message: string) { super(message); this.name = 'CurriculumBundleError'; }
}

function fail(path: string, message: string): never { throw new CurriculumBundleError(`${path}: ${message}`); }
function object(value: unknown, path: string): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(path, 'Expected an object.');
  return value as Record<string, any>;
}
function exact(value: Record<string, any>, keys: string[], path: string) {
  const allowed = new Set(keys);
  for (const key of Object.keys(value)) if (!allowed.has(key)) fail(`${path}.${key}`, 'Unsupported curriculum field.');
}
function text(value: unknown, path: string, maximum = 500): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum) fail(path, `Expected 1–${maximum} characters.`);
  return (value as string).trim();
}
function nullableText(value: unknown, path: string, maximum = 120): string | undefined {
  if (value === null || value === undefined) return undefined;
  return text(value, path, maximum);
}
function identifier(value: unknown, path: string): string {
  const result = text(value, path, 180);
  if (!ID.test(result)) fail(path, 'Use a stable lowercase kebab-case identifier.');
  return result;
}
function position(value: unknown, path: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 10_000) fail(path, 'Expected a bounded sort order.');
  return value as number;
}
function list(value: unknown, path: string, maximum: number): any[] {
  if (!Array.isArray(value) || value.length > maximum) fail(path, `Expected an array with at most ${maximum} entries.`);
  return value;
}
function uniquePositions(rows: any[], path: string) {
  const positions = rows.map(row => row.sortOrder);
  if (new Set(positions).size !== positions.length) fail(path, 'Sort order must be unambiguous.');
}
function pointNumber(value: unknown, path: string): string {
  const result = text(value, path, 40);
  if (!POINT.test(result)) fail(path, 'Use a positional outline reference such as 2.1; this is not an official assessment identifier.');
  return result;
}
function canonical(value: any): any {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
export function curriculumDigest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}
export function curriculumReleaseVersionCompare(left: { academicYear: string; revision: number }, right: { academicYear: string; revision: number }): number {
  return left.academicYear.localeCompare(right.academicYear, 'en', { numeric: true }) || left.revision - right.revision;
}
function globalId(releaseId: string, kind: string, ...ids: string[]): string {
  const value = [releaseId, ...ids.flatMap((id, index) => [[`subject`, `book`, `chapter`, `topic`, `concept`][index], id])].join(':');
  if (value.length > 600) fail(releaseId, 'A curriculum node identifier is too long.');
  return value;
}
function verifiedDate(value: unknown, path: string, now: Date): string {
  const result = text(value, path, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result)) fail(path, 'Use an ISO verification date.');
  const date = new Date(`${result}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== result) fail(path, 'Invalid verification date.');
  const oldest = new Date(now);
  oldest.setUTCFullYear(oldest.getUTCFullYear() - 1);
  if (date > now || date < oldest) fail(path, 'Official sources must be verified within the previous 12 months.');
  return result;
}
function normalizeConcept(input: unknown, path: string, ids: string[]) {
  const row = object(input, path);
  exact(row, ['id', 'title', 'pointNumber', 'sortOrder', 'prerequisiteIds'], path);
  const id = identifier(row.id, `${path}.id`);
  ids.push(id);
  const prerequisites = list(row.prerequisiteIds ?? [], `${path}.prerequisiteIds`, 100).map((value, index) => {
    const prerequisite = text(value, `${path}.prerequisiteIds.${index}`, 600);
    if (!GLOBAL_ID.test(prerequisite)) fail(`${path}.prerequisiteIds.${index}`, 'Use a complete curriculum concept identifier.');
    return prerequisite;
  });
  if (new Set(prerequisites).size !== prerequisites.length) fail(`${path}.prerequisiteIds`, 'Duplicate prerequisite.');
  return { ...row, id, title: text(row.title, `${path}.title`, 2000), pointNumber: pointNumber(row.pointNumber, `${path}.pointNumber`), sortOrder: position(row.sortOrder, `${path}.sortOrder`), prerequisiteIds: prerequisites };
}
function normalizeTopic(input: unknown, path: string, ids: string[]) {
  const row = object(input, path);
  exact(row, ['id', 'title', 'pointNumber', 'sortOrder', 'concepts', 'study'], path);
  const id = identifier(row.id, `${path}.id`);
  ids.push(id);
  const concepts = list(row.concepts, `${path}.concepts`, 1000).map((item, index) => normalizeConcept(item, `${path}.concepts.${index}`, ids));
  uniquePositions(concepts, `${path}.concepts`);
  let study;
  if (row.study !== undefined) {
    try { study = normalizePublishedStudy(row.study); }
    catch (error) { return fail(`${path}.study`, (error as Error).message); }
  }
  return { ...row, id, title: text(row.title, `${path}.title`, 2000), pointNumber: pointNumber(row.pointNumber, `${path}.pointNumber`),
    sortOrder: position(row.sortOrder, `${path}.sortOrder`), concepts, ...(study ? { study } : {}) };
}
function normalizeChapter(input: unknown, path: string, ids: string[]) {
  const row = object(input, path);
  exact(row, ['id', 'title', 'sourceSection', 'sortOrder', 'topics'], path);
  const id = identifier(row.id, `${path}.id`);
  ids.push(id);
  const topics = list(row.topics, `${path}.topics`, 500).map((item, index) => normalizeTopic(item, `${path}.topics.${index}`, ids));
  uniquePositions(topics, `${path}.topics`);
  return { ...row, id, title: text(row.title, `${path}.title`, 500), sourceSection: nullableText(row.sourceSection, `${path}.sourceSection`, 500), sortOrder: position(row.sortOrder, `${path}.sortOrder`), topics };
}
function normalizeBook(input: unknown, path: string, ids: string[]) {
  const row = object(input, path);
  exact(row, ['id', 'title', 'sortOrder', 'chapters'], path);
  const id = identifier(row.id, `${path}.id`);
  ids.push(id);
  const chapters = list(row.chapters, `${path}.chapters`, 200);
  if (!chapters.length) fail(`${path}.chapters`, 'A published textbook needs at least one official chapter.');
  const normalized = chapters.map((item, index) => normalizeChapter(item, `${path}.chapters.${index}`, ids));
  uniquePositions(normalized, `${path}.chapters`);
  return { ...row, id, title: text(row.title, `${path}.title`, 500), sortOrder: position(row.sortOrder, `${path}.sortOrder`), chapters: normalized };
}
function normalizeSource(input: unknown, path: string, medium: string, now: Date) {
  const row = object(input, path);
  exact(row, ['provider', 'officialUrl', 'kind', 'version', 'verifiedOn', 'sha256', 'medium'], path);
  const officialUrl = text(row.officialUrl, `${path}.officialUrl`, 2000);
  let parsed: URL;
  try { parsed = new URL(officialUrl); } catch { fail(`${path}.officialUrl`, 'Invalid official URL.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) fail(`${path}.officialUrl`, 'Use a public HTTPS official source.');
  const sha256 = text(row.sha256, `${path}.sha256`, 64);
  if (!SHA256.test(sha256)) fail(`${path}.sha256`, 'Use the official document SHA-256.');
  if (row.medium !== medium) fail(`${path}.medium`, 'Source and release mediums must match.');
  const kind = text(row.kind, `${path}.kind`, 40);
  if (!['syllabus', 'textbook', 'exam-notification'].includes(kind)) fail(`${path}.kind`, 'Unsupported source kind.');
  return { ...row, provider: text(row.provider, `${path}.provider`, 120), officialUrl, kind,
    version: text(row.version, `${path}.version`, 200), verifiedOn: verifiedDate(row.verifiedOn, `${path}.verifiedOn`, now), sha256, medium };
}
function normalizeRelease(input: unknown, path: string, now: Date) {
  const row = object(input, path);
  exact(row, ['id', 'kind', 'board', 'state', 'classLevel', 'exam', 'academicYear', 'revision', 'medium', 'status', 'current', 'subjects', 'examRules'], path);
  const id = identifier(row.id, `${path}.id`);
  const kind = text(row.kind, `${path}.kind`, 30);
  if (!['school', 'exam', 'higher_ed', 'professional'].includes(kind)) fail(`${path}.kind`, 'Unsupported learning context.');
  const board = nullableText(row.board, `${path}.board`, 120);
  const state = nullableText(row.state, `${path}.state`, 80);
  const exam = nullableText(row.exam, `${path}.exam`, 80);
  const classLevel = row.classLevel === null || row.classLevel === undefined ? undefined : curriculumClassLevel(row.classLevel);
  if (kind === 'school' && (!board || !classLevel || exam)) fail(path, 'School releases need a board, class and no exam identity.');
  if (kind === 'exam' && !exam) fail(path, 'An exam release needs its exam identity.');
  const medium = text(row.medium, `${path}.medium`, 35);
  if (!MEDIUM.test(medium)) fail(`${path}.medium`, 'Use an ISO language tag.');
  const status = text(row.status, `${path}.status`, 20);
  if (!['candidate', 'published', 'retired'].includes(status)) fail(`${path}.status`, 'Unsupported publication state.');
  if (typeof row.current !== 'boolean' || row.current && status !== 'published') fail(`${path}.current`, 'Only a published release can be current.');
  const revision = row.revision ?? 1;
  if (!Number.isSafeInteger(revision) || revision < 1) fail(`${path}.revision`, 'Revision must be a positive integer.');
  const selectionKey = curriculumSelectionKey(curriculumReleaseSelection({ kind: kind as any, board, state, classLevel, exam, medium }));
  const subjects = list(row.subjects, `${path}.subjects`, 100);
  if (status === 'published' && !subjects.length) fail(`${path}.subjects`, 'A published release needs at least one subject.');
  const ids: string[] = [];
  const normalizedSubjects = subjects.map((value, subjectIndex) => {
    const subjectPath = `${path}.subjects.${subjectIndex}`;
    const subject = object(value, subjectPath);
    exact(subject, ['id', 'name', 'sortOrder', 'source', 'books'], subjectPath);
    const subjectId = identifier(subject.id, `${subjectPath}.id`);
    const source = normalizeSource(subject.source, `${subjectPath}.source`, medium, now);
    const books = list(subject.books, `${subjectPath}.books`, 50);
    if (!books.length) fail(`${subjectPath}.books`, 'A published subject needs a prescribed curriculum book.');
    const normalizedBooks = books.map((book, bookIndex) => normalizeBook(book, `${subjectPath}.books.${bookIndex}`, ids));
    uniquePositions(normalizedBooks, `${subjectPath}.books`);
    return { ...subject, id: subjectId, dbId: globalId(id, 'subject', subjectId), name: text(subject.name, `${subjectPath}.name`, 200),
      sortOrder: position(subject.sortOrder, `${subjectPath}.sortOrder`), source, books: normalizedBooks };
  });
  uniquePositions(normalizedSubjects, `${path}.subjects`);
  const subjectIds = normalizedSubjects.map(subject => subject.id);
  if (new Set(subjectIds).size !== subjectIds.length) fail(`${path}.subjects`, 'Subject IDs must be unique within a release.');
  if (ids.length > MAX_NODES) fail(path, 'Curriculum release exceeds the node budget.');
  if (new Set(ids).size !== ids.length) fail(path, 'Curriculum IDs must be unique within a release.');
  const examRules = list(row.examRules ?? [], `${path}.examRules`, 5000).map((value, index) => {
    const rulePath = `${path}.examRules.${index}`;
    const rule = object(value, rulePath);
    exact(rule, ['conceptId', 'disposition', 'weightage', 'sourceSection'], rulePath);
    const conceptId = text(rule.conceptId, `${rulePath}.conceptId`, 600);
    if (!GLOBAL_ID.test(conceptId)) fail(`${rulePath}.conceptId`, 'Use a complete shared concept identifier.');
    if (!['included', 'excluded', 'advanced'].includes(rule.disposition)) fail(`${rulePath}.disposition`, 'Unsupported exam mapping.');
    if (rule.weightage !== null && rule.weightage !== undefined && (typeof rule.weightage !== 'number' || !Number.isFinite(rule.weightage) || rule.weightage < 0 || rule.weightage > 100)) fail(`${rulePath}.weightage`, 'Weightage must be between 0 and 100.');
    return { ...rule, conceptId, sourceSection: nullableText(rule.sourceSection, `${rulePath}.sourceSection`, 500) };
  });
  const { current: _current, ...manifest } = row;
  const release = { ...row, id, kind, board, state, classLevel, exam, academicYear: text(row.academicYear, `${path}.academicYear`, 80),
    revision, medium, status, current: row.current, selectionKey,
    // Current is a mutable routing pointer, not immutable release content. Keep the
    // previous digest only to migrate already-published bundles without rewriting them.
    manifestDigest: curriculumDigest(manifest), legacyManifestDigest: curriculumDigest(row),
    subjects: normalizedSubjects, examRules };
  // Attach stable global IDs after all local IDs have passed uniqueness checks.
  for (const subject of normalizedSubjects as any[]) {
    for (const book of subject.books as any[]) {
      book.dbId = globalId(id, 'book', subject.id, book.id);
      for (const chapter of book.chapters as any[]) {
        chapter.dbId = globalId(id, 'chapter', subject.id, book.id, chapter.id);
        for (const topic of chapter.topics as any[]) {
          topic.dbId = globalId(id, 'topic', subject.id, book.id, chapter.id, topic.id);
          for (const concept of topic.concepts as any[]) concept.dbId = globalId(id, 'concept', subject.id, book.id, chapter.id, topic.id, concept.id);
        }
      }
    }
  }
  const concepts: any[] = normalizedSubjects.flatMap(subject => subject.books.flatMap(book => book.chapters.flatMap(chapter => chapter.topics.flatMap(topic => topic.concepts))));
  const conceptIds = new Set(concepts.map(concept => concept.dbId));
  for (const concept of concepts) for (const prerequisite of concept.prerequisiteIds) if (!conceptIds.has(prerequisite)) fail(`${path}.prerequisites`, `Unknown concept ${prerequisite}.`);
  const visiting = new Set<string>(), visited = new Set<string>();
  const byId = new Map(concepts.map(concept => [concept.dbId, concept]));
  const visit = (id: string) => {
    if (visiting.has(id)) fail(`${path}.prerequisites`, 'Concept prerequisites must form a DAG.');
    if (visited.has(id)) return;
    visiting.add(id);
    for (const prerequisite of byId.get(id).prerequisiteIds) visit(prerequisite);
    visiting.delete(id); visited.add(id);
  };
  for (const id of conceptIds) visit(id);
  return release;
}

export function normalizeCurriculumBundle(input: unknown, now = new Date()) {
  const bundle = object(input, 'bundle');
  exact(bundle, ['schemaVersion', 'releases'], 'bundle');
  if (bundle.schemaVersion !== 1) fail('bundle.schemaVersion', 'Only curriculum schema version 1 is supported.');
  const releases = list(bundle.releases, 'bundle.releases', 100).map((release, index) => normalizeRelease(release, `bundle.releases.${index}`, now));
  for (const release of releases.filter(row => row.current)) {
    if (releases.some(other => other !== release && other.selectionKey === release.selectionKey && other.current)) {
      fail('bundle.releases', `${release.id}: only one current release is allowed per selection.`);
    }
    if (releases.some(other => other.selectionKey === release.selectionKey && curriculumReleaseVersionCompare(other, release) > 0)) {
      fail('bundle.releases', `${release.id}: a current release cannot be older than another release in the same bundle.`);
    }
  }
  const ids = releases.map(release => release.id), keys = releases.map(release => [release.selectionKey, release.academicYear, release.revision].join('|'));
  if (new Set(ids).size !== ids.length || new Set(keys).size !== keys.length) fail('bundle.releases', 'Release identities and revisions must be unique.');
  return { releases, manifestDigest: curriculumDigest(bundle), counts: {
    releases: releases.length,
    subjects: releases.reduce((sum, release) => sum + release.subjects.length, 0),
    books: releases.reduce((sum, release) => sum + release.subjects.reduce((n, subject) => n + subject.books.length, 0), 0),
    chapters: releases.reduce((sum, release) => sum + release.subjects.reduce((n, subject) => n + subject.books.reduce((m, book) => m + book.chapters.length, 0), 0), 0),
    topics: releases.reduce((sum, release) => sum + release.subjects.reduce((n, subject) => n + subject.books.reduce((m, book) => m + book.chapters.reduce((c, chapter) => c + chapter.topics.length, 0), 0), 0), 0),
    concepts: releases.reduce((sum, release) => sum + release.subjects.reduce((n, subject) => n + subject.books.reduce((m, book) => m + book.chapters.reduce((c, chapter) => c + chapter.topics.reduce((t, topic) => t + topic.concepts.length, 0), 0), 0), 0), 0),
  } };
}
