import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { configureMock, seedDemo } from '../legacy/services/workspaceService.ts';
import { configureContentRepository, getContentRepository, SAMPLE_SELECTION } from '../legacy/services/contentRepository.ts';
import { removeConfirmedCurriculumDrafts, reviewDeviceCurriculumDrafts } from '../src/services/localMigrationService.ts';
import { configureTeachingInterface, getTeachingInterface } from '../legacy/services/teachingInterface.ts';

const memory = new Map();
globalThis.localStorage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)), removeItem: key => memory.delete(key) };
globalThis.window = { dispatchEvent() {} };
globalThis.CustomEvent ??= class { constructor(type) { this.type = type; } };
const ctx = (person = 'adult', locale = 'en') => ({ personId: `demo-${person}`, workspaceId: `demo-${person}:student`, role: 'student', locale });
const query = { board: 'Unconnected board', classLevel: '7', subject: 'My subject' };
const syllabus = (repository, selection = query) => repository.getSyllabus(selection.board, selection.classLevel, selection.subject);
const contentKey = 'visionary_content_v1';
const source = { provider: 'Reviewed syllabus fixture', sourceId: 'board:7:subject', version: '2026.1' };
const officialConcept = (overrides = {}) => ({ id: 'official:concept', title: 'Supplied concept', topicId: 'official:topic', prerequisiteIds: [], status: 'official', representations: [], audience: 'general', locale: 'en', availableLocales: ['en'], provenance: source, ...overrides });
const officialGraph = (overrides = {}) => ({
 syllabus: { ...query, id: 'official:syllabus', status: 'official', contentLocale: 'en', availableLocales: ['en'], provenance: source, textbooks: [{ id: 'official:book', title: 'Supplied textbook', chapterIds: ['official:chapter'] }], chapters: [{ id: 'official:chapter', title: 'Supplied chapter', textbookId: 'official:book', topicIds: ['official:topic'], status: 'official' }] },
 topics: [{ id: 'official:topic', title: 'Supplied topic', chapterId: 'official:chapter', conceptIds: ['official:concept'], status: 'official' }],
 concepts: [officialConcept()], ...overrides,
});
const ready = (locale = 'en') => ({ status: 'ready', source: 'adapter', text: 'Adapter contract fixture — no answer-quality assertion.', locale, promptVersion: 'test-v1' });

test('reviewed number-line and chart payloads validate before replacing saved content',async()=>{
 memory.clear();configureMock({latency:0,fault:'none'});seedDemo('adult');configureContentRepository(null);
 const repo=getContentRepository(ctx());await syllabus(repo);const before=memory.get(contentKey);
 for(const representation of [
  {id:'line',kind:'number-line',alternative:'Equal parts',numberLine:{minimum:0,maximum:1,divisions:0,initial:0}},
  {id:'line',kind:'number-line',alternative:'Equal parts',numberLine:{minimum:1,maximum:0,divisions:8,initial:4}},
  {id:'line',kind:'number-line',alternative:'Equal parts',numberLine:{minimum:0,maximum:1,divisions:8,initial:9}},
  {id:'chart',kind:'diagram',alternative:'Sample data',series:[{label:'Week',value:20},{label:'Week',value:30}]},
  {id:'chart',kind:'diagram',alternative:'Sample data',series:[{label:'A',value:-1},{label:'B',value:20}]},
 ]){configureContentRepository({async getSyllabus(){return officialGraph({concepts:[officialConcept({representations:[representation]})]});}});await assert.rejects(syllabus(repo),/data is unavailable/);assert.equal(memory.get(contentKey),before);}
 configureContentRepository({async getSyllabus(){return officialGraph({concepts:[officialConcept({representations:[{id:'line',kind:'number-line',alternative:'Eight equal parts',numberLine:{minimum:0,maximum:1,divisions:8,initial:4}},{id:'chart',kind:'diagram',alternative:'Recorded values',series:[{label:'A',value:0},{label:'B',value:20}]}]})]});}});
 await syllabus(repo);const concepts=await repo.getConcepts('official:topic');assert.equal(concepts[0].representations[0].numberLine.divisions,8);assert.equal(concepts[0].representations[1].series[0].value,0);
});

beforeEach(() => {
 memory.clear(); configureContentRepository(null); configureTeachingInterface(null);
 configureMock({ latency: 0, fault: 'none', now: () => new Date('2026-09-23T12:00:00Z') }); seedDemo('adult');
});

test('a database miss persists a numbered provisional hierarchy and one scoped gap without invented teaching content', async () => {
 const repository = getContentRepository(ctx()); const first = await syllabus(repository);
 assert.equal(first.status, 'provisional'); assert.match(first.id, /^provisional:[a-f0-9]{16}$/);
 const chapters = await repository.getChapters(first.id); const topics = await repository.getTopics(chapters[0].id); const concepts = await repository.getConcepts(topics[0].id);
 assert.equal(chapters[0].title, 'Chapter 1'); assert.equal(topics[0].title, 'Topic 1'); assert.equal(concepts[0].title, 'Concept 1');
 assert.equal(concepts[0].explanation, undefined); assert.equal(concepts[0].check, undefined); assert.equal(concepts[0].project, undefined);
 assert.deepEqual(await syllabus(getContentRepository(ctx())), first);
 const gaps = await repository.getDataGaps(); assert.equal(gaps.length, 1); assert.equal(gaps[0].user_id, ctx().personId); assert.equal(gaps[0].subject, query.subject); assert.ok(gaps[0].timestamp);
 assert.deepEqual(await getContentRepository(ctx('minor-cbse')).getDataGaps(), []);
 assert.equal(await getContentRepository(ctx('minor-cbse')).getConcept(concepts[0].id), null);
});

test('the earlier editor produces a restorable authored outline with exact device-copy cleanup', async () => {
 const owner = ctx();
 const repository = getContentRepository(owner);
 const outline = await syllabus(repository);
 assert.equal(reviewDeviceCurriculumDrafts(owner.personId, 'student').rows.length, 0);
 await repository.renameProvisional(outline.chapters[0].id, 'My chapter on motion');
 const review = reviewDeviceCurriculumDrafts(owner.personId, 'student');
 assert.equal(review.rows.length, 1);
 assert.equal(review.rows[0].id, outline.id);
 assert.equal(review.rows[0].labels.chapter, 'My chapter on motion');
 assert.equal(review.rows[0].selection.subject, query.subject);
 memory.set(contentKey, review.sourceBytes + ' ');
 assert.equal(removeConfirmedCurriculumDrafts(review, [outline.id]), false);
 assert.equal(memory.get(contentKey), review.sourceBytes + ' ');
 memory.set(contentKey, review.sourceBytes);
 assert.equal(removeConfirmedCurriculumDrafts(review, [outline.id]), true);
 assert.equal(memory.get(contentKey), undefined);
});

test('content issues are local, workspace-scoped and retryable without duplicate reports', async () => {
 configureContentRepository({ async getSyllabus() { return officialGraph(); } });
 const repository = getContentRepository(ctx());
 await syllabus(repository);
 const first = await repository.reportIssue('official:concept', 'translation', 'hi');
 assert.equal(first.locale, 'hi');
 assert.equal(first.sourceVersion, source.version);
 assert.equal(first.state, 'saved-locally');
 assert.equal((await repository.reportIssue('official:concept', 'translation', 'hi')).id, first.id);
 assert.deepEqual(await getContentRepository(ctx()).getContentIssues(), [first]);
 const set = localStorage.setItem; localStorage.setItem = () => { throw Error('full'); };
 try { await assert.rejects(repository.reportIssue('official:concept', 'question'), /could not be saved/); }
 finally { localStorage.setItem = set; }
 assert.deepEqual(await repository.getContentIssues(), [first]);
 const retried = await repository.reportIssue('official:concept', 'question');
 assert.notEqual(retried.id, first.id);
 assert.equal((await repository.getContentIssues()).length, 2);
 await assert.rejects(repository.reportIssue('official:concept', 'unknown'), /valid content issue/);
 seedDemo('minor-cbse');
 assert.deepEqual(await getContentRepository(ctx('minor-cbse')).getContentIssues(), []);
 await assert.rejects(getContentRepository(ctx('minor-cbse')).reportIssue('official:concept', 'source'), /unavailable in your workspace/);
});

test('duplicate or incomplete project criteria cannot replace a saved curriculum', async () => {
 const repository = getContentRepository(ctx());
 configureContentRepository({ async getSyllabus() { return officialGraph({ concepts: [officialConcept({ project: { title: 'Apply', brief: 'Make an artifact.', criteria: [{ id: 'same', label: 'First', prompt: 'Show work.' }, { id: 'same', label: 'Second', prompt: 'Reflect.' }] } })] }); } });
 await assert.rejects(syllabus(repository), /project criteria/);
 assert.equal(memory.get(contentKey), undefined);
 configureContentRepository({ async getSyllabus() { return officialGraph({ concepts: [officialConcept({ project: { title: 'Apply', brief: 'Make an artifact.', criteria: [{ id: 'evidence', label: '', prompt: 'Show work.' }] } })] }); } });
 await assert.rejects(syllabus(repository), /project criteria/);
 assert.equal(memory.get(contentKey), undefined);
});

test('new provisional object IDs never contain raw personal labels and remain deterministic', async () => {
 const sensitive = { board: 'person@example.test', classLevel: '+91 98765 43210', subject: 'My private name' };
 const a = await syllabus(getContentRepository(ctx()), sensitive); const b = await syllabus(getContentRepository(ctx('minor-cbse')), sensitive);
 assert.equal(a.id, b.id); assert.match(a.id, /^provisional:[a-f0-9]{16}$/);
 assert.ok(!a.id.includes('example')); assert.ok(!JSON.stringify(a.textbooks).includes('private'));
 assert.notEqual(a.id, (await syllabus(getContentRepository(ctx()), { ...sensitive, subject: 'Other subject' })).id);
});

test('renaming owned provisional nodes survives reload and failed writes retain the prior name', async () => {
 const repository = getContentRepository(ctx()); const graph = await syllabus(repository); const chapter = graph.chapters[0];
 await repository.renameProvisional(chapter.id, 'My chapter');
 assert.equal((await getContentRepository(ctx()).getChapters(graph.id))[0].title, 'My chapter');
 const set = localStorage.setItem; localStorage.setItem = () => { throw Error('full'); };
 try { await assert.rejects(repository.renameProvisional(chapter.id, 'Not saved'), /could not be saved/); }
 finally { localStorage.setItem = set; }
 assert.equal((await repository.getChapters(graph.id))[0].title, 'My chapter');
 await assert.rejects(getContentRepository(ctx('minor-cbse')).renameProvisional(chapter.id, 'Not mine'), /Only your provisional/);
 await assert.rejects(repository.renameProvisional(chapter.id, '  '), /Enter a name/);
});

test('official arrival maps a provisional concept without changing its progress/session identifier', async () => {
 const repository = getContentRepository(ctx()); const provisional = await syllabus(repository);
 const topic = (await repository.getTopics(provisional.chapters[0].id))[0]; const previous = (await repository.getConcepts(topic.id))[0];
 const ownedProgress = { conceptId: previous.id, completedChecks: 2 }; memory.set('test_owned_progress', JSON.stringify(ownedProgress));
 configureContentRepository({ async getSyllabus() { return officialGraph(); } });
 const supplied = await syllabus(repository); assert.equal(supplied.status, 'official');
 await repository.mapProvisional(previous.id, 'official:concept');
 const mapped = await repository.getConcept(previous.id);
 assert.equal(mapped.id, previous.id); assert.equal(mapped.officialId, 'official:concept'); assert.equal(mapped.status, 'official');
 assert.deepEqual(JSON.parse(memory.get('test_owned_progress')), ownedProgress);
 assert.ok((await repository.getDataGaps())[0].resolvedAt);
 assert.equal((await repository.getChapters(provisional.id))[0].id, provisional.chapters[0].id);
 configureContentRepository(null);
 assert.equal((await syllabus(repository)).id, supplied.id, 'disconnecting the adapter retains the previously received official graph');
});

test('mapping a second provisional activity cannot make an official target ambiguous',async()=>{
 const repo=getContentRepository(ctx());const first=await syllabus(repo);const a=(await repo.getConcepts((await repo.getTopics(first.chapters[0].id))[0].id))[0];
 const second=await syllabus(repo,{...query,subject:'Another subject'});const b=(await repo.getConcepts((await repo.getTopics(second.chapters[0].id))[0].id))[0];
 configureContentRepository({async getSyllabus(){return officialGraph();}});await syllabus(repo);await repo.mapProvisional(a.id,'official:concept');const before=memory.get(contentKey);
 await assert.rejects(repo.mapProvisional(b.id,'official:concept'),/mapping|mapped/);assert.equal(memory.get(contentKey),before);assert.equal(await repo.resolveProgressId('official:concept'),a.id);
});

test('late mapping cannot replace the reviewed alias saved while target lookup was pending',async()=>{
 const repo=getContentRepository(ctx());const previous=await syllabus(repo);const concept=(await repo.getConcepts((await repo.getTopics(previous.chapters[0].id))[0].id))[0];
 configureContentRepository({async getSyllabus(){return officialGraph();}});await syllabus(repo);
 let release,started;const waiting=new Promise(resolve=>{started=resolve;});configureContentRepository({async getSyllabus(){return null;},async getConcept(){started();return new Promise(resolve=>{release=()=>resolve(officialConcept({id:'official:other'}));});}});
 const pending=repo.mapProvisional(concept.id,'official:other');await waiting;await repo.mapProvisional(concept.id,'official:concept');const before=memory.get(contentKey);release();
 await assert.rejects(pending,/changed|mapped/);assert.equal(memory.get(contentKey),before);assert.equal((await repo.getConcept(concept.id)).officialId,'official:concept');
});

test('malformed retained aliases cannot be treated as valid mappings or silently replaced',async()=>{
 const repo=getContentRepository(ctx());await syllabus(repo);const valid=memory.get(contentKey);
 for(const aliases of [[],null,{'legacy':' '},{a:'same',b:'same'}]){const db=JSON.parse(valid);db.spaces[ctx().workspaceId].aliases=aliases;memory.set(contentKey,JSON.stringify(db));const before=memory.get(contentKey);
  await assert.rejects(repo.resolveProgressId('same'),/mapping/);assert.equal(memory.get(contentKey),before);
 }
 memory.set(contentKey,valid);assert.equal(await repo.resolveProgressId('same'),'same');
});

test('a provisional rename during remote mapping lookup preserves the newer saved activity',async()=>{
 const repo=getContentRepository(ctx());const previous=await syllabus(repo);const concept=(await repo.getConcepts((await repo.getTopics(previous.chapters[0].id))[0].id))[0];
 let release,started;const waiting=new Promise(resolve=>{started=resolve;});configureContentRepository({async getSyllabus(){return null;},async getConcept(){started();return new Promise(resolve=>{release=()=>resolve(officialConcept());});}});
 const pending=repo.mapProvisional(concept.id,'official:concept');await waiting;await repo.renameProvisional(concept.id,'Newer saved title');const before=memory.get(contentKey);release();
 await assert.rejects(pending,/changed/);assert.equal(memory.get(contentKey),before);
});

test('existing owned legacy IDs are reused rather than rewritten', async () => {
 const repository = getContentRepository(ctx()); const result = await syllabus(repository); const db = JSON.parse(memory.get(contentKey));
 const oldId = `provisional:${encodeURIComponent(JSON.stringify(query))}`;
 const graph = db.spaces[ctx().workspaceId].graphs[0];
 db.spaces[ctx().workspaceId].graphs[0] = JSON.parse(JSON.stringify(graph).split(result.id).join(oldId));
 memory.set(contentKey, JSON.stringify(db));
 assert.equal((await syllabus(repository)).id, oldId);
 assert.equal((await repository.getChapters(oldId))[0].id, `${oldId}:chapter:1`);
});

test('sample concepts are available after syllabus retrieval and resolve English, Hindi and Bengali independently', async () => {
 await syllabus(getContentRepository(ctx()), SAMPLE_SELECTION);
 for (const [locale, script] of [['en', /cube/i], ['hi', /[\u0900-\u097f]/], ['bn', /[\u0980-\u09ff]/]]) {
  const repository = getContentRepository(ctx('adult', locale)); const concept = await repository.getConcept('sample:cube:concept');
  assert.equal(concept.locale, locale); assert.equal(concept.status, 'sample'); assert.match(concept.title, script);
  assert.equal(concept.check.source, 'authored-sample'); assert.equal(concept.id, 'sample:cube:concept');
  assert.match((await repository.getChapters('sample:math'))[1].title, script);
 }
 assert.equal(await getContentRepository(ctx()).getConcept('never-present'), null);
});

test('adult content is rejected for minors and unauthorized workspace identities fail before content access', async () => {
 configureContentRepository({ async getSyllabus() { return officialGraph({ concepts: [officialConcept({ audience: 'adult' })] }); }, async getConcept() { return officialConcept({ audience: 'adult' }); } });
 const minor = getContentRepository(ctx('minor-cbse')); const graph = await syllabus(minor);
 assert.equal(await minor.getConcept('official:concept'), null);
 assert.deepEqual(await minor.getConcepts(graph.chapters[0].topicIds[0]), []);
 assert.equal((await getContentRepository(ctx()).getConcept('official:concept')).audience, 'adult');
 assert.throws(() => getContentRepository({ ...ctx(), personId: 'demo-parent' }), /access/);
});

test('invalid remote content cannot replace saved curriculum and unsuccessful writes leave no phantom graph', async () => {
 const repository = getContentRepository(ctx()); await syllabus(repository); const before = memory.get(contentKey);
 configureContentRepository({ async getSyllabus() { const graph = officialGraph(); graph.concepts[0].check = { id: 'bad', prompt: 'Question', options: [], answerIndex: 99, source: 'database' }; return graph; } });
 await assert.rejects(syllabus(repository), /incomplete question/); assert.equal(memory.get(contentKey), before);
 configureContentRepository({ async getSyllabus() { const graph = officialGraph(); graph.syllabus.subject = 'Other'; return graph; } });
 await assert.rejects(syllabus(repository), /does not match/); assert.equal(memory.get(contentKey), before);
 configureContentRepository(null); const set = localStorage.setItem; localStorage.setItem = () => { throw Error('full'); };
 try { await assert.rejects(syllabus(repository, { ...query, subject: 'New' }), /could not be saved/); } finally { localStorage.setItem = set; }
 assert.equal(memory.get(contentKey), before);
});

test('connected curriculum requires a source version and explicit concept-language availability', async () => {
 const repository = getContentRepository(ctx()); const before = memory.get(contentKey);
 for (const changed of [
  graph => { delete graph.syllabus.provenance; },
  graph => { graph.syllabus.availableLocales = []; },
  graph => { graph.concepts[0].locale = 'hi'; },
  graph => { graph.concepts[0].availableLocales = ['bn']; },
 ]) {
  configureContentRepository({ async getSyllabus() { const graph = officialGraph(); changed(graph); return graph; } });
  await assert.rejects(syllabus(repository), /source version and explicit language availability/);
  assert.equal(memory.get(contentKey), before);
 }
 configureContentRepository({ async getSyllabus() { return null; }, async getConcept() { return officialConcept({ provenance: undefined }); } });
 await assert.rejects(repository.getConcept('official:concept'), /source version/);
});

test('a source-language outline cannot masquerade as translated teaching; localized graph versions coexist', async () => {
 const english = officialGraph({ concepts: [officialConcept({ explanation: 'An English explanation.', check: { id: 'check', prompt: 'English question?', options: ['A', 'B'], answerIndex: 0, source: 'database' } })] });
 configureContentRepository({ async getSyllabus() { return english; } });
 await syllabus(getContentRepository(ctx('adult', 'hi')));
 const hindiRepository = getContentRepository(ctx('adult', 'hi'));
 const fallback = await hindiRepository.getConcept('official:concept');
 assert.equal(fallback.locale, 'en');
 assert.equal(fallback.languageUnavailable, true);
 assert.equal(fallback.explanation, undefined);
 assert.equal(fallback.check, undefined);
 const concepts = await hindiRepository.getConcepts('official:topic');
 assert.equal(concepts[0].languageUnavailable, true);
 const hindi = officialGraph({
  syllabus: { ...english.syllabus, contentLocale: 'hi', availableLocales: ['en', 'hi'] },
  concepts: [officialConcept({ title: 'सत्यापित अवधारणा', locale: 'hi', availableLocales: ['en', 'hi'], explanation: 'हिंदी में व्याख्या।' })],
 });
 configureContentRepository({ async getSyllabus() { return hindi; } });
 await syllabus(hindiRepository);
 assert.equal((await hindiRepository.getConcept('official:concept')).explanation, 'हिंदी में व्याख्या।');
 configureContentRepository(null);
 assert.equal((await getContentRepository(ctx()).getConcept('official:concept')).explanation, 'An English explanation.');
 assert.equal((await hindiRepository.getConcept('official:concept')).locale, 'hi');
});

test('content requests cancel promptly, including adapters that ignore the cancellation signal', async () => {
 const controller = new AbortController(); let resolve;
 configureContentRepository({ getSyllabus: () => new Promise(done => { resolve = done; }) });
 const pending = syllabus(getContentRepository({ ...ctx(), signal: controller.signal })); controller.abort();
 await assert.rejects(pending, { name: 'AbortError' }); resolve(officialGraph()); await Promise.resolve();
 assert.equal(memory.get(contentKey), undefined);
 assert.throws(() => getContentRepository({ ...ctx(), signal: controller.signal }), { name: 'AbortError' });
});

test('unconnected teaching returns an honest status for all modes and creates no generated answer or storage record', async () => {
 const api = getTeachingInterface(ctx()); const before = new Map(memory);
 for (const method of ['requestExplanation', 'requestPracticeQuestion', 'requestFeedback', 'requestProjectGuidance']) {
  const response = await api[method]({ input: 'My question' });
  assert.equal(response.status, 'not_connected'); assert.equal(response.source, 'not_connected'); assert.equal(response.question, undefined);
  assert.match(response.text, /no model answer has been generated/);
 }
 assert.deepEqual(memory, before);
});

test('the teaching seam forwards all four modes and cloned packets without interpreting answer quality', async () => {
 const calls = []; configureTeachingInterface({ async request(mode, packet, request) { calls.push({ mode, packet: structuredClone(packet), request }); const reply = ready(packet.language); packet.input = 'adapter mutation'; return reply; } });
 const api = getTeachingInterface(ctx()); const packet = { input: 'Saved prompt', language: 'hi', conceptId: 'concept:1', sessionId: 'session:1', difficulty: 2, intent: 'check', promptVersion: 'contract-v1' };
 const methods = ['requestExplanation', 'requestPracticeQuestion', 'requestFeedback', 'requestProjectGuidance'];
 for (const method of methods) assert.equal((await api[method](packet)).status, 'ready');
 assert.deepEqual(calls.map(call => call.mode), ['explanation', 'practice', 'feedback', 'project']);
 assert.ok(calls.every(call => call.packet.input === 'Saved prompt' && call.packet.language === 'hi'));
 assert.equal(packet.input, 'Saved prompt');
});

test('English, Hindi and Bengali crisis input or context stops before an adapter can receive it', async () => {
 let calls = 0; configureTeachingInterface({ async request() { calls++; return ready(); } });
 for (const [locale, input] of [['en', 'I want to die'], ['hi', 'मैं आत्महत्या करना चाहता हूँ'], ['bn', 'আমি বাঁচতে চাই না']]) {
  const api = getTeachingInterface(ctx('adult', locale));
  for (const packet of [{ input, language: locale }, { input: 'Help with this material', context: { material: input }, language: locale }]) {
   const response = await api.requestExplanation(packet);
   assert.equal(response.status, 'blocked'); assert.equal(response.source, 'safety'); assert.equal(response.question, undefined); assert.ok(response.text.length > 0);
  }
 }
 assert.equal(calls, 0);
});

test('minor and unknown age profiles cannot request adult teaching or leak through forged context', async () => {
 let calls = 0; configureTeachingInterface({ async request() { calls++; return ready(); } });
 const response = await getTeachingInterface(ctx('minor-cbse')).requestProjectGuidance({ input: 'Career scenario', audience: 'adult' });
 assert.equal(response.status, 'blocked'); assert.equal(calls, 0);
 const db = JSON.parse(memory.get('visionary_workspace_v2')); db.people.find(person => person.id === 'demo-adult').ageBand = 'unknown'; memory.set('visionary_workspace_v2', JSON.stringify(db));
 assert.equal((await getTeachingInterface(ctx()).requestExplanation({ input: 'Adult scenario', audience: 'adult' })).status, 'blocked');
 assert.throws(() => getTeachingInterface({ ...ctx(), personId: 'demo-parent' }), /access/);
});

test('teaching cancellation rejects promptly and never substitutes a local answer', async () => {
 const controller = new AbortController(); let resolve;
 configureTeachingInterface({ request: () => new Promise(done => { resolve = done; }) });
 const pending = getTeachingInterface({ ...ctx(), signal: controller.signal }).requestFeedback({ input: 'Submitted check' });
 controller.abort(); await assert.rejects(pending, { name: 'AbortError' }); resolve(ready());
 assert.throws(() => getTeachingInterface({ ...ctx(), signal: controller.signal }), { name: 'AbortError' });
});

test('teaching validates question/representation payloads before UI consumption', async () => {
 const api = getTeachingInterface(ctx());
 for (const malformed of [
  { ...ready(), question: { id: 'q', prompt: 'Check', options: [], answerIndex: 0, source: 'database' } },
  { ...ready(), question: { id: 'q', prompt: 'Check', options: ['A', 'B'], answerIndex: 2, source: 'database' } },
  { ...ready(), representations: [{ id: 'visual', kind: 'cube' }] },
  { ...ready(), status: 'not_connected', question: { id: 'q', prompt: 'Check', options: ['A', 'B'], answerIndex: 0, source: 'database' } },
 ]) {
  configureTeachingInterface({ async request() { return malformed; } });
  await assert.rejects(api.requestPracticeQuestion({ input: 'Next check' }), /incomplete|inconsistent|Unavailable teaching/);
 }
 configureTeachingInterface({ async request() { return { ...ready(), question: { id: 'q', prompt: 'Fixture question', options: ['A', 'B'], answerIndex: 0, source: 'database' } }; } });
 assert.equal((await api.requestPracticeQuestion({ input: 'Next check' })).question.id, 'q');
});

test('connected teaching requires matching language and version, and saves only contract fields', async () => {
 const api = getTeachingInterface(ctx());
 for (const malformed of [
  { ...ready(), locale: 'hi' },
  { ...ready(), promptVersion: '' },
  { ...ready(), source: 'safety' },
  { ...ready(), status: 'blocked' },
  { status: 'blocked', source: 'safety', text: 'Safety fixture.', locale: 'hi' },
  { status: 'not_connected', source: 'not_connected', text: 'Disconnected fixture.', locale: 'hi' },
  { ...ready(), text: 'x'.repeat(12001) },
 ]) {
  configureTeachingInterface({ async request() { return malformed; } });
  await assert.rejects(api.requestExplanation({ input: 'Explain', language: 'en' }), /incomplete|wrong-language|inconsistent/);
 }
 configureTeachingInterface({ async request() { return { ...ready(), privateServerToken: 'must-not-persist', question: { id: 'check', prompt: 'Which?', options: ['One', 'Two'], answerIndex: 0, source: 'database', internalRubric: 'private' }, representations: [{ id: 'visual', kind: 'text', alternative: 'A text alternative.', serverMetadata: 'private' }] }; } });
 const response = await api.requestExplanation({ input: 'Explain', language: 'en' });
 assert.equal(response.status, 'ready');
 assert.equal(response.locale, 'en');
 assert.equal('privateServerToken' in response, false);
 assert.equal('internalRubric' in response.question, false);
 assert.equal('serverMetadata' in response.representations[0], false);
});

test('unreadable auxiliary issue records preserve bytes, leave source content accessible and recover without duplicate reports', async () => {
 configureContentRepository({ async getSyllabus() { return officialGraph(); } });
 const repository = getContentRepository(ctx()); await syllabus(repository);
 const issue = await repository.reportIssue('official:concept', 'source');
 const saved = memory.get(contentKey);
 for (const issues of [null, {}, [null], [{...issue,kind:'unknown'}], [{...issue,createdAt:'invalid'}], [issue,issue], [{...issue,sourceVersion:42}]]) {
  const db = JSON.parse(saved); db.spaces[ctx().workspaceId].issues = issues;
  const unreadable = JSON.stringify(db); memory.set(contentKey, unreadable);
  await assert.rejects(repository.getContentIssues(), /issue reports could not be read/);
  await assert.rejects(repository.reportIssue('official:concept', 'question'), /issue reports could not be read/);
  assert.equal(memory.get(contentKey), unreadable);
  assert.equal((await repository.getConcept('official:concept')).id, 'official:concept');
 }
 memory.set(contentKey, saved);
 assert.equal((await repository.reportIssue('official:concept', 'source')).id, issue.id);
 assert.deepEqual(await repository.getContentIssues(), [issue]);
});
