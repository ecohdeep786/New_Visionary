import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';

const req = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { Prisma } = req('@prisma/client');
const { RequestMethod } = req('@nestjs/common');
const { HEADERS_METADATA, METHOD_METADATA, PATH_METADATA } = req('@nestjs/common/constants');
const { ClassroomController } = req('./dist/src/classroom/classroom.controller.js');
const { ClassworkService } = req('./dist/src/classroom/classwork.service.js');
const teacher = { uid: 'teacher', workspaceId: 'school', role: 'teacher' };
const learner = { uid: 'student', workspaceId: 'personal', role: 'learner' };
const classroomId = randomUUID(), assignmentId = randomUUID(), submissionId = randomUUID();
const status = code => error => error.getStatus?.() === code;
const request = actor => ({ cookies: { 'visionary-session': actor.uid }, get: key => key === 'X-Visionary-Account' ? actor.uid : null });

// Keep the real controller, role checks, scope locks and response shaping. Supply
// synthetic account and query results without opening a database or a listener.
function fixture(count) {
  const access = { active: true, allowed: true, visible: true };
  const room = { id: classroomId, teacher_uid: teacher.uid, workspace_id: teacher.workspaceId, created_at: new Date(0) };
  const submission = { id: submissionId, classroom_id: classroomId, assignment_id: assignmentId, assignment_version: 1,
    learner_uid: learner.uid, learner_workspace_id: learner.workspaceId, current_revision: count, state: 'graded' };
  const rows = Array.from({ length: count }, (_, index) => {
    const revision = count - index;
    return { revision_no: revision, assignment_version: 1, submitted_at: new Date(revision * 1000),
      answer: 'Attempt ' + revision, responses: [], max_points: 10, rubric: [], rubric_scores: [],
      decision: index ? 'returned' : 'graded', points: index ? null : 10,
      feedback: 'Note ' + revision, released_at: new Date(revision * 1000 + 500) };
  });
  const tx = {
    async $queryRaw(strings, ...params) {
      const query = Prisma.sql(strings, ...params);
      const sql = query.sql.replace(/\s+/g, ' ').trim();
      if (sql.includes(' AS allowed')) return [{ allowed: access.allowed }];
      if (sql.includes(' FROM persons p')) return [teacher, learner];
      if (sql.includes(' FROM workspaces ')) return [teacher, learner].map(({ uid, workspaceId }) => ({ uid, id: workspaceId }));
      if (sql.includes(' FROM workspace_memberships ')) return [];
      if (sql.includes(' FROM classrooms ')) return [room];
      if (sql.includes(' FROM submissions WHERE')) return query.values[0] === submissionId ? [submission] : [];
      if (sql.includes(' AS mark ')) return [];
      if (sql.includes(' FROM assignments a ')) {
        if (!access.visible && sql.includes(' FROM classroom_enrollments ')) return [];
        return [{ id: assignmentId, classroom_id: classroomId, current_version: 2, released: true,
          lifecycle_state: 'archived', lifecycle_revision: 4 }];
      }
      if (sql.includes(' FROM classroom_enrollments ')) return access.active ? [{ id: 'enrollment', learner_name: 'Student' }] : [];
      if (sql.includes(' FROM assignment_versions WHERE')) return [{ assignment_id: assignmentId, version_no: 1,
        published_at: new Date(0), details: {}, checks: [], rubric: [], curriculum_link: null }];
      if (sql.includes(' FROM submission_revisions r ')) {
        assert.match(sql, /LEFT JOIN submission_reviews v ON v.submission_id=r.submission_id AND v.submission_revision=r.revision_no/);
        assert.doesNotMatch(sql, /draft/);
        assert.match(sql, /WHERE r.submission_id=\?::uuid/);
        const [id, maximum] = query.values;
        const limit = sql.match(/ORDER BY r\.revision_no DESC LIMIT (\d+|\?)/)?.[1];
        const size = limit === '?' ? query.values.at(-1) : Number(limit);
        assert.ok(size > 0 && size <= 11);
        if (id !== submissionId) return [];
        const upper = /r\.revision_no\s*<=\s*\?/.test(sql) ? maximum : count;
        return rows.filter(item => item.revision_no <= upper).slice(0, size);
      }
      throw Error('Unexpected read ' + sql);
    },
  };
  const accounts = { authenticate: async uid => ({ uid }), rateLimit: async () => {},
    me: async uid => ({ identity: uid.startsWith('teacher') ? 'teacher' : 'student', onboarding_complete: true, age_band: 'adult' }) };
  const config = { get: key => ({ AUTH_PUBLIC_ORIGIN: 'http://localhost:5197', DATA_CLASSROOM_ENABLED: 'true' })[key] };
  const work = new ClassworkService({ transaction: perform => perform(tx) }, config);
  const controller = new ClassroomController(accounts, config, undefined, work);
  const read = actor => controller.submission(request(actor), actor.workspaceId, submissionId);
  const page = (actor, query, id = submissionId) => controller.submissionHistory(request(actor), actor.workspaceId, id, query);
  return { access, read, page, rows, submission };
}

test('the latest ten submissions stay compatible and an eleventh preserves the original feedback for either role', async () => {
  const ten = await fixture(10).read(learner);
  assert.equal(ten.history.length, 10);
  assert.ok(!Object.hasOwn(ten, 'historyBeforeRevision'));
  const { read, page } = fixture(11);
  for (const actor of [learner, teacher]) {
    const latest = await read(actor);
    assert.deepEqual(latest.history.map(row => row.revision), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    assert.equal(latest.history[0].review.points, 10);
    assert.equal(latest.historyBeforeRevision, 2);
    const first = await page(actor, { beforeRevision: '2', currentRevision: '11' });
    assert.deepEqual(first, {
      version: 1, ...actor, classroomId, assignmentId, assignmentVersion: 1, submissionId, currentRevision: 11,
      history: [{ revision: 1, assignmentVersion: 1, answer: 'Attempt 1', submittedAt: '1970-01-01T00:00:01.000Z',
        review: { decision: 'returned', feedback: 'Note 1', points: null, maxPoints: 10,
          releasedAt: '1970-01-01T00:00:01.500Z', rubricScores: [] } }],
    });
  }
});

test('21 attempts have two exclusive cursors and no duplicates, even on retry', async () => {
  const { read, page } = fixture(21);
  const latest = await read(learner);
  assert.equal(latest.historyBeforeRevision, 12);
  const query = { beforeRevision: '12', currentRevision: '21' };
  const middle = await page(learner, query);
  assert.equal(middle.historyBeforeRevision, 2);
  assert.deepEqual(await page(learner, query), middle);
  const oldest = await page(learner, { beforeRevision: '2', currentRevision: '21' });
  assert.ok(!Object.hasOwn(oldest, 'historyBeforeRevision'));
  assert.deepEqual([...latest.history, ...middle.history, ...oldest.history].map(item => item.revision),
    [21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
});

test('the no-store GET rejects malformed, duplicate, missing or impossible cursor values', async () => {
  const method = ClassroomController.prototype.submissionHistory;
  assert.equal(typeof method, 'function');
  assert.equal(Reflect.getMetadata(PATH_METADATA, method), 'submissions/:submissionId/history');
  assert.equal(Reflect.getMetadata(METHOD_METADATA, method), RequestMethod.GET);
  assert.ok(Reflect.getMetadata(HEADERS_METADATA, method).some(h => h.name === 'Cache-Control' && h.value === 'no-store'));
  const { page } = fixture(11);
  const valid = { beforeRevision: '2', currentRevision: '11' };
  for (const value of [undefined, null, 2, '0', '-1', '01', '2.0', '3e0', ' 2', '2147483648', ['2', '3']]) {
    await assert.rejects(page(learner, { ...valid, beforeRevision: value }), status(400));
    await assert.rejects(page(learner, { ...valid, currentRevision: value }), status(400));
  }
  for (const query of [{}, { beforeRevision: '2' }, { currentRevision: '11' }, { ...valid, beforeRevision: '1' },
    { ...valid, beforeRevision: '12' }, { ...valid, includeDrafts: '1' }]) {
    await assert.rejects(page(learner, query), status(400));
  }
  await assert.rejects(page(learner, valid, 'invalid'), status(400));
});

test('every page rechecks current authority before exposing a changed revision', async () => {
  const { access, page, read, submission } = fixture(11);
  const query = { beforeRevision: '2', currentRevision: '11' };
  await read(learner);
  await read(teacher);
  for (const actor of [{ ...learner, uid: 'peer' }, { ...teacher, uid: 'teacher2' },
    { ...learner, workspaceId: 'other' }, { ...teacher, workspaceId: 'other' }]) {
    await assert.rejects(page(actor, query), status(404));
  }
  await assert.rejects(page(learner, query, randomUUID()), status(404));
  access.visible = false;
  await assert.rejects(page(learner, query), status(404));
  access.visible = true;
  access.allowed = false;
  await assert.rejects(page(teacher, query), status(404));
  access.allowed = true;
  submission.current_revision = 12;
  await assert.rejects(page(learner, query), error => status(409)(error) && error.getResponse().code === 'revision_conflict');
  access.active = false;
  for (const actor of [teacher, learner]) await assert.rejects(page(actor, query), status(404));
});

test('incomplete or inconsistent history never looks like a valid earlier page', async () => {
  for (const change of [rows => rows.splice(13, 1), rows => { rows[13] = rows[12]; },
    rows => { rows[13].assignment_version = 2; }]) {
    const { page, rows } = fixture(21);
    change(rows);
    await assert.rejects(page(learner, { beforeRevision: '12', currentRevision: '21' }), status(404));
  }
});
