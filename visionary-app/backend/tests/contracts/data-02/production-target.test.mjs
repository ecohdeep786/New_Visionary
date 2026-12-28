import { expectedVersions } from './expected-versions.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
const local=createRequire(import.meta.url),{req,stagingDatabase,backend}=local('./postgres-fixture.cjs');
const {assertCloudSqlUrl,assertSyntheticUrl,assertSeparateIdentities}=req('./dist/src/data/migration-identities.js');
const {commandConfiguration,assertProductionAdmission,runMigrationCommand}=req('./dist/src/data/migration-command.js');
const target={environment:'production',project:'visionary-research',region:'asia-south1',instance:'visionary-product-data',database:'visionary_product'};
function url(role='visionary_runtime',t=target){const u=new URL('postgresql://localhost/'+t.database);u.username=role;u.searchParams.set('schema','product');u.searchParams.set('host','/cloudsql/'+t.project+':'+t.region+':'+t.instance);u.searchParams.set('connection_limit','2');u.searchParams.set('pool_timeout','10');u.searchParams.set('connect_timeout','10');return String(u);}
const config=()=>({migrationUrl:url('visionary_migrator'),runtimeUrl:url(),migrationRole:'visionary_migrator',runtimeRole:'visionary_runtime',schema:'product',cloudSql:{...target}});
const source='a'.repeat(40),digest='b'.repeat(64),sha=s=>createHash('sha256').update(s).digest('hex');
const receipt=()=>JSON.stringify({environment:'staging',sourceCommit:source,registryDigest:digest,project:target.project,region:target.region,instance:target.instance,database:'visionary_data_staging_kan37',schema:'product',status:'verified',appliedVersions:[1,2],verifiedAt:new Date().toISOString()});

test('isolated development migrations admit only the workspace target and cannot attest production', async () => {
  const dev = { ...target, environment: 'staging', project: 'visionary-product-dev-174851', instance: 'visionary-staging-sql', database: 'visionary_data_staging_app' };
  const env = { NODE_ENV: 'production', DATA_DATABASE_MODE: 'staging', DATA_GCP_PROJECT: dev.project, DATA_GCP_REGION: dev.region,
    DATA_CLOUD_SQL_INSTANCE: dev.instance, DATA_DATABASE_NAME: dev.database, DATA_MIGRATION_DATABASE_URL: url('visionary_staging_migrator',dev),
    DATA_RUNTIME_DATABASE_URL: url('visionary_staging_runtime',dev), DATA_MIGRATION_ROLE: 'visionary_staging_migrator', DATA_RUNTIME_ROLE: 'visionary_staging_runtime', DATA_DATABASE_SCHEMA: 'product' };
  assert.deepEqual(commandConfiguration(env).cloudSql, dev);
  const plan = await runMigrationCommand('plan', env, backend);
  assert.deepEqual(plan.versions, expectedVersions);
  for (const change of [{ DATA_DATABASE_MODE: 'production' }, { DATA_GCP_PROJECT: 'visionary-research' },
    { DATA_CLOUD_SQL_INSTANCE: 'another-instance' }, { DATA_DATABASE_NAME: 'visionary_data_staging_retrieval' }, { DATA_RUNTIME_DATABASE_URL: url() },
    { DATA_RUNTIME_DATABASE_URL: url('other_runtime', dev), DATA_RUNTIME_ROLE: 'other_runtime' }]) {
    assert.throws(() => commandConfiguration({ ...env, ...change }));
  }
  const isolatedReceipt = JSON.stringify({ ...JSON.parse(receipt()), ...dev });
  assert.throws(() => assertProductionAdmission({ VISIONARY_RELEASE_COMMIT: source, DATA_MIGRATION_APPROVED_SHA: source,
    DATA_STAGING_RECEIPT_SHA256: sha(isolatedReceipt) }, config(), digest, isolatedReceipt, [1,2]), /STAGING_RECEIPT_INVALID/);
});

test('Cloud SQL target requires exact project, region, instance socket, database and bounded pools',()=>{
  assert.doesNotThrow(()=>assertSeparateIdentities(config()));
  for(const mutate of [u=>{u.hostname='public.example';},u=>u.searchParams.set('host','/tmp/socket'),u=>u.searchParams.append('host','/tmp/other'),u=>u.searchParams.set('options','-c role=postgres'),u=>u.searchParams.set('connection_limit','100'),u=>{u.pathname='/another_database';}]){
    const u=new URL(url());mutate(u);assert.throws(()=>assertCloudSqlUrl(String(u),target));
  }
  assert.throws(()=>assertCloudSqlUrl(url(),{...target,project:'visionary-fd6d2'}));
  assert.throws(()=>assertCloudSqlUrl(url(),{...target,region:'us-central1'}));
  const long={...target,instance:'a'.repeat(63)};assert.throws(()=>assertCloudSqlUrl(url('runtime',long),long),/SOCKET_TOO_LONG/);
});

test('synthetic test guards cannot be redirected through a socket, options or duplicate query key',()=>{
  for(const suffix of ['host=/cloudsql/visionary-research:asia-south1:instance','options=-crole=postgres','schema=a&schema=b'])
    assert.throws(()=>assertSyntheticUrl('postgresql://test@localhost/visionary_data_test_local?'+suffix),/SYNTHETIC/);
});

test('Cloud SQL IAM-style role identifiers remain quoted and distinct',()=>{
  const c=config();c.migrationRole='migrator@visionary-research.iam';c.runtimeRole='runtime@visionary-research.iam';c.migrationUrl=url(c.migrationRole);c.runtimeUrl=url(c.runtimeRole);assert.doesNotThrow(()=>assertSeparateIdentities(c));
  c.runtimeRole=c.migrationRole;assert.throws(()=>assertSeparateIdentities(c),/IDENTITY/);
});

test('staging database and production database namespaces cannot be confused',()=>{
  assert.throws(()=>assertCloudSqlUrl(url(),{...target,environment:'staging'}),/STAGING/);
  const t={...target,database:'visionary_data_staging_kan37'};assert.throws(()=>assertCloudSqlUrl(url('runtime',t),t),/PRODUCTION/);
});

test('production command requires pinned exact-source verified staging receipt bytes',()=>{
  const c=config(),bytes=receipt(),env={VISIONARY_RELEASE_COMMIT:source,DATA_MIGRATION_APPROVED_SHA:source,DATA_STAGING_RECEIPT_SHA256:sha(bytes)};
  assert.doesNotThrow(()=>assertProductionAdmission(env,c,digest,bytes,[1,2]));
  for(const e of [{...env,DATA_MIGRATION_APPROVED_SHA:'c'.repeat(40)},{...env,DATA_STAGING_RECEIPT_SHA256:'0'.repeat(64)}])assert.throws(()=>assertProductionAdmission(e,c,digest,bytes,[1,2]));
  for(const fields of [{sourceCommit:'c'.repeat(40)},{registryDigest:'c'.repeat(64)},{environment:'production'},{database:target.database},{schema:'another_schema'},{instance:'different-instance'},{verifiedAt:'2000-01-01T00:00:00Z'},{appliedVersions:[]},{appliedVersions:[1]},{appliedVersions:[2]},{appliedVersions:[2,1]},{appliedVersions:[1,1]},{appliedVersions:[1,2,3]},{status:'pending'}]){
    const changed=JSON.stringify({...JSON.parse(bytes),...fields});assert.throws(()=>assertProductionAdmission({...env,DATA_STAGING_RECEIPT_SHA256:sha(changed)},c,digest,changed,[1,2]),/STAGING/);
  }
  for(const expected of [undefined,[],[1,1],[2,1]])assert.throws(()=>assertProductionAdmission(env,c,digest,bytes,expected),/STAGING/);
});

test('production process cannot select the synthetic command mode',()=>{
  assert.throws(()=>commandConfiguration({NODE_ENV:'production',DATA_DATABASE_MODE:'synthetic'}),/MODE/);
});

test('actual command executes and verifies durable canonical migration with quoted IAM-style SQL roles',async()=>{
  const f=await stagingDatabase({iam:true});
  try{
    const env={DATA_DATABASE_MODE:'synthetic',DATA_MIGRATION_DATABASE_URL:f.config.migrationUrl,DATA_RUNTIME_DATABASE_URL:f.config.runtimeUrl,
      DATA_MIGRATION_ROLE:f.migrationRole,DATA_RUNTIME_ROLE:f.runtimeRole,DATA_DATABASE_SCHEMA:f.schema,VISIONARY_RELEASE_COMMIT:source};
    const plan=await runMigrationCommand('plan',env,backend);assert.deepEqual(plan.versions,expectedVersions);
    const result=await runMigrationCommand('apply',env,backend);assert.equal(result.status,'verified');
    assert.deepEqual(result.appliedVersions,expectedVersions);
    const topicId = 'qa:subject:math:book:school:chapter:numbers:topic:' + 'a'.repeat(200);
    const bank = { content: '{"version":1}', edition: '1'.repeat(64), source: '2'.repeat(64), digest: '3'.repeat(64) };
    await f.db.$executeRaw`INSERT INTO published_topic_studies (topic_id, release_digest, source_digest, content_digest, content)
      VALUES (${topicId}, ${bank.edition}, ${bank.source}, ${bank.digest}, ${bank.content}::jsonb)`;
    const [study] = await f.db.$queryRaw`SELECT topic_id FROM published_topic_studies WHERE topic_id = ${topicId}`;
    assert.equal(study.topic_id, topicId);
    const fresh=await runMigrationCommand('verify',env,backend);assert.equal(fresh.registryDigest,result.registryDigest);
    assert.deepEqual(fresh.appliedVersions,expectedVersions);
    assert.equal((await f.db.$queryRawUnsafe('SELECT "appliedBy" FROM "_visionary_migrations"'))[0].appliedBy,f.migrationRole);

    const { uid } = await f.db.person.create({ data: { uid: 'classroom_migration_verification' } });
    const workspace = await f.db.workspace.create({ data: { uid, name: 'Classroom migration check', slug: uid } });
    const classroomId = randomUUID();
    const assignmentId = randomUUID();
    const reference = { releaseId: 'reviewed-release', topicId: 'a'.repeat(600), digest: 'f'.repeat(64) };
    const rubric = [{ id: randomUUID(), label: 'Evidence', description: 'Cite an observation.', maxPoints: 10 }];
    const dueDate = '2028-02-29';
    await f.db.$executeRaw`INSERT INTO classrooms(id,workspace_id,teacher_uid,name,subject,join_code)
      VALUES (${classroomId}::uuid,${workspace.id},${uid},'Migration check','','12345678')`;
    await f.db.$executeRaw`INSERT INTO assignments(id,classroom_id,title,instructions,max_points,curriculum_link,due_date,rubric)
      VALUES (${assignmentId}::uuid,${classroomId}::uuid,'Topic attachment','Read the assigned topic.',10,${JSON.stringify(reference)}::jsonb,
        ${dueDate}::date,${JSON.stringify(rubric)}::jsonb)`;
    await f.db.$executeRaw`INSERT INTO assignment_versions(assignment_id,version_no,draft_revision,title,instructions,max_points,curriculum_link,due_date,rubric)
      SELECT id,1,draft_revision,title,instructions,max_points,curriculum_link,due_date,rubric FROM assignments WHERE id=${assignmentId}::uuid`;
    const badLink = JSON.stringify({ ...reference, topicId: reference.topicId + 'b' });
    for (const query of [
      () => f.db.$executeRaw`UPDATE assignments SET curriculum_link=${badLink}::jsonb WHERE id=${assignmentId}::uuid`,
      () => f.db.$executeRaw`UPDATE assignment_versions SET curriculum_link=${badLink}::jsonb WHERE assignment_id=${assignmentId}::uuid`,
    ]) await assert.rejects(query, error => error.meta?.code === '23514');
    await assert.rejects(f.db.$executeRaw`UPDATE assignments SET rubric='{}'::jsonb WHERE id=${assignmentId}::uuid`,
      error => error.meta?.code === '23514');
    const [stored] = await f.db.$queryRaw`SELECT curriculum_link,to_char(due_date,'YYYY-MM-DD') AS "dueDate",rubric
      FROM assignment_versions WHERE assignment_id=${assignmentId}::uuid`;
    assert.deepEqual(stored.curriculum_link, reference);
    assert.equal(stored.dueDate, dueDate);
    assert.deepEqual(stored.rubric, rubric);
    await assert.rejects(runMigrationCommand('rollback',env,backend),/ROLLBACK_DENIED/);
  }finally{await f.close();}
});
