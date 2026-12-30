import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fixture from '../data-02/postgres-fixture.cjs';

const { stagingDatabase, req, backend } = fixture;
let f, db, owner, friend, teamOwner, teamFriend, outsider, teamWs, ownerWs, friendWs, outsiderWs;
let storageRoot, authority, native, calendar, tasks, messages, meetings, files, config, collab, connectionRef, adminRef;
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
  const { WorkspaceCollabHub } = req('./dist/src/workspace-apps/workspace-collab.hub.js');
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
  connectionRef = connection; adminRef = admin;
  const storage = new WorkspaceFileStorage(config);
  files = new WorkspaceFilesService(connection, storage, admin, config);
  authority = new WorkspaceAppsAuthority(connection, config);
  collab = new WorkspaceCollabHub();
  native = new WorkspaceNativeService(authority, admin, files, collab);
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
  const restored = await native.restoreRevision(owner, id, '1', command({ expectedHead: 2 }));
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

test('slides persist hidden slides, image alt text, chart types, tables, motion and reject invalid slide objects', async () => {
  const created = await native.create(owner, 'slides', command({ name: 'Deck', content: null }));
  assert.equal(created.capabilities.slideVersion, 2);
  assert.equal(created.capabilities.collab, true);
  const slide = created.content.slides[0];
  const fileItemId = randomUUID();
  const content = {
    ...contentOf(created),
    theme: { ...created.content.theme, id: 'editorial', label: 'Editorial', background: '#f7f3ec', foreground: '#2b2520', accent: '#a44a2a', surface: '#efe7db', font: 'serif' },
    slideNumbers: true,
    slides: [
      { ...slide, id: randomUUID(), hidden: true, background: '#f7f3ec', layout: 'title-content', transition: { type: 'fade', duration: 600, direction: 'left' }, notes: 'Presenter notes', elements: [
        { id: randomUUID(), type: 'text', x: 80, y: 90, w: 1000, h: 120, text: 'Hidden slide', size: 44, weight: 600, color: '#2b2520', align: 'center', italic: true, underline: true, strike: true, font: 'rounded', highlight: '#fde68a', lineHeight: 1.3, letterSpacing: 1.5, verticalAlign: 'middle', padding: 12, list: 'bullet', rot: -4, opacity: 0.9, link: 'https://example.com/notes', shadow: true, placeholder: 'title', animation: { effect: 'rise', order: 2, duration: 500, delay: 100 } },
        { id: randomUUID(), type: 'shape', shape: 'star', x: 100, y: 300, w: 200, h: 200, fill: '#0071e3', radius: '18px', borderColor: '#1d1d1f', borderWidth: 4, lineStyle: 'dashed', text: 'Badge' },
        { id: randomUUID(), type: 'shape', shape: 'heart', x: 320, y: 300, w: 200, h: 200, fill: '#ff375f', groupId: 'group-1' },
        { id: randomUUID(), type: 'image', itemId: fileItemId, x: 400, y: 300, w: 400, h: 300, alt: 'A labelled diagram', fit: 'cover', radius: '20px' },
        { id: randomUUID(), type: 'chart', chartType: 'doughnut', labels: 'A,B', values: '1,2', fill: '#0071e3', title: 'Mix', showLegend: true, showValues: true, gridlines: false, x: 80, y: 420, w: 500, h: 280 },
        { id: randomUUID(), type: 'table', rows: 2, cols: 3, cells: ['Topic', 'Owner', 'Status', 'Design', 'Ada', 'Done'], header: true, headerFill: '#1d1d1f', borderColor: '#d1d1d6', x: 600, y: 420, w: 560, h: 220 },
      ] },
      { ...slide, id: randomUUID(), hidden: false, layout: 'two-column', transition: { type: 'slide', duration: 400, direction: 'left' }, elements: [] },
    ],
  };
  const saved = await native.save(owner, created.item.id, command({ content, expectedRevision: 1 }));
  assert.equal(saved.revision, 2);
  assert.equal(saved.content.slides[0].hidden, true);
  assert.equal(saved.content.slides[0].transition.type, 'fade');
  assert.equal(saved.content.slides[0].layout, 'title-content');
  assert.equal(saved.content.slides[0].elements[1].shape, 'star');
  assert.equal(saved.content.slides[0].elements[1].borderWidth, 4);
  assert.equal(saved.content.slides[0].elements[2].shape, 'heart');
  assert.equal(saved.content.slides[0].elements[2].groupId, 'group-1');
  assert.equal(saved.content.slides[0].elements[3].alt, 'A labelled diagram');
  assert.equal(saved.content.slides[0].elements[3].fit, 'cover');
  assert.equal(saved.content.slides[0].elements[4].chartType, 'doughnut');
  assert.equal(saved.content.slides[0].elements[4].showLegend, true);
  assert.equal(saved.content.slides[0].elements[5].rows, 2);
  assert.equal(saved.content.slides[0].elements[5].cells[5], 'Done');
  assert.equal(saved.content.slides[0].elements[0].animation.effect, 'rise');
  assert.equal(saved.content.slides[0].elements[0].font, 'rounded');
  assert.equal(saved.content.theme.font, 'serif');
  assert.equal(saved.content.theme.surface, '#efe7db');
  assert.equal(saved.content.slideNumbers, true);
  await assert.rejects(() => native.save(owner, created.item.id, command({ content: { ...content, slideNumbers: 'yes' }, expectedRevision: 2 })), error => error.getStatus() === 400);
  const invalidSlide = (patch, element = null) => native.save(owner, created.item.id, command({ content: { ...content, slides: [{ ...content.slides[0], ...patch, ...(element ? { elements: [element] } : {}) }] }, expectedRevision: 2 }));
  await assert.rejects(() => invalidSlide({ hidden: 'yes' }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSlide({}, { type: 'chart', chartType: 'radar', x: 0, y: 0, w: 100, h: 100 }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSlide({}, { type: 'shape', shape: 'octagon', x: 0, y: 0, w: 100, h: 100 }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSlide({ transition: { type: 'spin' } }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSlide({}, { type: 'table', rows: 0, cols: 3, x: 0, y: 0, w: 100, h: 100 }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSlide({}, { type: 'table', rows: 2, cols: 3, cells: ['a', 2], x: 0, y: 0, w: 100, h: 100 }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSlide({}, { type: 'text', animation: { effect: 'bounce' }, x: 0, y: 0, w: 100, h: 100 }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSlide({}, { type: 'text', lineHeight: 9, x: 0, y: 0, w: 100, h: 100 }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSlide({}, { type: 'text', link: 'javascript:alert(1)', x: 0, y: 0, w: 100, h: 100 }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSlide({}, { type: 'shape', shape: 'rect', groupId: 42, x: 0, y: 0, w: 100, h: 100 }), error => error.getStatus() === 400);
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
      { id: 'q1', type: 'multiple_choice', title: 'Unit of charge?', description: 'Pick one.', sectionTitle: 'Fundamentals', sectionDescription: 'Start with the basics.', required: true, options: ['Coulomb', 'Volt'], correct: 'Coulomb', points: 2 },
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
  await assert.rejects(() => native.create(owner, 'forms', command({ name: 'Bad section title', content: { ...formContent, questions: [{ id: 'bad', type: 'short_text', title: 'Bad', sectionTitle: 'x'.repeat(181) }] } })), error => error.getStatus() === 400);
  await assert.rejects(() => native.create(owner, 'forms', command({ name: 'Bad section description', content: { ...formContent, questions: [{ id: 'bad', type: 'short_text', title: 'Bad', sectionDescription: 'x'.repeat(1001) }] } })), error => error.getStatus() === 400);
  await assert.rejects(() => native.submitForm(friend, id, command({ answers: { q1: 'Coulomb', q2: 4 } })), error => error.getStatus() === 404);
  const share = await files.addShare(owner, id, command({ email: 'friend@example.test', capability: 'viewer' }));
  const sharedDetail = await native.detail(friend, id);
  assert.equal(sharedDetail.content.questions[0].correct, undefined, 'answer key is hidden from viewer');
  assert.equal(sharedDetail.content.questions[0].points, undefined);
  assert.equal(sharedDetail.content.questions[0].sectionTitle, 'Fundamentals');
  assert.equal(sharedDetail.content.questions[0].sectionDescription, 'Start with the basics.');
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
    background: '#f0f4f9',
    viewport: { x: 10, y: 20, zoom: 1 },
    nodes: [
      { id: 'n1', type: 'sticky', x: 40, y: 40, w: 200, h: 110, text: 'Idea', color: '#fde68a', shape: 'rect', votes: ['u1', 'u2'], fontSize: 20, bold: true, italic: true, align: 'left' },
      { id: 'n2', type: 'shape', x: 320, y: 40, w: 200, h: 110, text: 'Next', color: '#dbeafe', shape: 'circle' },
      { id: 'n3', type: 'drawing', x: 560, y: 40, w: 140, h: 90, points: [[0, 0.5], [0.25, 0.1], [0.75, 0.9], [1, 0.5]], color: '#1a73e8', strokeWidth: 6 },
    ],
    edges: [{ id: 'e1', from: 'n1', to: 'n2', label: 'Leads to', style: 'dashed' }],
  };
  const saved = await native.save(owner, id, command({ content, expectedRevision: board.revision }));
  assert.equal(saved.content.background, '#f0f4f9');
  assert.equal(saved.content.edges[0].label, 'Leads to');
  assert.equal(saved.content.edges[0].style, 'dashed');
  assert.equal(saved.content.nodes[0].fontSize, 20);
  assert.equal(saved.content.nodes[0].bold, true);
  assert.equal(saved.content.nodes[0].align, 'left');
  assert.deepEqual(saved.content.nodes[0].votes, ['u1', 'u2']);
  assert.deepEqual(saved.content.nodes[1].votes, undefined);
  assert.equal(saved.content.nodes[2].type, 'drawing');
  assert.equal(saved.content.nodes[2].points.length, 4);
  assert.equal(saved.content.nodes[2].strokeWidth, 6);
  assert.equal((await native.detail(owner, id)).capabilities.canvasVersion, 2);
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
  await reject({ background: 'blue' });
  await reject({ nodes: [{ ...base.nodes[0], fontSize: 99 }] });
  await reject({ nodes: [{ ...base.nodes[0], bold: 'yes' }] });
  await reject({ nodes: [{ ...base.nodes[0], italic: 'yes' }] });
  await reject({ nodes: [{ ...base.nodes[0], align: 'justify' }] });
  await reject({ nodes: [{ ...base.nodes[2], points: [[0, 0]] }] });
  await reject({ nodes: [{ ...base.nodes[2], points: [[0, 0], [2, 1]] }] });
  await reject({ nodes: [{ ...base.nodes[2], points: 'bad' }] });
  await reject({ nodes: [{ ...base.nodes[2], color: 'blue' }] });
  await reject({ nodes: [{ ...base.nodes[2], strokeWidth: 0 }] });
  await reject({ nodes: [{ ...base.nodes[2], strokeWidth: 65 }] });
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
  await reject({ milestones: [{ id: 'dup', title: 'One', due: '', done: false }, { id: 'dup', title: 'Two', due: '', done: false }] });
  await reject({ links: [{ id: 'dup', label: 'One', url: 'https://example.test/a' }, { id: 'dup', label: 'Two', url: 'https://example.test/b' }] });
  await reject({ artifacts: [{ id: 'dup', name: 'One', kind: 'document' }, { id: 'dup', name: 'Two', kind: 'document' }] });
  await reject({ updates: [{ id: 'dup', text: 'One', health: 'on-track', createdAt: new Date().toISOString() }, { id: 'dup', text: 'Two', health: 'on-track', createdAt: new Date().toISOString() }] });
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
  // The same participant cannot use their personal workspace for a team room.
  await assert.rejects(meetings.sendChat(friend, created.id, command({ body: 'Wrong workspace' })), error => error.getStatus() === 404);
  await assert.rejects(meetings.setHand(friend, created.id, command({ raised: true })), error => error.getStatus() === 404);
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

test('admitted personal meeting guests can chat and raise hands only while joined from their own workspace', async () => {
  const room = await meetings.create(owner, command({ title: 'Study group', scheduledAt: null, waitingRoom: true, inviteeEmails: ['friend@example.test'] }));
  const denied = async actor => {
    await assert.rejects(meetings.sendChat(actor, room.id, command({ body: 'Denied' })), error => error.getStatus() === 404);
    await assert.rejects(meetings.setHand(actor, room.id, command({ raised: true })), error => error.getStatus() === 404);
  };
  await denied(friend);
  await meetings.join(friend, room.id, command({ code: room.joinCode }));
  await denied(friend);
  await meetings.admit(owner, room.id, friend.uid, command({}));
  await denied(outsider);
  await denied(teamFriend);
  const message = await meetings.sendChat(friend, room.id, command({ body: 'Ready' }));
  assert.equal(message.body, 'Ready');
  const raised = await meetings.setHand(friend, room.id, command({ raised: true }));
  assert.equal(raised.participants.find(p => p.uid === friend.uid).handRaised, true);
  await meetings.leave(friend, room.id, command({}));
  await denied(friend);
  await meetings.join(friend, room.id, command({ code: room.joinCode }));
  await denied(friend);
  await meetings.admit(owner, room.id, friend.uid, command({}));
  await meetings.removeParticipant(owner, room.id, friend.uid, command({}));
  await denied(friend);
  const ended = await meetings.end(owner, room.id, command({}));
  assert.deepEqual(ended.messages.map(m => m.body), ['Ready']);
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
  await assert.rejects(() => native.restoreRevision(friend, id, '1', command({ expectedHead: 1 })), denied);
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
  const list = await tasks.createList(owner, command({ name: 'Preparation', color: '#34a853' }));
  assert.equal(list.color, '#34a853');
  assert.equal((await tasks.lists(owner)).lists.find(row => row.id === list.id).color, '#34a853');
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

test('Workspace Files metadata workflows remain available when object storage is unavailable', async () => {
  const { WorkspaceFileStorage } = req('./dist/src/workspace-files/workspace-files.storage.js');
  const { WorkspaceFilesService } = req('./dist/src/workspace-files/workspace-files.service.js');
  const disabledConfig = {
    get: key => ({
      DATA_WORKSPACE_FILES_ENABLED: 'true', DATA_WORKSPACE_FILES_STORAGE_MODE: 'gcs',
      DATA_WORKSPACE_APPS_ENABLED: 'true', NODE_ENV: 'test',
    })[key],
  };
  const disabledStorage = new WorkspaceFileStorage(disabledConfig);
  assert.equal(disabledStorage.available(), false);
  const metadata = new WorkspaceFilesService(connectionRef, disabledStorage, adminRef, disabledConfig);
  assert.equal(metadata.enabled(), false);
  assert.equal(metadata.metadataEnabled(), true);

  const folder = await metadata.createFolder(owner, command({ name: 'Metadata folder', parentId: null }));
  assert.equal(folder.item.kind, 'folder');
  const document = await native.create(owner, 'documents', command({ name: 'Filed document', content: null }));
  const id = document.item.id;
  await metadata.moveItem(owner, id, command({ parentId: folder.item.id }));
  assert.equal((await metadata.detail(owner, id)).item.parentId, folder.item.id);
  await metadata.renameItem(owner, id, command({ name: 'Renamed filed document' }));
  const starred = await metadata.starItem(owner, id, command({ starred: true }));
  assert.equal(starred.item.name, 'Renamed filed document');
  assert.equal(starred.item.starred, true);
  const comment = await metadata.addComment(owner, id, command({ body: 'Metadata comment' }));
  await metadata.resolveComment(owner, id, comment.comment.id, command({ resolved: true }));
  const listing = await metadata.list(owner, { view: 'home', type: 'all' });
  assert.ok(listing.items.some(item => item.id === id));
  await metadata.trashItem(owner, id, command({}));
  assert.ok((await metadata.detail(owner, id)).item.trashedAt);
  await metadata.restoreItem(owner, id, command({}));
  assert.equal((await metadata.detail(owner, id)).item.id, id);
  await metadata.trashItem(owner, id, command({}));
  assert.equal((await metadata.deleteItem(owner, id, command({}))).deleted, true);
  await assert.rejects(() => metadata.detail(owner, id), error => error.getStatus() === 404);
  await assert.rejects(() => metadata.content(owner, id, undefined, false), error => error.getStatus() === 404 && error.getResponse().code === 'files_unavailable');
  await assert.rejects(() => metadata.beginUpload(owner, command({
    name: 'blocked.txt', declaredType: 'text/plain', declaredSize: 1,
    expectedDigest: '0'.repeat(64), parentId: null, targetItemId: null,
  })), error => error.getStatus() === 404 && error.getResponse().code === 'files_unavailable');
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

test('sheets engine supports advanced logic, lookup, text, date, statistics and conditional aggregates', async () => {
  const created = await native.create(owner, 'sheets', command({ name: 'Advanced formulas', content: null }));
  const sheet = created.content.sheets[0];
  const content = {
    ...contentOf(created),
    sheets: [{
      ...sheet, name: 'Advanced', rowCount: 40, colCount: 8,
      columnWidths: { A: 160, B: 220 }, rowHeights: { '1': 48, '2': 72 },
      conditionalFormats: [
        { id: 'cf-1', range: 'A1:A3', operator: 'greaterThan', value: '15', fill: '#fee2e2', color: '#b3261e' },
        { id: 'cf-2', range: 'B1:B3', operator: 'contains', value: 'app', fill: '#dcfce7' },
      ],
      cells: {
        A1: { v: 10 }, A2: { v: 20 }, A3: { v: 30 },
        B1: { v: 'apple' }, B2: { v: 'Banana' }, B3: { v: 'apricot' },
        C1: { f: '=IFS(A1>15,"high",A1>5,"low")' }, C2: { f: '=SWITCH(A2,10,"ten",20,"twenty","other")' },
        C3: { f: '=IFNA(VLOOKUP("Missing",A1:B3,2,FALSE),"fallback")' }, C4: { f: '=MOD(10,3)' },
        C5: { f: '=CEILING(4.2,1)' }, C6: { f: '=FLOOR(4.8,1)' }, C7: { f: '=STDEV(10,20,30)' }, C8: { f: '=VAR(10,20,30)' },
        C9: { f: '=SUMPRODUCT(A1:A3,A1:A3)' }, C10: { f: '=MOD(1,0)' },
        D1: { f: '=SUMIFS(A1:A3,B1:B3,"a*")' }, D2: { f: '=AVERAGEIFS(A1:A3,A1:A3,">10")' },
        D3: { f: '=MAXIFS(A1:A3,B1:B3,"a*")' }, D4: { f: '=MINIFS(A1:A3,A1:A3,">10")' },
        D5: { f: '=COUNTIFS(B1:B3,"a*",A1:A3,">15")' }, D6: { f: '=HLOOKUP(10,A1:B3,2,FALSE)' },
        D7: { f: '=XLOOKUP("Banana",B1:B3,A1:A3,"missing")' }, D8: { f: '=XLOOKUP("cherry",B1:B3,A1:A3,"missing")' },
        D9: { f: '=CHOOSE(2,"one","two","three")' }, D10: { f: '=XLOOKUP(1,A1:A2,B1:B3)' },
        E1: { f: '=TEXTJOIN("-",TRUE,"a","",B1,"c")' }, E2: { f: '=SUBSTITUTE("banana","a","o",2)' },
        E3: { f: '=REPLACE("abcdef",2,3,"X")' }, E4: { f: '=FIND("n","banana")' }, E5: { f: '=SEARCH("NA","banana")' },
        E6: { f: '=REPT("go",3)' }, E7: { f: '=PROPER("field notes")' }, E8: { f: '=EXACT("abc","ABC")' },
        E9: { f: '=DATEVALUE("2026-12-23")' }, E10: { f: '=YEAR(DATE(2026,12,23))' }, E11: { f: '=MONTH(DATE(2026,12,23))' },
        E12: { f: '=DAY(DATE(2026,12,23))' }, E13: { f: '=WEEKDAY(DATE(2026,12,23),2)' }, E14: { f: '=DAYS(DATE(2026,12,25),DATE(2026,12,23))' },
        E15: { f: '=ERROR.TYPE(#DIV/0!)' }, E16: { f: '=ISERROR(#N/A)' }, E17: { f: '=ISNUMBER(A1)' }, E18: { f: '=ISTEXT(B1)' },
      },
    }],
    activeSheetId: sheet.id,
  };
  const saved = await native.save(owner, created.item.id, command({ content, expectedRevision: 1 }));
  assert.equal(saved.content.sheets[0].columnWidths.A, 160);
  assert.equal(saved.content.sheets[0].rowHeights['2'], 72);
  assert.equal(saved.content.sheets[0].conditionalFormats[0].operator, 'greaterThan');
  const evaluated = (await native.evaluateSheets(owner, { sheets: saved.content.sheets })).values[sheet.id];
  assert.equal(evaluated.C1, 'low');
  assert.equal(evaluated.C2, 'twenty');
  assert.equal(evaluated.C3, 'fallback');
  assert.equal(evaluated.C4, 1);
  assert.equal(evaluated.C5, 5);
  assert.equal(evaluated.C6, 4);
  assert.equal(evaluated.C7, 10);
  assert.equal(evaluated.C8, 100);
  assert.equal(evaluated.C9, 1400);
  assert.equal(evaluated.C10, '#DIV/0!');
  assert.equal(evaluated.D1, 40);
  assert.equal(evaluated.D2, 25);
  assert.equal(evaluated.D3, 30);
  assert.equal(evaluated.D4, 20);
  assert.equal(evaluated.D5, 1);
  assert.equal(evaluated.D6, 20);
  assert.equal(evaluated.D7, 20);
  assert.equal(evaluated.D8, 'missing');
  assert.equal(evaluated.D9, 'two');
  assert.equal(evaluated.D10, '#VALUE!');
  assert.equal(evaluated.E1, 'a-apple-c');
  assert.equal(evaluated.E2, 'banona');
  assert.equal(evaluated.E3, 'aXef');
  assert.equal(evaluated.E4, 3);
  assert.equal(evaluated.E5, 3);
  assert.equal(evaluated.E6, 'gogogo');
  assert.equal(evaluated.E7, 'Field Notes');
  assert.equal(evaluated.E8, false);
  assert.equal(evaluated.E9, '2026-12-23');
  assert.equal(evaluated.E10, 2026);
  assert.equal(evaluated.E11, 12);
  assert.equal(evaluated.E12, 23);
  assert.equal(evaluated.E13, 3);
  assert.equal(evaluated.E14, 2);
  assert.equal(evaluated.E15, 2);
  assert.equal(evaluated.E16, true);
  assert.equal(evaluated.E17, true);
  assert.equal(evaluated.E18, true);
  assert.equal((await native.detail(owner, created.item.id)).capabilities.sheetExport, true);
  assert.equal((await native.detail(owner, created.item.id)).capabilities.sheetFormulaVersion, 2);
  const csv = await native.exportSheetCsv(owner, created.item.id);
  assert.match(csv.csv, /^10,apple,low,40,a-apple-c\r\n/);
  assert.match(csv.csv, /2026-12-23/);
  await assert.rejects(() => native.exportSheetCsv(friend, created.item.id), error => error.getStatus() === 404);
  const invalidSheet = patch => native.save(owner, created.item.id, command({ content: { ...content, sheets: [{ ...content.sheets[0], ...patch }] }, expectedRevision: saved.revision }));
  await assert.rejects(() => invalidSheet({ columnWidths: { A: 12 } }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSheet({ rowHeights: { '0': 40 } }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSheet({ conditionalFormats: [{ id: 'cf', range: 'bad', operator: 'greaterThan', value: '1', fill: '#fee2e2' }] }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidSheet({ conditionalFormats: [{ id: 'cf', range: 'A1', operator: 'weird', value: '1', fill: '#fee2e2' }] }), error => error.getStatus() === 400);

  const enrichedSheet = {
    ...content.sheets[0],
    merges: ['A1:B1'],
    validations: [{ id: 'v-1', range: 'C1:C5', type: 'list', options: 'Low, High', allowBlank: true, message: 'Pick one.' }],
    cells: {
      ...content.sheets[0].cells,
      A1: { v: 10, strikethrough: true, fontFamily: 'Roboto', fontSize: 14, verticalAlign: 'top', textWrap: 'wrap', fill: '#dbeafe' },
    },
  };
  const namedRanges = [{ id: 'nr-1', name: 'Sales', sheetId: sheet.id, range: 'A1:A3' }];
  const enriched = await native.save(owner, created.item.id, command({ content: { ...content, sheets: [enrichedSheet], namedRanges }, expectedRevision: saved.revision }));
  assert.deepEqual(enriched.content.sheets[0].merges, ['A1:B1']);
  assert.equal(enriched.content.sheets[0].validations[0].type, 'list');
  assert.equal(enriched.content.sheets[0].cells.A1.fontFamily, 'Roboto');
  assert.equal(enriched.content.sheets[0].cells.A1.strikethrough, true);
  assert.equal(enriched.content.sheets[0].cells.A1.fontSize, 14);
  assert.equal(enriched.content.namedRanges[0].name, 'Sales');
  const invalidEnriched = patch => native.save(owner, created.item.id, command({ content: { ...enriched.content, ...patch }, expectedRevision: enriched.revision }));
  await assert.rejects(() => invalidEnriched({ sheets: [{ ...enrichedSheet, merges: ['A1:B2', 'B2:C3'] }] }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidEnriched({ sheets: [{ ...enrichedSheet, merges: ['bad'] }] }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidEnriched({ sheets: [{ ...enrichedSheet, validations: [{ id: 'v', range: 'A1', type: 'weird' }] }] }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidEnriched({ sheets: [{ ...enrichedSheet, validations: [{ id: 'v', range: 'bad', type: 'list' }] }] }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidEnriched({ sheets: [{ ...enrichedSheet, merges: [], cells: { A1: { v: 1, fontFamily: 'Bad;font' } } }] }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidEnriched({ sheets: [{ ...enrichedSheet, merges: [], cells: { A1: { v: 1, fontSize: 500 } } }] }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidEnriched({ sheets: [{ ...enrichedSheet, merges: [], cells: { A1: { v: 1, verticalAlign: 'sideways' } } }] }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidEnriched({ namedRanges: [{ id: 'nr', name: 'A1', sheetId: sheet.id, range: 'A1:A2' }] }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidEnriched({ namedRanges: [{ id: 'nr', name: 'Sales', sheetId: 'missing', range: 'A1:A2' }] }), error => error.getStatus() === 400);
  await assert.rejects(() => invalidEnriched({ namedRanges: [{ id: 'nr', name: 'Sales', sheetId: sheet.id, range: 'bad' }] }), error => error.getStatus() === 400);
});

test('documents persist richer formatting, page setup, cover, inline suggestions and smart chips while rejecting unsafe content', async () => {
  const created = await native.create(owner, 'documents', command({ name: 'Parity document', content: null }));
  const id = created.item.id;
  const blockId = randomUUID(), suggestionId = randomUUID(), fileId = randomUUID();
  const blocks = [
    { id: blockId, type: 'paragraph', paragraphStyle: 'normal', align: 'justify', lineHeight: 1.5, spaceBefore: 8, spaceAfter: 12, leftIndent: 24, rightIndent: 12, firstLineIndent: -8, keepWithNext: true, keepLinesTogether: true, preventSingleLines: true, pageBreakBefore: true, smallCaps: true, border: true, borderWidth: 3, borderStyle: 'dashed', borderColor: '#ff0000', shading: '#f5f5f7', columns: 2, runs: [
      { text: 'Styled', bold: true, italic: true, underline: true, strike: false, smallCaps: true, superscript: true, subscript: false, color: '#ff0000', backgroundColor: '#ffff00', fontFamily: 'Georgia', fontSize: 20, href: 'https://example.test/doc' },
      { text: '1', footnoteId: 'fn-1', footnoteText: 'Footnote text' },
    ] },
    { id: randomUUID(), type: 'pageBreak', breakType: 'section-continuous' },
    { id: randomUUID(), type: 'bullets', items: [{ text: 'One', done: false }, 'Two'] },
    { id: randomUUID(), type: 'checklist', items: [{ text: 'Done', done: true }] },
    { id: randomUUID(), type: 'table', headerRow: true, rows: [['A', 'B'], ['1', '2']], merges: [{ r: 0, c: 0, rs: 1, cs: 2 }], tableStyle: { borderColor: '#1a73e8', borderWidth: 2, cellBackground: '#ffffff', headerBackground: '#f1f3f4', headerColor: '#1f1f1f', cellPadding: 10, verticalAlign: 'middle' }, colWidths: [30, 70], rowHeights: [48, 0], cellStyles: { '0:0': { backgroundColor: '#e8f0fe', textColor: '#174ea6', bold: true, italic: false, align: 'center', verticalAlign: 'middle', borderColor: '#1a73e8', borderWidth: 2 }, '1:1': { bold: false } } },
    { id: randomUUID(), type: 'image', itemId: fileId, src: 'https://example.test/image.png', width: 60, align: 'right', rotation: 15, borderWidth: 2, borderColor: '#1a73e8', opacity: 0.85, wrap: 'left', offsetX: 12, offsetY: -8, brightness: 110, contrast: 105, saturation: 90, crop: { top: 5, right: 10, bottom: 15, left: 20 }, alt: 'Diagram', caption: 'Figure 1' },
    { id: randomUUID(), type: 'chips', chips: [{ id: 'c1', kind: 'place', label: 'Room 12', detail: 'Place' }, { id: 'c2', kind: 'dropdown', label: 'Option 1', detail: 'Drop-down' }] },
    { id: randomUUID(), type: 'math', text: 'E = mc^2' },
  ];
  const content = {
    ...contentOf(created), title: 'Parity document', titleOverride: true, pageColor: '#fff8ec',
    pageNumberConfig: { enabled: true, position: 'header', align: 'right', showOnFirstPage: false, format: 'I' },
    watermark: { enabled: true, text: 'DRAFT', opacity: 0.12, rotation: -25, color: '#6e6e73' },
    customMargins: { top: 60, right: 64, bottom: 68, left: 72 }, pageless: false, orientation: 'landscape', paperSize: 'Legal', margins: 'normal',
    differentFirstPage: true, columns: 2, columnGap: 28, columnLine: true, textWidth: 'narrow', language: 'hi',
    coverImage: { enabled: true, itemId: null, src: 'https://example.test/cover.jpg', alt: 'Cover', height: 260 },
    docPreferences: { smartQuotes: false, autoCapitalize: false, detectLinks: false },
    lineNumbers: { enabled: true, every: 5, restart: 'page' },
    footnotes: [{ id: 'fn-1', text: 'Footnote text' }], namedVersions: { '2': 'Reviewed draft' },
    inlineSuggestions: [{ id: suggestionId, blockId, originalRuns: [{ text: 'Styled' }], proposedRuns: [{ text: 'Styled better' }], authorUid: 'owner', authorEmail: 'owner@example.test', createdAt: new Date().toISOString() }],
    blocks,
    tabs: [{ id: 'tab-1', title: 'Main', icon: 'doc', blocks }],
    activeTabId: 'tab-1',
    reusableBlocks: [{ id: 'saved-1', name: 'Callout', blocks: [blocks[0]] }],
  };
  const saved = await native.save(owner, id, command({ content, expectedRevision: 1 }));
  assert.equal(saved.revision, 2);
  assert.equal(saved.content.textWidth, 'narrow');
  assert.equal(saved.content.coverImage.src, 'https://example.test/cover.jpg');
  assert.equal(saved.content.blocks[0].runs[0].smallCaps, true);
  const savedImage = saved.content.blocks.find(block => block.type === 'image');
  assert.equal(savedImage.wrap, 'left');
  assert.equal(savedImage.offsetX, 12);
  assert.equal(savedImage.brightness, 110);
  assert.equal(savedImage.saturation, 90);
  assert.deepEqual(savedImage.crop, { top: 5, right: 10, bottom: 15, left: 20 });
  const savedTable = saved.content.blocks.find(block => block.type === 'table');
  assert.deepEqual(savedTable.colWidths, [30, 70]);
  assert.deepEqual(savedTable.rowHeights, [48, 0]);
  assert.equal(savedTable.cellStyles['0:0'].backgroundColor, '#e8f0fe');
  assert.equal(savedTable.cellStyles['1:1'].bold, false);
  assert.equal(saved.content.blocks.find(block => block.type === 'chips').chips[0].kind, 'place');
  assert.deepEqual(saved.content.lineNumbers, { enabled: true, every: 5, restart: 'page' });
  assert.equal(saved.content.inlineSuggestions[0].id, suggestionId);
  assert.equal(saved.content.namedVersions['2'], 'Reviewed draft');
  assert.equal(saved.content.columns, 2);

  const bad = async patch => assert.rejects(() => native.save(owner, id, command({ content: { ...content, ...patch }, expectedRevision: 2 })), error => error.getStatus() === 400);
  await bad({ pageBreak: true, blocks: [{ ...blocks[0], type: 'pageBreak', breakType: 'weird' }] });
  await bad({ blocks: [{ ...blocks[6], chips: [{ kind: 'signature', label: 'No' }] }] });
  await bad({ blocks: [{ ...blocks[0], runs: [{ text: 'x', color: 'red' }] }] });
  await bad({ blocks: [{ ...blocks[0], runs: [{ text: 'x', bold: 'yes' }] }] });
  await bad({ coverImage: { enabled: true, src: 'javascript:alert(1)', height: 220 } });
  await bad({ inlineSuggestions: [{ id: 'dup', blockId, originalRuns: [{ text: 'a' }], proposedRuns: [{ text: 'b' }] }, { id: 'dup', blockId, originalRuns: [{ text: 'a' }], proposedRuns: [{ text: 'b' }] }] });
  await bad({ inlineSuggestions: [{ id: 'x', blockId, originalRuns: [{ text: 'a' }], proposedRuns: [{ text: 'b', fontSize: 999 }] }] });
  await bad({ paperSize: 'B0' });
  await bad({ blocks: [{ ...blocks[5], rotation: 400 }] });
  await bad({ blocks: [{ ...blocks[5], borderWidth: 40 }] });
  await bad({ blocks: [{ ...blocks[5], borderColor: 'blue' }] });
  await bad({ blocks: [{ ...blocks[5], opacity: 2 }] });
  await bad({ blocks: [{ ...blocks[5], wrap: 'behind' }] });
  await bad({ blocks: [{ ...blocks[5], offsetX: 500 }] });
  await bad({ blocks: [{ ...blocks[5], offsetY: -500 }] });
  await bad({ blocks: [{ ...blocks[5], brightness: 300 }] });
  await bad({ blocks: [{ ...blocks[5], contrast: -1 }] });
  await bad({ blocks: [{ ...blocks[5], saturation: 250 }] });
  await bad({ blocks: [{ ...blocks[5], crop: 'none' }] });
  await bad({ blocks: [{ ...blocks[5], crop: { top: -1, right: 0, bottom: 0, left: 0 } }] });
  await bad({ blocks: [{ ...blocks[5], crop: { top: 0, right: 46, bottom: 0, left: 0 } }] });
  await bad({ blocks: [{ ...blocks[5], crop: { top: 45, right: 10, bottom: 45, left: 10 } }] });
  await bad({ blocks: [{ ...blocks[5], crop: { top: 0, right: 45, bottom: 0, left: 44 } }] });
  await bad({ blocks: [{ ...blocks[4], colWidths: [50] }] });
  await bad({ blocks: [{ ...blocks[4], colWidths: [0, 100] }] });
  await bad({ blocks: [{ ...blocks[4], colWidths: [50, 120] }] });
  await bad({ blocks: [{ ...blocks[4], rowHeights: [48] }] });
  await bad({ blocks: [{ ...blocks[4], rowHeights: [48, 1300] }] });
  await bad({ blocks: [{ ...blocks[4], rowHeights: [48, 1.5] }] });
  await bad({ blocks: [{ ...blocks[4], cellStyles: { 'bad': { bold: true } } }] });
  await bad({ blocks: [{ ...blocks[4], cellStyles: { '2:0': { bold: true } } }] });
  await bad({ blocks: [{ ...blocks[4], cellStyles: { '1:1': { shadow: 'yes' } } }] });
  await bad({ blocks: [{ ...blocks[4], cellStyles: { '1:1': { backgroundColor: 'red' } } }] });
  await bad({ blocks: [{ ...blocks[4], cellStyles: { '1:1': { align: 'justify' } } }] });
  await bad({ blocks: [{ ...blocks[4], cellStyles: { '1:1': { borderWidth: 20 } } }] });
  await bad({ blocks: [{ ...blocks[4], cellStyles: { '1:1': 'bold' } }] });
  await bad({ blocks: [{ ...blocks[4], merges: [{ r: 0, c: 0, rs: 1, cs: 2 }, { r: 0, c: 1, rs: 1, cs: 1 }] }] });
  await bad({ blocks: [{ ...blocks[4], merges: [{ r: 1, c: 1, rs: 2, cs: 1 }] }] });
  await bad({ blocks: [{ ...blocks[4], tableStyle: { borderWidth: 30 } }] });
  await bad({ blocks: [{ ...blocks[4], tableStyle: { verticalAlign: 'diagonal' } }] });
  await bad({ pageNumberConfig: { enabled: true, format: 'roman' } });
  await bad({ namedVersions: { bad: 'Nope' } });
  await bad({ docPreferences: { smartQuotes: 'yes' } });
  await bad({ lineNumbers: true });
  await bad({ lineNumbers: { enabled: 'yes', every: 1, restart: 'continuous' } });
  await bad({ lineNumbers: { enabled: true, every: 3, restart: 'continuous' } });
  await bad({ lineNumbers: { enabled: true, every: 1, restart: 'section' } });
  await bad({ blocks: [{ ...blocks[3], items: [{ text: 'x', done: 'yes' }] }] });
});

test('document comments support edits, thread rules, deletion and authoritative suggestion acceptance', async () => {
  const created = await native.create(owner, 'documents', command({ name: 'Review thread', content: null }));
  const id = created.item.id;
  const p1 = randomUUID(), p2 = randomUUID();
  const base = { ...contentOf(created), blocks: [
    { id: p1, type: 'paragraph', runs: [{ text: 'Original text' }], align: 'left' },
    { id: p2, type: 'paragraph', runs: [{ text: 'Second block' }], align: 'left' },
  ], tabs: [{ id: 'tab-1', title: 'Tab 1', blocks: [
    { id: p1, type: 'paragraph', runs: [{ text: 'Original text' }], align: 'left' },
    { id: p2, type: 'paragraph', runs: [{ text: 'Second block' }], align: 'left' },
  ] }], activeTabId: 'tab-1' };
  const saved = await native.save(owner, id, command({ content: base, expectedRevision: 1 }));
  assert.equal(saved.revision, 2);
  assert.equal((await native.detail(owner, id)).capabilities.commentLifecycle, true);
  assert.equal((await native.detail(owner, id)).capabilities.suggestionAccept, true);
  assert.equal((await native.detail(owner, id)).capabilities.inlineSuggestions, true);
  assert.equal((await native.detail(owner, id)).capabilities.collab, true);
  const ticket = await native.collabTicket(owner, id);
  assert.match(ticket.ticket, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(ticket.protocol, 'visionary.docs.collab.v1');
  assert.equal(ticket.itemId, id);
  assert.equal(ticket.revision, 2);
  assert.equal(ticket.canEdit, true);
  assert.equal(ticket.canComment, true);
  assert.match(ticket.path, new RegExp(`/api/workspaces/${ownerWs.id}/apps/items/${id}/collab$`));
  assert.equal(collab.consumeTicket(ticket.ticket, { uid: 'owner', workspaceId: ownerWs.id, itemId: id, sessionId: '' })?.displayName, 'owner@example.test');
  assert.equal(collab.consumeTicket(ticket.ticket, { uid: 'owner', workspaceId: ownerWs.id, itemId: id, sessionId: '' }), null);
  await assert.rejects(() => native.collabTicket(friend, id), error => error.getStatus() === 404);
  const events = [];
  const observer = collab.join(id, { uid: 'observer', displayName: 'Observer', send: payload => events.push(payload), close: () => {} });
  assert.ok(observer);

  const added = await native.addComment(owner, id, command({ body: 'Initial note @reviewer@example.test', blockId: p1, kind: 'comment', parentId: null }));
  assert.ok(events.some(event => event.type === 'comment-added' && event.comment.id === added.comment.id));
  assert.deepEqual(added.comment.mentions, ['reviewer@example.test']);
  const rootId = added.comment.id;
  const assigned = await native.assignComment(owner, rootId, command({ assigneeUid: owner.uid }));
  assert.equal(assigned.comment.assigneeUid, owner.uid);
  await assert.rejects(() => native.assignComment(owner, rootId, command({ assigneeUid: 'not-a-member' })), error => error.getStatus() === 400);
  const reactionCommand = command({ emoji: '👍' });
  const reacted = await native.reactComment(owner, rootId, reactionCommand);
  assert.deepEqual(reacted.reactions, [{ emoji: '👍', count: 1, mine: true }]);
  assert.deepEqual((await native.reactComment(owner, rootId, reactionCommand)).reactions, [{ emoji: '👍', count: 1, mine: true }]);
  assert.deepEqual((await native.reactComment(owner, rootId, command({ emoji: '👍' }))).reactions, []);
  const edited = await native.editComment(owner, rootId, command({ body: 'Edited note @second@example.test' }));
  assert.equal(edited.comment.body, 'Edited note @second@example.test');
  assert.deepEqual(edited.comment.mentions, ['second@example.test']);
  assert.equal(edited.comment.edited, true);
  assert.equal((await native.assignComment(owner, rootId, command({ assigneeUid: null }))).comment.assigneeUid, null);
  await assert.rejects(() => native.editComment(friend, rootId, command({ body: 'Hijack' })), error => error.getStatus() === 404);
  await assert.rejects(() => native.assignComment(friend, rootId, command({ assigneeUid: friend.uid })), error => error.getStatus() === 404);
  await assert.rejects(() => native.reactComment(friend, rootId, command({ emoji: '👍' })), error => error.getStatus() === 404);

  const reply = await native.addComment(owner, id, command({ body: 'A reply', blockId: 'ignored', kind: 'suggestion', parentId: rootId }));
  assert.equal(reply.comment.parentId, rootId);
  assert.equal(reply.comment.blockId, p1);
  assert.equal(reply.comment.kind, 'comment');
  await assert.rejects(() => native.addComment(owner, id, command({ body: 'Nested reply', blockId: p1, kind: 'comment', parentId: reply.comment.id })), error => error.getStatus() === 404);
  await native.resolveComment(owner, rootId, command({ resolved: true }));
  await assert.rejects(() => native.addComment(owner, id, command({ body: 'Closed reply', blockId: p1, kind: 'comment', parentId: rootId })), error => error.getStatus() === 409 && error.getResponse().code === 'thread_closed');
  await native.resolveComment(owner, rootId, command({ resolved: false }));

  const deletion = command({});
  const deleted = await native.deleteComment(owner, rootId, deletion);
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.deletedIds.length, 2);
  assert.equal((await native.comments(owner, id)).comments.length, 0);
  assert.equal((await native.deleteComment(owner, rootId, deletion)).deleted, true, 'delete command is idempotent');

  const suggestionComment = await native.addComment(owner, id, command({ body: 'Suggested replacement', blockId: `a1~${p1}~0~8~Original`, kind: 'suggestion', parentId: null }));
  const acceptCommand = command({ expectedRevision: 2 });
  const accepted = await native.acceptSuggestion(owner, suggestionComment.comment.id, acceptCommand);
  assert.equal(accepted.revision, 3);
  assert.equal(accepted.content.blocks.find(block => block.id === p1).runs[0].text, 'Suggested replacement');
  assert.ok(accepted.comment.resolvedAt);
  assert.equal(accepted.comment.resolvedBy, owner.uid);
  const replayAccept = await native.acceptSuggestion(owner, suggestionComment.comment.id, acceptCommand);
  assert.equal(replayAccept.revision, 3);
  assert.equal(replayAccept.content.blocks.find(block => block.id === p1).runs[0].text, 'Suggested replacement');
  await assert.rejects(() => native.acceptSuggestion(owner, suggestionComment.comment.id, command({ expectedRevision: 3 })), error => error.getStatus() === 409);
  const plainComment = await native.addComment(owner, id, command({ body: 'Just a comment', blockId: p2, kind: 'comment', parentId: null }));
  await assert.rejects(() => native.acceptSuggestion(owner, plainComment.comment.id, command({ expectedRevision: 3 })), error => error.getStatus() === 404);

  const inline = (suggestionId) => ({
    ...accepted.content, inlineSuggestions: [{ id: suggestionId, blockId: p2, originalRuns: [{ text: 'Second block' }], proposedRuns: [{ text: 'Second block improved' }], authorUid: owner.uid, createdAt: new Date().toISOString() }],
  });
  const pendingReject = await native.save(owner, id, command({ content: inline('sg-reject'), expectedRevision: 3 }));
  assert.equal(pendingReject.content.inlineSuggestions.length, 1);
  const rejected = await native.decideInlineSuggestion(owner, id, 'sg-reject', command({ decision: 'reject', expectedRevision: pendingReject.revision }));
  assert.equal(rejected.content.inlineSuggestions.length, 0);
  assert.equal(rejected.content.blocks.find(block => block.id === p2).runs[0].text, 'Second block');

  const pendingAccept = await native.save(owner, id, command({ content: inline('sg-accept'), expectedRevision: rejected.revision }));
  const inlineCommand = command({ decision: 'accept', expectedRevision: pendingAccept.revision });
  const applied = await native.decideInlineSuggestion(owner, id, 'sg-accept', inlineCommand);
  assert.equal(applied.content.inlineSuggestions.length, 0);
  assert.equal(applied.content.blocks.find(block => block.id === p2).runs[0].text, 'Second block improved');
  assert.equal(applied.content.tabs[0].blocks.find(block => block.id === p2).runs[0].text, 'Second block improved');
  const replayInline = await native.decideInlineSuggestion(owner, id, 'sg-accept', inlineCommand);
  assert.equal(replayInline.revision, applied.revision);
  await assert.rejects(() => native.decideInlineSuggestion(owner, id, 'missing', command({ decision: 'accept', expectedRevision: applied.revision })), error => error.getStatus() === 409 && error.getResponse().code === 'suggestion_missing');
  await assert.rejects(() => native.decideInlineSuggestion(friend, id, 'sg-accept', command({ decision: 'accept', expectedRevision: applied.revision })), error => error.getStatus() === 404);
  assert.ok(events.some(event => event.type === 'document-changed' && event.revision === applied.revision && event.suggestionId === 'sg-accept'));
  assert.ok(events.some(event => event.type === 'comment-updated' && event.comment.id === suggestionComment.comment.id));
  collab.leave(id, observer.connectionId);
});

test('native rename updates item and display titles across documents, notes and forms with bounds and permissions', async () => {
  const created = await native.create(owner, 'documents', command({ name: 'Original doc', content: null }));
  const docId = created.item.id;
  const customBlocks = [{ id: randomUUID(), type: 'paragraph', runs: [{ text: 'Keep me' }], align: 'left' }];
  const saved = await native.save(owner, docId, command({
    content: { ...created.content, title: 'Override title', titleOverride: true, pageless: true, blocks: customBlocks },
    expectedRevision: created.revision,
  }));
  const renameCommand = command({ name: '  Renamed doc  ' });
  const renamed = await native.rename(owner, docId, renameCommand);
  assert.equal(renamed.item.name, 'Renamed doc');
  assert.equal(renamed.content.title, 'Renamed doc');
  assert.equal(renamed.content.titleOverride, undefined, 'an explicit rename retires the legacy display name');
  assert.equal(renamed.content.pageless, true);
  assert.deepEqual(renamed.content.blocks, customBlocks);
  assert.equal((await native.detail(owner, docId)).item.name, 'Renamed doc');
  assert.equal((await db.workspaceItem.findUnique({ where: { id: docId } })).name, 'Renamed doc');
  const replay = await native.rename(owner, docId, renameCommand);
  assert.equal(replay.item.name, 'Renamed doc');
  assert.equal(replay.content.title, 'Renamed doc');
  assert.equal(replay.revision, saved.revision);
  await assert.rejects(() => native.rename(owner, docId, { ...renameCommand, name: 'Different' }),
    error => error.getStatus() === 409 && error.getResponse().code === 'command_conflict');

  const note = await native.create(owner, 'notes', command({ name: 'Old note', content: null }));
  await native.save(owner, note.item.id, command({
    content: { ...note.content, title: 'Old note', tags: ['school'], checklist: [{ id: 'c1', text: 'Task', done: false }] },
    expectedRevision: note.revision,
  }));
  const noteRenamed = await native.rename(owner, note.item.id, command({ name: 'New note' }));
  assert.equal(noteRenamed.item.name, 'New note');
  assert.equal(noteRenamed.content.title, 'New note');
  assert.deepEqual(noteRenamed.content.tags, ['school']);
  assert.equal(noteRenamed.content.checklist[0].text, 'Task');

  const form = await native.create(owner, 'forms', command({ name: 'Old form', content: null }));
  await native.save(owner, form.item.id, command({
    content: { ...form.content, title: 'Old form', questions: [{ id: 'q1', type: 'short_text', title: 'Name?', required: false }] },
    expectedRevision: form.revision,
  }));
  const formRenamed = await native.rename(owner, form.item.id, command({ name: 'New form' }));
  assert.equal(formRenamed.item.name, 'New form');
  assert.equal(formRenamed.content.title, 'New form');
  assert.equal(formRenamed.content.questions[0].title, 'Name?');

  for (const bad of ['', '   ', 'x'.repeat(181), 'bad\u0000name']) {
    await assert.rejects(() => native.rename(owner, docId, command({ name: bad })), error => error.getStatus() === 400);
  }
  await assert.rejects(() => native.rename(owner, docId, { version: 1, commandId: randomUUID(), name: 'Extra', extra: true }),
    error => error.getStatus() === 400);
  await assert.rejects(() => native.rename(owner, randomUUID(), command({ name: 'Missing' })), error => error.getStatus() === 404);
  const folder = await files.createFolder(owner, command({ name: 'Rename folder', parentId: null }));
  await assert.rejects(() => native.rename(owner, folder.item.id, command({ name: 'Nope' })), error => error.getStatus() === 404);

  const sharedDoc = await native.create(owner, 'documents', command({ name: 'Shared doc', content: null }));
  const sharedId = sharedDoc.item.id;
  await files.addShare(owner, sharedId, command({ email: 'friend@example.test', capability: 'viewer' }));
  await assert.rejects(() => native.rename(friend, sharedId, command({ name: 'Viewer rename' })), error => error.getStatus() === 404);
  await files.addShare(owner, sharedId, command({ email: 'friend@example.test', capability: 'editor' }));
  const sharedRenamed = await native.rename(friend, sharedId, command({ name: 'Shared editor renamed' }));
  assert.equal(sharedRenamed.item.name, 'Shared editor renamed');
  assert.equal(sharedRenamed.item.shared, true);
  await assert.rejects(() => native.rename(outsider, sharedId, command({ name: 'Outsider rename' })), error => error.getStatus() === 404);
  await assert.rejects(() => native.rename({ uid: 'outsider', workspaceId: ownerWs.id }, sharedId, command({ name: 'Non-member rename' })),
    error => error.getStatus() === 404);

  await native.trash(owner, docId, command({}));
  await assert.rejects(() => native.rename(owner, docId, command({ name: 'Trashed rename' })), error => error.getStatus() === 404);
});

test('native trash, trash list, restore and detail capabilities enforce workspace authority', async () => {
  const doc = await native.create(teamOwner, 'documents', command({ name: 'Team doc', content: null }));
  const note = await native.create(teamOwner, 'notes', command({ name: 'Team note', content: null }));
  const form = await native.create(teamOwner, 'forms', command({ name: 'Team form', content: null }));
  const denied = error => error.getStatus() === 404;

  const trashCommand = command({});
  const trashedDoc = await native.trash(teamOwner, doc.item.id, trashCommand);
  assert.ok(trashedDoc.item.trashedAt);
  assert.equal(trashedDoc.trashedAt, trashedDoc.item.trashedAt);
  assert.equal(trashedDoc.trashedBy, 'owner');
  assert.equal(trashedDoc.item.trashedBy, 'owner');
  assert.equal(trashedDoc.capabilities.trash, false);
  assert.equal(trashedDoc.capabilities.edit, false);
  assert.equal(trashedDoc.capabilities.rename, false);
  assert.equal(trashedDoc.capabilities.restore, true);
  assert.equal(trashedDoc.capabilities.deleteForever, true);
  const row = await db.workspaceItem.findUnique({ where: { id: doc.item.id } });
  assert.ok(row.trashedAt);
  assert.equal(row.trashedBy, 'owner');
  assert.match(row.trashToken, /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i);

  const trashedReplay = await native.trash(teamOwner, doc.item.id, trashCommand);
  assert.equal(trashedReplay.item.trashedAt, trashedDoc.item.trashedAt);
  await assert.rejects(() => native.trash(teamOwner, doc.item.id, command({})),
    error => error.getStatus() === 409 && error.getResponse().code === 'already_trashed');

  const trashedDetail = await native.detail(teamFriend, doc.item.id);
  assert.equal(trashedDetail.item.trashedAt, trashedDoc.item.trashedAt);
  assert.equal(trashedDetail.capabilities.restore, true);
  assert.equal(trashedDetail.capabilities.deleteForever, true);

  const normal = await native.list(teamOwner, 'documents', {});
  assert.equal(normal.items.some(item => item.id === doc.item.id), false);
  const trash = await native.list(teamOwner, 'documents', { trash: '1' });
  assert.equal(trash.app, 'documents');
  assert.equal(trash.items.some(item => item.id === doc.item.id), true);
  assert.ok(trash.items.every(item => item.trashedAt && item.workspaceId === teamWs.id));
  assert.equal(trash.items.some(item => item.id === note.item.id), false);
  assert.equal((await native.list(teamOwner, 'documents', { trash: 'true', q: 'team doc' })).items.some(item => item.id === doc.item.id), true);
  assert.equal((await native.list(teamOwner, 'documents', { trash: '1', q: 'no-match-xyz' })).items.length, 0);
  await assert.rejects(() => native.list(teamOwner, 'documents', { trash: 'yes' }), error => error.getStatus() === 400);

  const trashedNote = await native.trash(teamFriend, note.item.id, command({}));
  assert.ok(trashedNote.item.trashedAt);
  assert.equal((await db.workspaceItem.findUnique({ where: { id: note.item.id } })).trashedBy, 'friend');
  const restoreCommand = command({});
  const restored = await native.restore(teamFriend, note.item.id, restoreCommand);
  assert.equal(restored.item.trashedAt, null);
  assert.equal(restored.trashedAt, null);
  assert.equal(restored.capabilities.trash, true);
  assert.equal(restored.capabilities.restore, false);
  assert.equal(restored.capabilities.deleteForever, false);
  const cleared = await db.workspaceItem.findUnique({ where: { id: note.item.id } });
  assert.equal(cleared.trashedAt, null);
  assert.equal(cleared.trashedBy, null);
  assert.equal(cleared.trashToken, null);
  assert.equal((await native.list(teamOwner, 'notes', {})).items.some(item => item.id === note.item.id), true);
  assert.equal((await native.list(teamOwner, 'notes', { trash: '1' })).items.some(item => item.id === note.item.id), false);
  const restoredReplay = await native.restore(teamFriend, note.item.id, restoreCommand);
  assert.equal(restoredReplay.item.trashedAt, null);
  await assert.rejects(() => native.restore(teamFriend, note.item.id, command({})),
    error => error.getStatus() === 409 && error.getResponse().code === 'not_trashed');

  await native.trash(teamOwner, form.item.id, command({}));
  assert.equal((await native.list(teamOwner, 'forms', { trash: 1 })).items.some(item => item.id === form.item.id), true);
  await native.restore(teamOwner, form.item.id, command({}));

  const stranger = { uid: 'outsider', workspaceId: teamWs.id };
  await assert.rejects(() => native.trash(stranger, doc.item.id, command({})), denied);
  await assert.rejects(() => native.restore(stranger, doc.item.id, command({})), denied);
  await assert.rejects(() => native.list(stranger, 'documents', {}), denied);
  await assert.rejects(() => native.list(stranger, 'documents', { trash: '1' }), denied);
  await assert.rejects(() => native.trash(teamOwner, randomUUID(), command({})), denied);
  await assert.rejects(() => native.restore(teamOwner, randomUUID(), command({})), denied);
  const folder = await files.createFolder(teamOwner, command({ name: 'Lifecycle folder', parentId: null }));
  await assert.rejects(() => native.trash(teamOwner, folder.item.id, command({})), denied);

  const sharedDoc = await native.create(owner, 'documents', command({ name: 'Shared lifecycle', content: null }));
  await files.addShare(owner, sharedDoc.item.id, command({ email: 'friend@example.test', capability: 'editor' }));
  assert.equal((await native.detail(friend, sharedDoc.item.id)).capabilities.trash, false);
  await assert.rejects(() => native.trash(friend, sharedDoc.item.id, command({})), denied);
  await native.trash(owner, sharedDoc.item.id, command({}));
  await assert.rejects(() => native.detail(friend, sharedDoc.item.id), denied);
  await assert.rejects(() => native.restore(friend, sharedDoc.item.id, command({})), denied);
  await assert.rejects(() => native.deleteForever(friend, sharedDoc.item.id, command({})), denied);
  assert.equal((await native.list(friend, 'documents', { trash: '1' })).items.some(item => item.id === sharedDoc.item.id), false);
  assert.equal((await native.restore(teamOwner, doc.item.id, command({}))).item.trashedAt, null);
});

test('native delete forever and empty trash clean dependent rows and replay safely', async () => {
  const doc = await native.create(owner, 'documents', command({ name: 'Delete me', content: null }));
  const id = doc.item.id;
  const blockId = doc.content.blocks[0].id;
  await native.save(owner, id, command({
    content: { ...doc.content, blocks: [{ ...doc.content.blocks[0], runs: [{ text: 'Changed' }] }] },
    expectedRevision: doc.revision,
  }));
  const comment = await native.addComment(owner, id, command({ body: 'Remember', blockId, kind: 'comment', parentId: null }));
  await native.reactComment(owner, comment.comment.id, command({ emoji: '👍' }));
  await files.starItem(owner, id, command({ starred: true }));
  await files.addShare(owner, id, command({ email: 'friend@example.test', capability: 'viewer' }));
  await files.createLink(owner, id, command({ capability: 'viewer', expiresInHours: null }));

  await assert.rejects(() => native.deleteForever(owner, id, command({})), error => error.getStatus() === 404);
  await native.trash(owner, id, command({}));
  // The shared doc from the previous test remains trashed in ownerWs, so only team items are counted below.
  await assert.rejects(() => native.deleteForever(outsider, id, command({})), error => error.getStatus() === 404);
  await assert.rejects(() => native.deleteForever({ uid: 'outsider', workspaceId: ownerWs.id }, id, command({})), error => error.getStatus() === 404);

  const deleteCommand = command({});
  assert.deepEqual(await native.deleteForever(owner, id, deleteCommand), { itemId: id, deleted: true });
  assert.deepEqual(await native.deleteForever(owner, id, deleteCommand), { itemId: id, deleted: true });
  const [counts] = await db.$queryRaw`SELECT
    (SELECT count(*)::int FROM workspace_items WHERE id = ${id}::uuid) AS items,
    (SELECT count(*)::int FROM workspace_native_documents WHERE item_id = ${id}::uuid) AS docs,
    (SELECT count(*)::int FROM workspace_item_revisions WHERE item_id = ${id}::uuid) AS item_revs,
    (SELECT count(*)::int FROM workspace_resource_revisions WHERE item_id = ${id}::uuid) AS revs,
    (SELECT count(*)::int FROM workspace_resource_comments WHERE item_id = ${id}::uuid) AS comments,
    (SELECT count(*)::int FROM workspace_resource_comment_reactions r JOIN workspace_resource_comments c ON c.id = r.comment_id
      WHERE c.item_id = ${id}::uuid) AS reactions,
    (SELECT count(*)::int FROM workspace_item_stars WHERE item_id = ${id}::uuid) AS stars,
    (SELECT count(*)::int FROM workspace_item_shares WHERE item_id = ${id}::uuid) AS shares,
    (SELECT count(*)::int FROM workspace_item_links WHERE item_id = ${id}::uuid) AS links`;
  for (const key of Object.keys(counts)) assert.equal(Number(counts[key]), 0, `${key} cleaned`);
  await assert.rejects(() => native.detail(owner, id), error => error.getStatus() === 404);
  await assert.rejects(() => native.deleteForever(owner, id, command({})), error => error.getStatus() === 404);

  const form = await native.create(teamOwner, 'forms', command({
    name: 'Responses cleanup',
    content: {
      title: 'Responses cleanup', description: '', published: true, allowMultiple: false, collectEmail: false, releaseFeedback: false,
      questions: [{ id: 'q1', type: 'short_text', title: 'Answer', required: false }],
    },
  }));
  await native.submitForm(teamFriend, form.item.id, command({ answers: { q1: 'hello' } }));
  await native.trash(teamOwner, form.item.id, command({}));
  const [beforeResponses] = await db.$queryRaw`SELECT count(*)::int AS n FROM workspace_form_responses WHERE form_item_id = ${form.item.id}::uuid`;
  assert.equal(Number(beforeResponses.n), 1);

  const activeDoc = await native.create(teamOwner, 'documents', command({ name: 'Keep active', content: null }));
  const trashedDocA = await native.create(teamOwner, 'documents', command({ name: 'Trash doc A', content: null }));
  const trashedDocB = await native.create(teamOwner, 'documents', command({ name: 'Trash doc B', content: null }));
  const trashedNote = await native.create(teamOwner, 'notes', command({ name: 'Trash note', content: null }));
  await native.save(teamOwner, trashedDocB.item.id, command({
    content: { ...trashedDocB.content, blocks: [{ ...trashedDocB.content.blocks[0], runs: [{ text: 'kept?' }] }] },
    expectedRevision: trashedDocB.revision,
  }));
  const preComment = await native.addComment(teamOwner, trashedDocB.item.id, command({
    body: 'Doc B comment', blockId: trashedDocB.content.blocks[0].id, kind: 'comment', parentId: null,
  }));
  await native.reactComment(teamOwner, preComment.comment.id, command({ emoji: '👍' }));
  await files.starItem(teamOwner, trashedDocA.item.id, command({ starred: true }));
  for (const item of [trashedDocA, trashedDocB, trashedNote]) await native.trash(teamOwner, item.item.id, command({}));

  await assert.rejects(() => native.emptyTrash({ uid: 'outsider', workspaceId: teamWs.id }, { app: 'documents' }, command({})), error => error.getStatus() === 404);
  await assert.rejects(() => native.emptyTrash(teamOwner, { app: 'unknown' }, command({})), error => error.getStatus() === 404);
  await assert.rejects(() => native.emptyTrash(teamOwner, {}, command({})), error => error.getStatus() === 400);

  const emptyCommand = command({});
  assert.deepEqual(await native.emptyTrash(teamOwner, { app: 'documents' }, emptyCommand), { app: 'documents', deleted: 2 });
  assert.deepEqual(await native.emptyTrash(teamOwner, { app: 'documents' }, emptyCommand), { app: 'documents', deleted: 2 });
  assert.equal((await native.detail(teamOwner, activeDoc.item.id)).item.trashedAt, null);
  assert.equal((await native.list(teamOwner, 'documents', { trash: '1' })).items.some(item => item.id === trashedDocA.item.id), false);
  assert.equal((await native.list(teamOwner, 'notes', { trash: '1' })).items.some(item => item.id === trashedNote.item.id), true);
  const [leftover] = await db.$queryRaw`SELECT count(*)::int AS n FROM workspace_items
    WHERE id = ${trashedDocA.item.id}::uuid OR id = ${trashedDocB.item.id}::uuid`;
  assert.equal(Number(leftover.n), 0);
  const [docBComments] = await db.$queryRaw`SELECT count(*)::int AS n FROM workspace_resource_comments WHERE item_id = ${trashedDocB.item.id}::uuid`;
  assert.equal(Number(docBComments.n), 0);

  assert.equal((await native.emptyTrash(teamOwner, { app: 'forms' }, command({}))).deleted, 1);
  const [formRows] = await db.$queryRaw`SELECT count(*)::int AS n FROM workspace_form_responses WHERE form_item_id = ${form.item.id}::uuid`;
  assert.equal(Number(formRows.n), 0);
  assert.ok((await native.emptyTrash(teamFriend, { app: 'notes' }, command({}))).deleted >= 1);
});

test('document, note and slide depth fields validate and reject malformed additions', async () => {
  const paragraph = { id: randomUUID(), type: 'paragraph', direction: 'ltr', runs: [{ text: 'Hello', direction: 'rtl' }] };
  const drawing = {
    id: randomUUID(), type: 'drawing', width: 800, height: 450, background: '#ffffff',
    elements: [
      { id: 'rect-1', kind: 'rect', x: 10, y: 10, w: 100, h: 80, fill: '#ff0000', stroke: '#000000', strokeWidth: 2, opacity: 0.9 },
      { id: 'line-1', kind: 'line', x1: 10, y1: 10, x2: 300, y2: 200, stroke: '#000000', strokeWidth: 2 },
      { id: 'path-1', kind: 'path', points: [[0, 0], [100, 100]], stroke: '#000000', strokeWidth: 2 },
      { id: 'text-1', kind: 'text', x: 10, y: 10, w: 200, h: 40, text: 'Label', fontSize: 20, textAlign: 'center', fontWeight: 'bold', fontFamily: 'Arial', fill: '#000000' },
    ],
  };
  const chart = { id: randomUUID(), type: 'chart', chartType: 'column', title: 'Scores', labels: ['A', 'B'], values: [1, 2], color: '#0071e3', showLegend: true, showValues: true, gridlines: false };
  const table = {
    id: randomUUID(), type: 'table', rows: [['A', 'B'], ['1', '2']],
    tableStyle: { borderStyle: 'dashed', borders: { top: { width: 2, style: 'solid', color: '#000000' }, insideH: { width: 0 } } },
    cellStyles: { '0:0': { borderStyle: 'dotted', borderSides: { top: { width: 1, style: 'dashed', color: '#ff0000' } } } },
  };
  const image = { id: randomUUID(), type: 'image', src: 'https://example.test/image.png', alt: 'Image', borderStyle: 'dashed', recolor: 'light2' };
  const baseDoc = await native.create(owner, 'documents', command({ name: 'Depth doc', content: null }));
  const validDocContent = {
    ...baseDoc.content, direction: 'rtl', blocks: [paragraph, drawing, chart, table, image],
    tabs: [
      { id: 'tab-1', title: 'Main', showOutline: true, blocks: [drawing, chart] },
      { id: 'tab-2', title: 'Child', parentId: 'tab-1', showOutline: false, blocks: [paragraph] },
    ],
    activeTabId: 'tab-1',
    reusableBlocks: [{ id: 'saved-1', name: 'Saved', blocks: [drawing, chart] }],
  };
  const docSaved = await native.save(owner, baseDoc.item.id, command({ content: validDocContent, expectedRevision: baseDoc.revision }));
  assert.equal(docSaved.content.blocks.find(block => block.type === 'drawing').elements.length, 4);
  const badDoc = patch => native.save(owner, baseDoc.item.id, command({ content: { ...validDocContent, ...patch }, expectedRevision: docSaved.revision }));
  const badBlock = block => badDoc({ blocks: [block] });
  await assert.rejects(() => badBlock({ ...drawing, elements: [{ ...drawing.elements[0], kind: 'star' }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...drawing, elements: [drawing.elements[0], { ...drawing.elements[0] }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...drawing, elements: [{ ...drawing.elements[0], x: 790, w: 20 }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...drawing, elements: Array.from({ length: 201 }, (_, i) => ({ ...drawing.elements[0], id: `r-${i}` })) }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...drawing, elements: [{ ...drawing.elements[2], points: Array.from({ length: 401 }, () => [0, 0]) }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...drawing, elements: [{ ...drawing.elements[3], fontSize: 200 }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...drawing, elements: [{ ...drawing.elements[3], textAlign: 'justify' }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...chart, chartType: 'radar' }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...chart, values: [1] }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...chart, labels: Array.from({ length: 13 }, (_, i) => `L${i}`), values: Array.from({ length: 13 }, (_, i) => i) }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...chart, labels: ['x'.repeat(81)], values: [1] }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...chart, values: [null] }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...paragraph, direction: 'sideways' }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...paragraph, runs: [{ text: 'x', direction: 'auto' }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...image, borderStyle: 'wavy' }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...image, recolor: 'neon' }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...table, tableStyle: { ...table.tableStyle, borderStyle: 'groove' } }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...table, tableStyle: { ...table.tableStyle, borders: { diagonal: { width: 1 } } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...table, cellStyles: { '0:0': { borderStyle: 'ridge' } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badBlock({ ...table, cellStyles: { '0:0': { borderSides: { center: { width: 1 } } } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badDoc({ tabs: [{ id: 'tab-1', title: 'Main', parentId: 'missing', blocks: [] }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badDoc({ tabs: [{ id: 'tab-1', title: 'Main', parentId: 'tab-1', blocks: [] }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badDoc({ tabs: [
    { id: 'tab-1', title: 'One', parentId: 'tab-2', blocks: [] },
    { id: 'tab-2', title: 'Two', parentId: 'tab-1', blocks: [] },
  ] }), error => error.getStatus() === 400);
  await assert.rejects(() => badDoc({ tabs: [{ id: 'tab-1', title: 'Main', showOutline: 'yes', blocks: [] }] }), error => error.getStatus() === 400);

  const baseNote = await native.create(owner, 'notes', command({ name: 'Depth note', content: null }));
  const validNoteContent = {
    ...baseNote.content, title: 'Depth note', theme: 'music', order: 20,
    drawings: [{ id: 'drawing-1', strokes: [{ id: 'stroke-1', tool: 'pen', color: '#ff0000', size: 4, points: [[0, 0], [1000, 750]] }] }],
  };
  const noteSaved = await native.save(owner, baseNote.item.id, command({ content: validNoteContent, expectedRevision: baseNote.revision }));
  assert.equal(noteSaved.content.drawings[0].strokes[0].tool, 'pen');
  const badNote = patch => native.save(owner, baseNote.item.id, command({ content: { ...validNoteContent, ...patch }, expectedRevision: noteSaved.revision }));
  await assert.rejects(() => badNote({ theme: 'neon' }), error => error.getStatus() === 400);
  await assert.rejects(() => badNote({ order: 1.5 }), error => error.getStatus() === 400);
  await assert.rejects(() => badNote({ order: 1_000_000_001 }), error => error.getStatus() === 400);
  await assert.rejects(() => badNote({ drawings: Array.from({ length: 21 }, (_, i) => ({ id: `d-${i}`, strokes: [] })) }), error => error.getStatus() === 400);
  await assert.rejects(() => badNote({ drawings: [{ id: 'd', strokes: [{ id: 's', tool: 'brush', color: '#ff0000', size: 2, points: [] }] }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badNote({ drawings: [{ id: 'd', strokes: [{ id: 's', tool: 'pen', color: 'red', size: 2, points: [] }] }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badNote({ drawings: [{ id: 'd', strokes: [{ id: 's', tool: 'pen', color: '#ff0000', size: 65, points: [] }] }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badNote({ drawings: [{ id: 'd', strokes: [{ id: 's', tool: 'pen', color: '#ff0000', size: 2, points: [[1001, 0]] }] }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badNote({ drawings: [{ id: 'd', strokes: [{ id: 's', tool: 'pen', color: '#ff0000', size: 2, points: Array.from({ length: 1501 }, () => [0, 0]) }] }] }), error => error.getStatus() === 400);

  const baseSlide = await native.create(owner, 'slides', command({ name: 'Depth deck', content: null }));
  const shapeElement = { id: randomUUID(), type: 'shape', shape: 'rect', shapeVariant: 'cloud', x: 40, y: 40, w: 120, h: 80, linePath: 'elbow', startArrow: 'triangle', endArrow: 'circle' };
  const textElement = { id: randomUUID(), type: 'text', x: 40, y: 160, w: 400, h: 80, text: 'Depth', baseline: 'super', autofit: 'shrink', list: 'number', listStyle: 'lowerRoman', listStart: 3, animation: { effect: 'fade', trigger: 'withPrevious' } };
  const mediaElement = { id: randomUUID(), type: 'image', itemId: null, mediaKind: 'video', src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', x: 40, y: 260, w: 320, h: 180 };
  const tableElement = { id: randomUUID(), type: 'table', x: 40, y: 40, w: 400, h: 200, rows: 2, cols: 3, cells: ['A', 'B', 'C', '1', '2', '3'], merges: [{ r: 0, c: 0, rs: 1, cs: 2 }], cellStyles: { '0:0': { fill: '#ff0000', bold: true, align: 'center', size: 14, borderWidth: 2, lineStyle: 'dashed' } }, colWidths: [50, 50, 50], rowHeights: [50, 50], borderWidth: 2, lineStyle: 'dashed', cellPadding: 12 };
  const validDeck = {
    ...baseSlide.content, slideNumbers: true,
    customThemes: [{ id: 'custom-1', label: 'Custom', background: '#ffffff', foreground: '#111111', accent: '#0071e3', surface: '#f5f5f7', font: 'serif' }],
    slides: [{ id: randomUUID(), hidden: false, slideNumber: false, background: '#ffffff', notes: '', elements: [shapeElement, textElement, mediaElement, tableElement] }],
  };
  const deckSaved = await native.save(owner, baseSlide.item.id, command({ content: validDeck, expectedRevision: baseSlide.revision }));
  assert.equal(deckSaved.content.customThemes[0].id, 'custom-1');
  const badDeck = slidePatch => native.save(owner, baseSlide.item.id, command({
    content: { ...validDeck, slides: [{ ...validDeck.slides[0], ...slidePatch }] }, expectedRevision: deckSaved.revision,
  }));
  const badElement = (element, prefix = []) => badDeck({ elements: [...prefix, element] });
  await assert.rejects(() => native.save(owner, baseSlide.item.id, command({ content: { ...validDeck, customThemes: [{ ...validDeck.customThemes[0], background: 'white' }] }, expectedRevision: deckSaved.revision })), error => error.getStatus() === 400);
  await assert.rejects(() => badDeck({ slideNumber: 'yes' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...shapeElement, shape: 'circle', shapeVariant: 'cloud' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...shapeElement, shapeVariant: 'nope' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...shapeElement, linePath: 'zigzag' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...shapeElement, startArrow: 'star' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...textElement, baseline: 'top' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...textElement, autofit: 'clip' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...textElement, listStyle: 'star' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...textElement, listStart: 100 }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...textElement, animation: { effect: 'fade', trigger: 'boom' } }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...mediaElement, itemId: randomUUID() }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...mediaElement, src: 'https://example.test/audio.mp3' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...mediaElement, src: 'https://user:pass@youtube.com/watch?v=dQw4w9WgXcQ' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...mediaElement, src: 'javascript:alert(1)' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...tableElement, merges: [{ r: 0, c: 0, rs: 1, cs: 2 }, { r: 0, c: 1, rs: 1, cs: 1 }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...tableElement, cellStyles: { '0:0': { shadow: true } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...tableElement, colWidths: [50] }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...tableElement, rowHeights: [50, 101] }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...tableElement, borderWidth: 25 }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...tableElement, lineStyle: 'wavy' }), error => error.getStatus() === 400);
  await assert.rejects(() => badElement({ ...tableElement, cellPadding: 41 }), error => error.getStatus() === 400);
});

test('native notes enforce 7-day trash retention metadata and purge expired notes', async () => {
  const note = await native.create(owner, 'notes', command({ name: 'Retention note', content: null }));
  const noteId = note.item.id;
  const trashed = await native.trash(owner, noteId, command({}));
  assert.ok(trashed.item.trashPurgeAt);
  assert.equal(trashed.item.trashRetentionDays, 7);
  assert.equal(Date.parse(trashed.item.trashPurgeAt) - Date.parse(trashed.item.trashedAt), 7 * 86400000);
  assert.ok(trashed.item.trashDaysRemaining >= 1 && trashed.item.trashDaysRemaining <= 7);
  const trashList = await native.list(owner, 'notes', { trash: '1' });
  assert.equal(trashList.trashRetentionDays, 7);
  const listed = trashList.items.find(item => item.id === noteId);
  assert.ok(listed?.trashPurgeAt);
  assert.equal(listed.trashDaysRemaining, trashed.item.trashDaysRemaining);
  await db.$executeRaw`UPDATE workspace_items SET trashed_at = clock_timestamp() - interval '6 days 23 hours' WHERE id = ${noteId}::uuid`;
  const stillThere = await native.detail(owner, noteId);
  assert.equal(stillThere.item.trashDaysRemaining, 1);
  assert.equal((await native.list(owner, 'notes', { trash: '1' })).items.some(item => item.id === noteId), true);

  const expired = await native.create(owner, 'notes', command({ name: 'Expired note', content: null }));
  await native.trash(owner, expired.item.id, command({}));
  await db.$executeRaw`UPDATE workspace_items SET trashed_at = clock_timestamp() - interval '7 days 1 minute' WHERE id = ${expired.item.id}::uuid`;
  const afterList = await native.list(owner, 'notes', { trash: '1' });
  assert.equal(afterList.items.some(item => item.id === expired.item.id), false);
  assert.equal(await db.workspaceItem.findUnique({ where: { id: expired.item.id } }), null);
  await assert.rejects(() => native.restore(owner, expired.item.id, command({})), error => error.getStatus() === 404);

  const expiredRestore = await native.create(owner, 'notes', command({ name: 'Expired restore', content: null }));
  await native.trash(owner, expiredRestore.item.id, command({}));
  await db.$executeRaw`UPDATE workspace_items SET trashed_at = clock_timestamp() - interval '7 days 1 minute' WHERE id = ${expiredRestore.item.id}::uuid`;
  await assert.rejects(() => native.restore(owner, expiredRestore.item.id, command({})), error => error.getStatus() === 404);
  assert.equal(await db.workspaceItem.findUnique({ where: { id: expiredRestore.item.id } }), null);
  await native.restore(owner, noteId, command({}));
});

test('sheets exposes depth capabilities, validates new fields and trims CSV with display formatting', async () => {
  const created = await native.create(owner, 'sheets', command({ name: 'Depth sheet', content: null }));
  const sheetId = created.item.id;
  const sheet1 = {
    id: 'sheet-1', name: 'Sheet 1', rowCount: 60, colCount: 10, frozenRows: 0, frozenCols: 0, hidden: false,
    cells: {
      A1: { v: 1234.5, numberFormat: 'custom', numberPattern: '#,##0.00' },
      B1: { v: -5, numberFormat: 'currency', decimals: 2 },
      C1: { v: '2026-12-23', numberFormat: 'date' },
      D1: { v: 12345, numberFormat: 'scientific', decimals: 1 },
      E1: { v: 'sticky', textRotation: 'stack', note: 'Remember this', link: 'https://example.test/link', borders: { top: { style: 'solid', width: 2, color: '#ff0000' } } },
    },
    filter: { col: 0, value: '10', op: 'greaterThan', value2: '20' },
    charts: [{ id: 'chart-1', type: 'column', range: 'A1:B2', showLegend: false }],
    conditionalFormats: [
      { id: 'cf-1', type: 'colorScale', range: 'A1:A3', minColor: '#ff0000', midColor: '#ffff00', maxColor: '#00ff00' },
      { id: 'cf-2', type: 'dataBar', range: 'B1:B3', operator: 'notBetween', value: '1', value2: '5', bold: true },
      { id: 'cf-3', type: 'singleColor', range: 'C1:C3', operator: 'startsWith', value: '2' },
    ],
    validations: [
      { id: 'v-1', type: 'date', range: 'C1:C3', operator: 'between', value: '2026-01-01', value2: '2026-12-31' },
      { id: 'v-2', type: 'checkbox', range: 'D1:D3', checkedValue: 'Yes', uncheckedValue: 'No' },
    ],
  };
  const sheet2 = { id: 'sheet-2', name: 'Hidden', rowCount: 20, colCount: 5, frozenRows: 0, frozenCols: 0, hidden: true, cells: {} };
  const validContent = { ...created.content, activeSheetId: 'sheet-1', sheets: [sheet1, sheet2] };
  const saved = await native.save(owner, sheetId, command({ content: validContent, expectedRevision: created.revision }));
  assert.equal(saved.content.sheets[1].hidden, true);
  const detail = await native.detail(owner, sheetId);
  assert.equal(detail.capabilities.sheetFormulaVersion, 2);
  assert.equal(detail.capabilities.sheetFormatVersion, 2);
  assert.equal(detail.capabilities.sheetRuleVersion, 2);
  assert.equal(detail.capabilities.sheetValidationVersion, 2);
  assert.equal(detail.capabilities.sheetChartVersion, 2);
  const badSheet = (patch, firstPatch = {}) => native.save(owner, sheetId, command({
    content: { ...validContent, ...patch, sheets: [{ ...sheet1, ...firstPatch }, sheet2] }, expectedRevision: saved.revision,
  }));
  await assert.rejects(() => badSheet({}, { cells: { A1: { v: 1, numberFormat: 'weird' } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { cells: { A1: { v: 1, numberFormat: 'custom' } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { cells: { A1: { v: 1, numberPattern: '#,##0.00' } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { cells: { A1: { v: 1, textRotation: 181 } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { cells: { A1: { v: 1, note: '   ' } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { cells: { A1: { v: 1, link: 'javascript:alert(1)' } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { cells: { A1: { v: 1, borders: { diagonal: { style: 'solid', width: 1, color: '#ff0000' } } } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { cells: { A1: { v: 1, borders: { top: { style: 'solid', width: 5, color: '#ff0000' } } } } }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { filter: { col: 0, value: 'x', op: 'between' } }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { filter: { col: 0, value: 'x', op: 'weird' } }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { charts: [{ id: 'c', type: 'radar', range: 'A1:B2' }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { conditionalFormats: [{ id: 'cf', type: 'colorScale', range: 'A1:A2', minColor: 'red' }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { conditionalFormats: [{ id: 'cf', type: 'singleColor', range: 'A1:A2', operator: 'weird' }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { validations: [{ id: 'v', type: 'date', range: 'A1:A2', value: 'not-a-date' }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { validations: [{ id: 'v', type: 'checkbox', range: 'A1:A2', checkedValue: 'x'.repeat(121) }] }), error => error.getStatus() === 400);
  await assert.rejects(() => badSheet({}, { hidden: true }), error => error.getStatus() === 400);

  const csvWorkbook = await native.create(owner, 'sheets', command({
    name: 'CSV display', content: { ...created.content, activeSheetId: 'sheet-1', sheets: [{
      id: 'sheet-1', name: 'CSV', rowCount: 5, colCount: 10, frozenRows: 0, frozenCols: 0, charts: [],
      cells: {
        A1: { v: '=danger' }, B1: { v: -5, numberFormat: 'currency', decimals: 2 }, C1: { v: 'hello, world' },
        D1: { v: 1234.5, numberFormat: 'number', decimals: 2 }, E1: { v: 42, numberFormat: 'custom', numberPattern: '#,##0.00' },
        F1: { v: '2026-12-23', numberFormat: 'date' }, G1: { v: '2026-12-23', numberFormat: 'custom', numberPattern: 'yyyy-mm-dd' },
      },
    }] },
  }));
  const csv = await native.exportSheetCsv(owner, csvWorkbook.item.id);
  assert.equal(csv.csv, "'=danger,-$5.00,\"hello, world\",\"1,234.50\",42.00,12/23/2026,2026-12-23\r\n");
  const emptyWorkbook = await native.create(owner, 'sheets', command({ name: 'Empty CSV', content: null }));
  assert.equal((await native.exportSheetCsv(owner, emptyWorkbook.item.id)).csv, '');
});

test('tasks migration fields, native tasklist lifecycle and default-list trash guard work', async () => {
  const listData = await tasks.lists(owner);
  assert.deepEqual(listData.capabilities, {
    repeatEnds: true, moveToList: true, restore: true, listOrder: true, allDay: true, attachments: true, starredAt: true,
  });
  const defaultList = listData.lists.find(list => list.isDefault);
  assert.ok(defaultList);
  const second = await tasks.createList(owner, command({ name: 'Second list', color: '#ff0000' }));
  const attachmentDoc = await native.create(owner, 'documents', command({ name: 'Attachment doc', content: null }));
  const createdTask = await tasks.createTask(owner, command({
    listItemId: defaultList.id, title: 'All day task', notes: '', dueAt: start(1).toISOString(), priority: 4,
    starred: true, labels: [], assignedEmail: null, parentId: null, recurrence: null, allDay: true,
    attachments: [{ itemId: attachmentDoc.item.id }],
  }));
  assert.equal(createdTask.allDay, true);
  assert.equal(createdTask.attachments[0].itemId, attachmentDoc.item.id);
  assert.equal(createdTask.attachments[0].name, 'Attachment doc');
  assert.ok(createdTask.starredAt);
  const [storedTask] = await db.$queryRaw`SELECT all_day, attachments, starred_at FROM workspace_tasks WHERE id = ${createdTask.id}::uuid`;
  assert.equal(storedTask.all_day, true);
  assert.equal(storedTask.attachments[0].itemId, attachmentDoc.item.id);
  assert.ok(storedTask.starred_at);

  const detail = await native.detail(owner, second.id);
  assert.equal(detail.app, 'tasks');
  assert.equal(detail.item.kind, 'tasklist');
  assert.equal(detail.content.color, '#ff0000');
  const renamed = await native.rename(owner, second.id, command({ name: 'Renamed list' }));
  assert.equal(renamed.item.name, 'Renamed list');
  assert.equal(renamed.content.title, 'Renamed list');
  assert.equal(renamed.content.color, '#ff0000');
  const saved = await native.save(owner, second.id, command({
    content: { ...renamed.content, color: '#00ff00', position: -1 }, expectedRevision: renamed.revision,
  }));
  assert.equal(saved.revision, renamed.revision + 1);
  const ordered = await tasks.lists(owner);
  assert.equal(ordered.lists[0].id, second.id);
  assert.equal(ordered.lists[0].color, '#00ff00');
  await assert.rejects(() => native.trash(owner, defaultList.id, command({})),
    error => error.getStatus() === 409 && error.getResponse().code === 'default_list_locked');
  const trashed = await native.trash(owner, second.id, command({}));
  assert.ok(trashed.item.trashedAt);
  assert.equal((await tasks.lists(owner)).lists.some(list => list.id === second.id), false);
  const restored = await native.restore(owner, second.id, command({}));
  assert.equal(restored.item.trashedAt, null);
  assert.equal((await tasks.lists(owner)).lists.some(list => list.id === second.id), true);
});

test('messages depth migration supports stars, pins, threads, forwarding and conversation preferences', async () => {
  const room = await messages.createConversation(teamOwner, command({ kind: 'group', title: 'Depth room', memberEmails: ['friend@example.test'] }));
  const conversationId = room.conversation.id;
  assert.equal((await messages.conversations(teamOwner)).features.messageStars, true);
  const sent = await messages.sendMessage(teamOwner, conversationId, command({ body: 'Depth message', replyToId: null, attachmentItemId: null }));
  const starred = await messages.toggleMessageStar(teamFriend, sent.id, command({ starred: true }));
  assert.equal(starred.starred, true);
  assert.ok((await messages.starred(teamFriend)).results.some(message => message.id === sent.id));
  const pinned = await messages.toggleMessagePin(teamOwner, sent.id, command({ pinned: true }));
  assert.equal(pinned.pinned, true);
  assert.ok((await messages.pinnedMessages(teamFriend, conversationId)).messages.some(message => message.id === sent.id));
  const reply = await messages.sendMessage(teamFriend, conversationId, command({ body: 'Thread reply', replyToId: sent.id, attachmentItemId: null }));
  const thread = await messages.thread(teamOwner, sent.id, {});
  assert.equal(thread.root.id, sent.id);
  assert.ok(thread.replies.some(message => message.id === reply.id));
  const followed = await messages.setThreadFollow(teamFriend, sent.id, command({ following: true }));
  assert.equal(followed.following, true);
  const secondRoom = await messages.createConversation(teamOwner, command({ kind: 'group', title: 'Forward room', memberEmails: ['friend@example.test'] }));
  const forwarded = await messages.forwardMessage(teamOwner, sent.id, command({ conversationId: secondRoom.conversation.id }));
  assert.equal(forwarded.forwardedFromId, sent.id);
  const prefs = await messages.updateConversation(teamFriend, conversationId, command({ pinned: true, notificationLevel: 'mentions' }));
  assert.equal(prefs.conversation.pinned, true);
  assert.equal(prefs.conversation.notificationLevel, 'mentions');
  const unread = await messages.markUnread(teamFriend, conversationId, command({ messageId: sent.id }));
  assert.ok(unread);
});

test('forms depth validation, answering, editing, review, cleanup, summary and CSV work', async () => {
  const formContent = {
    title: 'Depth form', description: 'All fields', published: false, acceptingResponses: true,
    allowMultiple: true, allowResponseEditing: true, showProgressBar: true, shuffleQuestions: false,
    showSubmitAnother: true, showResultsSummary: true, disableAutosave: false,
    closeDate: '', responseLimit: 0, closedMessage: 'Closed!', linkedSheetId: '',
    collectEmail: true, collectEmailMode: 'input', sendResponseCopy: 'when_requested',
    releaseFeedback: false, quiz: true, showMissedQuestions: true, showCorrectAnswers: true, showPointValues: true, defaultPoints: 1,
    theme: { accent: '#0073e6', style: 'card', fontHeader: 'Georgia', fontQuestion: 'Arial', fontBody: 'Verdana', headerSize: 28, questionSize: 14, bodySize: 13, background: '#f6f6f6', headerImageId: null, backgroundImageId: null },
    welcomeTitle: 'Welcome', welcomeDescription: 'Fill', buttonLabel: 'Start', confirmationTitle: 'Thanks', confirmationMessage: 'Done',
    questions: [
      { id: 'q1', type: 'title_description', title: 'Intro', description: 'Read this' },
      { id: 'q2', type: 'short_text', title: 'Name', required: true, correct: 'Ada', points: 2, validation: { type: 'length', operator: 'greater_than_or_equal', value: '2', message: 'Too short' }, feedback: { correct: 'Great', incorrect: 'Try again' } },
      { id: 'q3', type: 'multiple_choice', title: 'Choice', required: false, options: ['A', 'B'], allowOther: true, shuffleOptions: true, optionImages: [null, null], correct: 'A', points: 1, feedback: { correct: 'Yes', incorrect: 'No' } },
      { id: 'q4', type: 'checkboxes', title: 'Multi', required: false, options: ['X', 'Y', 'Z'], correct: ['X', 'Y'], points: 2 },
      { id: 'q5', type: 'star_rating', title: 'Stars', required: false, ratingIcon: 'heart', scaleMax: 5 },
      { id: 'q6', type: 'multiple_choice_grid', title: 'Grid', required: true, rows: ['r1', 'r2'], columns: ['c1', 'c2'], requireOnePerRow: true },
      { id: 'q7', type: 'checkbox_grid', title: 'CGrid', required: false, rows: ['r1', 'r2'], columns: ['c1', 'c2'], limitOnePerColumn: true },
      { id: 'q8', type: 'time', title: 'Time', required: false },
      { id: 'q9', type: 'file_upload', title: 'Files', required: false, fileUpload: { allowedTypes: ['any'], maxFiles: 3, maxSizeMb: 5 } },
      { id: 'q10', type: 'image', title: 'Pic', imageItemId: null },
      { id: 'q11', type: 'video', title: 'Vid', videoUrl: 'https://example.test/v.mp4' },
      { id: 'q12', type: 'long_text', title: 'Why', required: false, validation: { type: 'regex', pattern: '^[A-Z]', message: 'Capital' } },
    ],
  };
  const created = await native.create(owner, 'forms', command({ name: 'Depth form', content: formContent }));
  const formId = created.item.id;
  const badCreate = question => native.create(owner, 'forms', command({ name: 'Bad form', content: { ...formContent, questions: [question] } }));
  await assert.rejects(() => badCreate({ id: 'b1', type: 'file_upload', title: 'Bad', fileUpload: { allowedTypes: ['any', 'pdf'], maxFiles: 1, maxSizeMb: 10 } }), error => error.getStatus() === 400);
  await assert.rejects(() => badCreate({ id: 'b2', type: 'file_upload', title: 'Bad', fileUpload: { allowedTypes: ['pdf'], maxFiles: 2, maxSizeMb: 10 } }), error => error.getStatus() === 400);
  await assert.rejects(() => badCreate({ id: 'b3', type: 'multiple_choice_grid', title: 'Bad', rows: Array.from({ length: 21 }, (_, i) => `r${i}`), columns: ['c'] }), error => error.getStatus() === 400);
  await assert.rejects(() => badCreate({ id: 'b4', type: 'short_text', title: 'Bad', validation: { type: 'regex', pattern: '[', message: 'Bad' } }), error => error.getStatus() === 400);
  await assert.rejects(() => badCreate({ id: 'b5', type: 'number', title: 'Bad', validation: { type: 'number', operator: 'weird', value: '1' } }), error => error.getStatus() === 400);
  await assert.rejects(() => badCreate({ id: 'b6', type: 'star_rating', title: 'Bad', ratingIcon: 'flag', scaleMax: 5 }), error => error.getStatus() === 400);
  await assert.rejects(() => badCreate({ id: 'b7', type: 'star_rating', title: 'Bad', ratingIcon: 'star', scaleMax: 11 }), error => error.getStatus() === 400);
  await assert.rejects(() => badCreate({ id: 'b8', type: 'video', title: 'Bad', videoUrl: 'http://example.test/v.mp4' }), error => error.getStatus() === 400);
  await assert.rejects(() => badCreate({ id: 'b9', type: 'title_description', title: 'Bad', correct: 'x' }), error => error.getStatus() === 400);
  await assert.rejects(() => native.create(owner, 'forms', command({ name: 'Bad theme', content: { ...formContent, theme: { ...formContent.theme, fontHeader: 'Comic Sans' } } })), error => error.getStatus() === 400);
  await assert.rejects(() => native.create(owner, 'forms', command({ name: 'Bad theme size', content: { ...formContent, theme: { ...formContent.theme, headerSize: 22 } } })), error => error.getStatus() === 400);
  await assert.rejects(() => native.create(owner, 'forms', command({ name: 'Bad close', content: { ...formContent, closeDate: 'soon' } })), error => error.getStatus() === 400);

  const published = await native.publishForm(owner, formId, command({ published: true }));
  assert.equal(published.content.published, true);
  assert.equal(published.content.acceptingResponses, true);
  const q9Item = randomUUID();
  const goodAnswers = () => ({
    __respondentEmail: 'guest@example.test', q2: 'Ada', q3: 'Custom', q4: ['X', 'Y'], q5: 4,
    q6: { r1: 'c1', r2: 'c2' }, q7: { r1: ['c1'], r2: ['c2'] }, q8: '09:30',
    q9: [{ itemId: q9Item, name: 'a.pdf', size: 1024, mimeType: 'application/pdf' }], q12: 'Ada',
  });
  const first = await native.submitForm(owner, formId, command({ answers: goodAnswers() }));
  assert.equal(first.submitted, true);
  assert.equal(first.edited, false);
  assert.equal(first.feedbackReleased, false);
  assert.equal(first.score, null);
  const [storedFirst] = await db.$queryRaw`SELECT respondent_email, score, feedback_released FROM workspace_form_responses WHERE id = ${first.responseId}::uuid`;
  assert.equal(storedFirst.respondent_email, 'guest@example.test');
  assert.equal(storedFirst.score, 4);
  assert.equal(storedFirst.feedback_released, false);
  const beforeRelease = await native.myFormResponse(owner, formId);
  assert.equal(beforeRelease.response.feedbackReleased, false);
  assert.equal(beforeRelease.response.score, null);
  assert.equal(beforeRelease.response.feedback, undefined);
  assert.equal(beforeRelease.allowResponseEditing, true);
  const submitBad = answers => native.submitForm(owner, formId, command({ answers }));
  await assert.rejects(() => submitBad({ ...goodAnswers(), __respondentEmail: undefined }), error => error.getStatus() === 400);
  await assert.rejects(() => submitBad({ ...goodAnswers(), q1: 'answer display' }), error => error.getStatus() === 400);
  await assert.rejects(() => submitBad({ ...goodAnswers(), q6: { r1: 'c1' } }), error => error.getStatus() === 400);
  await assert.rejects(() => submitBad({ ...goodAnswers(), q7: { r1: ['c1'], r2: ['c1'] } }), error => error.getStatus() === 400);
  await assert.rejects(() => submitBad({ ...goodAnswers(), q2: 'A' }), error => error.getStatus() === 400);
  await assert.rejects(() => submitBad({ ...goodAnswers(), q12: 'ada' }), error => error.getStatus() === 400);
  await assert.rejects(() => submitBad({ ...goodAnswers(), q8: '25:00' }), error => error.getStatus() === 400);
  await assert.rejects(() => submitBad({ ...goodAnswers(), q9: Array.from({ length: 4 }, () => ({ itemId: randomUUID(), name: 'a.pdf', size: 1, mimeType: 'application/pdf' })) }), error => error.getStatus() === 400);
  await assert.rejects(() => submitBad({ ...goodAnswers(), q9: [{ itemId: randomUUID(), name: 'big.pdf', size: 6 * 1024 * 1024, mimeType: 'application/pdf' }] }), error => error.getStatus() === 400);

  const edited = await native.submitForm(owner, formId, command({ answers: { ...goodAnswers(), q3: 'A' } }));
  assert.equal(edited.edited, true);
  assert.equal(edited.responseId, first.responseId);
  assert.equal((await native.formResponses(owner, formId)).total, 1);
  const releaseCommand = command({ feedbackReleased: true });
  const reviewed = await native.updateFormResponse(owner, formId, first.responseId, releaseCommand);
  assert.equal(reviewed.feedbackReleased, true);
  assert.equal(reviewed.reviewedBy, 'owner');
  assert.ok(reviewed.reviewedAt);
  assert.equal((await native.updateFormResponse(owner, formId, first.responseId, releaseCommand)).score, reviewed.score);
  const scoreCommand = command({ score: 4.5 });
  const rescored = await native.updateFormResponse(owner, formId, first.responseId, scoreCommand);
  assert.equal(rescored.score, 4.5);
  assert.equal((await native.updateFormResponse(owner, formId, first.responseId, scoreCommand)).score, 4.5);
  const releasedMine = await native.myFormResponse(owner, formId);
  assert.equal(releasedMine.response.feedbackReleased, true);
  assert.equal(releasedMine.response.score, 4.5);
  assert.equal(releasedMine.response.maxScore, 5);
  assert.equal(releasedMine.response.feedback.q2.correct, true);
  assert.equal(releasedMine.response.feedback.q2.feedback, 'Great');
  await assert.rejects(() => native.updateFormResponse(owner, formId, first.responseId, command({})), error => error.getStatus() === 400);
  await assert.rejects(() => native.updateFormResponse(owner, formId, first.responseId, command({ score: 100001 })), error => error.getStatus() === 400);

  const savedSettings = await native.save(owner, formId, command({
    content: { ...published.content, allowResponseEditing: false }, expectedRevision: published.revision,
  }));
  const q9Item2 = randomUUID();
  const second = await native.submitForm(owner, formId, command({ answers: { ...goodAnswers(), __respondentEmail: 'second@example.test', q5: 5, q9: [{ itemId: q9Item2, name: 'b.pdf', size: 2048, mimeType: 'application/pdf' }] } }));
  assert.equal(second.edited, false);
  assert.notEqual(second.responseId, first.responseId);
  const allResponses = await native.formResponses(owner, formId);
  assert.equal(allResponses.total, 2);
  assert.equal(allResponses.responses.length, 2);
  assert.equal(allResponses.responses[0].feedbackReleased, false);
  assert.ok(allResponses.summary.find(row => row.id === 'q5').average === 4.5);
  const gridSummary = allResponses.summary.find(row => row.id === 'q6');
  assert.equal(gridSummary.gridRows[0].counts.c1, 2);
  assert.equal(gridSummary.gridColumns.find(col => col.label === 'c2').count, 2);
  const csv = await native.exportFormCsv(owner, formId);
  assert.match(csv.csv, /second@example\.test/);
  assert.match(csv.csv, /r1: c1; r2: c2/);
  assert.match(csv.csv, /b\.pdf/);
  assert.match(csv.csv, /X; Y/);
  assert.doesNotMatch(csv.csv, /Intro|Pic|Vid/);

  const share = await files.addShare(owner, formId, command({ email: 'friend@example.test', capability: 'viewer' }));
  const shared = await native.detail(friend, formId);
  assert.equal(shared.content.linkedSheetId, undefined);
  const sharedName = shared.content.questions.find(question => question.id === 'q2');
  assert.equal(sharedName.correct, undefined);
  assert.equal(sharedName.points, undefined);
  assert.equal(sharedName.feedback, undefined);
  assert.equal(sharedName.validation.type, 'length');
  await assert.rejects(() => native.updateFormResponse(friend, formId, first.responseId, command({ score: 1 })), error => error.getStatus() === 404);
  await assert.rejects(() => native.deleteFormResponse(friend, formId, first.responseId, command({})), error => error.getStatus() === 404);
  await files.revokeShare(owner, formId, share.shares[0].id, command({}));

  const deleteCommand = command({});
  assert.deepEqual(await native.deleteFormResponse(owner, formId, first.responseId, deleteCommand), { responseId: first.responseId, deleted: true });
  assert.deepEqual(await native.deleteFormResponse(owner, formId, first.responseId, deleteCommand), { responseId: first.responseId, deleted: true });
  await assert.rejects(() => native.deleteFormResponse(owner, formId, first.responseId, command({})), error => error.getStatus() === 404);
  const clearCommand = command({});
  assert.deepEqual(await native.deleteAllFormResponses(owner, formId, clearCommand), { deleted: 1 });
  assert.deepEqual(await native.deleteAllFormResponses(owner, formId, clearCommand), { deleted: 1 });
  assert.deepEqual(await native.deleteAllFormResponses(owner, formId, command({})), { deleted: 0 });

  const closedForm = await native.create(owner, 'forms', command({
    name: 'Closed form', content: {
      title: 'Closed form', description: '', questions: [{ id: 'c1', type: 'short_text', title: 'Answer', required: false }],
      published: false, acceptingResponses: true, allowMultiple: true, collectEmail: false, collectEmailMode: 'none',
      sendResponseCopy: 'off', releaseFeedback: false, closedMessage: 'Closed now', closeDate: '', responseLimit: 0,
    },
  }));
  let closedPublished = await native.publishForm(owner, closedForm.item.id, command({ published: true }));
  let closedSaved = await native.save(owner, closedForm.item.id, command({
    content: { ...closedPublished.content, acceptingResponses: false, closeDate: '' }, expectedRevision: closedPublished.revision,
  }));
  await assert.rejects(() => native.submitForm(owner, closedForm.item.id, command({ answers: { c1: 'hi' } })),
    error => error.getStatus() === 409 && error.getResponse().code === 'not_accepting_responses' && error.getResponse().message === 'Closed now');
  closedSaved = await native.save(owner, closedForm.item.id, command({
    content: { ...closedSaved.content, acceptingResponses: true, closeDate: '2000-01-01T00:00:00.000Z', closedMessage: 'Past close' }, expectedRevision: closedSaved.revision,
  }));
  await assert.rejects(() => native.submitForm(owner, closedForm.item.id, command({ answers: { c1: 'hi' } })),
    error => error.getStatus() === 409 && error.getResponse().code === 'not_accepting_responses' && error.getResponse().message === 'Past close');
  const limitForm = await native.create(owner, 'forms', command({
    name: 'Limit form', content: {
      title: 'Limit form', description: '', questions: [{ id: 'l1', type: 'short_text', title: 'Answer', required: false }],
      published: false, acceptingResponses: true, allowMultiple: true, collectEmail: false, collectEmailMode: 'none',
      sendResponseCopy: 'off', releaseFeedback: false, closedMessage: 'Limit reached', closeDate: '', responseLimit: 1,
    },
  }));
  await native.publishForm(owner, limitForm.item.id, command({ published: true }));
  await native.submitForm(owner, limitForm.item.id, command({ answers: { l1: 'one' } }));
  await assert.rejects(() => native.submitForm(owner, limitForm.item.id, command({ answers: { l1: 'two' } })),
    error => error.getStatus() === 409 && error.getResponse().code === 'response_limit_reached' && error.getResponse().message === 'Limit reached');
});

test('workspace directory, embedded media and form responder links stay inside workspace authority', async () => {
  const directory = await native.directory(teamOwner, { q: '' });
  assert.ok(Array.isArray(directory.people));
  const self = directory.people.find(person => person.uid === 'owner');
  assert.equal(self.self, true);
  assert.equal(self.email, 'owner@example.test');
  const member = directory.people.find(person => person.uid === 'friend');
  assert.equal(member.self, false);
  assert.equal(member.role, 'MEMBER');
  const filtered = await native.directory(teamOwner, { q: 'FRIEND@' });
  assert.deepEqual(filtered.people.map(person => person.uid), ['friend']);
  await assert.rejects(() => native.directory({ uid: 'outsider', workspaceId: teamWs.id }, { q: '' }),
    error => error.getStatus() === 404 && error.getResponse().code === 'file_unavailable');

  // Embedded media streams only files the referencing native item embeds.
  const note = await native.create(owner, 'notes', command({ name: 'Lab photo note', content: null }));
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('payload')]);
  const photo = await uploadFile(owner, 'lab-photo.png', png);
  const savedNote = await native.save(owner, note.item.id, command({
    content: {
      ...contentOf(note), title: 'Lab photo note',
      blocks: [{ id: randomUUID(), type: 'paragraph', runs: [{ text: 'Reaction photo.' }] }],
      attachments: [{ itemId: photo.item.id, name: 'lab-photo.png', mimeType: 'image/png' }],
    },
    expectedRevision: 1,
  }));
  assert.equal(savedNote.content.attachments[0].itemId, photo.item.id);
  const media = await native.embeddedMedia(owner, note.item.id, photo.item.id);
  assert.equal(media.mimeType, 'image/png');
  assert.equal(media.name, 'lab-photo.png');
  assert.ok(media.bytes && media.bytes.length >= 8);
  const unrelated = await uploadFile(owner, 'unrelated.txt', Buffer.from('Not embedded here'));
  await assert.rejects(() => native.embeddedMedia(owner, note.item.id, unrelated.item.id), error => error.getStatus() === 404);
  await assert.rejects(() => native.embeddedMedia(friend, note.item.id, photo.item.id), error => error.getStatus() === 404);

  // The responder link is a signed-in deep link and needs a published form.
  const form = await native.create(owner, 'forms', command({
    name: 'Responder link form', content: {
      title: 'Responder link form', description: '', published: false, acceptingResponses: true,
      allowMultiple: false, collectEmail: false, collectEmailMode: 'none', sendResponseCopy: 'off',
      releaseFeedback: false, closedMessage: '', closeDate: '', responseLimit: 0,
      questions: [{ id: 'r1', type: 'short_text', title: 'Answer', required: false }],
    },
  }));
  await assert.rejects(() => native.formResponderLink(owner, form.item.id, command({})),
    error => error.getStatus() === 409 && error.getResponse().code === 'form_not_published');
  await native.publishForm(owner, form.item.id, command({ published: true }));
  const link = await native.formResponderLink(owner, form.item.id, command({}));
  assert.equal(link.url, `/dashboard/forms?item=${form.item.id}&fill=1`);
  await assert.rejects(() => native.formResponderLink(friend, form.item.id, command({})), error => error.getStatus() === 404);
});

test('calendar and meetings stay linked through atomic scheduling, projection, sync, bin, restore and ICS', async () => {
  const startsAt = start(3); startsAt.setUTCHours(14, 0, 0, 0);
  const endsAt = new Date(startsAt.getTime() + 3600000);
  const origin = 'https://visionary.test';
  const created = await meetings.create(teamOwner, command({
    title: 'Lab review', scheduledAt: startsAt.toISOString(), waitingRoom: true, inviteeEmails: ['friend@example.test'],
    calendarEvent: {
      title: 'Lab review', startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), timezone: 'UTC',
      description: 'Bring notebooks', location: '', attendeeEmails: ['friend@example.test'], allDay: false, origin,
    },
  }));
  assert.equal(created.title, 'Lab review');
  assert.ok(created.event, 'atomic scheduling returns the linked Calendar event');
  assert.equal(created.event.title, 'Lab review');
  assert.match(created.event.meetingUrl, new RegExp(`/dashboard/meetings\\?meeting=${created.id}&code=${created.joinCode}`));
  assert.match(created.event.description, /Bring notebooks/);
  assert.ok(created.event.description.includes(created.event.meetingUrl), 'the join link is appended to the event description');

  const range = { start: start(0).toISOString(), end: start(10).toISOString() };
  const listed = await calendar.listEvents(teamOwner, range);
  const event = listed.events.find(row => row.id === created.event.id);
  assert.ok(event, 'the linked event is listed for the organizer');
  assert.equal(event.meetingId, created.id);
  assert.equal(event.joinCode, created.joinCode);
  assert.equal(listed.events.some(row => row.sourceKind === 'meeting' && row.meetingId === created.id), false,
    'a linked meeting is not projected a second time as a read-only Meetings row');

  // A scheduled meeting without a Calendar event is projected read-only.
  const loose = await meetings.create(teamOwner, command({
    title: 'Office hours', scheduledAt: new Date(startsAt.getTime() + 7200000).toISOString(), waitingRoom: false, inviteeEmails: [],
  }));
  const projected = (await calendar.listEvents(teamOwner, range)).events
    .find(row => row.sourceKind === 'meeting' && row.meetingId === loose.id);
  assert.ok(projected, 'the unscheduled-link meeting is projected');
  assert.equal(projected.meetingId, loose.id);
  assert.equal(projected.readOnly, true);
  assert.equal(projected.joinCode, loose.joinCode);
  const guestProjection = (await calendar.listEvents(teamFriend, range)).events
    .find(row => row.sourceKind === 'meeting' && row.meetingId === loose.id);
  assert.equal(guestProjection.joinCode, undefined, 'only the host sees the join code on a projection');

  // Updating the meeting keeps the linked event title and time in sync.
  const moved = new Date(startsAt.getTime() + 3600000);
  const updated = await meetings.update(teamOwner, created.id, command({ title: 'Lab review moved', scheduledAt: moved.toISOString() }));
  assert.equal(updated.event.title, 'Lab review moved');
  assert.equal(new Date(updated.event.startsAt).getTime(), moved.getTime());

  // Cancelling in Meet trashes the linked event into the Calendar Bin.
  await meetings.remove(teamOwner, created.id, command({}));
  const afterRemove = await calendar.listEvents(teamOwner, range);
  assert.equal(afterRemove.events.some(row => row.id === created.event.id), false);
  const binned = afterRemove.bin.find(row => row.id === created.event.id);
  assert.ok(binned, 'the linked event lands in the Bin');
  assert.ok(binned.deletedAt);
  const ics = await calendar.exportIcs(teamOwner, range);
  assert.equal(ics.includes('Lab review moved'), false, 'ICS exports real events only');
  const restored = await calendar.updateEvent(teamOwner, created.event.id, command({ restore: true }));
  assert.equal(restored.title, 'Lab review moved');
  const afterRestore = await calendar.listEvents(teamOwner, range);
  assert.ok(afterRestore.events.some(row => row.id === created.event.id));
  assert.equal(afterRestore.bin.some(row => row.id === created.event.id), false);
  assert.match(await calendar.exportIcs(teamOwner, range), /SUMMARY:Lab review moved/);
});

test('forms sync responses into a linked spreadsheet without dropping charts and notes keep linked events', async () => {
  const sheet = await native.create(owner, 'sheets', command({ name: 'Response workbook', content: null }));
  const first = sheet.content.sheets[0];
  await native.save(owner, sheet.item.id, command({
    content: {
      ...contentOf(sheet),
      sheets: [
        { ...first, name: 'Form Responses 1', cells: { Z90: { v: 'keep me' } }, charts: [{ id: 'chart-keep', type: 'bar', range: 'A1:B2', title: 'Kept chart' }] },
        { id: 'sheet-2', name: 'Notes', rowCount: 20, colCount: 6, cells: { A1: { v: 'unrelated' } } },
      ],
      activeSheetId: first.id,
    },
    expectedRevision: 1,
  }));
  const form = await native.create(owner, 'forms', command({
    name: 'Synced form', content: {
      title: 'Synced form', description: '', published: false, acceptingResponses: true, allowMultiple: false,
      collectEmail: true, collectEmailMode: 'input', sendResponseCopy: 'off', releaseFeedback: false,
      closedMessage: '', closeDate: '', responseLimit: 0, linkedSheetId: sheet.item.id,
      questions: [
        { id: 'q1', type: 'title_description', title: 'Intro', description: 'Read this' },
        { id: 'q2', type: 'short_text', title: 'Name', required: true },
        { id: 'q3', type: 'number', title: 'Marks', required: false },
      ],
    },
  }));
  await native.publishForm(owner, form.item.id, command({ published: true }));
  const submitted = await native.submitForm(owner, form.item.id, command({ answers: { __respondentEmail: 'guest@example.test', q2: 'Ada', q3: 7 } }));
  assert.equal(submitted.sheetSync.synced, true);
  assert.equal(submitted.sheetSync.sheetId, sheet.item.id);
  const synced = await native.detail(owner, sheet.item.id);
  assert.equal(synced.content.linkedFormId, form.item.id);
  const target = synced.content.sheets.find(entry => entry.name === 'Form Responses 1');
  assert.deepEqual((target.charts || []).map(chart => chart.id), ['chart-keep'], 'the response sync keeps existing charts');
  assert.equal(target.cells.Z90.v, 'keep me', 'cells outside the response block are untouched');
  assert.equal(target.cells.A1.v, 'Timestamp');
  assert.equal(target.cells.B1.v, 'Respondent');
  assert.equal(target.cells.C1.v, 'Score');
  assert.equal(target.cells.D1.v, 'Name');
  assert.equal(target.cells.E1.v, 'Marks');
  assert.equal(target.cells.B2.v, 'guest@example.test');
  assert.equal(target.cells.D2.v, 'Ada');
  assert.equal(target.cells.E2.v, '7');
  assert.equal(synced.content.sheets.find(entry => entry.id === 'sheet-2').cells.A1.v, 'unrelated');

  // Calendar-linked notes keep the event id, title and reminder for the chip.
  const eventId = randomUUID();
  const note = await native.create(owner, 'notes', command({ name: 'Lab note', content: null }));
  const linked = await native.save(owner, note.item.id, command({
    content: {
      ...contentOf(note), title: 'Lab note',
      blocks: [{ id: randomUUID(), type: 'paragraph', runs: [{ text: 'Observe the reaction.' }] }],
      linkedEventId: eventId, eventTitle: 'Lab review', reminderAt: '2026-12-30T09:30:00.000Z',
    },
    expectedRevision: 1,
  }));
  assert.equal(linked.content.linkedEventId, eventId);
  assert.equal(linked.content.eventTitle, 'Lab review');
  assert.equal(linked.content.reminderAt, '2026-12-30T09:30:00.000Z');
  await assert.rejects(() => native.save(owner, note.item.id, command({
    content: { ...linked.content, linkedEventId: 'not-a-uuid' }, expectedRevision: 2,
  })), error => error.getStatus() === 400);

  // Slide media items stream from Files; an embed URL cannot ride along.
  const deck = await native.create(owner, 'slides', command({ name: 'Media deck', content: null }));
  const slide = deck.content.slides[0];
  const mediaDeck = await native.save(owner, deck.item.id, command({
    content: {
      ...contentOf(deck),
      slides: [{ ...slide, elements: [
        { id: randomUUID(), type: 'image', itemId: randomUUID(), x: 40, y: 40, w: 400, h: 300, alt: 'Diagram' },
        { id: randomUUID(), type: 'image', mediaKind: 'video', itemId: randomUUID(), x: 40, y: 360, w: 400, h: 240 },
      ] }],
    },
    expectedRevision: 1,
  }));
  assert.equal(mediaDeck.content.slides[0].elements[1].mediaKind, 'video');
  await assert.rejects(() => native.save(owner, deck.item.id, command({
    content: {
      ...contentOf(deck),
      slides: [{ ...slide, elements: [{ id: randomUUID(), type: 'image', mediaKind: 'video', itemId: randomUUID(), src: 'https://example.test/v.mp4', x: 0, y: 0, w: 100, h: 100 }] }],
    },
    expectedRevision: 2,
  })), error => error.getStatus() === 400);
});

test('expired File permissions block document reads, collaboration tickets and new comment assignments', async () => {
  const created = await native.create(owner, 'documents', command({ name: 'Temporary review', content: null }));
  const id = created.item.id;
  const result = await files.addShare(owner, id, command({
    email: 'friend@example.test', capability: 'editor', expiresAt: start(1).toISOString(),
  }));
  const added = await native.addComment(owner, id, command({ body: 'Review', blockId: null, kind: 'comment', parentId: null }));
  const assign = () => native.assignComment(owner, added.comment.id, command({ assigneeUid: friend.uid }));
  assert.equal((await assign()).comment.assigneeUid, friend.uid);
  await native.assignComment(owner, added.comment.id, command({ assigneeUid: null }));
  assert.equal((await native.collabTicket(friend, id)).canEdit, true);
  await db.$executeRaw`UPDATE workspace_item_shares SET expires_at = clock_timestamp() - interval '1 minute'
    WHERE id = ${result.shares[0].id}::uuid`;
  await assert.rejects(native.detail(friend, id), error => error.getStatus() === 404);
  await assert.rejects(native.collabTicket(friend, id), error => error.getStatus() === 404);
  await assert.rejects(assign(), error => error.getStatus() === 400);
});

test('forms and projects commit the edited title with the revision and reject stale metadata', async () => {
  for (const app of ['forms', 'projects']) {
    const created = await native.create(owner, app, command({ name: 'Title test', content: null }));
    assert.equal(created.capabilities.saveWithName, true);
    const id = created.item.id;
    const change = command({ content: { ...created.content, title: 'Edited title' }, expectedName: created.item.name, expectedRevision: created.revision });
    const saved = await native.save(owner, id, change);
    assert.equal(saved.item.name, 'Edited title');
    assert.equal(saved.content.title, saved.item.name);
    assert.equal((await native.save(owner, id, change)).revision, saved.revision);
    await native.rename(owner, id, command({ name: 'Renamed elsewhere' }));
    await assert.rejects(native.save(owner, id, command({ content: { ...saved.content, title: 'Stale' },
      expectedName: saved.item.name, expectedRevision: saved.revision })), e => e.getResponse().code === 'revision_conflict');
    assert.equal((await native.detail(owner, id)).item.name, 'Renamed elsewhere');
  }
});

async function sharedResponseForm(settings) {
  const sheet = await native.create(owner, 'sheets', command({ name: 'Experiment responses', content: null }));
  const form = await native.create(owner, 'forms', command({
    name: 'Experiment survey',
    content: {
      title: 'Experiment survey', description: '', published: false, acceptingResponses: true,
      questions: [{ id: 'sample', title: 'Sample', type: 'number', required: true }],
      collectEmail: true, collectEmailMode: 'verified', sendResponseCopy: 'off', releaseFeedback: false,
      linkedSheetId: sheet.item.id, ...settings,
    },
  }));
  const id = form.item.id;
  for (const account of [friend, outsider]) {
    await files.addShare(owner, id, command({ email: account.uid + '@example.test', capability: 'viewer' }));
  }
  await native.publishForm(owner, id, command({ published: true }));
  return { id, sheetId: sheet.item.id };
}

test('simultaneous submissions cannot claim the same final place, and an allowed edit at capacity keeps its row', async () => {
  const { id, sheetId } = await sharedResponseForm({ responseLimit: 1, allowMultiple: false, allowResponseEditing: true });
  const actors = [friend, outsider];
  const first = await Promise.allSettled(actors.map((actor, sample) => native.submitForm(actor, id, command({ answers: { sample } }))));
  assert.equal(first.filter(result => result.status === 'fulfilled').length, 1);
  const denied = first.find(result => result.status === 'rejected').reason;
  assert.equal(denied.getResponse().code, 'response_limit_reached');
  const winner = first.findIndex(result => result.status === 'fulfilled');
  const edit = await native.submitForm(actors[winner], id, command({ answers: { sample: 75 } }));
  assert.equal(edit.responseId, first[winner].value.responseId);
  assert.equal(edit.edited, true);
  assert.equal((await native.formResponses(owner, id)).total, 1);
  const { cells } = (await native.detail(owner, sheetId)).content.sheets[0];
  assert.equal(cells.D2.v, '75');
  assert.equal(cells.D3, undefined);
});

test('concurrent retries store one answer and shared respondents cannot learn the linked workbook from a receipt', async () => {
  const { id, sheetId } = await sharedResponseForm({ allowMultiple: true });
  const request = command({ answers: { sample: 12 } });
  const [initial, retry] = await Promise.all([native.submitForm(friend, id, request), native.submitForm(friend, id, request)]);
  assert.deepEqual(initial, retry);
  assert.equal(initial.sheetSync, undefined);
  assert.equal((await native.formResponses(owner, id)).total, 1);
  const sheet = await native.detail(owner, sheetId);
  assert.equal(sheet.content.sheets[0].cells.D2.v, '12');
  // Model an older receipt. Current permissions also apply to a replay.
  const { commandKey } = req('./dist/src/workspace-apps/workspace-apps.authority.js');
  assert.equal(await db.$executeRaw`UPDATE command_results
    SET "resultJson" = "resultJson" || ${JSON.stringify({ sheetSync: { sheetId, synced: true, revision: sheet.revision } })}::jsonb
    WHERE "commandId" = ${commandKey(friend.uid, request.commandId)}`, 1);
  assert.deepEqual(await native.submitForm(friend, id, request), initial);
});

test('linked Sheets and CSV reconcile 210 submissions, score changes and deletions under concurrent load', async t => {
  const { id, sheetId } = await sharedResponseForm({ responseLimit: 210, allowMultiple: true });
  const actors = [owner, friend, outsider];
  const submissions = [];
  const started = performance.now();
  for (let base = 0; base < 210; base += actors.length) {
    const batch = await Promise.all(actors.map((actor, i) => native.submitForm(actor, id, command({ answers: { sample: base + i } }))));
    assert.equal(batch[0].sheetSync.synced, true);
    for (const receipt of batch.slice(1)) assert.equal(receipt.sheetSync, undefined);
    submissions.push(...batch);
  }
  t.diagnostic('210 committed writes, groups of 3, in ' + Math.round(performance.now() - started) + ' ms.');
  assert.equal(new Set(submissions.map(row => row.responseId)).size, 210);
  const read = async () => (await native.detail(owner, sheetId)).content.sheets[0].cells;
  const samples = cells => Object.entries(cells).filter(([address]) => /^D\d+$/.test(address) && address !== 'D1');
  const cells = await read();
  assert.deepEqual(samples(cells).map(([, cell]) => Number(cell.v)).sort((a, b) => a - b), submissions.map((_, i) => i));
  assert.equal((await native.formResponses(owner, id)).summary[0].average, 104.5);
  await assert.rejects(native.formResponses(friend, id), err => err.getStatus() === 404);
  await assert.rejects(native.detail(friend, sheetId), err => err.getStatus() === 404);
  await native.updateFormResponse(owner, id, submissions[78].responseId, command({ score: 7 }));
  await native.deleteFormResponse(owner, id, submissions[15].responseId, command({}));
  const changed = await read();
  const rows = samples(changed);
  assert.equal(rows.length, 209);
  assert.equal(rows.some(([, cell]) => cell.v === '15'), false);
  const scoredRow = rows.find(([, cell]) => cell.v === '78')[0].slice(1);
  assert.equal(changed['C' + scoredRow].v, 7);
  assert.equal(changed.A211, undefined);
  const lines = (await native.exportSheetCsv(owner, sheetId)).csv.trimEnd().split('\r\n');
  assert.equal(lines.length, 210, 'all remaining responses and the header are exported');
  assert.deepEqual(lines.slice(1).map(line => line.split(',')[3]), lines.slice(1).map((_, index) => changed['D' + (index + 2)].v));
});

test('Sheets exports the populated bounds of a sparse thousand-row workbook including evaluated formulas past column Z', async () => {
  const sheet = await native.create(owner, 'sheets', command({ name: 'Long workbook', content: null }));
  const cells = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => ['A' + (i + 1), { v: i + 1 }]));
  cells.AA1000 = { f: '=SUM(A1:A1000)' };
  cells.AB999 = { v: '=user input' };
  await native.save(owner, sheet.item.id, command({ expectedRevision: sheet.revision, content: {
    ...sheet.content, sheets: [{ ...sheet.content.sheets[0], rowCount: 1000, colCount: 40, cells }],
  } }));
  const rows = (await native.exportSheetCsv(owner, sheet.item.id)).csv.trimEnd().split('\r\n');
  assert.equal(rows.length, 1000);
  assert.equal(rows[0].split(',').length, 28);
  assert.equal(rows[998].split(',')[27], "'=user input");
  assert.equal(rows[999].split(',')[26], '500500');
});

test('a full response sheet retains its last complete snapshot and catches up after one deletion', async () => {
  const { id, sheetId } = await sharedResponseForm({ allowMultiple: true });
  const first = await native.submitForm(owner, id, command({ answers: { sample: 1 } }));
  // Seed the remaining slots without creating a thousand historical workbooks.
  await db.$executeRaw`INSERT INTO workspace_form_responses
    (id, form_item_id, respondent_uid, respondent_email, schema_revision, schema_snapshot, answers)
    SELECT gen_random_uuid(), form_item_id, respondent_uid, respondent_email, schema_revision, schema_snapshot,
      jsonb_build_object('sample', n)
    FROM workspace_form_responses CROSS JOIN generate_series(2, 998) AS n WHERE id = ${first.responseId}::uuid`;
  const last = await native.submitForm(owner, id, command({ answers: { sample: 999 } }));
  assert.equal(last.sheetSync.synced, true);
  const full = await native.detail(owner, sheetId);
  assert.equal(full.content.sheets[0].cells.D1000.v, '1');
  const extra = await native.submitForm(owner, id, command({ answers: { sample: 1000 } }));
  assert.deepEqual(extra.sheetSync, { synced: false, sheetId, error: 'workbook_limit' });
  assert.equal((await native.formResponses(owner, id)).total, 1000);
  assert.equal((await native.detail(owner, sheetId)).revision, full.revision);
  const removed = await native.deleteFormResponse(owner, id, first.responseId, command({}));
  assert.equal(removed.sheetSync.synced, true);
  assert.equal((await native.detail(owner, sheetId)).content.sheets[0].cells.D2.v, '1000');
});

test('a weekly class keeps local time across DST and a rescheduled instance updates just its invited participants', async () => {
  const series = await calendar.createEvent(owner, command({
    title: 'Transatlantic seminar', description: '', location: '', meetingUrl: '',
    startsAt: '2027-03-07T14:00:00Z', endsAt: '2027-03-07T14:45:00Z', timezone: 'America/New_York', allDay: false,
    attendeeEmails: ['friend@example.test', 'outsider@example.test'], reminderMinutes: 15,
    recurrence: { freq: 'weekly', interval: 1, count: 3 },
  }));
  const range = { start: '2027-03-01T00:00:00Z', end: '2027-03-24T00:00:00Z' };
  const read = async actor => (await calendar.listEvents(actor, range)).events;
  const occurrences = async actor => (await read(actor)).filter(row => row.seriesId === series.id);
  const starts = ['2027-03-07T14:00:00.000Z', '2027-03-14T13:00:00.000Z', '2027-03-21T13:00:00.000Z'];
  for (const actor of [owner, friend, outsider]) {
    assert.deepEqual((await occurrences(actor)).map(row => row.occurrenceStart), starts);
  }
  await calendar.rsvpEvent(friend, series.id, command({ status: 'accepted' }));
  await calendar.rsvpEvent(outsider, series.id, command({ status: 'tentative' }));
  const moved = await calendar.updateEvent(owner, series.id, command({
    scope: 'instance', instanceDate: '2027-03-14', title: 'Individual tutorial',
    startsAt: '2027-03-14T15:00:00Z', endsAt: '2027-03-14T15:45:00Z', timezone: 'Asia/Kolkata',
    attendeeEmails: ['friend@example.test'],
  }));
  assert.equal(moved.editedInstanceOf, series.id);
  assert.equal((await read(friend)).find(row => row.id === moved.id).timezone, 'Asia/Kolkata');
  assert.equal((await read(outsider)).some(row => row.id === moved.id), false);
  await assert.rejects(calendar.rsvpEvent(outsider, moved.id, command({ status: 'accepted' })), err => err.getStatus() === 404);
  const remaining = await occurrences(owner);
  assert.deepEqual(remaining.map(row => row.occurrenceStart), [starts[0], starts[2]]);
  assert.deepEqual(remaining[0].attendees.map(a => a.status).sort(), ['accepted', 'tentative']);
  const ics = await calendar.exportIcs(friend, range);
  assert.match(ics, /DTSTART:20270314T150000Z/);
  assert.doesNotMatch(ics, /DTSTART:20270314T130000Z/);
  assert.doesNotMatch(await calendar.exportIcs(outsider, range), /Individual tutorial/);
});

test('shared boards, decks, checklists and project plans reject stale concurrent edits and revoked retries', async () => {
  const changes = {
    canvas: (content, author) => ({ ...content, nodes: [
      ...Array.from({ length: 599 }, (_, i) => ({ id: 'tile-' + i, type: 'sticky', x: i, y: i, w: 90, h: 60, text: author })),
      { id: 'drawing', type: 'drawing', x: 0, y: 0, w: 300, h: 400, color: '#123456',
        points: Array.from({ length: 1000 }, (_, i) => [i / 1000, (i % 100) / 100]) },
    ] }),
    slides: (content, author) => ({ ...content, slides: [{ ...content.slides[0], notes: author }] }),
    notes: (content, author) => ({ ...content, checklist: [{ text: author, done: true }], reminderAt: '2027-04-06T13:00:00Z' }),
    projects: (content, author) => ({ ...content, milestones: [{ id: 'draft', title: author, due: '2027-04-06', done: true }] }),
  };
  for (const [app, change] of Object.entries(changes)) {
    const initial = await native.create(owner, app, command({ name: 'Pair review', content: null }));
    const id = initial.item.id;
    const grant = await files.addShare(owner, id, command({ capability: 'editor', email: 'friend@example.test' }));
    const writers = [owner, friend];
    const edits = writers.map(actor => command({ expectedRevision: initial.revision, content: change(initial.content, actor.uid) }));
    const results = await Promise.allSettled(writers.map((actor, i) => native.save(actor, id, edits[i])));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1, app);
    const winner = results.findIndex(r => r.status === 'fulfilled');
    assert.equal(results[1 - winner].reason.getResponse().code, 'revision_conflict', app);
    const fresh = await native.detail(friend, id);
    assert.deepEqual(fresh.content, edits[winner].content, app);
    assert.equal(fresh.revision, initial.revision + 1, app);
    const retry = command({ expectedRevision: fresh.revision, content: change(fresh.content, 'reviewed') });
    await native.save(friend, id, retry);
    assert.deepEqual((await native.detail(owner, id)).content, retry.content, app);
    await files.revokeShare(owner, id, grant.shares[0].id, command({}));
    await assert.rejects(native.save(friend, id, retry), err => err.getStatus() === 404, app);
    await assert.rejects(native.detail(friend, id), err => err.getStatus() === 404, app);
  }
});

test('three workspace members hand off tasks and a project, preserve group history and lose access on removal', async () => {
  const workspace = await db.workspace.create({ data: { uid: owner.uid, name: 'Research group', slug: 'handoff-group', isPersonal: false } });
  const [lead, author, reviewer] = [owner, friend, outsider].map(actor => ({ ...actor, workspaceId: workspace.id }));
  for (const { uid } of [author, reviewer]) {
    await db.workspaceMembership.create({ data: { id: randomUUID(), uid, workspaceId: workspace.id, role: 'MEMBER', source: 'test' } });
  }
  const list = await tasks.createList(lead, command({ name: 'Handoff' }));
  const task = await tasks.createTask(lead, command({ listItemId: list.id, title: 'Prepare board', assignedEmail: 'friend@example.test' }));
  const assigned = async actor => (await tasks.tasks(actor, { listId: list.id, view: 'assigned' })).tasks.map(row => row.id);
  assert.deepEqual(await assigned(author), [task.id]);
  await tasks.updateTask(lead, task.id, command({ assignedEmail: 'outsider@example.test' }));
  assert.deepEqual(await assigned(author), []);
  assert.deepEqual(await assigned(reviewer), [task.id]);
  const project = await native.create(author, 'projects', command({ name: 'Report', content: null }));
  const board = await native.create(author, 'canvas', command({ name: 'Analysis', content: null }));
  await native.save(author, project.item.id, command({ expectedRevision: project.revision, content: {
    ...project.content, artifacts: [{ id: board.item.id, kind: board.item.kind, name: board.item.name }],
  } }));
  const received = await native.detail(reviewer, project.item.id);
  assert.equal((await native.detail(reviewer, received.content.artifacts[0].id)).item.name, 'Analysis');
  const send = command({ body: 'Reviewed the attached report', attachmentItemId: project.item.id });
  const { conversation } = await messages.createConversation(lead, command({
    kind: 'group', title: 'Review panel', memberEmails: ['friend@example.test', 'outsider@example.test'],
  }));
  assert.equal(conversation.members.length, 3);
  const receipt = await messages.sendMessage(reviewer, conversation.id, send);
  assert.equal((await messages.messages(author, conversation.id, {})).messages[0].attachment.id, project.item.id);
  const complete = command({ completed: true });
  assert.ok((await tasks.completeTask(reviewer, task.id, complete)).task.completedAt);
  await db.workspaceMembership.deleteMany({ where: { uid: reviewer.uid, workspaceId: workspace.id } });
  const denied = error => error.getStatus() === 404;
  await assert.rejects(tasks.completeTask(reviewer, task.id, complete), denied);
  await assert.rejects(native.detail(reviewer, project.item.id), denied);
  await assert.rejects(messages.messages(reviewer, conversation.id, {}), denied);
  await assert.rejects(messages.sendMessage(reviewer, conversation.id, send), denied);
  await assert.rejects(messages.messages(outsider, conversation.id, {}), denied);
  assert.equal((await messages.messages(lead, conversation.id, {})).messages[0].id, receipt.id);
});

test('meeting admission, chat, hand state and removal remain independent for two guests', async () => {
  const room = await meetings.create(owner, command({ title: 'Research review', scheduledAt: null, waitingRoom: true,
    inviteeEmails: ['friend@example.test', 'outsider@example.test'] }));
  for (const actor of [friend, outsider]) await meetings.join(actor, room.id, command({ code: room.joinCode }));
  await meetings.admit(owner, room.id, friend.uid, command({}));
  await meetings.sendChat(friend, room.id, command({ body: 'First topic' }));
  assert.deepEqual((await meetings.detail(outsider, room.id)).messages, []);
  await meetings.admit(owner, room.id, outsider.uid, command({}));
  await meetings.setHand(friend, room.id, command({ raised: true }));
  await meetings.setHand(outsider, room.id, command({ raised: true }));
  const after = await meetings.removeParticipant(owner, room.id, friend.uid, command({}));
  assert.deepEqual(after.participants.filter(row => row.handRaised).map(row => row.uid), [outsider.uid]);
  await meetings.sendChat(outsider, room.id, command({ body: 'Second topic' }));
  assert.deepEqual((await meetings.detail(friend, room.id)).messages, []);
  await assert.rejects(meetings.sendChat(friend, room.id, command({ body: 'Denied' })), err => err.getStatus() === 404);
  const ended = await meetings.end(owner, room.id, command({}));
  assert.deepEqual(ended.messages.map(message => message.body), ['First topic', 'Second topic']);
});

test('native restore requires the reviewed head and a retry cannot create a second revision', async () => {
  const doc = await native.create(owner, 'documents', command({ name: 'Restore review', content: null }));
  const id = doc.item.id;
  const restore = input => native.restoreRevision(owner, id, 1, input);
  await native.save(owner, id, command({ content: doc.content, expectedRevision: 1 }));
  await native.save(owner, id, command({ content: doc.content, expectedRevision: 2 }));
  for (const fields of [{}, { expectedHead: '3' }, { expectedHead: null }, { expectedHead: 0 }]) {
    await assert.rejects(restore(command(fields)), error => error.getStatus() === 400);
  }
  await assert.rejects(restore(command({ expectedHead: 2 })), e => e.getResponse().code === 'revision_conflict');
  const retry = command({ expectedHead: 3 });
  const replies = await Promise.all([restore(retry), restore(retry)]);
  assert.deepEqual(replies.map(result => result.revision), [4, 4]);
  await assert.rejects(restore({ ...retry, expectedHead: 4 }), e => e.getResponse().code === 'command_conflict');
  assert.equal((await native.detail(owner, id)).revision, 4);
});

test('a named document revision stays available after 80 later saves and survives restoring it', async () => {
  const doc = await native.create(owner, 'documents', command({ name: 'Long history', content: null }));
  const id = doc.item.id;
  const namedVersions = { 1: 'Reviewed draft' };
  for (let rev = 1; rev <= 81; rev++) {
    const content = { ...doc.content, namedVersions, blocks: [{ id: 'text', type: 'paragraph', runs: [{ text: 'Edit ' + rev }] }] };
    await native.save(owner, id, command({ content, expectedRevision: rev }));
  }
  const { versions } = await native.revisions(owner, id);
  assert.equal(versions[0].revision, 82);
  assert.equal(versions[0].current, true);
  assert.equal(versions.at(-1).revision, 1);
  assert.deepEqual(versions.at(-1).content, doc.content);
  assert.equal(versions.length, 81);
  const result = await native.restoreRevision(owner, id, 1, command({ expectedHead: 82 }));
  assert.deepEqual(result.content.namedVersions, namedVersions);
  assert.deepEqual((await native.detail(owner, id)).content.namedVersions, namedVersions);
});

test('comment paging includes replies and reactions after 400 entries, with equal timestamps and access checked on each page', async () => {
  const doc = await native.create(owner, 'documents', command({ name: 'Long discussion', content: null }));
  const id = doc.item.id;
  await db.$executeRaw`INSERT INTO workspace_resource_comments (id, item_id, author_uid, body, created_at)
    SELECT gen_random_uuid(), ${id}::uuid, ${owner.uid}, 'Question ' || i, CURRENT_TIMESTAMP
    FROM generate_series(1, 400) i`;
  const first = await native.comments(owner, id);
  assert.equal(first.comments.length, 400);
  assert.ok(!first.after);
  const parentId = first.comments[0].id;
  const reply = await native.addComment(owner, id, command({ body: 'Reply 401', parentId, kind: 'comment', blockId: null }));
  await native.reactComment(owner, reply.comment.id, command({ emoji: '👍' }));
  const page = await native.comments(owner, id);
  assert.equal(page.comments.length, 400);
  assert.equal(page.after, page.comments.at(-1).id);
  const next = await native.comments(owner, id, { after: page.after });
  assert.equal(next.comments.length, 1);
  assert.equal(next.comments[0].parentId, parentId);
  assert.equal(next.comments[0].body, 'Reply 401');
  assert.deepEqual(next.comments[0].reactions, [{ emoji: '👍', count: 1, mine: true }]);
  assert.ok(!next.after);
  await assert.rejects(native.comments(friend, id, { after: page.after }), e => e.getStatus() === 404);
  await assert.rejects(native.comments(owner, id, { after: 'bad' }), e => e.getStatus() === 400);
});
