import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const grants = readFileSync(new URL('../classroom/grants.sql', import.meta.url), 'utf8')
  .replace(/--[^\n]*/g, '').split(';').map(sql => sql.trim());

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
