/**
 * CONTENT-04 (KAN-63) — catalog/concept adapters connected to reviewed server
 * DTOs.
 *
 * Proven here:
 *   1. getSyllabus/getConcept return the REVIEWED DTO shapes (ConceptDTO,
 *      GraphDTO, SubjectCatalogueDTO) derived from released, eligible catalog
 *      facts — a miss is null, never invented curriculum.
 *   2. locale/source-language distinctions are preserved: authored language,
 *      interface language and released locales stay distinct; a released+
 *      eligible concept whose released locales exclude the requested interface
 *      locale reports `languageUnavailable: true` with the true availableLocales
 *      (present but not supported in that language — never an invented
 *      translation).
 *   3. authoring representations are passed through unchanged on the concept DTO.
 *   4. unsupported/unavailable states are explicit: a selection or concept with
 *      no released, eligible source returns null.
 *   5. withdrawal / pointer demotion / source rejection immediately change what
 *      the adapter returns (server-live; no authoritative cache).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { InMemoryAdapterStore } from './catalog-fixture.mjs';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

const { CatalogDtoAdapter } = req('./dist/src/catalogadapter/catalog-adapter.js');

function addHierarchy(store, topic, overrides = {}) {
  const scope = { subject: topic.subject, board: topic.board, classLevel: topic.classLevel, ...overrides };
  const root = InMemoryAdapterStore.node({ ...scope, catalogId: 'curriculum', kind: 'curriculum', title: 'Curriculum' });
  const book = InMemoryAdapterStore.node({ ...scope, catalogId: 'book', kind: 'book', title: 'Reviewed textbook', parentId: root.catalogId });
  const chapter = InMemoryAdapterStore.node({ ...scope, catalogId: 'chapter', kind: 'chapter', title: 'Reviewed chapter', parentId: book.catalogId });
  for (const node of [root, book, chapter, InMemoryAdapterStore.node({ ...scope, ...topic, kind: 'topic', parentId: chapter.catalogId })]) store.addNode(node);
}

test('getSyllabus returns the reviewed graph DTO from released eligible catalog facts (a miss is null)', async () => {
  const store = new InMemoryAdapterStore();
  addHierarchy(store, { catalogId: 'topic_math_7', title: 'Integers', subject: 'Mathematics', board: 'CISCE', classLevel: '7' }, {source:{provider:'cisce', sourceId:'original-syllabus', edition:'Fixture edition', version:'1.1.0'}});
  store.addNode(InMemoryAdapterStore.node({
    catalogId: 'concept_int', kind: 'concept', title: 'Integers', parentId: 'topic_math_7', subject: 'Mathematics', board: 'CISCE', classLevel: '7',
    source: { provider: 'cisce', sourceId: 'original-book', edition:'Fixture edition', version: '1.1.0' },
  }));
  const adapter = new CatalogDtoAdapter(store);
  const graph = await adapter.getSyllabus('CISCE', '7', 'Mathematics', 'en');
  assert.ok(graph, 'released syllabus returned');
  assert.equal(graph.syllabus.subject, 'Mathematics');
  assert.equal(graph.syllabus.id, 'curriculum');
  assert.deepEqual(graph.syllabus.textbooks, [{id:'book', title:'Reviewed textbook', chapterIds:['chapter']}]);
  assert.deepEqual(graph.syllabus.chapters, [{id:'chapter', title:'Reviewed chapter', textbookId:'book', topicIds:['topic_math_7'], status:'official'}]);
  assert.equal(graph.syllabus.provenance.provider, 'cisce');
  assert.equal(graph.syllabus.provenance.sourceId, 'original-syllabus');
  assert.equal(graph.concepts[0].provenance.sourceId, 'original-book');
  assert.equal(graph.syllabus.provenance.version, '1.1.0');
  assert.deepEqual(graph.syllabus.availableLocales, ['en']);
  assert.equal(graph.concepts.length, 1);
  assert.equal(graph.concepts[0].id, 'concept_int');
  assert.equal(graph.concepts[0].status, 'official');

  // A selection with no released source is null, never an invented syllabus.
  const miss = await adapter.getSyllabus('CISCE', '7', 'History', 'en');
  assert.equal(miss, null, 'unreleased selection is a miss (null), not invented curriculum');
});

test('locale/source-language distinction preserved: released locales gate what is served; authored language never fabricates a locale', async () => {
  const store = new InMemoryAdapterStore();
  addHierarchy(store, { catalogId:'topic_math_7', title:'Fractions', subject:'Mathematics', board:'CISCE', classLevel:'7' });
  // Concept authored in Hindi but released ONLY for English.
  store.addNode(InMemoryAdapterStore.node({
    catalogId: 'concept_frac', kind: 'concept', title: 'Fractions', parentId: 'topic_math_7', subject: 'Mathematics', board: 'CISCE', classLevel: '7',
    authoredLanguage: 'hi', renditionLanguage: 'en', releasedLocales: ['en'], source: { provider: 'cisce', sourceId:'original-translation', edition:'Translated fixture', version: '2.0.0' },
  }));
  const adapter = new CatalogDtoAdapter(store);

  // Requested en: served, not languageUnavailable.
  const en = await adapter.getConcept('concept_frac', 'en');
  assert.ok(en, 'en-requested concept served');
  assert.equal(en.languageUnavailable, false);
  assert.deepEqual(en.availableLocales, ['en'], 'released locales are real, authored language hi is not offered');

  // Requested hi: the concept is released+eligible but NOT supported in Hindi.
  const hi = await adapter.getConcept('concept_frac', 'hi');
  assert.ok(hi, 'concept exists (released) so it is not a null miss');
  assert.equal(hi.languageUnavailable, true, 'present but not supported in Hindi');
  assert.deepEqual(hi.availableLocales, ['en'], 'only English is actually available');
  assert.equal(hi.locale, 'en', 'the fallback keeps the released rendition language');
  assert.equal(hi.authoredLanguage, 'hi');
});

test('authoring representations are preserved unchanged on the concept DTO', async () => {
  const store = new InMemoryAdapterStore();
  addHierarchy(store, { catalogId:'topic_math_7', title:'Integers', subject:'Mathematics' });
  const reps = [
    InMemoryAdapterStore.rep({ id: 'rep_int_numline', kind: 'number-line', alternative: 'draw a number line', numberLine: { minimum: -5, maximum: 5, divisions: 10, initial: 0 } }),
    InMemoryAdapterStore.rep({ id: 'rep_int_visual', kind: 'diagram', alternative: 'show integer chips' }),
  ];
  store.addNode(InMemoryAdapterStore.node({ catalogId: 'concept_int', kind: 'concept', title: 'Integers', parentId: 'topic_math_7', subject: 'Mathematics', representations: reps }));
  const adapter = new CatalogDtoAdapter(store);
  const concept = await adapter.getConcept('concept_int', 'en');
  assert.ok(concept);
  assert.equal(concept.representations.length, 2, 'both authored representations preserved');
  assert.equal(concept.representations[0].kind, 'number-line');
  assert.deepEqual(concept.representations[0].numberLine, { minimum: -5, maximum: 5, divisions: 10, initial: 0 });
  assert.equal(concept.representations[1].kind, 'diagram');
  assert.equal(concept.representations[0].alternative, 'draw a number line');
});

test('an English rendition opened from Bengali stays English and omits teaching material until that rendition is available', async () => {
  const store = new InMemoryAdapterStore();
  addHierarchy(store, { catalogId: 'topic_extent', title: 'Extent', subject: 'Mathematics' }, {authoredLanguage:'hi', renditionLanguage:'en'});
  store.addNode(InMemoryAdapterStore.node({
    catalogId: 'concept_extent', title: 'Extent', parentId: 'topic_extent', subject: 'Mathematics',
    authoredLanguage: 'hi', renditionLanguage: 'en', releasedLocales: ['en', 'bn'],
    representations: [InMemoryAdapterStore.rep({ alternative: 'An English diagram' })],
  }));
  const adapter = new CatalogDtoAdapter(store);
  const fallback = await adapter.getConcept('concept_extent', 'bn');
  assert.equal(fallback.locale, 'en');
  assert.equal(fallback.authoredLanguage, 'hi');
  assert.equal(fallback.languageUnavailable, true);
  assert.deepEqual(fallback.representations, []);
  const english = await adapter.getConcept('concept_extent', 'en');
  assert.equal(english.languageUnavailable, false);
  assert.equal(english.representations[0].alternative, 'An English diagram');
  const syllabus = await adapter.getSyllabus('Sample', '6', 'Mathematics', 'bn');
  assert.equal(syllabus.syllabus.contentLocale, 'en');
  assert.equal(syllabus.concepts[0].languageUnavailable, true);
  assert.deepEqual(syllabus.concepts[0].representations, []);
});

test('a release in another language does not authorize the supplied original rendition', async () => {
  const store = new InMemoryAdapterStore();
  store.addNode(InMemoryAdapterStore.node({
    catalogId: 'concept_only', title: 'একক', subject: 'Mathematics',
    authoredLanguage: 'bn', releasedLocales: ['en'],
  }));
  const adapter = new CatalogDtoAdapter(store);
  assert.equal(await adapter.getConcept('concept_only', 'en'), null);
  assert.equal(await adapter.getSubjects('Sample', '6'), null);
});

test('getSubjects returns only subjects with released eligible content; null when none', async () => {
  const store = new InMemoryAdapterStore();
  addHierarchy(store, { catalogId:'topic_math_7', title:'Fractions', subject:'Mathematics', board:'CISCE', classLevel:'7' });
  store.addNode(InMemoryAdapterStore.node({ catalogId: 'concept_math', kind: 'concept', title: 'Fractions', parentId:'topic_math_7', subject: 'Mathematics', board: 'CISCE', classLevel: '7' }));
  store.addNode(InMemoryAdapterStore.node({ catalogId: 'concept_sci', kind: 'concept', title: 'Matter', subject: 'Science', board: 'CISCE', classLevel: '8' }));
  // Unreleased subject never listed.
  store.addNode(InMemoryAdapterStore.node({ catalogId: 'concept_hist', kind: 'concept', title: 'Kings', subject: 'History', board: 'CISCE', classLevel: '7', sourceRelease: 'pending', releasedLocales: [] }));
  const adapter = new CatalogDtoAdapter(store);
  const subjects = await adapter.getSubjects('CISCE', '7');
  assert.deepEqual([...subjects.subjects], ['Mathematics'], 'only released, eligible subjects listed');
  const none = await adapter.getSubjects('CISCE', '12');
  assert.equal(none, null, 'no released content for the level is a null miss');
});

test('unknown / unreleased / not-eligible concept returns null — a miss is null (never invented)', async () => {
  const store = new InMemoryAdapterStore();
  store.addNode(InMemoryAdapterStore.node({ catalogId: 'concept_draft', kind: 'concept', title: 'Draft', parentId: 'topic_x', subject: 'Mathematics', sourceRelease: 'pending', releasedLocales: [], eligibleForRetrieval: false }));
  const adapter = new CatalogDtoAdapter(store);
  const unknown = await adapter.getConcept('no_such_concept', 'en');
  assert.equal(unknown, null, 'unknown concept is null');
  const unreleased = await adapter.getConcept('concept_draft', 'en');
  assert.equal(unreleased, null, 'unreleased/not-eligible concept is null');
});

test('withdrawal / pointer demotion / source rejection immediately change adapter output (server-live, no cache)', async () => {
  const store = new InMemoryAdapterStore();
  addHierarchy(store, { catalogId: 'topic_math_8', title: 'Algebra', subject: 'Mathematics', board:'CISCE', classLevel:'8' });
  store.addNode(InMemoryAdapterStore.node({ catalogId: 'concept_alg', kind: 'concept', title: 'Algebra', parentId: 'topic_math_8', subject: 'Mathematics', board: 'CISCE', classLevel: '8' }));
  const adapter = new CatalogDtoAdapter(store);

  let before = await adapter.getSyllabus('CISCE', '8', 'Mathematics', 'en');
  assert.ok(before, 'served before withdrawal');

  // Withdraw: no released locale remains.
  store.removeNode('concept_alg');
  store.addNode(InMemoryAdapterStore.node({ catalogId: 'concept_alg', kind: 'concept', title: 'Algebra', parentId: 'topic_math_8', subject: 'Mathematics', board: 'CISCE', classLevel: '8', releasedLocales: [], sourceRelease: 'rejected' }));
  let after = await adapter.getSyllabus('CISCE', '8', 'Mathematics', 'en');
  assert.equal(after, null, 'withdrawal removes the syllabus (server-live)');

  // Re-release restores it immediately.
  store.removeNode('concept_alg');
  store.addNode(InMemoryAdapterStore.node({ catalogId: 'concept_alg', kind: 'concept', title: 'Algebra', parentId: 'topic_math_8', subject: 'Mathematics', board: 'CISCE', classLevel: '8', releasedLocales: ['en'] }));
  after = await adapter.getSyllabus('CISCE', '8', 'Mathematics', 'en');
  assert.ok(after, 'server-live: release restores delivery immediately');
});

test('getSyllabus maps topics with their released concept ids into the reviewed graph DTO', async () => {
  const store = new InMemoryAdapterStore();
  addHierarchy(store, { catalogId: 'topic_num', title: 'Number System', subject: 'Mathematics', board: 'CISCE', classLevel: '7' });
  store.addNode(InMemoryAdapterStore.node({ catalogId: 'concept_int', kind: 'concept', title: 'Integers', parentId: 'topic_num', subject: 'Mathematics', board: 'CISCE', classLevel: '7' }));
  store.addNode(InMemoryAdapterStore.node({ catalogId: 'concept_frac', kind: 'concept', title: 'Fractions', parentId: 'topic_num', subject: 'Mathematics', board: 'CISCE', classLevel: '7' }));
  const adapter = new CatalogDtoAdapter(store);
  const graph = await adapter.getSyllabus('CISCE', '7', 'Mathematics', 'en');
  assert.ok(graph);
  assert.equal(graph.topics.length, 1, 'topic from the selection mapped into the graph');
  assert.equal(graph.topics[0].id, 'topic_num');
  assert.equal(graph.topics[0].conceptIds.length, 2, 'both released concepts gathered under the topic');
  assert.deepEqual(new Set(graph.topics[0].conceptIds), new Set(['concept_int', 'concept_frac']));
  assert.equal(graph.topics[0].status, 'official');
  for (const change of [{subject:'Other subject'}, {eligibleForRetrieval:false}, {sourceRelease:'rejected'}, {kind:'book'}]) {
    const topic = InMemoryAdapterStore.node({ catalogId: 'topic_num', kind:'topic', parentId:'chapter', title:'Other title', board:'CISCE', classLevel:'7', subject:'Mathematics', ...change });
    store.setNode(topic);
    assert.equal(await adapter.getSyllabus('CISCE', '7', 'Mathematics', 'en'), null);
    assert.equal(await adapter.getConcept('concept_frac', 'en'), null);
    assert.equal(await adapter.getSubjects('CISCE', '7'), null);
  }
});

test('the frontend repository accepts the reviewed graph and preserves the source language for a Bengali reader', async t => {
  const { configureMock, seedDemo } = await import('../../../../frontend/legacy/services/workspaceService.ts');
  const { configureContentRepository, getContentRepository } = await import('../../../../frontend/legacy/services/contentRepository.ts');
  const memory = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: key => memory.delete(key),
  } });
  globalThis.window = { dispatchEvent() {} };
  t.after(() => { configureContentRepository(null); delete globalThis.localStorage; delete globalThis.window; });
  configureMock({ latency: 0, fault: 'none' });
  seedDemo('adult');
  const store = new InMemoryAdapterStore();
  const selection = { board: 'Reviewed fixture', classLevel: '7', subject: 'Mathematics' };
  addHierarchy(store, { ...selection, catalogId: 'topic', title: 'Fractions' });
  store.addNode(InMemoryAdapterStore.node({ ...selection, catalogId: 'fraction', title: 'Comparing fractions',
    kind: 'concept', parentId: 'topic', representations: [InMemoryAdapterStore.rep()] }));
  const adapter = new CatalogDtoAdapter(store);
  configureContentRepository({
    getSyllabus: (query, ctx) => adapter.getSyllabus(query.board, query.classLevel, query.subject, ctx.locale),
    getConcept: (id, ctx) => adapter.getConcept(id, ctx.locale),
  });
  const repository = getContentRepository({personId:'demo-adult', workspaceId:'demo-adult:student', role:'student', locale:'bn'});
  const syllabus = await repository.getSyllabus(selection.board, selection.classLevel, selection.subject);
  assert.equal(syllabus.contentLocale, 'en');
  assert.equal((await repository.getChapters(syllabus.id))[0].id, 'chapter');
  const concept = await repository.getConcept('fraction');
  assert.equal(concept.locale, 'en');
  assert.equal(concept.languageUnavailable, true);
  assert.deepEqual(concept.representations, []);
});

test('stable concept IDs select complete reviewed language paths and keep unsupported or unproved languages out of the frontend', async () => {
  const store = new InMemoryAdapterStore();
  for (const language of ['en', 'bn', 'ta']) {
    const scope = { subject: 'Mathematics', authoredLanguage: language, releasedLocales: ['en', 'hi', 'bn', 'ta'] };
    addHierarchy(store, { ...scope, catalogId: 'topic', title: 'T' }, scope);
    store.addNode(InMemoryAdapterStore.node({ ...scope, catalogId: 'fraction', title: language + ' title', parentId: 'topic',
      representations:[InMemoryAdapterStore.rep({alternative:language + ' description'})] }));
  }
  const adapter = new CatalogDtoAdapter(store);
  const graph = await adapter.getSyllabus('Sample', '6', 'Mathematics', 'bn');
  assert.deepEqual(graph.syllabus.availableLocales, ['bn','en']);
  assert.equal(graph.concepts[0].title, 'bn title');
  assert.equal((await adapter.getConcept('fraction','en')).title, 'en title');
  assert.equal((await adapter.getConcept('fraction','bn')).title, 'bn title');
  const options = await adapter.getSubjects('Sample','6');
  assert.deepEqual(options.curricula.map(item => item.language).sort(), ['bn','en']);
  const choice = { curriculumId: 'curriculum', language: 'en' };
  const fallback = await adapter.getSyllabus('Sample','6','Mathematics','hi',choice);
  assert.equal(fallback.concepts[0].languageUnavailable, false);
  assert.equal(fallback.concepts[0].representations[0].alternative, 'en description');
  assert.deepEqual(fallback.concepts[0].availableLocales, ['bn','en']);
  assert.equal((await adapter.getConcept('fraction','hi',choice)).locale, 'en');
});

test('multiple curricula expose independently selectable versions and require original source identity', async () => {
  const store = new InMemoryAdapterStore();
  for (const suffix of ['one','two']) {
    let parentId = null;
    for (const kind of ['curriculum','book','chapter','topic','concept']) {
      const catalogId = kind + '-' + suffix;
      const version = suffix === 'one' ? '2023' : '2025';
      store.addNode(InMemoryAdapterStore.node({kind, catalogId, parentId, subject:'Mathematics', title:'Mathematics',
        source:{provider:'Publisher '+suffix, sourceId:'original-'+suffix, edition:'Edition '+version, version}}));
      parentId = catalogId;
    }
  }
  const adapter = new CatalogDtoAdapter(store);
  assert.equal(await adapter.getSyllabus('Sample','6','Mathematics','en'), null);
  const options = await adapter.getSubjects('Sample','6');
  assert.equal(options.curricula.length, 2);
  assert.deepEqual(options.curricula.map(option => [option.title, option.language, option.provenance.provider, option.edition, option.provenance.version]),
    [['Mathematics','en','Publisher one','Edition 2023','2023'],['Mathematics','en','Publisher two','Edition 2025','2025']]);
  for (const option of options.curricula) {
    const graph = await adapter.getSyllabus('Sample','6','Mathematics','en',{curriculumId:option.id, language:option.language});
    assert.equal(graph.syllabus.id, option.id);
    assert.deepEqual(graph.syllabus.provenance, option.provenance);
    assert.equal(graph.concepts.length, 1);
  }
  store.setNode(InMemoryAdapterStore.node({kind:'concept',catalogId:'concept-one',parentId:'topic-one',subject:'Mathematics',title:'Unverified original',source:{provider:'Fixture',version:'1'}}));
  assert.equal(await adapter.getConcept('concept-one'), null);
  assert.deepEqual((await adapter.getSubjects('Sample','6')).curricula.map(item => item.id),['curriculum-two']);
});
