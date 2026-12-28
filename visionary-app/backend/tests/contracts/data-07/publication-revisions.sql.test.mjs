import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../data-02/postgres-fixture.cjs';

const { req, backend, stagingDatabase } = fixture;
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations, registerMigration } = req('./dist/src/data/migration-registry.js');

test('upgrading a library preserves its old publication and requires explicit adoption of its edition', async () => {
  const f = await stagingDatabase();
  try {
    const migrations = canonicalMigrations(backend);
    await new MigrationRunner(f.store(), migrations.filter(m => m.version <= 11)).applyAll();
    const node = { publicId: 'node-1', revision: 7, publication: 'published', rights: { visibility: 'public' }, source: { approval: 'released' } };
    const legacy = { publicationId: 'pub-1', nodeKey: node.publicId, state: 'released', revision: 1 };
    await f.db.$executeRawUnsafe('INSERT INTO library_content_nodes(id, record) VALUES ($1, $2::jsonb)', node.publicId, JSON.stringify(node));
    await f.db.$executeRawUnsafe('INSERT INTO library_publications(id, record) VALUES ($1, $2::jsonb)', legacy.publicationId, JSON.stringify(legacy));
    const runner = new MigrationRunner(f.store(), migrations);
    await runner.applyAll();
    await runner.applyAll();
    assert.deepEqual(await f.db.$queryRawUnsafe('SELECT record FROM library_publications'), [{ record: legacy }]);
    for (const table of ['library_catalog_releases', 'library_publication_heads', 'library_publication_commands']) {
      assert.deepEqual(await f.db.$queryRawUnsafe('SELECT * FROM ' + table), []);
    }
    const archive = record => f.db.$executeRawUnsafe('INSERT INTO library_catalog_releases(content_id, revision, record) VALUES ($1,$2,$3::jsonb)',
      node.publicId, node.revision, JSON.stringify(record));
    await assert.rejects(archive({ ...node, rights: { visibility: 'private' } }));
    await assert.rejects(archive({ ...node, revision: 8 }));
    await archive(node);
    await assert.rejects(archive(node));
    const head = 'INSERT INTO library_publication_heads(node_key, owner_uid, revision, publication_id) VALUES ($1,$2,$3,$4)';
    await assert.rejects(f.db.$executeRawUnsafe(head, node.publicId, 'owner', 0, legacy.publicationId));
    await f.db.$executeRawUnsafe(head, node.publicId, 'owner', 1, legacy.publicationId);
    await assert.rejects(f.db.$executeRawUnsafe(head, node.publicId, 'owner', 2, null));
    await f.db.$executeRawUnsafe('UPDATE library_publication_heads SET revision=2, publication_id=NULL WHERE node_key=$1', node.publicId);
    assert.deepEqual(await f.db.$queryRawUnsafe('SELECT revision, publication_id FROM library_publication_heads'),
      [{ revision: 2n, publication_id: null }]);
    const receipt = (actor, response) => f.db.$executeRawUnsafe('INSERT INTO library_publication_commands VALUES ($1,$2,$3,$4,$5::jsonb)',
      actor, 'command-1', 'a'.repeat(64), legacy.publicationId, JSON.stringify(response));
    await assert.rejects(receipt('owner', { publicationId: 'other' }));
    await receipt('owner', legacy);
    await assert.rejects(receipt('owner', legacy));
    await receipt('reviewer', legacy);
    await assert.rejects(f.runtime.$queryRawUnsafe('SELECT * FROM library_publication_commands'));
  } finally { await f.close(); }
});

test('a populated workspace can add the reviewed empty library tables while retaining its records', async () => {
  const f = await stagingDatabase();
  try {
    const all = canonicalMigrations(backend);
    await new MigrationRunner(f.store(), all.slice(0, 9)).applyAll();
    await f.db.person.create({ data: { uid: 'returning-learner' } });
    const ws = await f.db.workspace.create({ data: { uid: 'returning-learner', name: 'Existing workspace', slug: 'existing' } });
    const before = await f.db.$queryRawUnsafe('SELECT * FROM "_visionary_migrations" ORDER BY sequence');
    const changed = registerMigration({ ...all[9], statements: [...all[9].statements, 'CREATE TABLE unreviewed(id text)'] });
    await assert.rejects(new MigrationRunner(f.store(), [...all.slice(0,9), changed]).applyAll(), /NON_EMPTY_STAGING_DENIED/);
    const runner = new MigrationRunner(f.store(), all);
    assert.equal((await runner.applyAll()).applied, all.length - before.length);
    assert.equal((await runner.verify()).consistent, true);
    assert.deepEqual(await f.db.workspace.findUnique({where:{id:ws.id}}), ws);
    assert.deepEqual(await f.db.$queryRawUnsafe('SELECT * FROM "_visionary_migrations" WHERE version<=9 ORDER BY sequence'), before);
    assert.deepEqual(await f.db.$queryRawUnsafe('SELECT * FROM library_publication_heads'), []);
    assert.deepEqual(await f.db.$queryRawUnsafe('SELECT * FROM library_topic_readings'), []);
  } finally { await f.close(); }
});

test('the ordering migration refuses to rewrite a retained library manifest', async () => {
  const f = await stagingDatabase();
  try {
    const all = canonicalMigrations(backend);
    await new MigrationRunner(f.store(), all.slice(0,10)).applyAll();
    await f.db.$executeRawUnsafe("INSERT INTO library_content_nodes VALUES ('root','{\"publicId\":\"root\"}'::jsonb)");
    await f.db.$executeRawUnsafe("INSERT INTO library_publications VALUES ('book','{\"publicationId\":\"book\"}'::jsonb)");
    await f.db.$executeRawUnsafe("INSERT INTO library_entries VALUES ('book',$1,'stage',NULL,'stage','Fixture','root')", 'a'.repeat(64));
    await assert.rejects(new MigrationRunner(f.store(), all).applyAll(), /NON_EMPTY_STAGING_DENIED/);
    assert.deepEqual(await f.db.$queryRawUnsafe('SELECT title FROM library_entries'), [{title:'Fixture'}]);
    assert.equal((await new MigrationRunner(f.store(), all.slice(0,10)).verify()).consistent, true);
  } finally { await f.close(); }
});

test('runtime read access to private publisher receipts aborts the schema change', async () => {
  const f = await stagingDatabase();
  try {
    const all = canonicalMigrations(backend);
    await new MigrationRunner(f.store(), all.slice(0,11)).applyAll();
    await f.db.$executeRawUnsafe('ALTER DEFAULT PRIVILEGES IN SCHEMA "' + f.schema + '" GRANT SELECT ON TABLES TO "' + f.runtimeRole + '"');
    await assert.rejects(new MigrationRunner(f.store(), all).applyAll(), /LIBRARY_RUNTIME_GRANTS_DENIED/);
    assert.deepEqual(await f.db.$queryRawUnsafe("SELECT to_regclass('library_publication_commands')::text AS name"), [{name:null}]);
    assert.equal((await new MigrationRunner(f.store(), all.slice(0,11)).verify()).consistent, true);
  } finally { await f.close(); }
});
