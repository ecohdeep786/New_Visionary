import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as workspace from '../legacy/services/workspaceService.ts';
import { inspectLocalMigration, planLocalMigrationMapping } from '../legacy/services/legacyMigrationPreview.ts';
import { currentDeviceLessonReview, reviewDeviceLessons,
 removeConfirmedDeviceLessons, reviewDeviceProjects, removeConfirmedDeviceProjects, reviewDeviceGuide, removeConfirmedDeviceGuide, exportEarlierDeviceGuide } from '../src/services/localMigrationService.ts';
import { assertLegacyLearningAvailable, quarantineDeviceCopy, quarantineDeviceLessons } from '../src/services/legacyStorageGuard.ts';

const memory = new Map();
let writes = 0;
globalThis.localStorage = {
 getItem: key => memory.get(key) ?? null,
 setItem: (key, value) => { writes++; memory.set(key, String(value)); },
 removeItem: key => memory.delete(key),
 key: index => [...memory.keys()][index] ?? null,
 get length() { return memory.size; },
};
globalThis.window = { dispatchEvent() {} };
globalThis.CustomEvent ??= class { constructor(type) { this.type = type; } };
const ctx = (personId = 'demo-adult', role = 'student', signal) => ({ personId, workspaceId: `${personId}:${role}`, role, locale: 'en', signal });
const edit = (key, change) => { const value = JSON.parse(memory.get(key)); change(value); memory.set(key, JSON.stringify(value)); };

test('the transfer reader excludes other identities and a changed device copy survives cleanup', () => {
 const key = 'visionary_learning_pipeline_v1';
 const source = 'demo-adult:student';
 const neighbor = 'demo-teacher:teacher';
 const draft = { id: 'lesson-1', conceptId: 'fractions', title: 'Fraction practice', stage: 'practice', locale: 'en',
  updatedAt: '2026-11-30T10:00:00.000Z', practiceRound: 2 };
 const foreign = { ...draft, id: 'other', title: 'Another person’s draft' };
 const original = { version: 1, spaces: { [source]: { units: [draft] }, [neighbor]: { units: [foreign] } } };
 memory.set(key, JSON.stringify(original));
 const review = reviewDeviceLessons('demo-adult', 'student');
 assert.deepEqual(review.rows, [draft]);
 assert.equal(review.blocked, 0);
 edit(key, value => { value.spaces[source].units[0].title = 'A newer draft'; });
 assert.equal(removeConfirmedDeviceLessons(review, [draft.id]), false);
 assert.equal(JSON.parse(memory.get(key)).spaces[source].units[0].title, 'A newer draft');
 memory.set(key, JSON.stringify(original));
 assert.equal(removeConfirmedDeviceLessons(review, [foreign.id]), false);
 assert.equal(removeConfirmedDeviceLessons(review, [draft.id]), true);
 assert.deepEqual(JSON.parse(memory.get(key)).spaces, { [neighbor]: { units: [foreign] } });
});

test('quarantine blocks old lesson access for only the account with a confirmed transfer', () => {
 quarantineDeviceLessons('transfer-finished-user');
 assert.throws(() => assertLegacyLearningAvailable('transfer-finished-user'), /saved to your account/);
 assert.doesNotThrow(() => assertLegacyLearningAvailable('another-account'));
});

test('a failed cleanup can close the reviewed store for this account and tab without reading its data again', async () => {
 const uid = 'quarantine-copy-test';
 const scope = uid + ':student';
 const snapshot = 'visionary_learning_pipeline_v1';
 edit('visionary_workspace_v2', db => {
  db.people.push({ id: uid, roles: ['student'] });
  db.workspaces.push({ id: scope, personId: uid, role: 'student' });
 });
 memory.set(snapshot, JSON.stringify({ version: 1, spaces: { [scope]: { units: [
  { id: 'test-lesson', conceptId: 'cells', title: 'Cells', stage: 'check', locale: 'en', updatedAt: '2026-12-08T08:00:00.000Z', practiceRound: 0 },
 ] } } }));
 const original = memory.get(snapshot);
 const review = reviewDeviceLessons(uid, 'student');
 assert.equal(review.rows.length, 1);
 const local = globalThis.localStorage;
 const session = globalThis.sessionStorage;
 const markers = new Map();
 const reads = [];
 globalThis.sessionStorage = {
  getItem: key => markers.get(key) ?? null,
  setItem: (key, value) => markers.set(key, value),
 };
 globalThis.localStorage = {
  ...local,
  getItem: key => { reads.push(key); return local.getItem(key); },
  removeItem: () => { throw new Error('Storage unavailable'); },
 };
 try {
  assert.equal(removeConfirmedDeviceLessons(review, ['test-lesson']), false);
  quarantineDeviceCopy(scope, 'learningUnits');
  reads.length = 0;
  assert.equal(currentDeviceLessonReview(review), false);
  assert.deepEqual(reviewDeviceLessons(uid, 'student').rows, []);
  assert.deepEqual(reads, []);
  assert.equal(memory.get(snapshot), original);
  const reopened = await import('../src/services/legacyStorageGuard.ts?reopened');
  assert.equal(reopened.deviceCopyQuarantined(scope, 'learningUnits'), true);
  assert.equal(reopened.deviceCopyQuarantined(scope, 'projectDrafts'), false);
  assert.equal(reopened.deviceCopyQuarantined('different-signed-in-user:student', 'learningUnits'), false);
  assert.deepEqual([...markers.values()], ['1']);
 } finally {
  globalThis.localStorage = local;
  globalThis.sessionStorage = session;
 }
});

beforeEach(() => { memory.clear(); writes = 0; workspace.configureMock({ latency: 0, fault: 'none' }); workspace.seedDemo('adult'); });

test('auxiliary project and organization stores cannot be silently omitted from a migration mapping',()=>{
 memory.set('visionary_artifact_editor_v1',JSON.stringify({version:1,spaces:{}}));memory.set('visionary_organization_billing_v1','[]');
 memory.set('visionary_classwork_drafts_v1:demo-adult',JSON.stringify({assignment:{text:'Private unfinished answer'}}));
 const before=new Map(memory);const preview=inspectLocalMigration(ctx());
 assert.deepEqual(preview.additionalStoresNeedingReview,['Classwork response drafts']);assert.equal(preview.readyForOwnerMapping,false);assert.equal(JSON.stringify(preview).includes('Private unfinished answer'),false);
 assert.throws(()=>planLocalMigrationMapping(ctx(),'server-owner',preview.workspaces.map(row=>({sourceWorkspaceId:row.sourceWorkspaceId,targetWorkspaceId:row.sourceWorkspaceId,role:row.role}))),/unresolved/);
 assert.deepEqual(memory,before);assert.equal(JSON.stringify(preview).includes('requestedBy'),false);
});

test('the preview includes only the current person’s owned roles and never writes or transfers data', () => {
 workspace.addRole('demo-adult', 'teacher');
 workspace.newConversation(ctx());
 workspace.newConversation(ctx('demo-adult', 'teacher'));
 workspace.newConversation(ctx('demo-teacher', 'teacher'));
 const before = new Map(memory); const priorWrites = writes;
 const preview = inspectLocalMigration(ctx());
 assert.deepEqual(preview.workspaces.map(item => item.role), ['student', 'teacher', 'parent', 'professional', 'organization']);
 assert.deepEqual(preview.workspaces.map(item => item.counts.conversations), [1, 1, 0, 0, 0]);
 assert.equal(preview.workspaces.some(item => item.sourceWorkspaceId === 'demo-teacher:teacher'), false);
 assert.equal(preview.transferPerformed, false);
 assert.equal(preview.readyForOwnerMapping, true);
 assert.equal(writes, priorWrites);
 assert.deepEqual(memory, before);
 assert.equal(JSON.stringify(preview).includes('visionary.test'), false);
});

test('scoped content, activity and evidence are counted while foreign data is excluded', () => {
 memory.set('visionary_content_v1', JSON.stringify({ version: 1, spaces: {
  'demo-adult:student': { graphs: [{ syllabus: { status: 'provisional' }, concepts: [{ status: 'provisional' }] }], aliases: { provisional: 'official' }, gaps: [{}] },
  'demo-teacher:teacher': { graphs: [{ syllabus: { status: 'official' }, concepts: [] }], aliases: {}, gaps: [] },
 } }));
 memory.set('visionary_learning_pipeline_v1', JSON.stringify({ version: 1, spaces: { 'demo-adult:student': { units: [{ id: 'unit-1' }] } } }));
 memory.set('visionary_mentor_v1', JSON.stringify({ version: 1, spaces: { 'demo-adult:student': { owner: 'demo-adult', role: 'student', evidence: [{}], events: [{}, {}], memory: [{}] } } }));
 const result = inspectLocalMigration(ctx()).workspaces[0].counts;
 assert.equal(result.contentGraphs, 1);
 assert.equal(result.provisionalConcepts, 1);
 assert.equal(result.conceptAliases, 1);
 assert.equal(result.dataGaps, 1);
 assert.equal(result.learningUnits, 1);
 assert.equal(result.evidence, 1);
 assert.equal(result.events, 2);
 assert.equal(result.memoryEntries, 1);
});

test('unowned records and connected organization spaces require review instead of automatic assignment', () => {
 memory.set('visionary_learning_pipeline_v1', JSON.stringify({ version: 1, spaces: { 'unknown-workspace': { units: [{}] } } }));
 edit('visionary_workspace_v2', db => {
  db.workspaces.push({ id: 'demo-adult:teacher:org:school', personId: 'demo-adult', role: 'teacher', organizationId: 'school', name: 'School', lastPath: '/dashboard/home' });
  db.data['demo-adult:teacher:org:school'] = structuredClone(db.data['demo-adult:student']);
  db.relationships.push({ id: 'r1', from: 'demo-adult', to: 'demo-teacher', type: 'teacher', scope: ['progress'], status: 'active' });
 });
 const preview = inspectLocalMigration(ctx());
 assert.equal(preview.unassignedStoreSpaces, 1);
 assert.equal(preview.connectedWorkspacesNeedingReview, 1);
 assert.equal(preview.relationshipsNeedingReconsent, 1);
 assert.equal(preview.readyForOwnerMapping, false);
 assert.equal(preview.workspaces.length, 5);
 assert.equal(preview.blockers.length, 2);
});

test('mismatched learning-state owner and malformed store versions fail closed without changing saved data', () => {
 memory.set('visionary_mentor_v1', JSON.stringify({ version: 1, spaces: { 'demo-adult:student': { owner: 'demo-teacher', role: 'student', evidence: [], events: [], memory: [] } } }));
 const mismatch = inspectLocalMigration(ctx());
 assert.equal(mismatch.readyForOwnerMapping, false);
 assert.equal(mismatch.workspaces.length, 4);
 memory.set('visionary_content_v1', JSON.stringify({ version: 9, spaces: {} }));
 const before = new Map(memory); const priorWrites = writes;
 assert.throws(() => inspectLocalMigration(ctx()), /need review/);
 assert.equal(writes, priorWrites);
 assert.deepEqual(memory, before);
});

test('duplicate workspace identifiers cannot be assigned to the current owner by guesswork', () => {
 edit('visionary_workspace_v2', db => db.workspaces.push({ ...db.workspaces.find(item => item.id === 'demo-adult:student'), personId: 'demo-teacher' }));
 const preview = inspectLocalMigration(ctx());
 assert.equal(preview.readyForOwnerMapping, false);
 assert.equal(preview.workspaces.some(item => item.sourceWorkspaceId === 'demo-adult:student'), false);
 assert.match(preview.blockers.join(' '), /conflicting owners/);
});

test('a forged workspace or cancelled preview cannot inspect another person’s migration', () => {
 assert.throws(() => inspectLocalMigration({ ...ctx(), personId: 'demo-teacher' }), /access/);
 const controller = new AbortController(); controller.abort();
 assert.throws(() => inspectLocalMigration(ctx('demo-adult', 'student', controller.signal)), error => error.name === 'AbortError');
});

test('a proposed target map requires every role once and never becomes a transfer', () => {
 const source = inspectLocalMigration(ctx()).workspaces;
 const target = source.map((item, index) => ({ sourceWorkspaceId: item.sourceWorkspaceId, targetWorkspaceId: `server-workspace-${index}`, role: item.role }));
 const before = new Map(memory); const priorWrites = writes;
 const plan = planLocalMigrationMapping(ctx(), 'server-person-1', target);
 assert.equal(plan.workspaces.length, 5);
 assert.equal(plan.requiresServerVerification, true);
 assert.equal(plan.requiresUserConfirmation, true);
 assert.equal(plan.transferPerformed, false);
 assert.equal(writes, priorWrites);
 assert.deepEqual(memory, before);
 assert.throws(() => planLocalMigrationMapping(ctx(), 'server-person-1', target.slice(1)), /Map every owned/);
 assert.throws(() => planLocalMigrationMapping(ctx(), 'server-person-1', target.map((item, index) => index === 1 ? { ...item, targetWorkspaceId: target[0].targetWorkspaceId } : item)), /duplicate/);
 assert.throws(() => planLocalMigrationMapping(ctx(), 'server-person-1', target.map((item, index) => index === 1 ? { ...item, role: 'student' } : item)), /cross-role/);
});

test('unassigned records block a proposed mapping even when all personal roles have target IDs', () => {
 const source = inspectLocalMigration(ctx()).workspaces;
 memory.set('visionary_learning_pipeline_v1', JSON.stringify({ version: 1, spaces: { unassigned: { units: [{}] } } }));
 assert.throws(() => planLocalMigrationMapping(ctx(), 'server-person-1', source.map((item, index) => ({ sourceWorkspaceId: item.sourceWorkspaceId, targetWorkspaceId: `server-${index}`, role: item.role }))), /unresolved local records/);
});

test('supporting records are inventoried across owned roles without exposing private payloads', () => {
 memory.set('visionary_artifact_editor_v1', JSON.stringify({version:1,spaces:{'demo-adult:student':{a:{body:'secret project'}},'demo-teacher:teacher':{b:{body:'foreign private'}}}}));
 memory.set('visionary_resource_editor_v1', JSON.stringify({version:1,spaces:{'demo-adult:teacher':{a:{draft:{body:'secret lesson'}}}}}));
 memory.set('visionary_review_drafts_v1:demo-adult:teacher:assignment', JSON.stringify({submission:{feedback:'secret feedback'}}));
 memory.set('visionary_stage_editor_v1:demo-adult:professional', JSON.stringify({version:1,personId:'demo-adult',fields:{institution:'secret institution'},base:'secret profile'}));
 memory.set('visionary_classwork_study_v1:demo-adult', JSON.stringify({'demo-adult:student':{a:{questionDraft:'secret doubt'}}}));
 const before=new Map(memory),preview=inspectLocalMigration(ctx()),find=label=>preview.auxiliaryOwnership.find(row=>row.label===label);
 assert.equal(find('Unsaved project edits').personalRecords,1);assert.equal(find('Unsaved resource edits').personalRecords,1);
 assert.equal(find('Classroom review drafts').personalRecords,1);assert.equal(find('Stage profile editor drafts').personalRecords,1);
 assert.equal(find('Private classroom Ask and rehearsal').personalRecords,1);assert.equal(preview.readyForOwnerMapping,false);
 assert.equal(JSON.stringify(preview).includes('secret'),false);assert.equal(JSON.stringify(preview).includes('foreign private'),false);assert.deepEqual(memory,before);
});

test('empty stores and known foreign draft keys do not block or disclose another account', () => {
 memory.set('visionary_artifact_editor_v1',JSON.stringify({version:1,spaces:{'demo-teacher:teacher':{secret:{body:'private'}}}}));
 memory.set('visionary_review_drafts_v1:demo-teacher:teacher:assignment','{foreign malformed');
 memory.set('visionary_stage_editor_v1:demo-teacher:teacher','{foreign malformed');
 memory.set('visionary_organization_billing_v1','[]');
 const preview=inspectLocalMigration(ctx());assert.equal(preview.readyForOwnerMapping,true);assert.deepEqual(preview.additionalStoresNeedingReview,[]);
 assert.equal(JSON.stringify(preview).includes('Classroom review drafts'),false);assert.equal(JSON.stringify(preview).includes('secret'),false);
});

test('connected, unassigned and ambiguous records remain separate and block mapping', () => {
 edit('visionary_workspace_v2',db=>{db.workspaces.push({id:'demo-adult:teacher:org:school',personId:'demo-adult',role:'teacher',organizationId:'school'});db.data['demo-adult:teacher:org:school']=structuredClone(db.data['demo-adult:teacher']);});
 memory.set('visionary_resource_editor_v1',JSON.stringify({version:1,spaces:{'demo-adult:teacher:org:school':{a:{body:'school draft'}},unknown:{b:{body:'unowned text'}}}}));
 memory.set('visionary_review_drafts_v1:demo-adult:teacher:org:school:a',JSON.stringify({s:{feedback:'ambiguous'}}));
 memory.set('visionary_stage_editor_v1:unknown-stage',JSON.stringify({personId:'unknown'}));
 memory.set('visionary_classwork_drafts_v1:demo-adult',JSON.stringify({assignment:{text:'Unknown school scope'}}));
 const preview=inspectLocalMigration(ctx()),find=label=>preview.auxiliaryOwnership.find(row=>row.label===label);
 assert.equal(find('Unsaved resource edits').connectedRecords,1);assert.equal(find('Unsaved resource edits').unresolvedRecords,1);
 assert.equal(find('Classroom review drafts').unresolvedRecords,1);assert.equal(find('Classroom review drafts').personalRecords,0);
 assert.equal(find('Stage profile editor drafts').unresolvedRecords,1);assert.equal(preview.readyForOwnerMapping,false);
 assert.equal(find('Classwork response drafts').unresolvedRecords,1);assert.equal(find('Classwork response drafts').personalRecords,0);
 assert.equal(JSON.stringify(preview).includes('school draft'),false);
});

test('unreadable auxiliary stores retain original bytes and cannot become ownership approval', () => {
 memory.set('visionary_stage_transitions_v1','{broken');memory.set('visionary_daily_deferrals_v1',JSON.stringify({version:9,deferred:[]}));
 memory.set('visionary_artifact_editor_v1',JSON.stringify({version:1,spaces:{'demo-adult:student':null}}));
 const before=new Map(memory),preview=inspectLocalMigration(ctx());assert.equal(preview.readyForOwnerMapping,false);
 assert.equal(preview.auxiliaryOwnership.filter(row=>row.unreadable).length,3);assert.deepEqual(memory,before);
 assert.throws(()=>planLocalMigrationMapping(ctx(),'server-owner',[]),/unresolved/);
});

test('project review preserves the exact older base and keeps unresolved or changed local records', () => {
 const origin = workspace.saveArtifact(ctx(), { title:'Original version', body:'Earlier body' });
 const base = workspace.artifactRevision(origin);
 const current = workspace.saveArtifact(ctx(), { id:origin.id, title:'Later local save', body:'Newer local body' });
 assert.equal(current.id, origin.id);
 const key = 'visionary_artifact_editor_v1';
 const owner = 'demo-adult:student';
 const other = 'demo-teacher:teacher';
 const id = origin.id + ':tab:' + '12345678-1234-4234-8234-123456789abc';
 const raw = { artifactId:origin.id, title:'Recovered unsaved edits', body:'Unfinished body',
   milestones:[true,false,false], status:'in-progress', responses:{}, savedAt:'2026-12-04T12:00:00.000Z', baseRevision:base };
 const saved = { version:1, spaces:{[owner]:{[id]:raw,'wrong-artifact':{...raw,artifactId:'wrong-artifact'}},[other]:{[id]:raw}} };
 memory.set(key, JSON.stringify(saved));
 const priorWrites = writes;
 const review = reviewDeviceProjects('demo-adult','student');
 assert.equal(writes, priorWrites);
 assert.equal(review.blocked, 1);
 assert.equal(review.rows.length, 1);
 assert.equal(review.rows[0].base.payload.title, 'Original version');
 assert.equal(review.rows[0].draft.title, 'Recovered unsaved edits');
 assert.equal(review.rows[0].originalTitle, 'Later local save');
 edit(key, data => { data.spaces[owner][id].body += ' changed'; });
 assert.equal(removeConfirmedDeviceProjects(review,[id]), false);
 memory.set(key,JSON.stringify(saved));
 assert.equal(removeConfirmedDeviceProjects(review,[id]), true);
 assert.deepEqual(JSON.parse(memory.get(key)).spaces,{[owner]:{'wrong-artifact': saved.spaces[owner]['wrong-artifact']},[other]:{[id]:raw}});
});

test('an unpinned older project stays a draft and its device-only notes are retained', () => {
 const artifact = workspace.saveArtifact(ctx(),{title:'Earlier untitled import',body:'Saved locally'});
 const key = 'visionary_artifact_editor_v1';
 const draft = { artifactId:artifact.id,title:'',body:'Uncommitted draft',milestones:[false,false,false],
   status:'draft',responses:{question:'My original reflection'},savedAt:'2026-12-04T12:00:00.000Z' };
 memory.set(key,JSON.stringify({version:1,spaces:{'demo-adult:student':{[artifact.id]:draft}}}));
 const review = reviewDeviceProjects('demo-adult','student');
 assert.equal(review.rows[0].base,null);
 assert.deepEqual(review.retained,[artifact.id]);
 assert.equal(removeConfirmedDeviceProjects(review,[artifact.id]),true);
 assert.deepEqual(JSON.parse(memory.get(key)).spaces['demo-adult:student'][artifact.id],draft);
});


test('Ask transfer reviews only owned conversations and quarantines earlier links after confirmation', () => {
 const key = 'visionary_workspace_v2';
 const owner = 'demo-adult:student';
 const date = '2026-12-01T11:00:00.000Z';
 const source = { id: 'ask-old', title: 'Soil observations', draft: 'How does mulch change moisture?', updatedAt: date,
   useForPersonalization: false, messages: [
     { id: 'm1', role: 'user', at: date, blocks: [{ type: 'text', text: 'What should I record?' }] },
     { id: 'm2', role: 'guide', at: date, status: 'ready', blocks: [
       { type: 'text', text: 'Compare the soil moisture.' },
       { type: 'action', label: 'Open the activity', path: '/dashboard/classes?private=earlier' },
     ] },
   ] };
 const ambiguous = { ...source, id: 'unresolved', ownerUid: 'someone-else' };
 edit(key, db => {
   db.data[owner].conversations = [source, ambiguous];
   db.data[owner].activeConversationId = source.id;
   db.data['demo-teacher:teacher'] = { conversations: [{ ...source, title: 'Private colleague title' }] };
 });
 const initial = memory.get(key);
 const before = writes;
 const review = reviewDeviceGuide('demo-adult', 'student');
 assert.equal(writes, before);
 assert.equal(review.blocked, 1);
 assert.deepEqual(review.rows, [{ id: source.id, title: source.title, createdAt: date, updatedAt: date, draft: source.draft,
   turns: [{ role: 'user', text: 'What should I record?', createdAt: date },
     { role: 'guide', text: 'Compare the soil moisture.\n\nOpen the activity', createdAt: date }] }]);
 assert.deepEqual(review.retained, [source.id]);
 edit(key, db => { db.data[owner].conversations[0].draft = 'Newer text'; });
 assert.equal(removeConfirmedDeviceGuide(review, [source.id]), false);
 memory.set(key, initial);
 assert.equal(removeConfirmedDeviceGuide(review, [ambiguous.id]), false);
 assert.equal(removeConfirmedDeviceGuide(review, [source.id]), true);
 const retained = JSON.parse(memory.get(key));
 assert.deepEqual(retained.data[owner].conversations, [ambiguous]);
 assert.deepEqual(retained.data[owner].guideConversationQuarantine, [source]);
 const nextReview = reviewDeviceGuide('demo-adult', 'student');
 assert.equal(nextReview.archived, 1);
 assert.deepEqual(exportEarlierDeviceGuide(nextReview), { version: 1, conversations: [source] });
 assert.equal(retained.data[owner].activeConversationId, undefined);
 assert.equal(retained.data['demo-teacher:teacher'].conversations[0].title, 'Private colleague title');
});
