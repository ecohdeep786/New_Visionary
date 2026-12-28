import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import { randomUUID } from 'node:crypto';

const require = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const {BaseExceptionFilter} = require('@nestjs/core');
const {beginProductRequest} = require('./dist/src/platform/product-request-reference.js');
const {canonicalCurriculumSelection, curriculumSelectionKey} = require('./dist/src/learning/curriculum-selection.js');
const {normalizeCurriculumBundle, CurriculumBundleError} = require('./dist/src/learning/curriculum-bundle.js');
const {PersonalCurriculumService, publishedReadingTitles} = require('./dist/src/learning/personal-curriculum.service.js');
const {PersonalCurriculumController} = require('./dist/src/learning/personal-curriculum.controller.js');
const {importCurriculumBundle} = require('./dist/prisma/curriculum-import.js');
const {SubjectsService} = require('./dist/src/subjects/subjects.service.js');

const now = new Date('2026-12-02T00:00:00.000Z');
const files = ['cbse-secondary-2026-27.json', 'cisce-mathematics-2027.json'];
const bundles = files.map(name => JSON.parse(readFileSync(new URL(`../../../upstream/backend/prisma/curriculum/${name}`, import.meta.url), 'utf8')));

function profile(patch = {}) {
  return {identity: 'student', education_stage: 'school', board: 'CBSE', grade_level: 'Class 9', medium: 'English', subjects: ['Science'], onboarding_complete: true, ...patch};
}
function source() {
  return {provider: 'CBSE', officialUrl: 'https://cbseacademic.nic.in/source.pdf', kind: 'syllabus', version: '2026-27', medium: 'en', verifiedOn: new Date('2026-12-02T00:00:00.000Z'), sha256: 'a'.repeat(64)};
}
function selectionFor(value) {
  const selection = canonicalCurriculumSelection(value);
  return selection ? {...selection, key: curriculumSelectionKey(selection)} : null;
}
function releaseFor(selection) {
  return {id: 'cbse-class9-2026-27-en', selectionKey: selection.key, kind: 'school', academicYear: '2026-27', revision: 1, medium: 'en', manifestDigest: 'b'.repeat(64), board: {name: 'CBSE'}, grade: {name: '9th', sortOrder: 9}, exam: null, state: null};
}
function serviceFor(account, options = {}) {
  const calls = [];
  const selection = selectionFor(account);
  const release = !selection || options.release === false ? null : releaseFor(selection);
  const tx = {
    workspace: {findFirst: async args => { calls.push(['workspace', args]); return options.personal === false ? null : {id: 'personal'}; }},
    curriculumRelease: {findFirst: async args => { calls.push(['release', args]); return release; }},
    subjectMaster: {
      findMany: async args => { calls.push(['subjects', args]); return options.subjects || [
        {id: 'math', name: 'Mathematics', sortOrder: 1, source: source(), books: [{id: 'math-book', _count: {chapters: 15}}]},
        {id: 'science', name: 'Science', sortOrder: 2, source: source(), books: [{id: 'science-book', _count: {chapters: 12}}]},
      ]; },
      findFirst: async args => { calls.push(['subject-node', args]); return options.subjectNode && options.subjectNode.id === args.where.id ? options.subjectNode : null; },
      count: async asyncArgs => { calls.push(['subject-count', asyncArgs]); return options.subjectCount ?? options.subjects?.length ?? 2; },
    },
    // Node stubs honour the requested id, as the real scoped Prisma reads do.
    bookMaster: {findFirst: async args => { calls.push(['book-node', args]); return options.bookNode?.id === args.where.id ? options.bookNode : null; }},
    chapterMaster: {
      findFirst: async args => { calls.push(['chapter-node', args]); return options.chapterNode?.id === args.where.id ? options.chapterNode : null; },
      findMany: async args => { calls.push(['previous-chapters', args]); return (options.previousChapters ?? []).filter(row => args.where.id.in.includes(row.id)); },
    },
    topicMaster: {findFirst: async args => { calls.push(['topic-node', args]); return options.topicNode?.id === args.where.id ? options.topicNode : null; }, findMany: async () => []},
    subtopicMaster: {findFirst: async args => { calls.push(['concept-node', args]); return null; }, findMany: async () => []},
    curriculumPreparationRequest: {
      findUnique: async () => options.preparation || null,
      upsert: async args => { calls.push(['prepare', args]); return {id: args.create.id, status: 'open', requestedAt: new Date('2026-12-02T00:00:00.000Z')}; },
      updateMany: async () => ({count: 1}),
    },
  };
  const store = {withWorkspace: async (_uid, _workspace, work) => work(tx, options.role === null ? null : 'OWNER')};
  return {service: new PersonalCurriculumService({me: async () => account, ...(options.db ? {getDatabase: () => options.db} : {})}, store), calls};
}

/* In-memory stand-in for the single account document a saved place uses. Reads
 * are counted so a denial can be shown to happen before anything stored is read. */
function placeStore() {
  const docs = new Map(), reads = [], db = {};
  const reference = key => ({key, firestore: db, get: async () => { reads.push(key); return docs.has(key) ? {exists: true, data: () => docs.get(key)} : {exists: false, data: () => undefined}; }});
  Object.assign(db, {collection: collection => ({doc: id => reference(`${collection}/${id}`)}),
    runTransaction: async work => work({get: async ref => reference(ref.key).get(), set: async (ref, data) => { docs.set(ref.key, data); }})});
  return {db, docs, reads};
}
const chapterNode = (id = 'cell', title = 'Cell') => ({id, title, topics: [], book: {id: 'science-book', title: 'Science-Textbook for class IX', subject: {id: 'science', name: 'Science', source: source()}}});

function curriculumRequest(uid) {
  return { cookies: { 'visionary-session': uid }, get: name => name === 'X-Visionary-Account' ? uid : undefined };
}
function curriculumController(rateLimit, reader) {
  const accounts = { authenticate: async uid => ({ uid }), rateLimit };
  const config = { get: key => key === 'DATA_PERSONAL_CURRICULUM_ENABLED' ? 'true' : undefined };
  return new PersonalCurriculumController(accounts, config, reader);
}

test('curriculum reads reserve quota in account order and run their work independently', { timeout: 5000 }, async () => {
  const firstQuota = Promise.withResolvers();
  const readGate = Promise.withResolvers();
  const calls = [];
  const controller = curriculumController(async (scope, uid, limit) => {
    calls.push({ scope, uid, limit });
    if (uid === 'reader' && calls.filter(call => call.uid === uid).length === 1) await firstQuota.promise;
  }, {
    overview: async uid => uid === 'reader' ? await readGate.promise : 'independent overview',
    progress: async () => 'recent reading',
  });
  const query = { workspaceId: 'personal' };
  const overview = controller.overview(curriculumRequest('reader'), query);
  const progress = controller.progress(curriculumRequest('reader'), { ...query, view: 'recent' });
  assert.equal(await controller.overview(curriculumRequest('another-account'), query), 'independent overview');
  assert.deepEqual(calls.map(call => call.uid), ['reader', 'another-account']);
  firstQuota.resolve();
  assert.equal(await progress, 'recent reading');
  assert.deepEqual(calls, ['reader', 'another-account', 'reader'].map(uid => ({ scope: 'personal-curriculum', uid, limit: 90 })));
  readGate.resolve('confirmed outline');
  assert.equal(await overview, 'confirmed outline');
});

test('a failed quota reservation does not substitute for the next read authorization', { timeout: 5000 }, async () => {
  const firstQuota = Promise.withResolvers();
  let reservations = 0;
  let reads = 0;
  const controller = curriculumController(async () => {
    if (++reservations === 1) await firstQuota.promise;
  }, { overview: async () => ++reads, progress: async () => ++reads });
  const request = curriculumRequest('reader');
  const query = { workspaceId: 'personal' };
  const refused = assert.rejects(controller.overview(request, query), /quota rejected/);
  const progress = controller.progress(request, query);
  firstQuota.reject(Error('quota rejected'));
  await refused;
  assert.equal(await progress, 1);
  assert.equal(reservations, 2);
});

test('onboarding resolves canonical school, state, exam, higher-education and independent contexts', () => {
  assert.deepEqual(canonicalCurriculumSelection(profile()), {kind: 'school', board: 'CBSE', classLevel: 'Class 9', medium: 'en', subjectInterests: ['Science']});
  assert.equal(canonicalCurriculumSelection(profile({board: 'State', state: 'West Bengal'})).board, 'WBBSE');
  // The Odisha release and publisher use the board code for secondary school.
  const odisha = canonicalCurriculumSelection(profile({board: 'State', state: 'Odisha'}));
  assert.equal(odisha.board, 'OD-BSE');
  assert.equal(odisha.state, 'Odisha');
  assert.equal(canonicalCurriculumSelection(profile({board: 'State', state: 'Unmapped region'})).board, 'State');
  assert.equal(canonicalCurriculumSelection(profile({board: 'State', state: undefined})), null);
  assert.equal(canonicalCurriculumSelection(profile({board: 'CBSE', grade_level: 'Grade 9'})), null);
  assert.deepEqual(canonicalCurriculumSelection(profile({education_stage: 'competitive', target_exam: 'JEE Main', preferred_language: 'Hindi'})), {kind: 'exam', exam: 'JEE Main', medium: 'en', subjectInterests: ['Science']});
  assert.equal(canonicalCurriculumSelection(profile({education_stage: 'higher_ed'})).kind, 'higher_ed');
  assert.equal(canonicalCurriculumSelection(profile({education_stage: 'professional'})).kind, 'professional');
  assert.equal(canonicalCurriculumSelection(profile({identity: 'parent'})), null);
  assert.equal(canonicalCurriculumSelection(profile({preferred_language: 'Hindi', medium: undefined})).medium, 'hi');
});

test('source-backed bundles contain four scoped revision-2 releases and no fabricated concepts', () => {
  const normalized = bundles.map(bundle => normalizeCurriculumBundle(bundle, now));
  const totals = normalized.reduce((sum, item) => {
    for (const key of Object.keys(sum)) sum[key] += item.counts[key];
    return sum;
  }, {releases: 0, subjects: 0, books: 0, chapters: 0, topics: 0, concepts: 0});
  assert.deepEqual(totals, {releases: 4, subjects: 8, books: 12, chapters: 114, topics: 428, concepts: 0});
  for (const bundle of normalized) for (const release of bundle.releases) {
    assert.equal(release.status, 'published'); assert.equal(release.current, true);
    assert.equal(release.revision, 2); assert.match(release.id, /-r2$/);
    for (const subject of release.subjects) {
      assert.ok(subject.source.officialUrl.startsWith('https://'));
      assert.match(subject.source.sha256, /^[a-f0-9]{64}$/);
      assert.ok(subject.books.length && subject.books.every(book => book.chapters.length));
    }
  }
  assert.ok(normalized[1].releases.every(release => release.academicYear === '2027 examination' && release.subjects.every(subject => subject.name === 'Mathematics')));
  assert.equal(JSON.stringify(bundles[0]).includes('formative assessment only'), false);
  assert.ok(bundles[1].releases[0].subjects[0].books[0].chapters.some(chapter => chapter.topics.some(topic => topic.title === 'Grouped Frequency Distributions: The Need to and How to Convert Discontinuous Intervals to Continuous Intervals')));
});

test('bundle validation rejects stale evidence and inconsistent publication state', () => {
  const stale = structuredClone(bundles[0]);
  stale.releases[0].subjects[0].source.verifiedOn = '2025-12-01';
  assert.throws(() => normalizeCurriculumBundle(stale, now), CurriculumBundleError);
  const invalid = structuredClone(bundles[0]);
  invalid.releases[0].status = 'candidate';
  assert.throws(() => normalizeCurriculumBundle(invalid, now), /Only a published release can be current/);
  const duplicate = structuredClone(bundles[0]);
  duplicate.releases[0].subjects[0].books[0].chapters[1].sortOrder = duplicate.releases[0].subjects[0].books[0].chapters[0].sortOrder;
  assert.throws(() => normalizeCurriculumBundle(duplicate, now), /Sort order must be unambiguous/);
});

test('concept prerequisites must be complete and acyclic', () => {
  const base = structuredClone(bundles[0]);
  base.releases = [base.releases[0]];
  base.releases[0].subjects = [base.releases[0].subjects[0]];
  const subject = base.releases[0].subjects[0], book = subject.books[0];
  book.chapters = [book.chapters[0]];
  const chapter = book.chapters[0];
  chapter.topics = [chapter.topics[0]];
  const topic = chapter.topics[0];
  const prefix = `${base.releases[0].id}:subject:${subject.id}:book:${book.id}:chapter:${chapter.id}:topic:${topic.id}:concept:`;
  topic.concepts = [
    {id: 'a', title: 'A', pointNumber: '1.1.1', sortOrder: 1, prerequisiteIds: [`${prefix}b`]},
    {id: 'b', title: 'B', pointNumber: '1.1.2', sortOrder: 2, prerequisiteIds: [`${prefix}a`]},
  ];
  assert.throws(() => normalizeCurriculumBundle(base, now), /must form a DAG/);
  topic.concepts[1].prerequisiteIds = [];
  const valid = normalizeCurriculumBundle(base, now);
  assert.equal(valid.counts.concepts, 2);
});

test('overview prioritizes interests without dropping other official subjects', async () => {
  const {service, calls} = serviceFor(profile());
  const result = await service.overview('uid', 'personal');
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.subjects.map(row => [row.title, row.preferred]), [['Science', true], ['Mathematics', false]]);
  assert.equal(result.subjects[0].chapterCount, 12);
  assert.ok(calls.some(([kind, args]) => kind === 'release' && args.where.selectionKey === selectionFor(profile()).key && args.where.isCurrent === true));
});

test('non-personal or revoked workspaces cannot read a personal curriculum', async () => {
  for (const options of [{personal: false}, {role: null}]) {
    const {service} = serviceFor(profile(), options);
    await assert.rejects(service.overview('uid', 'personal'), /workspace/);
  }
});

test('foreign node IDs are denied without falling back to another release', async () => {
  const {service, calls} = serviceFor(profile());
  await assert.rejects(service.node('uid', 'personal', 'cisce-class10-2027-en:subject:mathematics'), /unavailable/);
  assert.ok(calls.some(([kind, args]) => kind === 'release' && args.where.selectionKey === selectionFor(profile()).key));
});

test('preparation requests are idempotent and contain no placeholder chapters', async () => {
  const account = profile({board: 'State', state: 'Odisha'});
  const {service, calls} = serviceFor(account, {release: false});
  const first = await service.overview('uid', 'personal');
  assert.equal(first.status, 'preparing'); assert.deepEqual(first.subjects, []);
  assert.equal(first.selection.board, 'OD-BSE');
  assert.equal(first.selection.state, 'Odisha');
  const one = await service.prepare('uid', 'personal'), two = await service.prepare('uid', 'personal');
  assert.equal(one.preparation.status, 'open'); assert.equal(two.preparation.status, 'open');
  const writes = calls.filter(([kind]) => kind === 'prepare');
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0][1], writes[1][1]);
  assert.equal(Object.hasOwn(writes[0][1].create.context, 'chapters'), false);
});

test('empty releases stay preparing and reopen stale ready preparation receipts', async () => {
  const requestedAt = new Date('2026-12-01T00:00:00.000Z');
  const {service, calls} = serviceFor(profile(), {subjects: [], subjectCount: 0, preparation: {status: 'ready', requestedAt}});
  const overview = await service.overview('uid', 'personal');
  assert.equal(overview.status, 'preparing');
  assert.deepEqual(overview.preparation, {status: 'not_requested'});
  const prepared = await service.prepare('uid', 'personal');
  assert.equal(prepared.status, 'preparing');
  assert.equal(prepared.preparation.status, 'open');
  const write = calls.find(([kind]) => kind === 'prepare');
  assert.deepEqual(write[1].update, {status: 'open', releaseId: null, resolvedAt: null});
});

test('curriculum reads are bounded and fail closed on oversized releases', async () => {
  const subjects = Array.from({length: 101}, (_, index) => ({id: `s${index}`, name: `Subject ${index}`, sortOrder: index, source: source(), books: []}));
  const {service, calls} = serviceFor(profile(), {subjects});
  await assert.rejects(service.overview('uid', 'personal'), /cannot be opened safely/);
  const query = calls.find(([kind]) => kind === 'subjects')[1];
  assert.equal(query.take, 101);
  assert.equal(query.include.books.take, 51);
  assert.equal(query.include.books.select.chapters, undefined);
});

test('node reads require active ancestry and cap every child relation', async () => {
  const {service, calls} = serviceFor(profile());
  await assert.rejects(service.node('uid', 'personal', 'missing'), /unavailable/);
  const query = kind => calls.find(([name]) => name === kind)[1];
  assert.equal(query('subject-node').where.isActive, true);
  assert.equal(query('subject-node').include.books.take, 51);
  assert.equal(query('book-node').where.isActive, true);
  assert.equal(query('book-node').where.subject.isActive, true);
  assert.equal(query('book-node').include.chapters.take, 201);
  assert.equal(query('chapter-node').where.isActive, true);
  assert.equal(query('chapter-node').where.book.isActive, true);
  assert.equal(query('chapter-node').where.book.subject.isActive, true);
  assert.equal(query('chapter-node').include.topics.take, 501);
  assert.equal(query('topic-node').where.status, 'active');
  assert.equal(query('topic-node').where.chapter.isActive, true);
  assert.equal(query('topic-node').include.subtopics.take, 1001);
  assert.equal(query('concept-node').where.status, 'active');
  assert.equal(query('concept-node').where.topic.status, 'active');
  assert.equal(query('concept-node').include.prerequisites.take, 101);
  assert.equal(query('concept-node').include.prerequisites.where.prerequisite.topic.chapter.book.subject.curriculumReleaseId, 'cbse-class9-2026-27-en');
});

test('unsupported roles do not receive learner curriculum', async () => {
  const {service} = serviceFor(profile({identity: 'parent'}));
  const result = await service.overview('uid', 'personal');
  assert.equal(result.status, 'not_applicable');
});

function oneRelease() {
  const bundle = structuredClone(bundles[0]);
  bundle.releases = [bundle.releases[0]];
  return bundle;
}
function nextRevision(bundle, verifiedOn) {
  const next = structuredClone(bundle);
  next.releases[0].id += '-next';
  next.releases[0].revision = (next.releases[0].revision || 1) + 1;
  for (const subject of next.releases[0].subjects) subject.source.verifiedOn = verifiedOn;
  return next;
}
function upsert(map, key = row => row.id) {
  return async ({update, create}) => {
    const id = key(create);
    if (map.has(id)) {
      const row = map.get(id);
      Object.assign(row, update);
      return row;
    }
    const row = {...create};
    map.set(id, row);
    return row;
  };
}
function importHarness() {
  const releases = new Map(), sources = new Map(), subjects = new Map(), books = new Map(), chapters = new Map(), topics = new Map(), concepts = new Map();
  const studies = new Map();
  const tx = {
    curriculumRelease: {
      findUnique: async ({where}) => releases.get(where.id) || null,
      findFirst: async ({where}) => [...releases.values()].find(row => row.selectionKey === where.selectionKey && row.academicYear === where.academicYear && row.revision === where.revision && row.id !== where.id.not) || null,
      findMany: async ({where}) => [...releases.values()].filter(row => row.selectionKey === where.selectionKey && row.id !== where.id.not),
      upsert: upsert(releases),
      updateMany: async ({where, data}) => {
        let count = 0;
        for (const row of releases.values()) if (row.selectionKey === where.selectionKey && row.id !== where.id.not) { Object.assign(row, data); count++; }
        return {count};
      },
    },
    curriculumSource: {upsert: upsert(sources)},
    boardMaster: {upsert: upsert(new Map(), row => row.name)},
    gradeMaster: {upsert: upsert(new Map(), row => row.name)},
    subjectMaster: {upsert: upsert(subjects)}, bookMaster: {upsert: upsert(books)}, chapterMaster: {upsert: upsert(chapters)},
    topicMaster: {upsert: upsert(topics)}, subtopicMaster: {upsert: upsert(concepts), findUnique: async ({where}) => concepts.get(where.id) || null},
    publishedTopicStudy: {upsert: upsert(studies, row => row.topicId + ':' + row.releaseDigest)},
    conceptPrerequisite: {upsert: upsert(new Map(), row => `${row.conceptId}:${row.prerequisiteId}`)},
    curriculumExamRule: {upsert: upsert(new Map(), row => `${row.releaseId}:${row.conceptId}`)},
    curriculumPreparationRequest: {updateMany: async () => ({count: 0})},
  };
  return {prisma: {$transaction: async work => work(tx)}, releases, sources, subjects, studies};
}

test('the curriculum publisher validates and pins study material to the exact topic and source edition', async () => {
  const bundle = oneRelease();
  const subject = bundle.releases[0].subjects.find(item => item.books.some(book => book.chapters.some(chapter => chapter.topics.length)));
  const topic = subject.books.flatMap(book => book.chapters).find(chapter => chapter.topics.length).topics[0];
  const item = { id: 'study-check-1', prompt: 'Choose an option.', options: ['First', 'Second'], answerIndex: 1, feedback: 'Read the source section.' };
  topic.study = {
    version: 1, answerKeySalt: '1'.repeat(64), reviewReference: 'synthetic-study-review', sourceSection: 'Test excerpt',
    explanation: ['Reviewed text for this test.'],
    checks: [{ ...item, strategy: 'worked_example' }],
    practice: [{ ...item, id: 'study-practice-1' }],
  };
  const harness = importHarness();
  const first = await importCurriculumBundle(harness.prisma, bundle, {now});
  await importCurriculumBundle(harness.prisma, bundle, {now});
  const [row] = harness.studies.values();
  assert.equal(harness.studies.size, 1);
  assert.ok(row.topicId.endsWith(':topic:' + topic.id));
  assert.equal(row.releaseDigest, first.releases[0].manifestDigest);
  assert.equal(row.sourceDigest, subject.source.sha256);
  assert.deepEqual(row.content, topic.study);
  topic.study.practice[0].answerIndex = 9;
  assert.throws(() => normalizeCurriculumBundle(bundle, now), /Invalid published study field/);
  topic.study.practice[0].answerIndex = 0;
  await assert.rejects(importCurriculumBundle(harness.prisma, bundle, {now}), /immutable release/);
  assert.equal(harness.studies.size, 1);
  assert.equal(row.content.practice[0].answerIndex, 1);
});

test('source verification changes create immutable provenance rows instead of rewriting older releases', async () => {
  const first = oneRelease(), harness = importHarness();
  await importCurriculumBundle(harness.prisma, first, {now});
  const second = nextRevision(first, '2026-12-03');
  await importCurriculumBundle(harness.prisma, second, {now: new Date('2026-12-03T00:00:00.000Z')});
  assert.equal(harness.sources.size, 6);
  const rows = [...harness.sources.values()];
  assert.equal(rows.filter(row => row.verifiedOn.toISOString().startsWith('2026-12-02')).length, 3);
  assert.equal(rows.filter(row => row.verifiedOn.toISOString().startsWith('2026-12-03')).length, 3);
  assert.equal(harness.releases.get(first.releases[0].id).isCurrent, false);
  assert.equal(harness.releases.get(second.releases[0].id).isCurrent, true);
});

test('older current releases require explicit rollback and current demotion is rejected', async () => {
  const first = oneRelease(), second = nextRevision(first, '2026-12-03'), harness = importHarness();
  await importCurriculumBundle(harness.prisma, second, {now: new Date('2026-12-03T00:00:00.000Z')});
  await assert.rejects(importCurriculumBundle(harness.prisma, first, {now}), /explicit rollback/);
  assert.equal(harness.releases.get(second.releases[0].id).isCurrent, true);
  await importCurriculumBundle(harness.prisma, first, {now, allowRollback: true});
  assert.equal(harness.releases.get(first.releases[0].id).isCurrent, true);
  assert.equal(harness.releases.get(second.releases[0].id).isCurrent, false);
  const demotion = structuredClone(first);
  demotion.releases[0].current = false;
  await assert.rejects(importCurriculumBundle(harness.prisma, demotion, {now}), /demoting the current release/);
  assert.equal(harness.releases.get(first.releases[0].id).isCurrent, true);
});

test('an existing current release remains idempotent when a newer candidate is not current', async () => {
  const first = oneRelease(), candidate = nextRevision(first, '2026-12-03'), harness = importHarness();
  candidate.releases[0].current = false;
  candidate.releases[0].status = 'candidate';
  await importCurriculumBundle(harness.prisma, first, {now});
  await importCurriculumBundle(harness.prisma, candidate, {now: new Date('2026-12-03T00:00:00.000Z')});
  await importCurriculumBundle(harness.prisma, first, {now});
  assert.equal(harness.releases.get(first.releases[0].id).isCurrent, true);
  assert.equal(harness.releases.get(candidate.releases[0].id).isCurrent, false);
});

test('current is excluded from immutable digest and bundles cannot activate older or duplicate current releases', () => {
  const first = oneRelease(), demotion = structuredClone(first);
  demotion.releases[0].current = false;
  assert.equal(normalizeCurriculumBundle(first, now).releases[0].manifestDigest, normalizeCurriculumBundle(demotion, now).releases[0].manifestDigest);
  const duplicate = structuredClone(first);
  duplicate.releases.push({...structuredClone(first.releases[0]), id: `${first.releases[0].id}-next`, revision: first.releases[0].revision + 1});
  assert.throws(() => normalizeCurriculumBundle(duplicate, now), /only one current release|cannot be older/);
});

test('legacy subject reads exclude release-specific rows and legacy seed reports dry runs honestly', async () => {
  const calls = [];
  const prisma = {
    user: {findUnique: async () => ({grade: '9th', board: 'CBSE'})},
    subjectMaster: {findMany: async args => { calls.push(args); return []; }},
  };
  await new SubjectsService(prisma, {}).getForUser('u1');
  assert.equal(calls.length, 2);
  for (const call of calls) assert.equal(call.where.curriculumReleaseId, null);
  const script = readFileSync(new URL('../../../upstream/backend/scripts/migrate-and-seed.sh', import.meta.url), 'utf8');
  assert.match(script, /Dry run only: no master data will be written/);
  assert.match(script, /export CURRICULUM_IMPORT_APPLY=true/);
  assert.doesNotMatch(script, /Master data already populated; skipping seed/);
  assert.match(script, /Always evaluates reviewed bundles, including newer revisions on populated databases/);
  const schema = readFileSync(new URL('../../../upstream/backend/prisma/schema.prisma', import.meta.url), 'utf8');
  assert.match(schema, /curriculum_sources_identity_key/);
  const cbse = JSON.parse(readFileSync(new URL('../../../upstream/backend/prisma/curriculum/cbse-secondary-2026-27.json', import.meta.url), 'utf8'));
  assert.ok(cbse.releases.some(release => release.subjects.some(subject => subject.books.some(book => book.chapters.some(chapter => chapter.title === 'Heredity')))));
});

test('a saved place stores only an opaque node reference and re-derives titles from the current release', async () => {
  const {db, docs} = placeStore();
  const {service} = serviceFor(profile(), {db, chapterNode: chapterNode()});
  assert.deepEqual(await service.progress('uid', 'personal'), {version: 1, uid: 'uid', workspaceId: 'personal', progress: null});
  assert.equal(docs.size, 0);
  const first = await service.start('uid', 'personal', 'cell');
  assert.equal(first.progress.nodeId, 'cell'); assert.equal(first.progress.kind, 'chapter'); assert.equal(first.progress.title, 'Cell');
  assert.deepEqual(first.progress.trail, [{id: 'science', title: 'Science'}, {id: 'science-book', title: 'Science-Textbook for class IX'}, {id: 'cell', title: 'Cell'}]);
  const stored = docs.get('visionary_accounts/uid/learningCurriculumProgress/personal');
  assert.deepEqual(Object.keys(stored).sort(), ['nodeId', 'releaseId', 'startedAt', 'uid', 'updatedAt', 'version', 'workspaceId']);
  assert.equal(Object.hasOwn(stored, 'title'), false); assert.equal(Object.hasOwn(stored, 'trail'), false);
  assert.deepEqual(await service.progress('uid', 'personal'), first);
  // Starting the same chapter again is a no-op: the original date is kept.
  await new Promise(resolve => setTimeout(resolve, 5));
  await service.start('uid', 'personal', 'cell');
  assert.equal(docs.get('visionary_accounts/uid/learningCurriculumProgress/personal').startedAt, stored.startedAt);
});

test('versioned reading places upgrade old bookmarks and keep the newer device’s choice on a stale save or replay', async () => {
  const { db } = placeStore();
  const first = serviceFor(profile(), { db, chapterNode: chapterNode() }).service;
  const second = serviceFor(profile(), { db, chapterNode: chapterNode('tissue', 'Tissues') }).service;
  const original = await first.start('uid', 'personal', 'cell');
  const initial = { commandId: randomUUID(), expectedRevision: 0 };
  const upgraded = await first.start('uid', 'personal', 'cell', initial);
  assert.equal(upgraded.revision, 1);
  assert.equal(upgraded.progress.startedAt, original.progress.startedAt);
  const moved = await second.start('uid', 'personal', 'tissue', { commandId: randomUUID(), expectedRevision: 1 });
  assert.equal(moved.revision, 2);
  const conflict = error => error.getStatus() === 409;
  await assert.rejects(first.start('uid', 'personal', 'cell', { commandId: randomUUID(), expectedRevision: 1 }), conflict);
  await assert.rejects(first.start('uid', 'personal', 'cell'), conflict);
  await assert.rejects(second.start('uid', 'personal', 'tissue', initial), conflict);
  const replay = await first.start('uid', 'personal', 'cell', initial);
  assert.deepEqual(replay, { ...upgraded, replayed: true });
  assert.equal((await second.progress('uid', 'personal')).progress.nodeId, 'tissue');
  const retired = await serviceFor(profile(), { db }).service.progress('uid', 'personal');
  assert.equal(retired.progress, null);
  assert.equal(retired.revision, 2);
});

test('recent reading keeps three distinct earlier nodes and resolves only current published titles', async () => {
  const { db, docs } = placeStore();
  const contract = id => serviceFor(profile(), { db, chapterNode: chapterNode(id, id) }).service;
  const ids = ['a', 'b', 'c', 'd', 'e', 'b'];
  let revision = 0;
  const firstVisits = new Map();
  for (const id of ids) {
    const result = await contract(id).start('uid', 'personal', id, { commandId: randomUUID(), expectedRevision: revision });
    if (firstVisits.has(id)) assert.equal(result.progress.startedAt, firstVisits.get(id));
    else firstVisits.set(id, result.progress.startedAt);
    revision = result.revision;
  }
  const doc = docs.get('visionary_accounts/uid/learningCurriculumProgress/personal');
  assert.deepEqual(doc.previousPlaces.map(row => row.nodeId), ['e', 'd', 'c']);
  assert.ok(doc.previousPlaces.every(row => Object.keys(row).sort().join(',') === 'nodeId,releaseId,startedAt,updatedAt'));
  const reader = serviceFor(profile(), { db, chapterNode: chapterNode('b', 'Current chapter'),
    previousChapters: ['e', 'c'].map(id => ({ id, name: id === 'e' ? 'Revised chapter title' : 'Earlier chapter',
      book: { id: 'science-book', name: 'Science IX', subject: { id: 'science', name: 'Science' } } })) });
  const recent = await reader.service.progress('uid', 'personal', true);
  assert.equal(recent.progress.title, 'Current chapter');
  assert.deepEqual(recent.previous.map(row => [row.nodeId, row.title]), [['e', 'Revised chapter title'], ['c', 'Earlier chapter']]);
  assert.equal(recent.previous[0].kind, 'chapter');
  assert.deepEqual(recent.previous[0].trail, [
    { id: 'science', title: 'Science' }, { id: 'science-book', title: 'Science IX' }, { id: 'e', title: 'Revised chapter title' },
  ]);
  const query = reader.calls.find(([name]) => name === 'previous-chapters')[1];
  assert.deepEqual(query.where.book, { isActive: true, subject: { isActive: true, curriculumReleaseId: doc.releaseId } });
  assert.equal(query.where.isActive, true);
  assert.equal((await serviceFor(profile(), { db, release: false }).service.progress('uid', 'personal', true)).previous.length, 0);
  await assert.rejects(serviceFor(profile(), { db, role: null }).service.progress('uid', 'personal', true), /unavailable/);
});

test('earlier topics and concepts use their own published subject, even for identical titles', async () => {
  const chapter = (id, name) => ({ id: id + '-chapter', name: 'Fields',
    book: { id: id + '-book', name: name + ' XII', subject: { id, name } } });
  const topic = { id: 't', title: 'Applications', chapter: chapter('physics', 'Physics') };
  const concept = { id: 'c', title: 'Applications',
    topic: { id: 'm', title: 'Sequences', chapter: chapter('math', 'Mathematics') } };
  const tx = {
    chapterMaster: { findMany: async () => [] },
    topicMaster: { findMany: async args => {
      assert.deepEqual(args.where.id.in, ['c', 't']);
      assert.equal(args.where.status, 'active');
      assert.equal(args.where.chapter.book.subject.curriculumReleaseId, 'published');
      assert.deepEqual(args.select.chapter.select.book.select.subject.select, { id: true, name: true });
      return [topic];
    } },
    subtopicMaster: { findMany: async args => {
      assert.equal(args.where.topic.status, 'active');
      assert.equal(args.where.topic.chapter.isActive, true);
      assert.equal(args.where.topic.chapter.book.subject.curriculumReleaseId, 'published');
      return [concept];
    } },
  };
  const refs = ['c', 'retired', 't'].map(nodeId => ({
    nodeId, updatedAt: now.toISOString(), releaseId: nodeId === 'retired' ? 'retired' : 'published',
  }));
  const rows = await publishedReadingTitles(tx, 'published', refs);
  assert.deepEqual(rows.map(row => [row.kind, row.trail.map(item => item.title)]), [
    ['concept', ['Mathematics', 'Mathematics XII', 'Fields', 'Sequences', 'Applications']],
    ['topic', ['Physics', 'Physics XII', 'Fields', 'Applications']],
  ]);
  assert.deepEqual(rows.map(row => row.trail.at(-1).id), ['c', 't']);
});

test('a place moves only to another learnable node and follows workspace and release authorization', async () => {
  const {db, docs, reads} = placeStore();
  const {service} = serviceFor(profile(), {db, chapterNode: chapterNode(), subjectNode: {id: 'science', name: 'Science', source: source(), books: []}});
  await assert.rejects(service.start('uid', 'personal', 'science'), /chapter or topic/);
  await assert.rejects(service.start('uid', 'personal', 'cisce-class10-2027-en:chapter:gst'), /unavailable/);
  assert.equal(docs.size, 0);
  await service.start('uid', 'personal', 'cell');
  const other = serviceFor(profile(), {db, chapterNode: chapterNode('tissue', 'Tissues')});
  await other.service.start('uid', 'personal', 'tissue');
  assert.equal(docs.size, 1); assert.equal((await other.service.progress('uid', 'personal')).progress.title, 'Tissues');
  const deniedWorkspace = error => error.getStatus() === 403 && /workspace/i.test(error.message);
  for (const options of [{personal: false}, {role: null}]) {
    const denied = serviceFor(profile(), {db, chapterNode: chapterNode(), ...options});
    const before = reads.length;
    // Each refusal is the workspace check itself, and nothing stored is read first.
    await assert.rejects(denied.service.start('uid', 'personal', 'cell'), deniedWorkspace);
    await assert.rejects(denied.service.progress('uid', 'personal'), deniedWorkspace);
    assert.equal(reads.length, before);
  }
});

test('a node retired by a newer release is omitted without changing the saved place', async () => {
  const key = 'visionary_accounts/uid/learningCurriculumProgress/personal';
  const noPlace = {version: 1, uid: 'uid', workspaceId: 'personal', progress: null};
  const {db, docs} = placeStore();
  await serviceFor(profile(), {db, chapterNode: chapterNode()}).service.start('uid', 'personal', 'cell');
  const original = structuredClone(docs.get(key));
  // The newer current release for this account no longer contains the saved chapter.
  assert.deepEqual(await serviceFor(profile(), {db}).service.progress('uid', 'personal'), noPlace);
  // No release for this account at all: the stored place still cannot be confirmed.
  assert.deepEqual(await serviceFor(profile(), {db, release: false}).service.progress('uid', 'personal'), noPlace);
  assert.deepEqual(docs.get(key), original);
});

const placeKey = 'visionary_accounts/uid/learningCurriculumProgress/personal';
const placeCommand = expectedRevision => ({ commandId: randomUUID(), expectedRevision });
const genericOutage = error => error.status === 503 && error.body.code === undefined;

// Use the registered controller and Nest error response without opening a port.
function placeApi(service) {
  const origin = 'https://study.example', token = 'a'.repeat(64);
  const controller = new PersonalCurriculumController({
    authenticate: async uid => ({ uid }), rateLimit: async () => {},
  }, { get: key => ({ DATA_PERSONAL_CURRICULUM_ENABLED: 'true', AUTH_PUBLIC_ORIGIN: origin })[key] }, service);
  const filter = new BaseExceptionFilter({
    isHeadersSent: () => false,
    reply: (res, body, status) => { res.body = body; res.status = status; },
  });
  async function send(method, payload) {
    const headers = new Headers();
    const res = { setHeader: (key, value) => headers.set(key, value) };
    const reference = beginProductRequest(res);
    const request = {
      res, cookies: { '__Host-visionary-session': 'uid', '__Host-visionary-csrf': token },
      get: name => ({ Origin: origin, 'X-CSRF-Token': token, 'X-Visionary-Account': 'uid' })[name],
    };
    try { return await controller[method](request, payload); }
    catch (error) {
      filter.catch(error, { getArgByIndex: index => [request, res][index] });
      assert.equal(headers.get('X-Request-Id'), reference.id);
      throw Object.assign(new Error(res.body.message), { status: res.status, body: res.body });
    }
  }
  return {
    read: view => send('progress', { workspaceId: 'personal', view }),
    save: command => send('start', { version: 1, workspaceId: 'personal', nodeId: 'cell', ...command }),
  };
}

function unconfirmedPlace(response) {
  assert.equal(response.status, 503);
  assert.equal(response.body.code, 'curriculum_place_unconfirmed');
  assert.deepEqual(Object.keys(response.body).sort(), ['code', 'message']);
  assert.match(response.body.message, /support/i);
  assert.doesNotMatch(response.body.message, /private-marker|personal|\buid\b/);
  return true;
}

test('a damaged owned reading place returns support guidance without changing history, even on a legacy save', async () => {
  for (const command of [undefined, placeCommand(0)]) {
    const { db, docs } = placeStore();
    const { service } = serviceFor(profile(), { db, chapterNode: chapterNode() });
    const api = placeApi(service);
    const first = await api.save(command);
    docs.get(placeKey).updatedAt = 'private-marker';
    const damaged = structuredClone(docs);
    await assert.rejects(api.read(), unconfirmedPlace);
    await assert.rejects(api.read('recent'), unconfirmedPlace);
    await assert.rejects(api.save(placeCommand(first.revision ?? 0)), unconfirmedPlace);
    await assert.rejects(api.save(), unconfirmedPlace);
    if (command) assert.deepEqual(await api.save(command), { ...first, replayed: true });
    assert.deepEqual(docs, damaged);
  }
});

test('an unverified owner, workspace or schema receives no bookmark diagnosis and no replacement', async () => {
  const { db, docs } = placeStore();
  const api = placeApi(serviceFor(profile(), { db, chapterNode: chapterNode() }).service);
  await api.save();
  const original = docs.get(placeKey);
  const earlier = { nodeId: 'private-marker', releaseId: original.releaseId, startedAt: now.toISOString(), updatedAt: now.toISOString() };
  for (const patch of [{ uid: 'foreign' }, { workspaceId: 'elsewhere' }, { version: 2 }, { version: undefined },
    { previousPlaces: [{ ...earlier, uid: 'foreign' }] }, { previousPlaces: [{ ...earlier, version: 2 }] }]) {
    docs.set(placeKey, { ...original, ...patch });
    const damaged = structuredClone(docs);
    await assert.rejects(api.read('recent'), genericOutage);
    await assert.rejects(api.save(placeCommand(0)), genericOutage);
    await assert.rejects(api.save(), genericOutage);
    assert.deepEqual(docs, damaged);
  }
});

test('invalid earlier readings block recent reads and saves without hiding a valid current reading or losing a receipt', async () => {
  const { db, docs } = placeStore();
  const api = placeApi(serviceFor(profile(), { db, chapterNode: chapterNode() }).service);
  const command = placeCommand(0);
  const first = await api.save(command);
  const earlier = { nodeId: 'private-marker', releaseId: docs.get(placeKey).releaseId, startedAt: now.toISOString(), updatedAt: now.toISOString() };
  for (const previousPlaces of [null, [{ ...earlier, startedAt: 'invalid' }], [earlier, earlier], Array(4).fill(earlier)]) {
    docs.get(placeKey).previousPlaces = previousPlaces;
    const damaged = structuredClone(docs);
    assert.deepEqual((await api.read()).progress, first.progress);
    await assert.rejects(api.read('recent'), unconfirmedPlace);
    await assert.rejects(api.save(placeCommand(1)), unconfirmedPlace);
    await assert.rejects(api.save(), unconfirmedPlace);
    await assert.rejects(api.save(placeCommand(0)), error => error.status === 409);
    assert.deepEqual(await api.save(command), { ...first, replayed: true });
    assert.deepEqual(docs, damaged);
  }
});

test('a current chapter repeated in earlier reading blocks a move without writing a new receipt', async () => {
  const { db, docs } = placeStore();
  const current = placeApi(serviceFor(profile(), { db, chapterNode: chapterNode() }).service);
  const other = placeApi(serviceFor(profile(), { db, chapterNode: chapterNode('tissue', 'Tissues') }).service);
  const first = await current.save(placeCommand(0));
  const { nodeId, releaseId, startedAt, updatedAt } = docs.get(placeKey);
  docs.get(placeKey).previousPlaces = [{ nodeId, releaseId, startedAt, updatedAt }];
  const damaged = structuredClone(docs);
  assert.deepEqual((await current.read()).progress, first.progress);
  await assert.rejects(current.read('recent'), unconfirmedPlace);
  await assert.rejects(other.save({ ...placeCommand(first.revision), nodeId: 'tissue' }), unconfirmedPlace);
  assert.deepEqual(docs, damaged);
});

test('a damaged command receipt or temporarily unavailable store does not report a damaged reading place', async () => {
  const { db, docs } = placeStore();
  const api = placeApi(serviceFor(profile(), { db, chapterNode: chapterNode() }).service);
  const command = placeCommand(0);
  const first = await api.save(command);
  const receipt = docs.get('visionary_accounts/uid/learningCommands/' + command.commandId);
  receipt.place = { ...receipt.place, updatedAt: 'private-marker' };
  const damaged = structuredClone(docs);
  await assert.rejects(api.save(command), genericOutage);
  assert.deepEqual((await api.read()).progress, first.progress);
  const offline = placeApi(serviceFor(profile(), { db: { collection() { throw Error('private-marker'); } }, chapterNode: chapterNode() }).service);
  await assert.rejects(offline.read('recent'), genericOutage);
  await assert.rejects(offline.save(placeCommand(1)), genericOutage);
  assert.deepEqual(docs, damaged);
});
