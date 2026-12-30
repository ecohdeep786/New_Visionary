// KAN-36. Read physical relationships in the current disposable domain schema.
// Compare database column names in key order, including mapped composite keys.
import assert from 'node:assert/strict';

const table = model => model.dbName ?? model.name;
function columns(model, names) {
  return names.map(name => {
    const field = model.fields.find(f => f.name === name);
    assert.ok(field, model.name + '.' + name);
    return field.dbName ?? field.name;
  }).join(',');
}

export async function inspectDomain(query, models) {
  const relations = await query(`SELECT child.relname::text AS child, parent.relname::text AS parent,
    target.nspname = current_schema() AS local_target, fk.convalidated AS validated,
    array_to_string(ARRAY(SELECT attname FROM unnest(fk.conkey) WITH ORDINALITY AS k(id,n)
      JOIN pg_attribute ON attrelid = fk.conrelid AND attnum = k.id ORDER BY k.n), ',') AS fields,
    array_to_string(ARRAY(SELECT attname FROM unnest(fk.confkey) WITH ORDINALITY AS k(id,n)
      JOIN pg_attribute ON attrelid = fk.confrelid AND attnum = k.id ORDER BY k.n), ',') AS refs,
    EXISTS (SELECT FROM pg_index i WHERE i.indrelid = fk.conrelid AND i.indisvalid AND i.indisready
      AND i.indpred IS NULL AND i.indnkeyatts >= cardinality(fk.conkey)
      AND (i.indkey::smallint[])[0:cardinality(fk.conkey)-1] @> fk.conkey) AS indexed
    FROM pg_constraint fk JOIN pg_class child ON child.oid = fk.conrelid
    JOIN pg_class parent ON parent.oid = fk.confrelid JOIN pg_namespace target ON target.oid = parent.relnamespace
    WHERE fk.connamespace = current_schema()::regnamespace AND fk.contype = 'f'`);
  const tables = new Set((await query(`SELECT tablename::text FROM pg_tables
    WHERE schemaname = current_schema() AND left(tablename,11) <> '_visionary_'`)).map(row => row.tablename));
  const domain = models.filter(m => tables.has(table(m)));
  assert.deepEqual(domain.map(table).sort(), [...tables].sort(), 'Unmodeled domain table');
  for (const required of ['Person', 'Workspace', 'WorkspaceMembership', 'ConsentGrant',
    'LibraryEntry', 'WorkspaceItem', 'CommandResult', 'OutboxEvent']) {
    assert.ok(domain.some(m => m.name === required), 'Missing domain model ' + required);
  }
  const uid = domain.find(m => m.name === 'Person').fields.find(f => f.isId);
  assert.equal(uid?.name, 'uid');
  assert.ok(!domain.some(m => m.name === 'User'), 'The legacy User cannot own domain state');
  const expected = [];
  for (const model of domain) {
    for (const field of model.fields.filter(f => f.relationFromFields?.length)) {
      const parent = domain.find(m => m.name === field.type);
      assert.ok(parent, 'Non-domain target ' + field.type);
      expected.push([table(model), columns(model, field.relationFromFields),
        table(parent), columns(parent, field.relationToFields)].join('/'));
    }
  }
  const actual = relations.map(row => {
    assert.ok(row.local_target && row.validated, 'Unverified reference on ' + row.child);
    return [row.child, row.fields, row.parent, row.refs].join('/');
  });
  assert.deepEqual(actual.sort(), expected.sort());
  return { models: domain.length, relations: actual.length,
    review: relations.filter(r => !r.indexed).map(r => r.child + '(' + r.fields + ')').sort() };
}

const id = n => `('36000000-0000-4000-8000-' || lpad((${n})::text,12,'0'))::uuid`;
const folder = '36000000-0000-4000-8000-000000000032';

// All rows are artificial. Give each workspace several folders so the plan
// has to choose between a selective read and scanning the entire relation.
export async function workloads(query, execute) {
  const statements = [
    `INSERT INTO persons (uid,"updatedAt") SELECT 'qa-'||i,now() FROM generate_series(1,128) i`,
    `INSERT INTO workspaces (id,uid,name,slug,"updatedAt")
      SELECT 'w-'||i,'qa-'||i,'QA','qa-'||i,now() FROM generate_series(1,128) i`,
    `INSERT INTO workspace_memberships (id,uid,"workspaceId",source,"updatedAt")
      SELECT 'm-'||i,'qa-'||i,'w-'||i,'qa',now() FROM generate_series(1,128) i`,
    `INSERT INTO consent_grants (id,uid,purpose,version,"consentVersion")
      SELECT 'g-'||i||'-'||j,'qa-'||i,'qa-share','v1','c-'||j
      FROM generate_series(1,128) i CROSS JOIN generate_series(1,32) j`,
    `INSERT INTO workspace_items (id,owner_uid,workspace_id,kind,name,created_by,updated_by)
      SELECT ${id('i')},'qa-'||w,'w-'||w,'folder','Folder '||i,'qa-'||w,'qa-'||w
      FROM generate_series(1,1024) i CROSS JOIN LATERAL (SELECT (i-1)/8+1 AS w) scope`,
    `INSERT INTO workspace_items (id,owner_uid,workspace_id,parent_id,kind,name,created_by,updated_by)
      SELECT ${id('i+1024')},'qa-'||w,'w-'||w,${id('(i-1)/12+1')},'folder','Child '||i,'qa-'||w,'qa-'||w
      FROM generate_series(1,12288) i CROSS JOIN LATERAL (SELECT (i-1)/96+1 AS w) scope`,
    `INSERT INTO library_publications (id,record)
      SELECT 'pub-'||i,jsonb_build_object('publicationId','pub-'||i) FROM generate_series(1,128) i`,
    `INSERT INTO library_content_nodes (id,record)
      SELECT 'node-'||i,jsonb_build_object('publicId','node-'||i) FROM generate_series(0,96) i`,
    `INSERT INTO library_entries (publication_id,digest,id,parent_id,kind,title,content_id)
      SELECT 'pub-'||i,repeat('a',64),'node-'||j,CASE WHEN j>0 THEN 'node-0' END,
        CASE WHEN j=0 THEN 'stage' ELSE 'board' END,'QA '||j,'node-'||j
      FROM generate_series(1,128) i CROSS JOIN generate_series(0,96) j`,
    'ANALYZE workspace_items', 'ANALYZE consent_grants', 'ANALYZE library_entries', 'ANALYZE workspace_memberships',
  ];
  for (const sql of statements) await execute(sql);

  const folderRead = `SELECT id FROM workspace_items WHERE workspace_id=$1
    AND parent_id=$2::uuid AND trashed_at IS NULL`;
  const editionRead = `SELECT id FROM library_entries WHERE publication_id=$1 AND digest=$2 AND parent_id=$3`;
  const currentGrant = `SELECT id FROM consent_grants WHERE uid=$1 AND purpose=$2 AND "resourceId" IS NULL
    AND "consentVersion"=$3 AND "revokedAt" IS NULL AND ("expiresAt" IS NULL OR "expiresAt">clock_timestamp())`;
  const plans = {};
  for (const [name, sql, args, count] of [
    ['tree', folderRead, ['w-4',folder], 12],
    ['edition', editionRead, ['pub-4','a'.repeat(64),'node-0'], 96],
    ['grant', currentGrant, ['qa-4','qa-share','c-7'], 1],
  ]) {
    const [explain] = await query('EXPLAIN (ANALYZE, FORMAT JSON) ' + sql, ...args);
    const plan = explain['QUERY PLAN'][0].Plan;
    assert.equal(plan['Actual Rows'], count, name + ' cardinality');
    const indexes = [];
    function inspect(node) {
      if (node['Index Name']) indexes.push(node['Index Name']);
      for (const child of node.Plans ?? []) inspect(child);
    }
    inspect(plan);
    assert.ok(indexes.length, 'No index for scoped ' + name + ' read');
    plans[name] = indexes.join(',');
  }
  assert.deepEqual(await query(folderRead, 'w-5', folder), []);
  assert.deepEqual(await query(editionRead, 'pub-4', 'b'.repeat(64), 'node-0'), []);
  assert.deepEqual(await query(currentGrant, 'qa-4','qa-share','stale'), []);
  assert.deepEqual(await query(`SELECT id FROM workspace_memberships WHERE uid=$1 AND "workspaceId"=$2`, 'qa-5','w-4'), []);
  return plans;
}

// The invalid second write must fail on the person FK. A different error
// (for example an invalid fixture) is not rollback evidence.
export async function verifyRecovery(query, transaction) {
  const revoke = `UPDATE consent_grants SET "revokedAt"=clock_timestamp()
    WHERE uid='qa-4' AND purpose='qa-share' AND "resourceId" IS NULL
      AND "consentVersion"='c-7' AND "revokedAt" IS NULL RETURNING id`;
  const read = `SELECT id, "revokedAt" IS NULL AS active FROM consent_grants
    WHERE uid IN ('qa-4','qa-5') AND purpose='qa-share' AND "resourceId" IS NULL
      AND "consentVersion"='c-7' ORDER BY uid`;
  const before = [{ id: 'g-4-7', active: true }, { id: 'g-5-7', active: true }];
  assert.deepEqual(await query(read), before);
  await assert.rejects(transaction(async run => {
    assert.deepEqual(await run(revoke), [{ id: 'g-4-7' }]);
    await run(`INSERT INTO workspace_memberships (id,uid,"workspaceId",source,"updatedAt")
      VALUES ('invalid','missing-person','w-4','qa',now()) RETURNING id`);
  }), error => error.code === '23503' || error.meta?.code === '23503');
  assert.deepEqual(await query(read), before);
  assert.deepEqual(await query("SELECT id FROM workspace_memberships WHERE id='invalid'"), []);
  assert.deepEqual(await transaction(run => run(revoke)), [{ id: 'g-4-7' }]);
  assert.deepEqual(await query(revoke), []);
  assert.deepEqual(await query(read), [{ id: 'g-4-7', active: false }, before[1]]);
}
