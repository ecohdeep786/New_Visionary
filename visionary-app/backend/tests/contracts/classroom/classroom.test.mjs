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
const { ClassroomController } = req('./dist/src/classroom/classroom.controller.js');

const command = (fields = {}) => ({ version: 1, commandId: randomUUID(), ...fields });
const origin = 'http://localhost:5197';
const csrf = 'a'.repeat(64);
const denied = error => error.getStatus?.() === 404;
const conflict = error => error.getStatus?.() === 409;
const profiles = {
  teacher: { identity: 'teacher' }, other: { identity: 'teacher' },
  student: { identity: 'student' }, peer: { identity: 'student' },
  minor: { identity: 'student', age_band: 'minor', admission: { status: 'admitted', classification: 'minor' } },
  pending: { identity: 'student', age_band: 'minor', admission: { status: 'pending', classification: 'minor' } },
  incorrect: { identity: 'student', age_band: 'minor', admission: { status: 'admitted', classification: 'adult' } },
  young: { identity: 'teacher', age_band: 'minor', admission: { status: 'admitted', classification: 'minor' } },
  incomplete: { identity: 'teacher', onboarding_complete: false },
};
const workspaces = new Map();
let f, connection, controller;

// Only account lookup and rate limiting are synthetic. The controller applies the
// real request guards, role mapping, input validators, grants and service queries.
function request(uid, headers = {}) {
  const values = { Origin: origin, 'X-CSRF-Token': csrf, 'X-Visionary-Account': uid, ...headers };
  return { cookies: { 'visionary-session': uid, 'visionary-csrf': csrf }, get: key => values[key] };
}
const call = (uid, method, ...args) => controller[method](request(uid), workspaces.get(uid), ...args);
const newClass = () => command({ name: 'Mechanics', subject: 'Physics' });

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
  const sql = readFileSync(new URL('../../../../infrastructure/gcp/classroom/grants.sql', import.meta.url), 'utf8')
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
  Object.assign(process.env, {
    NODE_ENV: 'test', FIREBASE_PROJECT_ID: 'demo-visionary-kan42', FIREBASE_PROJECT_KIND: 'emulator',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080', FIRESTORE_DATABASE_ID: '(default)',
    DATA_OVERVIEW_ENABLED: 'true', DATA_OVERVIEW_TEST_ENABLED: 'true', DATA_WORKSPACE_DATABASE_MODE: 'synthetic',
    DATA_WORKSPACE_ENVIRONMENT_ID: 'classroom-test', DATA_WORKSPACE_RUNTIME_URL: f.config.runtimeUrl + '&pool_timeout=5&connect_timeout=5',
    DATA_WORKSPACE_RUNTIME_ROLE: f.runtimeRole, DATA_WORKSPACE_SCHEMA: f.schema,
    AUTH_PUBLIC_ORIGIN: origin, DATA_CLASSROOM_ENABLED: 'true', DATA_NOTIFICATIONS_ENABLED: 'false',
  });
  const config = new ConfigService();
  connection = new WorkspaceRuntimeConnection(config);
  const db = new ClassroomDatabase(connection);
  await db.transaction(verifyClassroomAccess);
  const accounts = {
    authenticate: async uid => { assert.ok(Object.hasOwn(profiles, uid)); return { uid }; },
    me: async uid => ({ full_name: uid, onboarding_complete: true, age_band: 'adult', ...profiles[uid] }),
    rateLimit: async () => {},
  };
  controller = new ClassroomController(accounts, config, new ClassroomService(db), new ClassworkService(db, config));
});
after(async () => {
  await connection?.onModuleDestroy();
  await f?.close();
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
  await assert.rejects(call('other', 'approveJoinRequests', id, command()), denied);
  assert.equal((await call('teacher', 'joinRequests', id, {})).items.length, 1);
  assert.equal((await call('teacher', 'approveJoinRequests', id, command())).approved, 1);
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

test('assignment, private draft, submission, review, return, revision, grade and revocation stay scoped', async () => {
  const create = newClass();
  const { id } = await call('teacher', 'create', create);
  assert.equal((await call('teacher', 'create', create)).id, id);
  const { classroom } = await call('teacher', 'detail', id, {});
  for (const uid of ['student', 'peer']) await call(uid, 'join', command({ code: classroom.joinCode }));
  assert.equal((await call('teacher', 'approveJoinRequests', id, command())).approved, 2);
  const enrollment = (await call('teacher', 'roster', id, {})).items.find(row => row.name === 'student');
  await assert.rejects(call('student', 'roster', id, {}), denied);
  const assignment = await call('teacher', 'createAssignment', id, command({
    title: 'Momentum', instructions: 'Explain conservation of momentum.', maxPoints: 10,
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
  for (const uid of ['student', 'teacher']) await assert.rejects(read(uid), denied);
  await assert.rejects(student('submit', submit), denied);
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
