import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { auditLearningIndexes } from '../learning/firestore-indexes.mjs';

const manifest = JSON.parse(readFileSync(new URL('../../firebase/firestore.indexes.json', import.meta.url), 'utf8'));
const project = 'visionary-product-dev-174851';
const learning = manifest.indexes.filter(index => index.collectionGroup === 'learningSessions');
const list = rows => () => JSON.stringify(rows);

function remote(index, state = 'READY') {
  const { collectionGroup, queryScope, fields } = learning[index];
  return { name: `projects/${project}/databases/default/collectionGroups/${collectionGroup}/indexes/${index}`,
    queryScope, state, apiScope: 'ANY_API', fields: [...fields, { fieldPath: '__name__', order: fields.at(-1).order }] };
}

test('staging lists the named database and plans only the two missing Parent report indexes', () => {
  const calls = [];
  const audit = auditLearningIndexes('staging', (...call) => {
    calls.push(call);
    return JSON.stringify([remote(0), remote(1), remote(2), { ...remote(3), name: remote(3).name.replace('learningSessions', 'unrelated') }]);
  });
  assert.deepEqual(calls, [['gcloud', ['firestore', 'indexes', 'composite', 'list', '--project=' + project,
    '--database=default', '--format=json', '--quiet'], true]]);
  assert.equal(audit.ready, 3);
  assert.equal(audit.required, 5);
  assert.deepEqual(audit.indexes.map(index => index.state), ['READY', 'READY', 'READY', 'MISSING', 'MISSING']);
  assert.ok(audit.indexes.slice(0, 3).every(index => index.createCommand === undefined));
  const prefix = 'gcloud firestore indexes composite create --project=' + project +
    ' --database=default --collection-group=learningSessions --query-scope=collection --async' +
    ' --field-config=field-path=workspaceId,order=ascending --field-config=field-path=status,order=ascending';
  const date = ' --field-config=field-path=createdAt,order=ascending';
  assert.equal(audit.indexes[3].createCommand, prefix + date);
  assert.equal(audit.indexes[4].createCommand, prefix + ' --field-config=field-path=loop.phase,order=ascending' + date);
});

test('building and failed indexes are visible without duplicate creation commands', () => {
  const audit = auditLearningIndexes('staging', list([remote(0), remote(1), remote(2), remote(3, 'CREATING'), remote(4, 'NEEDS_REPAIR')]));
  assert.equal(audit.ready, 3);
  assert.deepEqual(audit.indexes.slice(3).map(index => index.state), ['CREATING', 'NEEDS_REPAIR']);
  assert.ok(audit.indexes.every(index => index.createCommand === undefined));
});

test('only matching fields, field order, document ID direction and Native collection scope satisfy readiness', () => {
  const reversed = remote(0);
  reversed.fields.at(-1).order = 'ASCENDING';
  const fieldOrder = remote(1);
  [fieldOrder.fields[1], fieldOrder.fields[2]] = [fieldOrder.fields[2], fieldOrder.fields[1]];
  const rows = [reversed, fieldOrder, { ...remote(2), queryScope: 'COLLECTION_GROUP' },
    { ...remote(3), apiScope: 'DATASTORE_MODE_API' }, remote(4)];
  const audit = auditLearningIndexes('staging', list(rows));
  assert.deepEqual(audit.indexes.map(index => index.state), ['MISSING', 'MISSING', 'MISSING', 'MISSING', 'READY']);
  rows.splice(0, rows.length, ...learning.map((_, index) => remote(index)));
  assert.equal(auditLearningIndexes('staging', list(rows)).ready, 5);
});

test('production commands target the explicit production project even for an empty inventory', () => {
  const audit = auditLearningIndexes('production', list([]));
  assert.equal(audit.ready, 0);
  assert.equal(audit.database, 'default');
  assert.ok(audit.indexes.every(index => index.createCommand.includes('--project=visionary-research --database=default')));
});

test('failed, malformed and foreign inventories cannot produce a plan', () => {
  assert.throws(() => auditLearningIndexes(), /Select staging or production/);
  assert.throws(() => auditLearningIndexes('staging', () => { throw Error('provider diagnostics'); }),
    /Could not list composite indexes/);
  assert.throws(() => auditLearningIndexes('staging', list({})), /inventory is invalid/);
  assert.throws(() => auditLearningIndexes('production', list([remote(0)])), /outside the selected project and database/);
  const foreignDatabase = { ...remote(0), name: remote(0).name.replace('/default/', '/(default)/') };
  assert.throws(() => auditLearningIndexes('staging', list([foreignDatabase])), /outside the selected project and database/);
});
