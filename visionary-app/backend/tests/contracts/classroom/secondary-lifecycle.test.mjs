import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const req = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { Prisma } = req('@prisma/client');
const { ClassroomHomeService } = req('./dist/src/classroom/classroom-home.service.js');
const { ClassroomGradebookService } = req('./dist/src/classroom/classroom-gradebook.service.js');
const { previewDeviceClasswork } = req('./dist/src/migration/device-classwork-transfer.js');
const { classworkGuideContext, visibleGuideContext } = req('./dist/src/guide/classwork-guide-source.js');

const learner = { uid: 'learner', role: 'learner', workspaceId: 'home' };
const teacher = { uid: 'teacher', role: 'teacher', workspaceId: 'school' };
const id = '75bb6379-36f7-4a06-bc52-2fd211c1575c';
const normalize = sql => sql.replace(/\s+/g, ' ').trim();

// Inspect the actual bound SQL at the transaction boundary, without a database.
// Headline filters must apply before ordering, counting or limiting the result.
function capture(actor) {
  const statements = [];
  const tx = {
    async $queryRaw(parts, ...values) {
      const sql = normalize(Prisma.sql(parts, ...values).sql);
      statements.push(sql);
      if (sql.startsWith('SELECT p.uid FROM persons') || sql.startsWith('SELECT uid FROM workspaces')) return [actor];
      if (sql.endsWith('AS allowed')) return [{ allowed: true }];
      if (sql.includes('AS "activeClasses"')) return [{ activeClasses: 1 }];
      return [];
    },
  };
  const query = fragment => {
    const matches = statements.filter(sql => sql.includes(fragment));
    assert.equal(matches.length, 1, fragment);
    return matches[0];
  };
  return { tx, db: { transaction: run => run(tx) }, query };
}

function audience(sql) {
  assert.match(sql, /e\.status='active'/);
  assert.match(sql, /e\.revoked_at IS NULL/);
  assert.match(sql, /releaseAt.*<= statement_timestamp\(\)/);
  assert.match(sql, /jsonb_exists\(a\.plan->'recipients',e\.id::text\)/);
}
const open = /a\.lifecycle_state\s*=\s*'open'/;

test('Home never resumes closed drafts or queues closed work as due', async () => {
  const { db, query } = capture(learner);
  await new ClassroomHomeService(db).read(learner);
  const resume = query("'CLASSWORK' AS kind");
  assert.match(resume, /JOIN assignments a ON a\.id=s\.assignment_id/);
  for (const sql of [resume, query("'CLASSROOM_ASSIGNMENT' AS kind")]) {
    audience(sql);
    assert.match(sql.split('ORDER BY')[0], open);
    assert.match(sql, /m\.status='excused'/);
  }
});

test('teacher Home suppresses inactive editing targets and keeps submitted reviews', async () => {
  const { db, query } = capture(teacher);
  await new ClassroomHomeService(db).read(teacher);
  const [edit, review] = query("'CLASSROOM_PREPARATION' AS kind").split('UNION ALL');
  assert.match(edit, open);
  assert.doesNotMatch(review, /lifecycle_state/);
  assert.doesNotMatch(query('AS "pendingReviews"'), /lifecycle_state/);
});

test('device transfer never proposes closed or archived assignments for writing a response', async () => {
  const { tx, query } = capture(learner);
  await previewDeviceClasswork(tx, learner, [id]);
  const sql = query('AS writable');
  audience(sql);
  assert.match(sql.slice(sql.lastIndexOf('WHERE a.id IN')), open);
  assert.match(sql, /s\.learner_workspace_id=e\.learner_workspace_id/);
});

test('Guide, its workers and discovery require a visible release, while Home only resumes open work', async () => {
  const { tx, query } = capture(learner);
  assert.equal(await classworkGuideContext(tx, learner, id, '3'), null);
  const direct = query('AS "activeVersion"');
  const discover = normalize(visibleGuideContext(learner, true).sql);
  const resume = normalize(visibleGuideContext(learner, true, true).sql);
  for (const sql of [direct, discover, resume]) {
    assert.match(sql, /JOIN assignments a ON a\.id=s\.assignment_id/);
    audience(sql);
    assert.match(sql, /a\.lifecycle_state/);
    assert.match(sql, /current_revision\s*>\s*0/);
    assert.match(sql, /v\.version_no<=s\.assignment_version/);
  }
  assert.doesNotMatch(direct, open);
  assert.doesNotMatch(discover, open);
  assert.match(resume, open);
});

test('archiving preserves teacher oversight of unsubmitted work for the released audience', async t => {
  const scope = req('./dist/src/classroom/classroom-scope.js');
  t.mock.method(scope, 'scopedAssignment', async () => ({ assignment: { lifecycle_state: 'archived' } }));
  const { db, query } = capture(teacher);
  await new ClassroomGradebookService(db).outstanding(teacher, id, null);
  const sql = query('AS "enrollmentId"');
  audience(sql);
  assert.doesNotMatch(sql, /lifecycle_state/);
  assert.match(sql, /NOT EXISTS \(SELECT 1 FROM submissions s .*s\.current_revision>0/);
});
