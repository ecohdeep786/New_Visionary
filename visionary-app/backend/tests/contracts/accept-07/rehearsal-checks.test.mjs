import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalUid, checkCopies, withRollbackProbe } from './rehearsal-checks.mjs';
import { backend, req } from './rehearsal-fixture.cjs';

const { canonicalMigrations, migrationChecksum, registerMigration } = req('./dist/src/data/migration-registry.js');

test('the disposable probe follows the complete reviewed registry, including future versions', () => {
  const reviewed = canonicalMigrations(backend);
  for (const migrations of [reviewed, [...reviewed, { version: reviewed.at(-1).version + 9 }]]) {
    const tail = migrations.at(-1).version;
    const plan = withRollbackProbe(migrations, 'accept07_synthetic', registerMigration);
    assert.deepEqual(plan.slice(0, -1), migrations);
    const last = plan.at(-1);
    assert.equal(last.version, tail + 1);
    assert.deepEqual(last.requires, [tail]);
    assert.equal(last.reversible, true);
    assert.equal(migrationChecksum(last), last.checksum);
    assert.equal(new Set(plan.map(m => m.version)).size, plan.length);
  }
});

const rows = ['a', 'b'].map(id => ({ id, email: id + '@synthetic.example', legacyOwnerEmail: id + '@synthetic.example', fullName: id }));
const people = rows.map(row => canonicalUid(row.email));
const sample = {
  persons: [...people].sort(),
  workspaces: rows.map(({ id }, i) => ({ id: 'ws_' + id, uid: people[i], name: id + ' — personal', slug: 'personal-' + id, isPersonal: true })),
  memberships: rows.map(({ id }, i) => ({ id: 'm_' + id, uid: people[i], workspaceId: 'ws_' + id, role: 'OWNER', source: 'legacy-migration' })),
};

test('canary and full copy check all three tables and produce a stable digest', () => {
  assert.match(checkCopies(sample, rows), /^[a-f0-9]{64}$/);
  assert.equal(checkCopies(sample, rows), checkCopies(structuredClone(sample), rows));
  const partial = Object.fromEntries(Object.entries(sample).map(([k,v]) => [k,v.slice(0,1)]));
  partial.persons = [people[0]];
  assert.match(checkCopies(partial, rows.slice(0, 1)), /^[a-f0-9]{64}$/);
  assert.throws(() => checkCopies(partial, rows));
});

test('a correct person count cannot conceal a wrong owner, duplicate, extra or missing row, role or altered workspace', () => {
  for (const change of [
    copy => { copy.persons[0] = copy.persons[1]; },
    copy => { copy.workspaces[0].uid = people[1]; },
    copy => { copy.workspaces[0].name = 'wrong'; },
    copy => { copy.workspaces[0].isPersonal = false; },
    copy => { copy.memberships[1].workspaceId = 'ws_a'; },
    copy => { copy.memberships[1].role = 'MEMBER'; },
    copy => { copy.memberships[1].source = 'unknown'; },
    copy => { copy.workspaces.push(copy.workspaces[0]); },
    copy => { copy.memberships.pop(); },
  ]) {
    const copy = structuredClone(sample);
    change(copy);
    assert.throws(() => checkCopies(copy, rows));
  }
  assert.throws(() => checkCopies(sample, [{ ...rows[0], legacyOwnerEmail: rows[1].email }, rows[1]]));
});
