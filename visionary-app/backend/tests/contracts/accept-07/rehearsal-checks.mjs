import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const digest = text => createHash('sha256').update(text).digest('hex');
export const canonicalUid = email => 'v' + digest('visionary-legacy-identity:' + email).slice(0, 40);

// Both the bounded canary and the complete copy must match the reviewed source,
// including every membership edge. The reader orders people by UID and the other tables by ID.
export function checkCopies(state, originals) {
  const expected = { persons: [], workspaces: [], memberships: [] };
  for (const row of originals) {
    assert.ok(row.email && row.email === row.legacyOwnerEmail, 'Legacy owner does not match the reviewed identity');
    const uid = canonicalUid(row.email);
    const workspaceId = 'ws_' + row.id;
    expected.persons.push(uid);
    expected.workspaces.push({ id: workspaceId, uid, name: row.fullName + ' — personal', slug: 'personal-' + row.id, isPersonal: true });
    expected.memberships.push({ id: 'm_' + row.id, uid, workspaceId, role: 'OWNER', source: 'legacy-migration' });
  }
  assert.equal(new Set(expected.persons).size, originals.length, 'The source would merge distinct identities');
  expected.persons.sort();
  // The synthetic IDs and UIDs use ASCII. Normalize ordering independently of the database collation.
  const actual = { ...state, persons: [...state.persons].sort() };
  assert.deepEqual(actual, expected, 'Canonical copy differs from the reviewed ownership mapping');
  return digest(JSON.stringify(expected));
}

export function withRollbackProbe(reviewed, schema, register) {
  const last = reviewed.at(-1)?.version;
  assert.ok(Number.isSafeInteger(last) && last > 0 && Number.isSafeInteger(last + 1));
  assert.match(schema, /^accept07_[a-z0-9_]+$/);
  const table = '"' + schema + '"."accept07_probe"';
  return [...reviewed, register({
    version: last + 1, name: 'accept07-reversible-probe', requires: [last], reversible: true,
    statements: ['CREATE TABLE ' + table + ' (id TEXT)'],
    down: ['DROP TABLE ' + table],
  })];
}
