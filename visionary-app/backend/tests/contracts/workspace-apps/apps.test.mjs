import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fixture from '../data-02/postgres-fixture.cjs';

const { stagingDatabase, req, backend } = fixture;
let f, db, owner, friend, teamOwner, teamFriend, outsider, teamWs, ownerWs, friendWs, outsiderWs;
let storageRoot, authority, native, calendar, tasks, messages, meetings, files, config;
const command = fields => ({ version: 1, commandId: randomUUID(), ...fields });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const start = offsetDays => new Date(Date.now() + offsetDays * 86400000);
const contentOf = doc => doc.content;

before(async () => {
  storageRoot = await mkdtemp(join(tmpdir(), 'visionary-workspace-apps-test-'));
  f = await stagingDatabase();
  const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
  const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
  const runner = new MigrationRunner(f.store(), canonicalMigrations(backend));
  await runner.applyAll();
  await f.grantRuntime();
  for (const uid of ['owner', 'friend', 'outsider']) await f.db.person.create({ data: { uid } });
  ownerWs = await f.db.workspace.create({ data: { uid: 'owner', name: 'Owner Personal', slug: 'apps-owner', isPersonal: true } });
  friendWs = await f.db.workspace.create({ data: { uid: 'friend', name: 'Friend Personal', slug: 'apps-friend', isPersonal: true } });
  outsiderWs = await f.db.workspace.create({ data: { uid: 'outsider', name: 'Outsider', slug: 'apps-outsider', isPersonal: true } });
  teamWs = await f.db.workspace.create({ data: { uid: 'owner', name: 'Team Workspace', slug: 'apps-team', isPersonal: false } });
  await f.db.workspaceMembership.create({ data: { id: randomUUID(), uid: 'friend', workspaceId: teamWs.id, role: 'MEMBER', source: 'test' } });
  db = f.db;
  owner = { uid: 'owner', workspaceId: ownerWs.id };
  friend = { uid: 'friend', workspaceId: friendWs.id };
  teamOwner = { uid: 'owner', workspaceId: teamWs.id };
  teamFriend = { uid: 'friend', workspaceId: teamWs.id };
  outsider = { uid: 'outsider', workspaceId: outsiderWs.id };
  Object.assign(process.env, {
    NODE_ENV: 'test', FIREBASE_PROJECT_ID: 'demo-visionary-kan42', FIREBASE_PROJECT_KIND: 'emulator',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080', FIRESTORE_DATABASE_ID: '(default)',
    DATA_OVERVIEW_ENABLED: 'true', DATA_OVERVIEW_TEST_ENABLED: 'true', DATA_WORKSPACE_DATABASE_MODE: 'synthetic', DATA_WORKSPACE_ENVIRONMENT_ID: 'workspace-apps-test',
    DATA_WORKSPACE_RUNTIME_URL: f.config.runtimeUrl + '&pool_timeout=5&connect_timeout=5',
    DATA_WORKSPACE_RUNTIME_ROLE: f.runtimeRole, DATA_WORKSPACE_SCHEMA: f.schema,
    DATA_WORKSPACE_FILES_ENABLED: 'true', DATA_WORKSPACE_FILES_STORAGE_MODE: 'local', DATA_WORKSPACE_FILES_STORAGE_ROOT: storageRoot,
    DATA_WORKSPACE_APPS_ENABLED: 'true',
  });
  const { ConfigService } = req('@nestjs/config');
  config = new ConfigService();
  const { WorkspaceRuntimeConnection } = req('./dist/src/overview/workspace-runtime-connection.js');
  const { WorkspaceFileStorage } = req('./dist/src/workspace-files/workspace-files.storage.js');
  const { WorkspaceFilesService } = req('./dist/src/workspace-files/workspace-files.service.js');
  const { WorkspaceAppsAuthority } = req('./dist/src/workspace-apps/workspace-apps.authority.js');
  const { WorkspaceNativeService } = req('./dist/src/workspace-apps/workspace-native.service.js');
  const { WorkspaceCalendarService } = req('./dist/src/workspace-apps/workspace-calendar.service.js');
  const { WorkspaceTasksService } = req('./dist/src/workspace-apps/workspace-tasks.service.js');
  const { WorkspaceMessagesService } = req('./dist/src/workspace-apps/workspace-messages.service.js');
  const { WorkspaceMeetingsService } = req('./dist/src/workspace-apps/workspace-meetings.service.js');
  const users = { owner: 'owner@example.test', friend: 'friend@example.test', outsider: 'outsider@example.test' };
  const admin = { getAuth: () => ({
    getUserByEmail: async email => {
      const uid = Object.keys(users).find(key => users[key] === email);
      if (!uid) throw new Error('not found');
      return { uid, email, emailVerified: true };
    },
    getUser: async uid => { if (!users[uid]) throw new Error('not found'); return { uid, email: users[uid], emailVerified: true }; },
  }) };
  const connection = new WorkspaceRuntimeConnection(config);
  const storage = new WorkspaceFileStorage(config);
  files = new WorkspaceFilesService(connection, storage, admin, config);
  authority = new WorkspaceAppsAuthority(connection, config);
  native = new WorkspaceNativeService(authority, admin, files);
  calendar = new WorkspaceCalendarService(authority, admin);
  tasks = new WorkspaceTasksService(authority, admin);
  messages = new WorkspaceMessagesService(authority, admin);
  meetings = new WorkspaceMeetingsService(authority, admin);
});
after(async () => {
  if (f) await f.close();
  if (storageRoot) await rm(storageRoot, { recursive: true, force: true }).catch(() => undefined);
});

async function uploadFile(actor, name, bytes) {
  const type = name.endsWith('.txt') ? 'text/plain' : 'application/octet-stream';
  const began = await files.beginUpload(actor, command({ name, declaredType: type, declaredSize: bytes.length, expectedDigest: digest(bytes), parentId: null, targetItemId: null }));
  await files.appendUpload(actor, began.uploadId, 0, bytes);
  return files.completeUpload(actor, began.uploadId, command({}));
}

test('native apps persist content, autosave revisions, restore, comment and enforce viewer access', async () => {
  const created = await native.create(owner, 'documents', command({ name: 'Physics Report', content: null }));
  assert.equal(created.app, 'documents');
  assert.equal(created.content.title, 'Physics Report');
  const id = created.item.id;
  const enhancedBlocks = [
    { id: randomUUID(), type: 'heading1', runs: [{ text: 'Electric fields' }], align: 'left' },
    { id: randomUUID(), type: 'paragraph', runs: [{ text: 'Field lines point away from positive charges.', bold: true }], align: 'left' },
    { id: randomUUID(), type: 'table', rows: [['Charge', 'Field'], ['+', 'Outward']] },
    { id: randomUUID(), type: 'math', text: 'E = F / q' },
    { id: randomUUID(), type: 'code', language: 'javascript', code: 'const field = E * q;' },
    { id: randomUUID(), type: 'chips', chips: [{ id: 'chip-1', kind: 'date', label: '21 Dec 2026', detail: 'Date' }, { id: 'chip-2', kind: 'status', label: 'In progress', detail: 'Status' }] },
    { id: randomUUID(), type: 'bookmark', url: 'https://example.test/fields', title: 'Field reference', description: 'A review link.' },
    { id: randomUUID(), type: 'signature', signer: 'A. Teacher', role: 'Reviewer', date: '2026-12-21', note: 'Reviewed' },
  ];
  const v2Content = {
    ...contentOf(created), pageless: true, orientation: 'landscape', paperSize: 'Letter', margins: 'wide', blocks: enhancedBlocks,
    tabs: [
      { id: 'tab-1', title: 'Report', blocks: enhancedBlocks },
      { id: 'tab-2', title: 'Research', blocks: [{ id: randomUUID(), type: 'chips', chips: [{ id: 'chip-3', kind: 'person', label: 'Priya', detail: 'Co-author' }] }] },
    ],
    activeTabId: 'tab-1',
    reusableBlocks: [{ id: 'saved-1', name: 'Review sign-off', blocks: [{ id: randomUUID(), type: 'signature', signer: 'A. Teacher', role: 'Reviewer', date: '2026-12-21', note: 'Reviewed' }] }],
  };
  const save = command({ content: v2Content, expectedRevision: 1 });
  const saved = await native.save(owner, id, save);
  assert.equal(saved.revision, 2);
  assert.equal(saved.content.tabs.length, 2);
  assert.equal(saved.content.tabs[1].title, 'Research');
  assert.equal(saved.content.pageless, true);
  assert.equal(saved.content.blocks.find(block => block.type === 'code').language, 'javascript');
  assert.equal(saved.content.reusableBlocks[0].name, 'Review sign-off');
  await assert.rejects(() => native.save(owner, id, command({ content: { ...v2Content, tabs: [{ id: 'bad', title: '', blocks: [] }] }, expectedRevision: 2 })),
    error => error.getStatus() === 400);
  assert.equal((await native.save(owner, id, save)).revision, 2, 'save command is idempotent');
  await assert.rejects(() => native.save(owner, id, command({ content: v2Content, expectedRevision: 1 })),
    error => error.getStatus() === 409 && error.getResponse().code === 'revision_conflict');
  const revisions = await native.revisions(owner, id);
  assert.equal(revisions.versions.length, 2);
  assert.equal(revisions.versions[0].current, true);
  const restored = await native.restoreRevision(owner, id, '1', command({}));
  assert.equal(restored.revision, 3);
  assert.equal(restored.content.blocks.length, 1);
  const comment = await native.addComment(owner, id, command({ body: 'Check the table values', blockId: 'block-1', kind: 'comment', parentId: null }));
  assert.equal(comment.comment.body, 'Check the table values');
  const resolved = await native.resolveComment(owner, comment.comment.id, command({ resolved: true }));
  assert.ok(resolved.comment.resolvedAt);
  await assert.rejects(() => native.detail(friend, id), error => error.getStatus() === 404);
  const share = await files.addShare(owner, id, command({ email: 'friend@example.test', capability: 'viewer' }));
  const shared = await native.detail(friend, id);
  assert.equal(shared.item.shared, true);
  assert.equal(shared.capabilities.edit, false);
  await assert.rejects(() => native.save(friend, id, command({ content: v2Content, expectedRevision: 3 })), error => error.getStatus() === 404);
  await assert.rejects(() => native.detail(outsider, id), error => error.getStatus() === 404);
  await files.revokeShare(owner, id, share.shares[0].id, command({}));
  await assert.rejects(() => native.detail(friend, id), error => error.getStatus() === 404);
  const list = await native.list(owner, 'documents', {});
  assert.ok(list.items.some(item => item.id === id));
  for (const app of ['notes', 'slides', 'canvas', 'projects']) {
    const item = await native.create(owner, app, command({ name: `${app} item`, content: null }));
    assert.equal(item.app, app);
    assert.ok(item.content && typeof item.content === 'object');
  }
});

test('sheets engine recalculates formulas, ranges, functions, errors and circular references', async () => {
  const created = await native.create(owner, 'sheets', command({ name: 'Lab data', content: null }));
  const sheet = created.content.sheets[0];
  const content = {
    ...contentOf(created),
    sheets: [
      { ...sheet, name: 'Lab data', frozenRows: 1, color: '#dbeafe', cells: {
        A1: { v: 2 }, A2: { v: 3 }, A3: { f: '=SUM(A1:A2)' }, B1: { f: '=A3*2' },
        B2: { f: '=IF(B1>5,"yes","no")' }, B3: { f: '=ROUND(AVERAGE(A1:A3),1)' },
        C1: { f: '=1/0' }, C2: { f: '=NOFUNC(1)' }, C3: { f: '=C3+1' },
        D1: { v: 'Books' }, D2: { v: 'Tools', fill: '#dcfce7', bold: true, numberFormat: 'currency' }, E1: { v: 10 }, E2: { v: 20 },
        A4: { f: '=COUNTIF(D1:D2,"Books")' }, A5: { f: '=SUMIF(E1:E2,">15",E1:E2)' },
        A6: { f: '=AVERAGEIF(D1:D2,"Books",E1:E2)' }, A7: { f: '=VLOOKUP("Tools",D1:E2,2,FALSE)' },
        A8: { f: '=INDEX(E1:E2,2)' }, A9: { f: '=MATCH("Tools",D1:D2,0)' },
        A10: { f: '=ROUNDUP(12.341,2)' }, A11: { f: '=ROUNDDOWN(12.349,2)' },
        A12: { f: '=MEDIAN(E1:E2)' }, A13: { f: '=PRODUCT(E1:E2)' },
        B4: { f: '=TRIM("  field   notes  ")' }, B5: { f: '=UPPER(LEFT("sheets",3))' },
        B6: { f: '=RIGHT("spreadsheet",5)' }, B7: { f: '=MID("formula",2,4)' },
        B8: { f: '=VALUE("42.5")' }, B9: { f: '=DATE(2026,12,21)' },
        C4: { f: '=VLOOKUP("Missing",D1:E2,2,FALSE)' }, C5: { f: '=COUNTBLANK(A1:E3)' },
      } },
      { id: 'sheet-2', name: 'Summary', rowCount: 40, colCount: 8, cells: { A1: { f: "=SUM('Lab data'!A1:A2)" }, A2: { f: "=AVERAGE('Lab data'!E1:E2)" }, A3: { f: "=SUM('Lab data'!E1:E2)" } }, frozenRows: 0, frozenCols: 0, charts: [{ id: 'chart-1', type: 'pie', range: 'A1:B2', title: 'Mix' }] },
    ],
    activeSheetId: sheet.id,
  };
  const saved = await native.save(owner, created.item.id, command({ content, expectedRevision: 1 }));
  assert.equal(saved.revision, 2);
  const values = (await native.evaluateSheets(owner, { sheets: saved.content.sheets })).values;
  const evaluated = values[sheet.id];
  assert.equal(evaluated.A3, 5);
  assert.equal(evaluated.B1, 10);
  assert.equal(evaluated.B2, 'yes');
  assert.equal(evaluated.B3, 3.3);
  assert.equal(evaluated.C1, '#DIV/0!');
  assert.equal(evaluated.C2, '#NAME?');
  assert.equal(evaluated.C3, '#CIRCULAR!');
  assert.equal(evaluated.A4, 1);
  assert.equal(evaluated.A5, 20);
  assert.equal(evaluated.A6, 10);
  assert.equal(evaluated.A7, 20);
  assert.equal(evaluated.A8, 20);
  assert.equal(evaluated.A9, 2);
  assert.equal(evaluated.A10, 12.35);
  assert.equal(evaluated.A11, 12.34);
  assert.equal(evaluated.A12, 15);
  assert.equal(evaluated.A13, 200);
  assert.equal(evaluated.B4, 'field notes');
  assert.equal(evaluated.B5, 'SHE');
  assert.equal(evaluated.B6, 'sheet');
  assert.equal(evaluated.B7, 'ormu');
  assert.equal(evaluated.B8, 42.5);
  assert.equal(evaluated.B9, '2026-12-21');
  assert.equal(evaluated.C4, '#N/A');
  assert.equal(evaluated.C5, 2);
  assert.equal(values['sheet-2'].A1, 5);
  assert.equal(values['sheet-2'].A2, 15);
  assert.equal(values['sheet-2'].A3, 30);
  await assert.rejects(() => native.save(owner, created.item.id, command({ content: { ...content, activeSheetId: 'missing' }, expectedRevision: 2 })), error => error.getStatus() === 400);
  await assert.rejects(() => native.save(owner, created.item.id, command({ content: { ...content, sheets: [{ ...sheet, charts: [{ id: 'bad', type: 'radar', range: 'A1:B2' }] }] }, expectedRevision: 2 })), error => error.getStatus() === 400);
  await assert.rejects(() => native.save(owner, created.item.id, command({ content: { ...content, sheets: [{ ...sheet, cells: { A1: { v: 1, fill: 'red' } } }] }, expectedRevision: 2 })), error => error.getStatus() === 400);
});

test('slides persist hidden slides, image alt text, chart types and reject invalid slide objects', async () => {
  const created = await native.create(owner, 'slides', command({ name: 'Deck', content: null }));
  const slide = created.content.slides[0];
  const fileItemId = randomUUID();
  const content = {
    ...contentOf(created),
    theme: { ...created.content.theme, id: 'editorial', label: 'Editorial', background: '#f7f3ec', foreground: '#2b2520', accent: '#a44a2a', font: 'serif' },
    slides: [
      { ...slide, id: randomUUID(), hidden: true, background: '#f7f3ec', notes: 'Presenter notes', elements: [
        { id: randomUUID(), type: 'text', x: 80, y: 90, w: 1000, h: 120, text: 'Hidden slide', size: 44, weight: 600, color: '#2b2520', align: 'center', italic: true, underline: true },
        { id: randomUUID(), type: 'shape', shape: 'star', x: 100, y: 300, w: 200, h: 200, fill: '#0071e3', radius: '18px' },
        { id: randomUUID(), type: 'image', itemId: fileItemId, x: 400, y: 300, w: 400, h: 300, alt: 'A labelled diagram' },
        { id: randomUUID(), type: 'chart', chartType: 'pie', labels: 'A,B', values: '1,2', fill: '#0071e3', x: 80, y: 420, w: 500, h: 280 },
      ] },
      { ...slide, id: randomUUID(), hidden: false, elements: [] },
    ],
  };
  const saved = await native.save(owner, created.item.id, command({ content, expectedRevision: 1 }));
  assert.equal(saved.revision, 2);
  assert.equal(saved.content.slides[0].hidden, true);
  assert.equal(saved.content.slides[0].elements[1].shape, 'star');
  assert.equal(saved.content.slides[0].elements[2].alt, 'A labelled diagram');
  assert.equal(saved.content.slides[0].elements[3].chartType, 'pie');
  assert.equal(saved.content.theme.font, 'serif');
  await assert.rejects(() => native.save(owner, created.item.id, command({ content: { ...content, slides: [{ ...content.slides[0], hidden: 'yes' }] }, expectedRevision: 2 })), error => error.getStatus() === 400);
  await assert.rejects(() => native.save(owner, created.item.id, command({ content: { ...content, slides: [{ ...content.slides[0], elements: [{ type: 'chart', chartType: 'radar', x: 0, y: 0, w: 100, h: 100 }] }] }, expectedRevision: 2 })), error => error.getStatus() === 400);
  await assert.rejects(() => native.save(owner, created.item.id, command({ content: { ...content, slides: [{ ...content.slides[0], elements: [{ type: 'shape', shape: 'hexagon', x: 0, y: 0, w: 100, h: 100 }] }] }, expectedRevision: 2 })), error => error.getStatus() === 400);
});

test('notes persist reminders, multiple attachments, tags and linked notes with bounds', async () => {
  const created = await native.create(owner, 'notes', command({ name: 'Chromatography summary', content: null }));
  const fileId = randomUUID(), secondFile = randomUUID(), linkedId = randomUUID();
  const content = {
    ...contentOf(created), title: 'Chromatography summary', notebook: 'Biology', tags: ['practical', 'biology'], pinned: true,
    blocks: [{ id: randomUUID(), type: 'paragraph', runs: [{ text: 'Solvent moves up the paper.', bold: true }] }],
    checklist: [{ id: randomUUID(), text: 'Label the baseline', done: true }, { id: randomUUID(), text: 'Spot samples', done: false }],
    attachments: [{ itemId: fileId, name: 'method.pdf', mimeType: 'application/pdf' }, { itemId: secondFile, name: 'photo.png', mimeType: 'image/png' }],
    linkedNotes: [{ id: linkedId, title: 'Field observations' }],
    reminderAt: '2026-12-22T09:30:00.000Z',
  };
  const saved = await native.save(owner, created.item.id, command({ content, expectedRevision: 1 }));
  assert.equal(saved.revision, 2);
  assert.equal(saved.content.attachments.length, 2);
  assert.equal(saved.content.attachments[0].name, 'method.pdf');
  assert.equal(saved.content.linkedNotes[0].title, 'Field observations');
  assert.equal(saved.content.reminderAt, '2026-12-22T09:30:00.000Z');
  assert.equal(saved.content.notebook, 'Biology');
  await assert.rejects(() => native.save(owner, created.item.id, command({ content: { ...content, reminderAt: 'soon' }, expectedRevision: 2 })), error => error.getStatus() === 400);
  await assert.rejects(() => native.save(owner, created.item.id, command({ content: { ...content, attachments: [{ itemId: 'bad', name: 'x' }] }, expectedRevision: 2 })), error => error.getStatus() === 400);
  await assert.rejects(() => native.save(owner, created.item.id, command({ content: { ...content, tags: Array.from({ length: 31 }, (_, i) => 'tag' + i) }, expectedRevision: 2 })), error => error.getStatus() === 400);
});

test('forms publish, hide answer keys from viewers, score submissions, release feedback and export CSV', async () => {
  const pictureId = '11111111-1111-4111-8111-111111111111';
  const formContent = {
    title: 'Electricity quiz', description: 'Short check', published: false, allowMultiple: false, collectEmail: true, releaseFeedback: false,
    theme: { accent: '#af52de', style: 'plain' }, welcomeTitle: 'Welcome to the check', welcomeDescription: 'Five quick questions.', buttonLabel: 'Begin',
    confirmationTitle: 'Thanks for trying', confirmationMessage: 'Your answers were recorded.',
    questions: [
      { id: 'q1', type: 'multiple_choice', title: 'Unit of charge?', description: 'Pick one.', required: true, options: ['Coulomb', 'Volt'], correct: 'Coulomb', points: 2 },
      { id: 'q2', type: 'number', title: '2 + 2?', required: true, correct: 4, points: 3 },
      { id: 'q3', type: 'long_text', title: 'Explain field lines', required: false },
      { id: 'q4', type: 'rating', title: 'How clear was the lesson?', required: true, scaleMin: 1, scaleMax: 5, lowLabel: 'Unclear', highLabel: 'Very clear' },
      { id: 'q5', type: 'picture_choice', title: 'Which circuit is series?', required: false, options: ['Series', 'Parallel'], optionImages: [pictureId, null] },
    ],
  };
  const created = await native.create(owner, 'forms', command({ name: 'Electricity quiz', content: formContent }));
  const id = created.item.id;
  await assert.rejects(() => native.create(owner, 'forms', command({ name: 'Bad rating', content: { ...formContent, questions: [{ id: 'bad', type: 'rating', title: 'Bad', scaleMin: 2, scaleMax: 5 }] } })), error => error.getStatus() === 400);
  await assert.rejects(() => native.create(owner, 'forms', command({ name: 'Bad theme', content: { ...formContent, theme: { accent: 'blue', style: 'card' } } })), error => error.getStatus() === 400);
  await assert.rejects(() => native.create(owner, 'forms', command({ name: 'Bad picture', content: { ...formContent, questions: [{ id: 'bad', type: 'picture_choice', title: 'Bad', options: ['One'], optionImages: ['not-a-uuid'] }] } })), error => error.getStatus() === 400);
  await assert.rejects(() => native.submitForm(friend, id, command({ answers: { q1: 'Coulomb', q2: 4 } })), error => error.getStatus() === 404);
  const share = await files.addShare(owner, id, command({ email: 'friend@example.test', capability: 'viewer' }));
  const sharedDetail = await native.detail(friend, id);
  assert.equal(sharedDetail.content.questions[0].correct, undefined, 'answer key is hidden from viewer');
  assert.equal(sharedDetail.content.questions[0].points, undefined);
  assert.equal(sharedDetail.content.theme.accent, '#af52de');
  assert.equal(sharedDetail.content.welcomeTitle, 'Welcome to the check');
  assert.equal(sharedDetail.content.questions[4].optionImages[0], pictureId);
  await assert.rejects(() => native.revisions(friend, id), error => error.getStatus() === 404);
  await files.addShare(owner, id, command({ email: 'friend@example.test', capability: 'editor' }));
  const history = await native.revisions(friend, id);
  assert.equal(history.versions[0].content.questions[0].correct, undefined, 'File editors cannot read a hidden answer key from history');
  assert.equal(history.versions[0].content.questions[0].points, undefined);
  await files.addShare(owner, id, command({ email: 'friend@example.test', capability: 'viewer' }));
  const published = await native.publishForm(owner, id, command({ published: true }));
  assert.equal(published.content.published, true);
  await assert.rejects(() => native.submitForm(friend, id, command({ answers: { q1: 'Volt' } })), error => error.getStatus() === 400);
  await assert.rejects(() => native.submitForm(friend, id, command({ answers: { q1: 'Coulomb', q2: 4, q4: 9 } })), error => error.getStatus() === 400);
  await assert.rejects(() => native.submitForm(friend, id, command({ answers: { q1: 'Coulomb', q2: 4 } })), error => error.getStatus() === 400);
  await assert.rejects(() => native.submitForm(friend, id, command({ answers: { q1: 'Coulomb', q2: 4, q4: 4, q5: 'Parallel circuit' } })), error => error.getStatus() === 400);
  const submitted = await native.submitForm(friend, id, command({ answers: { q1: 'Coulomb', q2: 4, q3: 'Outward from positive.', q4: 4, q5: 'Series' } }));
  assert.equal(submitted.submitted, true);
  assert.equal(submitted.score, null, 'feedback is withheld until released');
  await assert.rejects(() => native.submitForm(friend, id, command({ answers: { q1: 'Coulomb', q2: 4, q4: 4 } })),
    error => error.getStatus() === 409 && error.getResponse().code === 'already_submitted');
  const beforeRelease = await native.myFormResponse(friend, id);
  assert.equal(beforeRelease.response.score, null);
  const released = await native.save(owner, id, command({ content: { ...published.content, releaseFeedback: true }, expectedRevision: published.revision }));
  await native.publishForm(owner, id, command({ published: true }));
  const afterRelease = await native.myFormResponse(friend, id);
  assert.equal(afterRelease.response.score, 5);
  const responses = await native.formResponses(owner, id);
  assert.equal(responses.responses.length, 1);
  assert.equal(responses.responses[0].respondentEmail, 'friend@example.test');
  assert.equal(responses.responses[0].score, 5);
  assert.equal(responses.summary[0].counts.Coulomb, 1);
  const ratingSummary = responses.summary.find(row => row.id === 'q4');
  assert.equal(ratingSummary.average, 4);
  assert.equal(ratingSummary.counts['4'], 1);
  const pictureSummary = responses.summary.find(row => row.id === 'q5');
  assert.equal(pictureSummary.counts.Series, 1);
  await assert.rejects(() => native.formResponses(friend, id), error => error.getStatus() === 404);
  const csv = await native.exportFormCsv(owner, id);
  assert.match(csv.csv, /friend@example\.test/);
  assert.match(csv.csv, /Coulomb/);
  assert.match(csv.csv, /Series/);
  assert.match(csv.csv, /How clear was the lesson\?/);
  assert.equal(released.content.releaseFeedback, true);
  const anonymousForm = await native.create(owner, 'forms', command({ name: 'Anonymous check', content: {
    title: 'Anonymous check', description: '', published: true, allowMultiple: false, collectEmail: false, releaseFeedback: false,
    questions: [{ id: 'a1', type: 'short_text', title: 'Feedback', required: false }],
  } }));
  await native.submitForm(owner, anonymousForm.item.id, command({ answers: { a1: 'Clear session' } }));
  const anonymousResponses = await native.formResponses(owner, anonymousForm.item.id);
  assert.equal(anonymousResponses.responses.length, 1);
  assert.equal(anonymousResponses.responses[0].respondentEmail, null, 'disabled email collection stores and returns no respondent email');
  const anonymousCsv = await native.exportFormCsv(owner, anonymousForm.item.id);
  assert.doesNotMatch(anonymousCsv.csv, /@example\.test/);
  assert.match(anonymousCsv.csv, /Clear session/);
  await files.revokeShare(owner, id, share.shares[0].id, command({}));
});

test('canvas validates objects, connectors, labels, votes and viewport', async () => {
  const board = await native.create(owner, 'canvas', command({ name: 'Flow check', content: null }));
  const id = board.item.id;
  const content = {
    ...contentOf(board),
    viewport: { x: 10, y: 20, zoom: 1 },
    nodes: [
      { id: 'n1', type: 'sticky', x: 40, y: 40, w: 200, h: 110, text: 'Idea', color: '#fde68a', shape: 'rect', votes: ['u1', 'u2'] },
      { id: 'n2', type: 'shape', x: 320, y: 40, w: 200, h: 110, text: 'Next', color: '#dbeafe', shape: 'circle' },
    ],
    edges: [{ id: 'e1', from: 'n1', to: 'n2', label: 'Leads to', style: 'dashed' }],
  };
  const saved = await native.save(owner, id, command({ content, expectedRevision: board.revision }));
  assert.equal(saved.content.edges[0].label, 'Leads to');
  assert.equal(saved.content.edges[0].style, 'dashed');
  assert.deepEqual(saved.content.nodes[0].votes, ['u1', 'u2']);
  assert.deepEqual(saved.content.nodes[1].votes, undefined);
  const base = contentOf(saved);
  const reject = (patch, rev = saved.revision) => assert.rejects(() => native.save(owner, id, command({ content: { ...base, ...patch }, expectedRevision: rev })), error => error.getStatus() === 400);
  await reject({ edges: [{ id: 'e1', from: 'n1', to: 'missing', label: '' }] });
  await reject({ edges: [{ id: 'e1', from: 'n1', to: 'n1', label: '' }] });
  await reject({ edges: [{ id: 'e1', from: 'n1', to: 'n2', style: 'dotted' }] });
  await reject({ edges: [{ id: 'e1', from: 'n1', to: 'n2', label: 'x'.repeat(121) }] });
  await reject({ nodes: [...base.nodes, { id: 'n1', type: 'sticky', x: 0, y: 0, w: 10, h: 10 }] });
  await reject({ nodes: [{ ...base.nodes[0], votes: 'u1' }] });
  await reject({ nodes: [{ ...base.nodes[0], votes: [7] }] });
  await reject({ nodes: [{ ...base.nodes[0], color: 'yellow' }] });
  await reject({ nodes: [{ ...base.nodes[0], shape: 'triangle' }] });
  await reject({ viewport: { x: 0, y: 0, zoom: 'big' } });
});

test('projects validate status, milestones, links, artifacts, health updates and notes', async () => {
  const created = await native.create(owner, 'projects', command({ name: 'Solar project', content: null }));
  assert.deepEqual(created.content.updates, []);
  assert.deepEqual(created.content.artifacts, []);
  const id = created.item.id;
  const detail = await native.detail(owner, id);
  const content = {
    ...contentOf(detail), title: 'Solar project', summary: 'Heat water with sunlight', status: 'paused',
    milestones: [{ id: 'm1', title: 'Prototype', due: '2026-12-31', done: false }, { id: 'm2', title: 'Review', due: '', done: true }],
    links: [{ id: 'l1', label: 'Reference', url: 'https://example.test/solar' }],
    artifacts: [{ id: 'a1', name: 'Physics report', kind: 'document', mimeType: 'application/pdf' }],
    updates: [{ id: 'u1', text: 'First prototype assembled', health: 'at-risk', createdAt: new Date().toISOString() }],
    notes: 'Next steps',
  };
  const saved = await native.save(owner, id, command({ content, expectedRevision: detail.revision }));
  assert.equal(saved.content.status, 'paused');
  assert.equal(saved.content.updates[0].health, 'at-risk');
  assert.equal(saved.content.artifacts[0].kind, 'document');
  const base = contentOf(saved);
  const reject = (patch, rev = saved.revision) => assert.rejects(() => native.save(owner, id, command({ content: { ...base, ...patch }, expectedRevision: rev })), error => error.getStatus() === 400);
  await reject({ status: 'archived' });
  await reject({ summary: 'x'.repeat(2001) });
  await reject({ notes: 'x'.repeat(12001) });
  await reject({ milestones: [{ id: 'bad', title: 'x'.repeat(201), due: '', done: false }] });
  await reject({ milestones: [{ id: '', title: 'Bad id', due: '', done: false }] });
  await reject({ milestones: [{ id: 'bad', title: 'Bad due', due: 'tomorrow', done: false }] });
  await reject({ milestones: [{ id: 'bad', title: 'Bad date', due: '2026-02-31', done: false }] });
  await reject({ milestones: [{ id: 'bad', title: 'Bad flag', due: '', done: 'yes' }] });
  await reject({ links: [{ id: 'l1', label: 'Bad', url: 'javascript:alert(1)' }] });
  await reject({ links: [{ id: 'l1', label: ' ', url: 'https://example.test' }] });
  await reject({ artifacts: [{ id: 'x', name: 'Bad', kind: 'unknown' }] });
  await reject({ artifacts: [{ id: 'x', name: 'Removed kind', kind: 'site' }] });
  await reject({ artifacts: [{ id: 'x', name: 'Removed kind', kind: 'research' }] });
  await reject({ updates: [{ id: 'u', text: 'Made up', health: 'great', createdAt: new Date().toISOString() }] });
  await reject({ updates: [{ id: 'u', text: '   ', health: 'on-track', createdAt: new Date().toISOString() }] });
  await reject({ updates: [{ id: 'u', text: 'Old', health: 'on-track', createdAt: 'not-a-date' }] });
  for (const removed of ['sites', 'research']) {
    await assert.rejects(() => native.create(owner, removed, command({ name: `Removed ${removed}`, content: null })), error => error.getStatus() === 404);
  }
});

test('calendar expands recurrence, handles invitation RSVP, single-instance edits, deletions and ICS export', async () => {
  const startAt = start(1); startAt.setUTCHours(10, 0, 0, 0);
  const endAt = new Date(startAt.getTime() + 3600000);
  const created = await calendar.createEvent(owner, command({
    title: 'Physics lesson', description: 'Fields', location: 'Room 4', meetingUrl: 'https://meet.visionary.test/abc',
    startsAt: startAt.toISOString(), endsAt: endAt.toISOString(), allDay: false, timezone: 'Asia/Kolkata',
    recurrence: null, reminderMinutes: 15, attendeeEmails: ['friend@example.test'], color: '#8b5cf6',
  }));
  assert.equal(created.attendees.length, 1);
  assert.equal(created.color, '#8b5cf6');
  const recolored = await calendar.updateEvent(owner, created.id, command({ color: '#34A853' }));
  assert.equal(recolored.color, '#34a853');
  await assert.rejects(() => calendar.updateEvent(owner, created.id, command({ color: 'red' })), error => error.getStatus() === 400);
  const friendList = await calendar.listEvents(friend, { start: start(-1).toISOString(), end: start(5).toISOString() });
  assert.ok(friendList.events.some(event => event.id === created.id));
  const rsvp = await calendar.rsvpEvent(friend, created.id, command({ status: 'accepted' }));
  assert.equal(rsvp.attendees[0].status, 'accepted');
  const ownerList = await calendar.listEvents(owner, { start: start(-1).toISOString(), end: start(5).toISOString() });
  assert.equal(ownerList.events.find(event => event.id === created.id).attendees[0].status, 'accepted');
  const recurringStart = start(2); recurringStart.setUTCHours(9, 0, 0, 0);
  const recurring = await calendar.createEvent(owner, command({
    title: 'Daily standup', description: '', location: '', meetingUrl: '', startsAt: recurringStart.toISOString(),
    endsAt: new Date(recurringStart.getTime() + 1800000).toISOString(), allDay: false, timezone: 'UTC',
    recurrence: { freq: 'daily', interval: 1, count: 3 }, reminderMinutes: null, attendeeEmails: [],
  }));
  const range = { start: start(0).toISOString(), end: start(10).toISOString() };
  let expanded = (await calendar.listEvents(owner, range)).events.filter(event => event.seriesId === recurring.id);
  assert.equal(expanded.length, 3);
  assert.ok(new Date(expanded[1].occurrenceStart).getTime() - new Date(expanded[0].occurrenceStart).getTime() === 86400000);
  assert.notEqual(expanded[1].instanceDate, expanded[0].instanceDate);
  const oneDate = expanded[1].instanceDate;
  await calendar.deleteEvent(owner, recurring.id, command({ scope: 'instance', instanceDate: oneDate }));
  expanded = (await calendar.listEvents(owner, range)).events.filter(event => event.seriesId === recurring.id);
  assert.equal(expanded.length, 2);
  const instanceStart = new Date(expanded[0].startsAt);
  const updated = await calendar.updateEvent(owner, recurring.id, command({
    title: 'Edited one standup', startsAt: new Date(instanceStart.getTime() + 3600000).toISOString(),
    endsAt: new Date(instanceStart.getTime() + 5400000).toISOString(), scope: 'instance', instanceDate: expanded[0].instanceDate,
  }));
  assert.equal(updated.title, 'Edited one standup');
  assert.equal(updated.editedInstanceOf, recurring.id);
  const afterEdit = (await calendar.listEvents(owner, range)).events;
  assert.ok(afterEdit.some(event => event.id === updated.id));
  assert.equal(afterEdit.filter(event => event.seriesId === recurring.id).length, 1);
  const ics = await calendar.exportIcs(owner, range);
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /SUMMARY:Physics lesson/);
  assert.match(ics, /COLOR:#34a853/);
  const outsiderList = await calendar.listEvents(outsider, range);
  assert.equal(outsiderList.events.some(event => event.id === created.id), false);
});

test('tasks persist lists, assignment to workspace members, completion/reopen, recurrence, subtasks and search', async () => {
  const lists = await tasks.lists(teamOwner);
  assert.ok(lists.lists.length >= 1);
  const listId = lists.lists[0].id;
  const due = start(1);
  const task = await tasks.createTask(teamOwner, command({ listItemId: listId, title: 'Prepare lab', notes: 'Print sheets', dueAt: due.toISOString(), priority: 1, starred: true, labels: ['lab', 'physics'], assignedEmail: 'friend@example.test', parentId: null, recurrence: null }));
  assert.equal(task.assignedEmail, 'friend@example.test');
  assert.equal(task.starred, true);
  assert.deepEqual(task.labels, ['lab', 'physics']);
  const tagged = await tasks.updateTask(teamOwner, task.id, command({ starred: false, labels: ['lab'], position: 3 }));
  assert.equal(tagged.starred, false);
  assert.deepEqual(tagged.labels, ['lab']);
  assert.equal(tagged.position, 3);
  const starredTask = await tasks.createTask(teamOwner, command({ listItemId: listId, title: 'Starred follow-up', notes: '', dueAt: null, priority: 2, starred: true, labels: ['follow-up'], assignedEmail: null, parentId: null, recurrence: null }));
  const starredView = await tasks.tasks(teamOwner, { view: 'starred', listId, q: '' });
  assert.ok(starredView.tasks.some(row => row.id === starredTask.id));
  assert.equal(starredView.tasks.some(row => row.id === task.id), false);
  await assert.rejects(() => tasks.createTask(teamOwner, command({ listItemId: listId, title: 'Bad labels', notes: '', dueAt: null, priority: 4, labels: 'lab', assignedEmail: null, parentId: null, recurrence: null })), error => error.getStatus() === 400);
  const yearly = await tasks.createTask(teamOwner, command({ listItemId: listId, title: 'Annual review', notes: '', dueAt: due.toISOString(), priority: 3, assignedEmail: null, parentId: null, recurrence: 'yearly' }));
  const yearlyDone = await tasks.completeTask(teamOwner, yearly.id, command({ completed: true }));
  assert.equal(yearlyDone.nextTask.recurrence, 'yearly');
  assert.equal(new Date(yearlyDone.nextTask.dueAt).getUTCFullYear(), due.getUTCFullYear() + 1);
  const subtask = await tasks.createTask(teamOwner, command({ listItemId: listId, title: 'Check equipment', notes: '', dueAt: null, priority: 4, assignedEmail: null, parentId: task.id, recurrence: null }));
  assert.equal(subtask.parentId, task.id);
  const assigned = await tasks.tasks(teamFriend, { view: 'assigned', listId, q: '' });
  assert.ok(assigned.tasks.some(row => row.id === task.id));
  assert.ok(assigned.tasks.some(row => row.id === subtask.id));
  const completed = await tasks.completeTask(teamFriend, task.id, command({ completed: true }));
  assert.ok(completed.task.completedAt);
  assert.equal(completed.task.canComplete, true);
  const reopened = await tasks.completeTask(teamFriend, task.id, command({ completed: false }));
  assert.equal(reopened.task.completedAt, null);
  const recurring = await tasks.createTask(teamOwner, command({ listItemId: listId, title: 'Weekly review', notes: '', dueAt: due.toISOString(), priority: 3, assignedEmail: null, parentId: null, recurrence: 'weekly' }));
  const done = await tasks.completeTask(teamOwner, recurring.id, command({ completed: true }));
  assert.ok(done.nextTask);
  assert.equal(new Date(done.nextTask.dueAt).getTime() - new Date(recurring.dueAt).getTime(), 7 * 86400000);
  await assert.rejects(() => tasks.createTask(owner, command({ listItemId: listId, title: 'Wrong workspace', notes: '', dueAt: null, priority: 4, assignedEmail: null, parentId: null, recurrence: null })),
    error => error.getStatus() === 404);
  await assert.rejects(() => tasks.createTask(teamOwner, command({ listItemId: listId, title: 'Bad assignee', notes: '', dueAt: null, priority: 4, assignedEmail: 'outsider@example.test', parentId: null, recurrence: null })),
    error => error.getStatus() === 409 && error.getResponse().code === 'assignee_unavailable');
  const deleted = await tasks.deleteTask(teamOwner, subtask.id, command({}));
  assert.equal(deleted.deleted, true);
  const afterDelete = await tasks.tasks(teamOwner, { view: 'all', listId, q: '' });
  assert.equal(afterDelete.tasks.some(row => row.id === subtask.id), false);
});

test('messages keep conversations inside workspace eligibility, deliver across sessions, react, edit, report, mute, search and revoke on leave', async () => {
  const teamConversationsBefore = await messages.conversations(teamOwner);
  assert.ok(Array.isArray(teamConversationsBefore.conversations));
  await assert.rejects(() => messages.createConversation(owner, command({ kind: 'direct', title: '', memberEmails: ['friend@example.test'] })),
    error => error.getStatus() === 409 && error.getResponse().code === 'recipient_unavailable');
  const created = await messages.createConversation(teamOwner, command({ kind: 'group', title: 'Lab team', memberEmails: ['friend@example.test'] }));
  const conversationId = created.conversation.id;
  assert.equal(created.conversation.description, '');
  assert.equal(created.conversation.starred, false);
  await assert.rejects(() => messages.updateConversation(teamFriend, conversationId, command({ title: 'Renamed lab' })), error => error.getStatus() === 403);
  const friendStar = await messages.updateConversation(teamFriend, conversationId, command({ starred: true }));
  assert.equal(friendStar.conversation.starred, true);
  const renamed = await messages.updateConversation(teamOwner, conversationId, command({ title: 'Physics lab team', description: 'Weekly lab planning' }));
  assert.equal(renamed.conversation.title, 'Physics lab team');
  assert.equal(renamed.conversation.description, 'Weekly lab planning');
  assert.equal(renamed.conversation.starred, false);
  const direct = await messages.createConversation(teamOwner, command({ kind: 'direct', title: '', memberEmails: ['friend@example.test'] }));
  await assert.rejects(() => messages.updateConversation(teamOwner, direct.conversation.id, command({ title: 'Renamed direct' })), error => error.getStatus() === 400);
  await assert.rejects(() => messages.updateConversation(teamOwner, conversationId, command({})), error => error.getStatus() === 400);
  await assert.rejects(() => messages.updateConversation(teamOwner, conversationId, command({ title: 'x'.repeat(121) })), error => error.getStatus() === 400);
  const sent = await messages.sendMessage(teamOwner, conversationId, command({ body: 'Hello lab team', replyToId: null, attachmentItemId: null }));
  assert.equal(sent.body, 'Hello lab team');
  const friendList = await messages.conversations(teamFriend);
  assert.equal(friendList.conversations[0].id, conversationId, 'starred conversations sort first');
  const summary = friendList.conversations.find(row => row.id === conversationId);
  assert.equal(summary.unreadCount, 1);
  assert.equal(summary.starred, true);
  assert.equal(summary.title, 'Physics lab team');
  assert.equal(summary.description, 'Weekly lab planning');
  const thread = await messages.messages(teamFriend, conversationId, {});
  assert.equal(thread.messages.length, 1);
  await messages.markRead(teamFriend, conversationId, command({}));
  assert.equal((await messages.conversations(teamFriend)).conversations.find(row => row.id === conversationId).unreadCount, 0);
  const reply = await messages.sendMessage(teamFriend, conversationId, command({ body: 'Reply from friend', replyToId: sent.id, attachmentItemId: null }));
  assert.equal(reply.replyToId, sent.id);
  const reaction = await messages.toggleReaction(teamOwner, reply.id, command({ emoji: '👍' }));
  assert.equal(reaction.reactions[0].emoji, '👍');
  const edited = await messages.editMessage(teamFriend, reply.id, command({ body: 'Reply edited' }));
  assert.equal(edited.body, 'Reply edited');
  assert.ok(edited.editedAt);
  await messages.reportMessage(teamOwner, reply.id, command({ reason: 'other', note: 'Test report' }));
  const mute = await messages.muteConversation(teamFriend, conversationId, command({ muted: true }));
  assert.equal(mute.muted, true);
  const search = await messages.search(teamFriend, { q: 'Hello lab' });
  assert.equal(search.results.length, 1);
  await assert.rejects(() => messages.messages(outsider, conversationId, {}), error => error.getStatus() === 404);
  const deleted = await messages.deleteMessage(teamFriend, reply.id, command({}));
  assert.equal(deleted.deleted, true);
  await messages.leaveConversation(teamFriend, conversationId, command({}));
  await assert.rejects(() => messages.messages(teamFriend, conversationId, {}), error => error.getStatus() === 404);
});

test('meetings enforce join codes, waiting rooms, host admission, presence and honest blocked media', async () => {
  const created = await meetings.create(teamOwner, command({ title: 'Parent meeting', scheduledAt: start(1).toISOString(), waitingRoom: true, inviteeEmails: ['friend@example.test'] }));
  assert.equal(created.joinCode.length, 12);
  assert.equal(created.media.available, false);
  const friendMeetings = await meetings.list(teamFriend);
  assert.ok(friendMeetings.meetings.some(row => row.id === created.id));
  await assert.rejects(() => meetings.join(teamFriend, created.id, command({ code: 'WRONG' })), error => error.getStatus() === 404);
  assert.deepEqual(created.messages, []);
  const hostChat = await meetings.sendChat(teamOwner, created.id, command({ body: 'Welcome to the clinic' }));
  assert.equal(hostChat.body, 'Welcome to the clinic');
  assert.equal(hostChat.mine, true);
  await assert.rejects(() => meetings.sendChat(teamOwner, created.id, command({ body: '   ' })), error => error.getStatus() === 400);
  const waiting = await meetings.join(teamFriend, created.id, command({ code: created.joinCode }));
  assert.equal(waiting.participants.find(p => p.uid === 'friend').state, 'waiting');
  const retried = await meetings.join(teamFriend, created.id, command({ code: created.joinCode }));
  assert.equal(retried.participants.find(p => p.uid === 'friend').state, 'waiting');
  assert.deepEqual(retried.messages, []);
  assert.deepEqual(waiting.messages, [], 'waiting participants cannot read room chat');
  await assert.rejects(() => meetings.sendChat(teamFriend, created.id, command({ body: 'Not admitted yet' })),
    error => error.getStatus() === 409 && error.getResponse().code === 'not_in_room');
  await assert.rejects(() => meetings.sendChat(outsider, created.id, command({ body: 'Hello' })), error => error.getStatus() === 404);
  await assert.rejects(() => meetings.setHand(teamFriend, created.id, command({ raised: true })), error => error.getStatus() === 409);
  const admitted = await meetings.admit(teamOwner, created.id, 'friend', command({}));
  assert.equal(admitted.participants.find(p => p.uid === 'friend').state, 'joined');
  assert.equal(admitted.messages.length, 1);
  const friendRoom = await meetings.detail(teamFriend, created.id);
  assert.equal(friendRoom.messages.length, 1);
  const friendChat = await meetings.sendChat(teamFriend, created.id, command({ body: 'Ready to start' }));
  assert.equal(friendChat.email, 'friend@example.test');
  assert.equal((await meetings.detail(teamOwner, created.id)).messages.length, 2);
  const hand = await meetings.setHand(teamFriend, created.id, command({ raised: true }));
  assert.equal(hand.participants.find(p => p.uid === 'friend').handRaised, true);
  assert.equal((await meetings.detail(teamOwner, created.id)).participants.find(p => p.uid === 'friend').handRaised, true);
  await assert.rejects(() => meetings.setHand(teamFriend, created.id, command({ raised: 'yes' })), error => error.getStatus() === 400);
  await assert.rejects(() => meetings.admit(teamFriend, created.id, 'friend', command({})), error => error.getStatus() === 404);
  await meetings.leave(teamFriend, created.id, command({}));
  const afterLeave = await meetings.detail(teamOwner, created.id);
  assert.equal(afterLeave.participants.find(p => p.uid === 'friend').state, 'left');
  assert.equal(afterLeave.participants.find(p => p.uid === 'friend').handRaised, false);
  const returning = await meetings.join(teamFriend, created.id, command({ code: created.joinCode }));
  assert.equal(returning.participants.find(p => p.uid === 'friend').state, 'waiting');
  assert.deepEqual(returning.messages, []);
  const ended = await meetings.end(teamOwner, created.id, command({}));
  await assert.rejects(meetings.admit(teamOwner, created.id, 'friend', command({})),
    error => error.getStatus() === 409 && error.getResponse().code === 'meeting_ended');
  assert.equal(ended.status, 'ended');
  assert.equal(ended.messages.length, 2, 'host keeps the chat transcript after ending');
  await assert.rejects(() => meetings.sendChat(teamOwner, created.id, command({ body: 'Too late' })),
    error => error.getStatus() === 409 && error.getResponse().code === 'meeting_ended');
  await assert.rejects(() => meetings.join(teamFriend, created.id, command({ code: created.joinCode })),
    error => error.getStatus() === 409 && error.getResponse().code === 'meeting_ended');
});

test('File grants govern native detail, comments, history, list and replay after a role change', async () => {
  const folder = await files.createFolder(owner, command({ name: 'Private folder', parentId: null }));
  const create = command({ name: 'Shared handout', content: null });
  const doc = await native.create(owner, 'documents', create);
  const id = doc.item.id, parentId = folder.item.id;
  await files.moveItem(owner, id, command({ parentId }));
  const grant = (target, capability) => files.addShare(owner, target, command({ email: 'friend@example.test', capability }));
  const denied = error => error.getStatus() === 404;
  const comment = command({ blockId: null, parentId: null, kind: 'comment', body: 'What is the unit?' });
  const list = async actor => (await native.list(actor, 'documents', {})).items.find(item => item.id === id);
  const direct = await grant(id, 'viewer');
  const viewer = await native.detail(friend, id);
  assert.equal(viewer.item.parentId, null);
  assert.equal((await list(friend)).parentId, null);
  assert.equal(viewer.capabilities.comment, false);
  assert.equal(viewer.capabilities.history, false);
  await assert.rejects(() => native.addComment(friend, id, comment), denied);
  await assert.rejects(() => native.revisions(friend, id), denied);
  await assert.rejects(() => native.detail(teamFriend, id), denied);
  await assert.rejects(() => native.create(teamOwner, 'documents', create), denied);
  assert.equal(await list(teamFriend), undefined);

  const inherited = await grant(parentId, 'commenter');
  const commenter = await native.detail(friend, id);
  assert.equal(commenter.item.capability, 'commenter');
  assert.equal(commenter.item.parentId, parentId);
  assert.equal(commenter.capabilities.comment, true);
  assert.equal(commenter.capabilities.edit, false);
  assert.equal((await list(friend)).capability, 'commenter');
  const response = await native.addComment(friend, id, comment);
  assert.equal(response.comment.authorUid, friend.uid);
  const ownComment = await native.addComment(owner, id, command({ ...comment, commandId: randomUUID(), body: 'Owner comment' }));
  await assert.rejects(() => native.resolveComment(friend, ownComment.comment.id, command({ resolved: true })), denied);
  await native.resolveComment(friend, response.comment.id, command({ resolved: true }));
  const save = command({ content: doc.content, expectedRevision: 1 });
  await assert.rejects(() => native.save(friend, id, save), denied);
  await assert.rejects(() => native.restoreRevision(friend, id, '1', command({})), denied);
  await assert.rejects(() => native.revisions(friend, id), denied);

  await grant(parentId, 'editor');
  assert.equal((await native.save(friend, id, save)).revision, 2);
  assert.equal((await native.revisions(friend, id)).versions.length, 2);
  await files.revokeShare(owner, parentId, inherited.shares[0].id, command({}));
  assert.equal((await list(friend)).capability, 'viewer');
  await assert.rejects(() => native.save(friend, id, save), denied);
  await assert.rejects(() => native.addComment(friend, id, comment), denied);
  await files.revokeShare(owner, id, direct.shares[0].id, command({}));
  assert.equal(await list(friend), undefined);
  await assert.rejects(() => native.detail(friend, id), denied);
});

test('File folder permissions also cover list-backed records and assigned records cannot bypass revocation', async () => {
  const folder = await files.createFolder(owner, command({ name: 'Study plan', parentId: null }));
  const parentId = folder.item.id;
  const list = await tasks.createList(owner, command({ name: 'Preparation' }));
  await files.moveItem(owner, list.id, command({ parentId }));
  const grant = capability => files.addShare(owner, parentId, command({ email: 'friend@example.test', capability }));
  const read = async actor => (await tasks.tasks(actor, { view: 'all', listId: list.id })).tasks;
  const inherited = await grant('editor');
  const create = command({ listItemId: list.id, title: 'Check equipment', notes: '', dueAt: null, assignedEmail: 'friend@example.test' });
  const task = await tasks.createTask(friend, create);
  assert.equal((await read(friend))[0].canEdit, true);
  await grant('commenter');
  const [record] = await read(friend);
  assert.equal(record.canEdit, false);
  assert.equal(record.canComplete, false);
  assert.deepEqual(await read(teamFriend), []);
  const denied = error => error.getStatus() === 404;
  await assert.rejects(() => tasks.updateTask(friend, task.id, command({ title: 'No' })), denied);
  await assert.rejects(() => tasks.completeTask(friend, task.id, command({ completed: true })), denied);
  await assert.rejects(() => tasks.deleteTask(friend, task.id, command({})), denied);
  await files.revokeShare(owner, parentId, inherited.shares[0].id, command({}));
  assert.deepEqual(await read(friend), []);
  assert.equal((await tasks.lists(friend)).lists.some(row => row.id === list.id), false);
  await assert.rejects(() => tasks.createTask(friend, create), denied);
});

test('File attachment metadata obeys active workspace, trash and retry checks', async () => {
  const room = await messages.createConversation(teamOwner, command({ kind: 'group', title: 'File test', memberEmails: ['friend@example.test'] }));
  const conversationId = room.conversation.id;
  const personal = await uploadFile(owner, 'private.txt', Buffer.from('Personal'));
  const shared = await uploadFile(teamOwner, 'lab.txt', Buffer.from('Team'));
  const send = id => command({ body: 'For reference', attachmentItemId: id, replyToId: null });
  const denied = error => error.getStatus() === 404;
  await assert.rejects(() => messages.sendMessage(teamOwner, conversationId, send(personal.item.id)), denied);
  const upload = send(shared.item.id);
  const sent = await messages.sendMessage(teamOwner, conversationId, upload);
  assert.equal(sent.attachment.name, 'lab.txt');
  const thread = async () => (await messages.messages(teamFriend, conversationId, {})).messages.find(row => row.id === sent.id);
  assert.equal((await thread()).attachment.id, shared.item.id);
  await files.trashItem(teamOwner, shared.item.id, command({}));
  assert.equal((await thread()).attachment, null);
  await assert.rejects(() => messages.sendMessage(teamOwner, conversationId, upload), denied);
});

test('creating native work from File keeps the selected parent and rejects hidden or unauthorized destinations', async () => {
  const parent = (await files.createFolder(owner, command({ parentId: null, name: 'Classroom originals' }))).item;
  const args = command({ parentId: parent.id, name: 'Reading', content: null });
  const created = await native.create(owner, 'documents', args);
  assert.equal(created.item.parentId, parent.id);
  assert.equal((await native.create(owner, 'documents', args)).item.id, created.item.id);
  assert.equal((await files.children(owner, parent.id, {})).items[0].id, created.item.id);
  const unavailable = e => e.getStatus() === 404;
  await assert.rejects(native.create(outsider, 'documents', command({ ...args, commandId: randomUUID() })), unavailable);
  await assert.rejects(native.create(owner, 'documents', command({ ...args, commandId: randomUUID(), parentId: created.item.id })), unavailable);
  await files.trashItem(owner, parent.id, command({}));
  await assert.rejects(native.create(owner, 'documents', command({ ...args, commandId: randomUUID() })), unavailable);
});

test('Home activity spans all twelve apps with a bounded, title-only projection and deep link metadata', async () => {
  const tag = 'Nebula %_';
  const search = async (actor, opts = {}) => native.activity(actor, { q: '  nEbULa %_  ', ...opts });
  await tasks.lists(outsider);
  assert.deepEqual(await native.activity(outsider, {}), { items: [], hasMore: false });
  assert.equal((await native.activity(outsider, { q: 'My tasks' })).items[0].action, 'available');

  const expected = new Map();
  const file = await uploadFile(teamOwner, tag + '.txt', Buffer.from('Not searchable content'));
  expected.set('files', file.item.id);
  for (const app of ['documents', 'notes', 'forms', 'canvas', 'slides', 'sheets', 'projects']) {
    const doc = await native.create(teamOwner, app, command({ name: tag + ' ' + app, content: null }));
    expected.set(app, doc.item.id);
  }
  const list = await tasks.createList(teamOwner, command({ name: 'Lesson preparation' }));
  const task = await tasks.createTask(teamOwner, command({
    listItemId: list.id, title: tag + ' task', notes: '', dueAt: null, priority: 1, starred: false,
    labels: [], assignedEmail: null, parentId: null, recurrence: null,
  }));
  expected.set('tasks', task.id);
  const event = await calendar.createEvent(teamOwner, command({
    title: tag + ' lecture', description: 'Hidden details', location: '', meetingUrl: '', startsAt: start(2).toISOString(),
    endsAt: start(3).toISOString(), allDay: false, timezone: 'UTC', recurrence: null, reminderMinutes: null, attendeeEmails: [],
  }));
  expected.set('calendar', event.id);
  const meeting = await meetings.create(teamOwner, command({ title: tag + ' room', inviteeEmails: ['friend@example.test'] }));
  expected.set('meetings', meeting.id);
  const { conversation } = await messages.createConversation(teamOwner, command({
    kind: 'group', title: tag + ' group', memberEmails: ['friend@example.test'],
  }));
  expected.set('messages', conversation.id);
  await messages.sendMessage(teamOwner, conversation.id, command({ body: 'Hidden details', replyToId: null, attachmentItemId: null }));
  const snapshot = await search(teamOwner);
  assert.equal(snapshot.hasMore, false);
  assert.equal(snapshot.items.length, 12);
  assert.equal(snapshot.items[0].id, conversation.id);
  assert.equal(snapshot.items[0].action, 'sent');
  assert.deepEqual(new Map(snapshot.items.map(x => [x.app, x.id])), expected);
  for (const x of snapshot.items) {
    assert.equal(new Date(x.at).toISOString(), x.at);
    assert.equal(x.action, x.app === 'messages' ? 'sent' : 'created');
    const keys = ['app', 'id', 'kind', 'name', 'action', 'at'];
    if (x.app === 'tasks') { keys.push('listId'); assert.equal(x.listId, list.id); }
    if (x.app === 'calendar') { keys.push('startsAt'); assert.equal(x.startsAt, event.startsAt); }
    assert.deepEqual(Object.keys(x).sort(), keys.sort());
  }
  const recent = await native.activity(teamOwner, { limit: '13' });
  assert.deepEqual(recent.items.filter(x => x.name.includes(tag)), snapshot.items);
  assert.equal(recent.items.find(x => x.id === list.id).kind, 'tasklist');
  const first = await native.activity(teamOwner, { limit: '6' });
  const last = first.items.at(-1);
  const cursor = [Date.parse(last.at), last.app, last.id].join('~');
  const rest = await native.activity(teamOwner, { limit: '7', after: cursor });
  assert.deepEqual([...first.items, ...rest.items], recent.items);
  assert.equal(first.hasMore, true);
  assert.deepEqual((await native.activity(outsider, { after: cursor })).items, []);
  assert.deepEqual(await search(teamOwner, { limit: '1' }), { items: snapshot.items.slice(0, 1), hasMore: true });
  assert.deepEqual((await search(teamOwner, { app: 'forms' })).items.map(x => x.id), [expected.get('forms')]);
  assert.deepEqual((await search(teamOwner, { q: 'Hidden details' })).items, []);
  assert.deepEqual((await search(owner)).items, []);
  assert.deepEqual((await search(outsider)).items, []);
  assert.ok((await search(teamFriend)).items.every(x => x.action === 'available'));
  assert.ok(!(await native.activity(teamFriend, {})).items.some(x => x.name.includes(tag)));
  await tasks.completeTask(teamFriend, task.id, command({ completed: true }));
  assert.equal((await search(teamFriend, { app: 'tasks' })).items[0].action, 'completed');
  await calendar.updateEvent(teamFriend, event.id, command({ title: tag + ' renamed' }));
  assert.equal((await search(teamFriend, { app: 'calendar' })).items[0].action, 'updated');
  assert.equal((await search(teamOwner, { app: 'calendar' })).items[0].action, 'created');
  await messages.leaveConversation(teamFriend, conversation.id, command({}));
  assert.deepEqual((await search(teamFriend, { app: 'messages' })).items, []);
});

test('Home activity rechecks inherited grants, trash and shortcut targets on every request', async () => {
  const q = 'Vega archive';
  const folder = (await files.createFolder(owner, command({ name: 'Private folder', parentId: null }))).item;
  const doc = await native.create(owner, 'documents', command({ parentId: folder.id, name: q, content: null }));
  const id = doc.item.id;
  const list = await tasks.createList(owner, command({ name: q + ' list' }));
  await files.moveItem(owner, list.id, command({ parentId: folder.id }));
  const task = await tasks.createTask(owner, command({
    listItemId: list.id, title: q + ' task', notes: '', dueAt: null, priority: 1, starred: false, labels: [],
    assignedEmail: null, parentId: null, recurrence: null,
  }));
  const share = await files.addShare(owner, folder.id, command({ email: 'friend@example.test', capability: 'editor' }));
  const find = async () => (await native.activity(friend, { q })).items;
  const recent = async () => (await native.activity(friend, {})).items.filter(x => x.name.startsWith(q));
  assert.deepEqual((await find()).map(x => x.id).sort(), [id, list.id, task.id].sort());
  assert.deepEqual(await recent(), []);
  await files.openItem(friend, id, command({}));
  assert.equal((await recent())[0].action, 'opened');
  await files.starItem(friend, id, command({ starred: true }));
  assert.equal((await recent())[0].action, 'starred');
  await files.setVisibility(friend, id, command({ area: 'suggestions', hidden: true }));
  assert.deepEqual(await recent(), []);
  assert.equal((await find()).find(x => x.id === id).name, q);
  await files.openItem(friend, id, command({}));
  await native.save(friend, id, command({ content: doc.content, expectedRevision: 1 }));
  assert.equal((await recent())[0].action, 'updated');
  const ownEdit = (await recent())[0].at;
  await native.save(owner, id, command({ content: doc.content, expectedRevision: 2 }));
  assert.equal((await recent())[0].at, ownEdit);
  await native.addComment(friend, id, command({ body: 'Sensitive question', blockId: null, kind: 'comment', parentId: null }));
  assert.equal((await recent())[0].action, 'commented');
  await tasks.completeTask(friend, task.id, command({ completed: true }));
  const shortcut = (await files.createShortcut(friend, id, command({ parentId: null }))).item;
  const saved = (await recent()).find(x => x.id === shortcut.id);
  assert.equal(saved.app, 'files');
  assert.equal(saved.kind, 'shortcut');
  assert.equal('originId' in saved, false);
  assert.equal('shortcutTargetId' in saved, false);
  await files.revokeShare(owner, folder.id, share.shares[0].id, command({}));
  assert.deepEqual(await find(), []);
  assert.deepEqual(await recent(), []);
  await files.addShare(owner, id, command({ email: 'friend@example.test', capability: 'viewer' }));
  assert.deepEqual((await find()).map(x => x.id).sort(), [id, shortcut.id].sort());
  await files.trashItem(owner, folder.id, command({}));
  assert.deepEqual(await find(), []);
  assert.deepEqual(await recent(), []);
  assert.deepEqual((await native.activity(owner, { q })).items, []);
});

test('Home activity separates private invitations, direct messages, read markers and deleted messages', async () => {
  const event = await calendar.createEvent(owner, command({
    title: 'Aurora planning', description: '', location: '', meetingUrl: '', startsAt: start(5).toISOString(),
    endsAt: start(6).toISOString(), allDay: false, timezone: 'UTC', recurrence: null, reminderMinutes: null,
    attendeeEmails: ['friend@example.test'],
  }));
  const meeting = await meetings.create(owner, command({
    title: 'Aurora group', waitingRoom: false, inviteeEmails: ['friend@example.test'],
  }));
  const find = async actor => (await native.activity(actor, { q: 'Aurora' })).items;
  assert.deepEqual(await find(teamFriend), []);
  assert.deepEqual(await find(outsider), []);
  assert.deepEqual((await find(friend)).map(x => x.action), ['available', 'available']);
  await meetings.admit(owner, meeting.id, friend.uid, command({}));
  assert.deepEqual((await find(friend)).map(x => x.action), ['available', 'available']);
  await calendar.rsvpEvent(friend, event.id, command({ status: 'accepted' }));
  const joinRequest = command({ code: meeting.joinCode });
  await meetings.join(friend, meeting.id, joinRequest);
  const invitations = await find(friend);
  assert.deepEqual(invitations.map(x => x.action), ['joined', 'responded']);
  await meetings.join(friend, meeting.id, joinRequest);
  await meetings.end(owner, meeting.id, command({}));
  assert.deepEqual(await find(friend), invitations);
  assert.ok(!JSON.stringify(invitations).includes(meeting.joinCode));
  assert.ok(!JSON.stringify(invitations).includes('example.test'));

  const direct = await messages.createConversation(teamOwner, command({
    kind: 'direct', title: '', memberEmails: ['friend@example.test'],
  }));
  const id = direct.conversation.id;
  const chat = async actor => (await native.activity(actor, { app: 'messages', q: 'Direct message' })).items.find(x => x.id === id);
  const send = actor => messages.sendMessage(actor, id, command({ body: 'Confidential chat', replyToId: null, attachmentItemId: null }));
  await send(teamOwner);
  assert.equal((await chat(teamOwner)).name, 'Direct message');
  assert.deepEqual((await native.activity(teamOwner, { q: 'friend@example.test', app: 'messages' })).items, []);
  assert.deepEqual((await native.activity(teamOwner, { q: 'Confidential chat' })).items, []);
  await messages.markRead(teamFriend, id, command({}));
  assert.equal((await chat(teamFriend)).action, 'opened');
  const reply = await send(teamFriend);
  assert.equal((await chat(teamFriend)).action, 'sent');
  await messages.deleteMessage(teamFriend, reply.id, command({}));
  assert.notEqual((await chat(teamFriend)).action, 'sent');
  await messages.leaveConversation(teamFriend, id, command({}));
  assert.equal(await chat(teamFriend), undefined);
});

test('Home activity rejects account overrides, bad filters and unauthorized workspaces', async () => {
  for (const options of [
    { uid: 'friend' }, { workspaceId: friend.workspaceId }, { app: 'unknown' }, { app: ['files'] },
    { q: ['a'] }, { q: 'a'.repeat(121) }, { q: 'a\u0000b' }, { q: '\ud800' },
    { after: 'bad' }, { after: ['1'] }, { limit: '0' }, { limit: '51' }, { limit: '1.5' }, { limit: '1e1' }, { limit: ' 1' },
  ]) await assert.rejects(native.activity(owner, options), error => error.getStatus() === 400);
  await assert.rejects(native.activity({ ...outsider, workspaceId: teamOwner.workspaceId }, {}), error => error.getStatus() === 404);
  const { WorkspaceNativeService } = req('./dist/src/workspace-apps/workspace-native.service.js');
  const disabled = new WorkspaceNativeService(authority, null, { enabled: () => false });
  await files.createFolder(owner, command({ name: 'Offline file', parentId: null }));
  assert.equal((await native.activity(owner, { app: 'files', q: 'Offline file' })).items[0].kind, 'folder');
  assert.deepEqual(await disabled.activity(owner, { app: 'files', q: 'Offline file' }), { items: [], hasMore: false });
});

test('Home activity cannot reuse a past action after losing workspace membership', async () => {
  const membership = await db.workspaceMembership.create({
    data: { id: randomUUID(), uid: outsider.uid, workspaceId: teamOwner.workspaceId, role: 'MEMBER', source: 'test' },
  });
  const actor = { uid: outsider.uid, workspaceId: teamOwner.workspaceId };
  const name = 'Membership restricted';
  await files.createFolder(actor, command({ parentId: null, name }));
  assert.equal((await native.activity(actor, {})).items[0].name, name);
  await db.workspaceMembership.delete({ where: { id: membership.id } });
  await assert.rejects(native.activity(actor, {}), error => error.getStatus() === 404);
  await assert.rejects(native.activity(actor, { q: name }), error => error.getStatus() === 404);
  assert.deepEqual((await native.activity(outsider, { q: name })).items, []);
});

test('named expiry removes inherited rights from native editors, tasks, activity and search', async () => {
  const q = 'Jade practicum';
  const folder = (await files.createFolder(owner, command({ name: q + ' folder', parentId: null }))).item;
  const doc = await native.create(owner, 'documents', command({ name: q, parentId: folder.id, content: null }));
  const list = await tasks.createList(owner, command({ name: q + ' list' }));
  await files.moveItem(owner, list.id, command({ parentId: folder.id }));
  const task = await tasks.createTask(owner, command({
    listItemId: list.id, title: q + ' task', notes: '', dueAt: null, priority: 1, starred: false, labels: [],
    assignedEmail: null, parentId: null, recurrence: null,
  }));
  const grant = await files.addShare(owner, folder.id, command({
    email: 'friend@example.test', capability: 'editor', expiresAt: start(2).toISOString(),
  }));
  const save = command({ content: doc.content, expectedRevision: 1 });
  await native.save(friend, doc.item.id, save);
  await tasks.completeTask(friend, task.id, command({ completed: true }));
  const recent = async () => (await native.activity(friend, {})).items.filter(row => row.name.startsWith(q));
  assert.deepEqual((await recent()).map(row => row.id).sort(), [doc.item.id, task.id].sort());
  const found = (await native.activity(friend, { q })).items;
  assert.equal(found.length, 4);
  assert.equal(found.find(row => row.id === folder.id).shared, true);
  assert.equal((await native.activity(owner, { q })).items.find(row => row.id === folder.id).shared, undefined);
  await db.$executeRaw`UPDATE workspace_item_shares SET expires_at = clock_timestamp() - interval '1 minute'
    WHERE id = ${grant.shares[0].id}::uuid`;
  assert.deepEqual(await recent(), []);
  assert.deepEqual((await native.activity(friend, { q })).items, []);
  assert.deepEqual((await native.list(friend, 'documents', { q })).items, []);
  const denied = e => e.getStatus() === 404;
  await assert.rejects(native.detail(friend, doc.item.id), denied);
  await assert.rejects(native.save(friend, doc.item.id, save), denied);
  await assert.rejects(tasks.completeTask(friend, task.id, command({ completed: false })), denied);
});
