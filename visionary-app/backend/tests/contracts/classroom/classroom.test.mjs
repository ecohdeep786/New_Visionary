import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';
import fixture from '../data-02/postgres-fixture.cjs';

const { req, backend, stagingDatabase } = fixture;
const { ConfigService } = req('@nestjs/config');
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations, splitSql } = req('./dist/src/data/migration-registry.js');
const { WorkspaceRuntimeConnection } = req('./dist/src/overview/workspace-runtime-connection.js');
const { ClassroomDatabase, verifyClassroomAccess } = req('./dist/src/classroom/classroom-database.js');
const { ClassroomService } = req('./dist/src/classroom/classroom.service.js');
const { ClassworkService } = req('./dist/src/classroom/classwork.service.js');
const { ClassworkStudyService } = req('./dist/src/classroom/classwork-study.service.js');
const { ClassroomController } = req('./dist/src/classroom/classroom.controller.js');
const { NotificationController } = req('./dist/src/notifications/notification.controller.js');
const { NotificationService } = req('./dist/src/notifications/notification.service.js');
const { AccountUpdatesStore, verifyAccountUpdatesAccess } = req('./dist/src/notifications/account-updates.store.js');

const command = (fields = {}) => ({ version: 1, commandId: randomUUID(), ...fields });
const origin = 'http://localhost:5197';
const csrf = 'a'.repeat(64);
const denied = error => error.getStatus?.() === 404;
const conflict = error => error.getStatus?.() === 409;
const profiles = {
  teacher: { identity: 'teacher' }, other: { identity: 'teacher' },
  candidate: { identity: 'teacher' },
  student: { identity: 'student' }, peer: { identity: 'student' },
  ...Object.fromEntries(Array.from({ length: 21 }, (_, i) => ['applicant' + i, { identity: 'student' }])),
  minor: { identity: 'student', age_band: 'minor', admission: { status: 'admitted', classification: 'minor' } },
  pending: { identity: 'student', age_band: 'minor', admission: { status: 'pending', classification: 'minor' } },
  incorrect: { identity: 'student', age_band: 'minor', admission: { status: 'admitted', classification: 'adult' } },
  young: { identity: 'teacher', age_band: 'minor', admission: { status: 'admitted', classification: 'minor' } },
  incomplete: { identity: 'teacher', onboarding_complete: false },
};
const workspaces = new Map();
let f, connection, controller, inbox, secondInbox;

// Only account lookup and rate limiting are synthetic. The controller applies the
// real request guards, role mapping, input validators, grants and service queries.
function request(uid, headers = {}) {
  const values = { Origin: origin, 'X-CSRF-Token': csrf, 'X-Visionary-Account': uid, ...headers };
  return { cookies: { 'visionary-session': uid, 'visionary-csrf': csrf }, get: key => values[key] };
}
const call = (uid, method, ...args) => controller[method](request(uid), workspaces.get(uid), ...args);
const newClass = () => command({ name: 'Mechanics', subject: 'Physics' });
const reviewed = (...pages) => command({ enrollmentIds: pages.flatMap(page => page.items.map(row => row.enrollmentId)) });

before(async () => {
  f = await stagingDatabase();
  await new MigrationRunner(f.store(), canonicalMigrations(backend)).applyAll();
  assert.match(f.schema, /^data02_[a-f0-9]{32}$/);
  assert.match(f.runtimeRole, /^data02r_[a-f0-9]{32}$/);
  // The workspace registry excludes the Prisma curriculum domain. Apply the
  // original master schema and its 23/24 releases only in our disposable schema.
  const migrations = join(backend, 'prisma/migrations');
  const legacy = readdirSync(migrations).filter(name => /^\d{14}_/.test(name) &&
    name < '20261024000001_data_01_workspaces').sort();
  const releases = ['20261202000023_personal_curriculum', '20261204000024_curriculum_provenance_integrity'];
  for (const name of [...legacy, ...releases]) {
    const ddl = readFileSync(join(migrations, name, 'migration.sql'), 'utf8');
    for (const statement of splitSql(ddl)) await f.db.$executeRawUnsafe(statement);
  }
  const sql = ['classroom', 'account-updates'].map(domain =>
    readFileSync('infrastructure/gcp/' + domain + '/grants.sql', 'utf8')).join('\n')
    .replace(/--[^\n]*/g, '').replaceAll('product.', '"' + f.schema + '".').replaceAll('WORKSPACE_ROLE', '"' + f.runtimeRole + '"');
  for (const grant of splitSql(sql)) {
    assert.match(grant, /^GRANT /i);
    await f.admin.$executeRawUnsafe(grant);
  }
  for (const uid of Object.keys(profiles)) {
    await f.db.person.create({ data: { uid } });
    const workspace = await f.db.workspace.create({ data: { uid, name: uid, slug: 'class-' + uid, isPersonal: true } });
    workspaces.set(uid, workspace.id);
  }
  for (const uid of ['teacher', 'other']) await grantTeacher(f.db, uid, workspaces.get(uid));
  Object.assign(process.env, {
    NODE_ENV: 'test', FIREBASE_PROJECT_ID: 'demo-visionary-kan42', FIREBASE_PROJECT_KIND: 'emulator',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080', FIRESTORE_DATABASE_ID: '(default)',
    DATA_OVERVIEW_ENABLED: 'true', DATA_OVERVIEW_TEST_ENABLED: 'true', DATA_WORKSPACE_DATABASE_MODE: 'synthetic',
    DATA_WORKSPACE_ENVIRONMENT_ID: 'classroom-test', DATA_WORKSPACE_RUNTIME_URL: f.config.runtimeUrl + '&pool_timeout=5&connect_timeout=5',
    DATA_WORKSPACE_RUNTIME_ROLE: f.runtimeRole, DATA_WORKSPACE_SCHEMA: f.schema,
    AUTH_PUBLIC_ORIGIN: origin, DATA_CLASSROOM_ENABLED: 'true', DATA_NOTIFICATIONS_ENABLED: 'true',
  });
  const config = new ConfigService();
  connection = new WorkspaceRuntimeConnection(config);
  const db = new ClassroomDatabase(connection);
  await db.transaction(verifyClassroomAccess);
  await db.transaction(tx => verifyAccountUpdatesAccess(tx, 'notifications'));
  const accounts = {
    authenticate: async uid => { assert.ok(Object.hasOwn(profiles, uid)); return { uid }; },
    me: async uid => ({ full_name: uid, onboarding_complete: true, age_band: 'adult', ...profiles[uid] }),
    rateLimit: async () => {},
  };
  controller = new ClassroomController(accounts, config, new ClassroomService(db), new ClassworkService(db, config),
    undefined, new ClassworkStudyService(db, config));
  const client = () => new NotificationController(accounts, config, new NotificationService(new AccountUpdatesStore(connection)));
  inbox = client();
  secondInbox = client();
});
after(async () => {
  await connection?.onModuleDestroy();
  await f?.close();
});

function grantTeacher(db, uid, workspace, reviewer = 'independent-reviewer') {
  return db.$executeRaw`INSERT INTO classroom_teacher_approvals(uid,workspace_id,reviewer_uid,evidence_ref,approved_at,expires_at)
    VALUES (${uid},${workspace},${reviewer},'proof_classroom_test_01',now(),now()+interval '1 day')`;
}

test('KAN-93 class ownership requires independent approval per workspace and rechecks revocation before replay or enrollment', async () => {
  const uid = 'candidate', workspace = workspaces.get(uid);
  const create = newClass(), submit = () => call(uid, 'create', create);
  await assert.rejects(submit(), denied);
  await assert.rejects(grantTeacher(f.db, uid, workspace, uid), /23514|check constraint/i);
  await assert.rejects(grantTeacher(f.runtime, uid, workspace), /42501|permission denied/i);
  await assert.rejects(f.runtime.$queryRaw`SELECT evidence_ref FROM classroom_teacher_approvals`, /42501|permission denied/i);
  await grantTeacher(f.db, uid, workspaces.get('other'));
  await assert.rejects(submit(), denied);
  await grantTeacher(f.db, uid, workspace);
  const issued = await submit();
  assert.deepEqual(await submit(), issued);
  const { classroom } = await call(uid, 'detail', issued.id, {});
  const join = command({ code: classroom.joinCode });
  assert.equal((await call('peer', 'join', join)).state, 'pending');
  const requests = await call(uid, 'joinRequests', issued.id, {});
  await f.db.$executeRaw`UPDATE classroom_teacher_approvals SET revoked_at=now()
    WHERE uid=${uid} AND workspace_id=${workspace}`;
  await assert.rejects(submit(), denied);
  await assert.rejects(call(uid, 'list', {}), denied);
  await assert.rejects(call(uid, 'detail', issued.id, {}), denied);
  await assert.rejects(call(uid, 'approveJoinRequests', issued.id, reviewed(requests)), denied);
  await assert.rejects(call('peer', 'join', join), denied);
  await assert.rejects(call('student', 'join', command({ code: classroom.joinCode })), denied);
  const rows = await f.db.$queryRaw`SELECT status FROM classroom_enrollments WHERE classroom_id=${issued.id}::uuid`;
  assert.deepEqual(rows, [{ status: 'pending' }]);
  for (const days of [-2, 1]) {
    await f.db.$executeRaw`UPDATE classroom_teacher_approvals SET revoked_at=NULL,
      approved_at=now()+${days}::int*interval '1 day',expires_at=now()+${days + 1}::int*interval '1 day'
      WHERE uid=${uid} AND workspace_id=${workspace}`;
    await assert.rejects(submit(), denied);
  }
});

test('classroom writes reject forged accounts, untrusted origins, missing CSRF and ineligible teachers', async () => {
  const write = headers => controller.create(request('teacher', headers), workspaces.get('teacher'), newClass());
  await assert.rejects(write({ 'X-Visionary-Account': 'other' }), conflict);
  await assert.rejects(write({ 'X-CSRF-Token': undefined }), error => error.getStatus() === 403);
  await assert.rejects(write({ Origin: 'https://example.test' }), error => error.getStatus() === 403);
  await assert.rejects(controller.create(request('other'), workspaces.get('teacher'), newClass()), denied);
  for (const uid of ['student', 'young', 'minor', 'incomplete']) await assert.rejects(call(uid, 'create', newClass()), denied);
});

test('joining requires a suitable profile, teacher approval and an active enrollment on each access', async () => {
  const { id } = await call('teacher', 'create', newClass());
  const { classroom } = await call('teacher', 'detail', id, {});
  const join = uid => call(uid, 'join', command({ code: classroom.joinCode }));
  for (const uid of ['pending', 'incorrect', 'teacher']) await assert.rejects(join(uid), denied);
  assert.equal((await join('minor')).state, 'pending');
  await assert.rejects(call('minor', 'detail', id, {}), denied);
  const requests = await call('teacher', 'joinRequests', id, {});
  assert.equal(requests.items.length, 1);
  await assert.rejects(call('other', 'approveJoinRequests', id, reviewed(requests)), denied);
  assert.equal((await call('teacher', 'approveJoinRequests', id, reviewed(requests))).approved, 1);
  const admission = profiles.minor.admission;
  profiles.minor.admission = { status: 'pending', classification: 'minor' };
  try {
    await assert.rejects(call('minor', 'detail', id, {}), denied);
  } finally {
    profiles.minor.admission = admission;
  }
  const view = await call('minor', 'detail', id, {});
  assert.equal(view.classroom.joinCode, undefined);
  const [enrollment] = (await call('teacher', 'roster', id, {})).items;
  await call('teacher', 'revoke', id, enrollment.enrollmentId, command());
  await assert.rejects(join('minor'), denied);
  await assert.rejects(call('minor', 'detail', id, {}), denied);
});

test('approval requires a nonempty, unique list of reviewed enrollment IDs and rejects a stale batch atomically', async () => {
  const { id } = await call('teacher', 'create', newClass());
  const { classroom } = await call('teacher', 'detail', id, {});
  for (const uid of ['student', 'peer']) await call(uid, 'join', command({ code: classroom.joinCode }));
  const pending = () => call('teacher', 'joinRequests', id, {});
  const [first, second] = (await pending()).items;
  const approve = body => call('teacher', 'approveJoinRequests', id, body);
  for (const enrollmentIds of [undefined, [], null, first.enrollmentId, ['bad'], [first.enrollmentId, first.enrollmentId],
    Array.from({ length: 501 }, () => randomUUID())]) {
    await assert.rejects(approve(command(enrollmentIds === undefined ? {} : { enrollmentIds })), error => error.getStatus() === 400);
  }
  const other = await call('teacher', 'create', newClass());
  await call('student', 'join', command({ code: (await call('teacher', 'detail', other.id, {})).classroom.joinCode }));
  const foreign = (await call('teacher', 'joinRequests', other.id, {})).items[0];
  await assert.rejects(approve(command({ enrollmentIds: [first.enrollmentId, foreign.enrollmentId] })), conflict);
  assert.deepEqual((await call('teacher', 'joinRequests', other.id, {})).items, [foreign]);
  assert.equal((await pending()).items.length, 2);
  await call('teacher', 'revoke', id, first.enrollmentId, command());
  await assert.rejects(approve(command({ enrollmentIds: [first.enrollmentId, second.enrollmentId] })), conflict);
  assert.deepEqual((await pending()).items, [second]);
  assert.equal((await call('teacher', 'roster', id, {})).items.length, 0);
});

test('paginated review excludes arrivals, competing teacher tabs conflict and an uncertain retry replays only its receipt', async () => {
  const { id } = await call('teacher', 'create', newClass());
  const { classroom } = await call('teacher', 'detail', id, {});
  const join = uid => call(uid, 'join', command({ code: classroom.joinCode }));
  for (let i = 0; i < 21; i++) await join('applicant' + i);
  const first = await call('teacher', 'joinRequests', id, {});
  assert.equal(first.items.length, 20);
  const last = await call('teacher', 'joinRequests', id, { after: first.nextAfter });
  assert.equal(last.items.length, 1);
  assert.equal(last.nextAfter, null);
  const tabs = [reviewed(first, last), reviewed(first, last)];
  await join('student');
  await join('student');
  const approve = body => call('teacher', 'approveJoinRequests', id, body);
  const results = await Promise.allSettled(tabs.map(approve));
  const winner = results.findIndex(result => result.status === 'fulfilled');
  assert.notEqual(winner, -1);
  assert.equal(results[winner].value.approved, 21);
  assert.ok(conflict(results[1 - winner].reason));
  await join('peer');
  const late = await call('teacher', 'joinRequests', id, {});
  assert.deepEqual(late.items.map(row => row.name).sort(), ['peer', 'student']);
  assert.deepEqual(await approve(tabs[winner]), results[winner].value);
  await assert.rejects(approve({ ...reviewed(late), commandId: tabs[winner].commandId }), conflict);
  assert.deepEqual((await call('teacher', 'joinRequests', id, {})).items, late.items);
  await assert.rejects(call('student', 'detail', id, {}), denied);
  await assert.rejects(call('peer', 'detail', id, {}), denied);
  assert.equal((await call('teacher', 'detail', id, {})).learnerCount, 21);
});

test('copying a class strips only assignment-bound live documents before a copied draft can be published', async () => {
  const { id } = await call('teacher', 'create', newClass());
  const { classroom } = await call('teacher', 'detail', id, {});
  const live = { kind: 'note', title: 'Model', content: 'Visionary live document · ' + randomUUID() };
  const note = { kind: 'note', title: 'Notes', content: 'Visionary live document · how to attach one' };
  const link = { kind: 'link', title: 'Practice', content: 'https://example.org/test' };
  const draft = materials => call('teacher', 'createAssignment', id, command({
    title: materials.length === 1 ? 'Live only' : 'Mixed', instructions: 'Explain the model.', maxPoints: 10, materials,
  }));
  const source = await draft([note, live, link]);
  await draft([live]);
  const copy = command({ action: 'copy', expectedRevision: classroom.managementRevision, name: 'Second class', subject: 'Physics' });
  const duplicate = await call('teacher', 'manage', id, copy);
  assert.deepEqual(await call('teacher', 'manage', id, copy), duplicate);
  const destination = await call('teacher', 'detail', duplicate.id, {});
  assert.equal(destination.assignments.length, 2);
  const mixed = destination.assignments.find(row => row.title === 'Mixed');
  const only = destination.assignments.find(row => row.title === 'Live only');
  assert.deepEqual((await call('teacher', 'assignment', only.assignmentId)).draft.materials, []);
  const { draft: copied, published } = await call('teacher', 'assignment', mixed.assignmentId);
  assert.equal(published, null);
  assert.deepEqual(copied.materials, [note, link]);
  assert.deepEqual((await call('teacher', 'assignment', source.id)).draft.materials, [note, live, link]);
  await call('teacher', 'publish', mixed.assignmentId, command({ expectedRevision: copied.revision }));
  await call('student', 'join', command({ code: destination.classroom.joinCode }));
  const requests = await call('teacher', 'joinRequests', duplicate.id, {});
  await call('teacher', 'approveJoinRequests', duplicate.id, reviewed(requests));
  assert.deepEqual((await call('student', 'assignment', mixed.assignmentId)).published.materials, [note, link]);
});

test('KAN-113 assignment submission, notification replay, read state, review and revocation stay scoped', async () => {
  const create = newClass();
  const { id } = await call('teacher', 'create', create);
  assert.equal((await call('teacher', 'create', create)).id, id);
  const { classroom } = await call('teacher', 'detail', id, {});
  for (const uid of ['student', 'peer']) await call(uid, 'join', command({ code: classroom.joinCode }));
  const requests = await call('teacher', 'joinRequests', id, {});
  assert.equal((await call('teacher', 'approveJoinRequests', id, reviewed(requests))).approved, 2);
  const enrollment = (await call('teacher', 'roster', id, {})).items.find(row => row.name === 'student');
  await assert.rejects(call('student', 'roster', id, {}), denied);
  const rehearsal = { id: randomUUID(), prompt: 'What is the change in momentum if external impulse is zero?',
    options: ['Zero', 'It doubles'], answerIndex: 0, explanation: 'Change in momentum equals external impulse.' };
  const assignment = await call('teacher', 'createAssignment', id, command({
    title: 'Momentum', instructions: 'Explain conservation of momentum.', maxPoints: 10, practice: [rehearsal],
  }));
  await assert.rejects(call('student', 'assignment', assignment.id), denied);
  const publish = command({ expectedRevision: assignment.revision });
  await assert.rejects(call('other', 'publish', assignment.id, publish), denied);
  await assert.rejects(call('student', 'publish', assignment.id, publish), denied);
  await call('teacher', 'publish', assignment.id, publish);
  const lesson = await call('student', 'assignment', assignment.id);
  assert.equal(lesson.published.title, 'Momentum');
  assert.equal(lesson.draft, undefined);
  const started = await call('student', 'startSubmission', assignment.id, command());
  const student = (method, ...args) => call('student', method, started.id, ...args);
  const teacher = (method, ...args) => call('teacher', method, started.id, ...args);
  const read = uid => call(uid, 'submission', started.id);
  const draft = (await read('student')).draft;
  const answer = command({ answer: 'My first attempt', expectedRevision: draft.revision, step: 'review' });
  const edited = await student('draftSubmission', answer);
  await assert.rejects(student('draftSubmission', { ...answer, commandId: randomUUID() }), conflict);
  for (const uid of ['peer', 'teacher', 'other']) await assert.rejects(read(uid), denied);
  const submit = command({ expectedRevision: edited.revision });
  const submitted = await student('submit', submit);
  assert.equal(submitted.state, 'submitted');
  assert.deepEqual(await student('submit', submit), submitted);
  const firstInbox = await inbox.inbox(request('teacher'), {});
  assert.equal(firstInbox.items.length, 1);
  const noticeId = firstInbox.items[0].id;
  assert.equal(firstInbox.unread, 1);
  assert.doesNotMatch(JSON.stringify(firstInbox), /My first attempt/);
  assert.equal((await inbox.inbox(request('other'), {})).items.length, 0);
  await assert.rejects(inbox.read(request('other'), noticeId, command()), denied);
  const mark = command(), marked = await inbox.read(request('teacher'), noticeId, mark);
  assert.deepEqual(await secondInbox.read(request('teacher'), noticeId, mark), marked);
  assert.equal((await secondInbox.summary(request('teacher'))).unread, 0);
  const bookmark = command({ expectedRevision: 0, position: { filter: 'all', after: noticeId, scrollTop: 45 } });
  await inbox.position(request('teacher'), bookmark);
  assert.deepEqual((await secondInbox.inbox(request('teacher'), {})).saved.position, bookmark.position);
  for (const uid of ['peer', 'other']) await assert.rejects(read(uid), denied);
  const received = await read('teacher');
  assert.equal(received.draft, null);
  assert.equal(received.history[0].answer, answer.answer);
  const feedback = command({ feedback: 'Use the impulse relation.', points: 6, submissionRevision: submitted.revision, expectedRevision: 0 });
  await assert.rejects(student('draftReview', feedback), denied);
  await assert.rejects(call('other', 'draftReview', started.id, feedback), denied);
  const review = await teacher('draftReview', feedback);
  const waiting = await read('student');
  assert.equal(waiting.reviewDraft, null);
  assert.equal(waiting.history[0].review, null);
  const release = command({ submissionRevision: submitted.revision, expectedRevision: review.revision });
  assert.equal((await teacher('returnWork', release)).state, 'returned');
  const returned = await read('student');
  assert.equal(returned.history[0].review.feedback, feedback.feedback);
  assert.equal(returned.history[0].review.points, null);
  assert.equal(returned.draft.step, 'revise');
  const study = await student('study', {});
  assert.equal(study.assignmentId, assignment.id);
  assert.equal(study.assignmentVersion, returned.history[0].assignmentVersion);
  assert.equal(study.questions[0].prompt, rehearsal.prompt);
  assert.equal(study.questions[0].answerIndex, undefined);
  assert.equal(study.result, null);
  for (const uid of ['peer', 'teacher']) await assert.rejects(call(uid, 'study', started.id, {}), denied);
  const selection = await student('saveStudy', command({
    assignmentVersion: study.assignmentVersion, expectedRevision: study.draft.revision,
    mode: 'practice', question: 'Private question', choice: 0, position: 0,
  }));
  const check = command({ expectedRevision: selection.revision, assignmentVersion: study.assignmentVersion,
    position: 0, round: study.draft.round });
  const attempt = await student('answerStudy', check);
  assert.deepEqual(await student('answerStudy', check), attempt);
  const checked = await student('study', { assignmentVersion: String(study.assignmentVersion) });
  assert.equal(checked.result.correct, true);
  assert.equal(checked.attempts.length, 1);
  assert.equal(checked.result.explanation, rehearsal.explanation);
  assert.equal(checked.draft.question, 'Private question');
  assert.doesNotMatch(JSON.stringify(await read('teacher')), /Private question/);
  assert.equal((await read('student')).draft.revision, returned.draft.revision);
  const revision = await student('draftSubmission', command({
    answer: 'The external impulse is zero.', expectedRevision: returned.draft.revision, step: 'review',
  }));
  const revised = await student('submit', command({ expectedRevision: revision.revision }));
  await assert.rejects(teacher('finalize', command({ submissionRevision: submitted.revision, expectedRevision: review.revision })), conflict);
  const final = await teacher('draftReview', command({
    feedback: 'Correct', points: 10, submissionRevision: revised.revision, expectedRevision: 0,
  }));
  await teacher('finalize', command({ submissionRevision: revised.revision, expectedRevision: final.revision }));
  const graded = await read('student');
  assert.equal(graded.submission.state, 'graded');
  assert.equal(graded.history[0].review.points, 10);
  assert.equal(graded.history[1].review.decision, 'returned');
  await assert.rejects(call('other', 'revoke', id, enrollment.enrollmentId, command()), denied);
  await call('teacher', 'revoke', id, enrollment.enrollmentId, command());
  for (const query of [{}, { filter: 'unread' }, { after: noticeId }]) {
    const closed = await secondInbox.inbox(request('teacher'), query);
    assert.deepEqual(closed.items, []);
    assert.equal(closed.unread, 0);
    assert.equal(closed.through, null);
    assert.equal(closed.page.after, null);
    assert.equal(closed.saved.revision, 1);
    assert.deepEqual(closed.saved.position, { filter: 'all', after: null, scrollTop: 0 });
    assert.ok(!JSON.stringify(closed).includes(noticeId));
  }
  await assert.rejects(secondInbox.read(request('teacher'), noticeId, mark), denied);
  await assert.rejects(secondInbox.position(request('teacher'), bookmark), denied);
  for (const uid of ['student', 'teacher']) await assert.rejects(read(uid), denied);
  await assert.rejects(student('submit', submit), denied);
  await assert.rejects(student('study', {}), denied);
  await assert.rejects(call('student', 'assignment', assignment.id), denied);
  assert.equal((await call('peer', 'assignment', assignment.id)).published.title, 'Momentum');
});

test('disabled and replaced classroom codes cannot enroll a new learner', async () => {
  const { id } = await call('teacher', 'create', newClass());
  const read = async () => (await call('teacher', 'detail', id, {})).classroom;
  const first = await read();
  const disable = command({ action: 'disable', expectedRevision: first.codeRevision });
  await assert.rejects(call('other', 'changeCode', id, disable), denied);
  const disabled = await call('teacher', 'changeCode', id, disable);
  assert.equal((await read()).joinCode, null);
  const join = code => call('student', 'join', command({ code }));
  await assert.rejects(join(first.joinCode), denied);
  await call('teacher', 'changeCode', id, command({ action: 'enable', expectedRevision: disabled.revision }));
  const next = await read();
  assert.notEqual(next.joinCode, first.joinCode);
  await assert.rejects(join(first.joinCode), denied);
  assert.equal((await join(next.joinCode)).state, 'pending');
});
