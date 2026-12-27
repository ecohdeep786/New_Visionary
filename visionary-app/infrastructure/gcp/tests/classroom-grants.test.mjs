import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const grants = readFileSync(new URL('../classroom/grants.sql', import.meta.url), 'utf8')
  .replace(/--[^\n]*/g, '').split(';').map(sql => sql.trim());

test('assignment updates remain column scoped and Guide can check the audience without private work', () => {
  const sql = grants.filter(statement => /^GRANT\s+UPDATE\b/i.test(statement) && /\bproduct\.assignments\b/i.test(statement));
  assert.equal(sql.length, 1);
  const columns = sql[0].match(/^GRANT UPDATE \(([^)]+)\) ON product\.assignments TO WORKSPACE_ROLE$/i)[1].split(',');
  assert.ok(columns.includes('lifecycle_state') && columns.includes('lifecycle_revision'));
  assert.ok(!columns.includes('classroom_id') && !columns.includes('id'));
  const verifier = readFileSync(new URL('../../../backend/upstream/backend/src/classroom/classroom-database.ts', import.meta.url), 'utf8');
  assert.deepEqual([...verifier.matchAll(/\('assignments',\s*'([a-z_]+)'\)/g)].map(m => m[1]).sort(), columns.sort());
  const worker = readFileSync(new URL('../guide/ask-worker-classroom-grants.sql', import.meta.url), 'utf8');
  const reads = new Map([...worker.matchAll(/GRANT SELECT \(([^)]+)\)\s+ON product\.(\w+) TO GUIDE_WORKER_ROLE;/g)]
    .map(([, list, table]) => [table, list.split(/,\s*/).sort()]));
  assert.deepEqual(reads.get('assignments'), ['classroom_id', 'current_version', 'id', 'lifecycle_state', 'plan']);
  assert.ok(reads.get('classroom_enrollments').includes('status') && reads.get('classroom_enrollments').includes('id'));
  assert.ok(reads.get('classrooms').includes('archived'));
  assert.ok(reads.get('submissions').includes('current_revision'));
  assert.doesNotMatch(worker, /GRANT (UPDATE|INSERT|DELETE)|classwork_drafts|submission_revisions|review_drafts/i);
});

test('learner list refresh can sync the profile without changing enrollment ownership', () => {
  const updates = grants.filter(sql => /^GRANT\s+UPDATE\b/i.test(sql) && /\bclassroom_enrollments\b/i.test(sql));
  const columns = updates.flatMap(sql => {
    const match = sql.match(/^GRANT\s+UPDATE\s*\(([^)]+)\)\s+ON\s+product\.classroom_enrollments\s+TO\s+WORKSPACE_ROLE$/i);
    assert.ok(match, 'enrollment updates must be column-scoped');
    return match[1].split(',').map(name => name.trim());
  });
  assert.deepEqual(columns.sort(), ['joined_at', 'learner_name', 'learner_photo', 'revoked_at', 'status']);
  const verifier = readFileSync(new URL('../../../backend/upstream/backend/src/classroom/classroom-database.ts', import.meta.url), 'utf8');
  const checked = [...verifier.matchAll(/\('classroom_enrollments',\s*'([a-z_]+)'\)/g)].map(match => match[1]);
  assert.deepEqual(checked.sort(), columns, 'the readiness check and grants must enforce the same update scope');
});
