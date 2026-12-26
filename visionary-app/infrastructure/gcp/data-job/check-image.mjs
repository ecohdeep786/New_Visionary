import {execFileSync,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const commit=process.env.GITHUB_SHA;
if(!/^[a-f0-9]{40}$/.test(commit??''))throw Error('Exact source SHA required.');
const image='visionary-data-job-check:'+commit;
execFileSync('docker',['build','--file','infrastructure/gcp/data-job/Dockerfile','--build-arg','VISIONARY_RELEASE_COMMIT='+commit,'--tag',image,'.'],{stdio:'inherit',timeout:600000});
const target={DATA_DATABASE_MODE:'staging',DATA_GCP_PROJECT:'visionary-research',DATA_GCP_REGION:'asia-south1',DATA_CLOUD_SQL_INSTANCE:'synthetic-image-check',
  DATA_DATABASE_NAME:'visionary_data_staging_image',DATA_DATABASE_SCHEMA:'product',DATA_MIGRATION_ROLE:'migration_check',DATA_RUNTIME_ROLE:'runtime_check'};
function url(role){const u=new URL('postgresql://localhost/'+target.DATA_DATABASE_NAME);u.username=role;
  for(const [k,v] of Object.entries({schema:'product',host:'/cloudsql/visionary-research:asia-south1:synthetic-image-check',connection_limit:'2',pool_timeout:'10',connect_timeout:'10'}))u.searchParams.set(k,v);return String(u);}
target.DATA_MIGRATION_DATABASE_URL=url(target.DATA_MIGRATION_ROLE);target.DATA_RUNTIME_DATABASE_URL=url(target.DATA_RUNTIME_ROLE);
const envArgs=Object.entries(target).flatMap(([k,v])=>['--env',k+'='+v]);
// No socket/network is supplied: plan must load the real compiled artifact without connecting.
const plan=JSON.parse(execFileSync('docker',['run','--rm','--network=none',...envArgs,image,'plan'],{encoding:'utf8',timeout:20000}));
assert.equal(plan.command,'plan');assert.deepEqual(plan.versions,[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106]);assert.match(plan.registryDigest,/^[a-f0-9]{64}$/);
const denied=spawnSync('docker',['run','--rm','--network=none',...envArgs,image,'apply'],{encoding:'utf8',timeout:20000});
assert.notEqual(denied.status,0);assert.match(denied.stderr,/Migration command failed/);
assert.ok(!denied.stderr.includes(target.DATA_MIGRATION_DATABASE_URL));
console.log('PASS: migration image compiles, reads canonical artifact and denies unapproved execution without credentials or network.');

// Exercise the compiled production entrypoint over a real PostgreSQL Unix
// socket. This disposable fixture uses no cloud resources or user records.
const id='kan37-'+randomUUID(),volume=id+'-socket',server=id+'-postgres';
const socket='/cloudsql/visionary-research:asia-south1:synthetic-image-check';
const evidence=mkdtempSync(join(tmpdir(),'kan37-image-'));
const postgres='postgres:16-bookworm';
function docker(args,options={}){return execFileSync('docker',args,{encoding:'utf8',timeout:60000,...options});}
function invoke(environment,args,extra=[]){
  return docker(['run','--rm','--network=none','--mount','type=volume,source='+volume+',target='+socket+',volume-nocopy',
    ...extra,...Object.entries(environment).flatMap(([k,v])=>['--env',k+'='+v]),image,...args]);
}
function run(command,environment,extra=[]){return invoke(environment,[command],extra);}
function installPredecessor(environment,through){
  const fixture = `
    const assert = require('node:assert/strict');
    const { commandConfiguration } = require('./dist/src/data/migration-command.js');
    const { canonicalMigrations } = require('./dist/src/data/migration-registry.js');
    const { MigrationRunner } = require('./dist/src/data/migration-runner.js');
    const { PostgresMigrationStore } = require('./dist/src/data/migration-store.js');
    (async () => {
      const registry = canonicalMigrations(process.cwd()).filter(m => m.version <= Number(process.argv[1]));
      assert.equal(registry.at(-1)?.version, Number(process.argv[1]));
      const store = new PostgresMigrationStore(commandConfiguration(process.env));
      try {
        assert.equal((await new MigrationRunner(store, registry).applyAll()).applied, registry.length);
      } finally {
        await store.close();
      }
    })().catch(error => { console.error(error.message); process.exitCode = 1; });
  `;
  invoke(environment,['-e',fixture,String(through)],['--entrypoint','node']);
}
const retainedRecords = `
  INSERT INTO product.persons (uid,"updatedAt") VALUES
    ('retained-owner',now()), ('retained-member',now());
  INSERT INTO product.workspaces (id,uid,name,slug,"isPersonal","updatedAt") VALUES
    ('retained-school','retained-owner','Existing school','retained-school',false,now()),
    ('retained-home','retained-member','Existing personal workspace','retained-home',true,now());
  INSERT INTO product.workspace_memberships (id,uid,"workspaceId",role,source,"updatedAt") VALUES
    ('retained-owner-grant','retained-owner','retained-school','OWNER','direct',now()),
    ('retained-member-grant','retained-member','retained-school','MEMBER','direct',now()),
    ('retained-personal-grant','retained-member','retained-home','OWNER','direct',now());
  INSERT INTO product.invitations (id,"workspaceId",email,status,"expiresAt","acceptedAt","acceptedByUid") VALUES
    ('retained-invite','retained-school','fixture@example.invalid','ACCEPTED',now(),now(),'retained-member');
  INSERT INTO product.command_results (id,uid,"workspaceId","commandId",kind,"payloadDigest",status,"resultJson","committedAt") VALUES
    ('retained-command','retained-member','retained-home','retain-previous-command','workspace.create',repeat('a',64),'COMMITTED','{"saved":true}',now());
  INSERT INTO product.audit_events (id,uid,"workspaceId",operation,"actorType","resourceType","resourceId",outcome) VALUES
    ('retained-audit','retained-member','retained-school','invitation.accepted','user','invitation','retained-invite','SUCCESS');
  INSERT INTO product.outbox_events (id,uid,"workspaceId",topic,payload) VALUES
    ('retained-outbox','retained-member','retained-school','invitation.accepted','{"invitationId":"retained-invite"}');
`;
const retainedDrafts = `
  INSERT INTO product.account_preferences (uid,"lastWorkspaceId",revision)
    VALUES ('retained-member','retained-school',5);
  INSERT INTO product.guide_conversations (id,uid,"workspaceId","contextKind","contextId","sourceRevision") VALUES
    ('retained-guide','retained-member','retained-home','lesson','retained-source','original-edition');
  INSERT INTO product.guide_drafts ("conversationId",text,revision,"selectionStart","selectionEnd","scrollTop")
    VALUES ('retained-guide','My saved question',3,8,9,27);
  INSERT INTO product.build_projects (id,owner_uid,workspace_id,create_key,initial_title,title)
    VALUES ('prj_60000000-0000-4000-8000-000000000001','retained-member','retained-home','retained-draft','Existing project','Existing project');
  INSERT INTO product.project_drafts (project_id,base_revision,revision,manifest_digest,source_files,selected_path,selection_end,scroll_top)
    VALUES ('prj_60000000-0000-4000-8000-000000000001',0,7,repeat('b',64),
      '[{"path":"index.html","content":"<main>Saved project</main>"}]','index.html',6,24);
`;
function retainSnapshot(psql,database,through){
  const tables = ['persons','workspaces','workspace_memberships','invitations','audit_events','outbox_events'];
  if (through >= 30) tables.push('project_drafts','guide_drafts');
  return psql(database,`
    ${tables.map(table => `SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)) FROM product.${table} AS t;`).join('\n')}
    SELECT jsonb_agg(to_jsonb(c) - ARRAY['expectedRevision','objectId','objectType'])
      FROM product.command_results c;
    SELECT jsonb_agg(to_jsonb(m) ORDER BY version) FROM product._visionary_migrations m WHERE version <= ${through};
    ${through >= 30 ? 'SELECT uid,"lastWorkspaceId",revision,"updatedAt" FROM product.account_preferences ORDER BY uid;' : ''}
  `);
}
try{
  docker(['volume','create',volume]);
  docker(['run','--rm','--network=none','--mount','type=volume,source='+volume+',target=/socket','--entrypoint','sh',postgres,'-c','chmod 1777 /socket']);
  docker(['run','--detach','--name',server,'--network=none','--mount','type=volume,source='+volume+',target='+socket+',volume-nocopy',
    // The official entrypoint initializes via its default local socket. Keep
    // that socket as well as the shared test socket during initialization.
    '--env','POSTGRES_PASSWORD=synthetic-image-only',postgres,'-c','unix_socket_directories=/var/run/postgresql,'+socket]);
  let ready=false,lastReadiness='';
  for(let attempt=0;attempt<45;attempt++){
    // The official image first starts a temporary initialization server. Wait
    // for the final PID 1 server so fixture DDL cannot race its shutdown.
    const r=spawnSync('docker',['exec',server,'sh','-c','test "$(head -n1 "$PGDATA/postmaster.pid")" = 1 && pg_isready -h "$1" -U postgres','sh',socket],{encoding:'utf8',timeout:5000});
    lastReadiness=String(r.error??'')+r.stdout+r.stderr;
    if(r.status===0){ready=true;break;}
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  if(!ready){
    console.error('Disposable fixture readiness:',lastReadiness);
    console.error(docker(['inspect','--format','{{json .State}}',server]));
    console.error(docker(['logs',server]));
  }
  assert.ok(ready,'Disposable PostgreSQL must become ready.');
  const psql=(database,sql)=>docker(['exec','-i',server,'psql','-h',socket,'-U','postgres','-d',database,'-v','ON_ERROR_STOP=1'],{input:sql});
  psql('postgres',`CREATE ROLE migration_check LOGIN; CREATE ROLE runtime_check LOGIN;
    CREATE DATABASE visionary_data_staging_image; CREATE DATABASE visionary_product_image;`);
  for(const database of ['visionary_data_staging_image','visionary_product_image']){
    psql(database,'CREATE SCHEMA product AUTHORIZATION migration_check; REVOKE ALL ON SCHEMA product FROM PUBLIC; GRANT USAGE ON SCHEMA product TO runtime_check;');
  }
  const staging={...target,DATA_MIGRATION_APPROVED_SHA:commit};
  installPredecessor(staging,30);
  psql(staging.DATA_DATABASE_NAME,retainedRecords+retainedDrafts);
  const beforeStaging=retainSnapshot(psql,staging.DATA_DATABASE_NAME,30);
  const receiptBytes=run('apply',staging),receipt=JSON.parse(receiptBytes);
  assert.equal(receipt.status,'verified');assert.equal(receipt.environment,'staging');assert.equal(receipt.sourceCommit,commit);
  assert.deepEqual(receipt.appliedVersions,plan.versions);assert.equal(receipt.registryDigest,plan.registryDigest);
  assert.equal(JSON.parse(run('verify',staging)).status,'verified');
  assert.equal(JSON.parse(run('apply',staging)).status,'verified','Repeated apply reconciles existing ledger.');
  assert.equal(retainSnapshot(psql,staging.DATA_DATABASE_NAME,30),beforeStaging,'Staging retained its existing records, drafts and receipts.');
  writeFileSync(join(evidence,'staging.json'),receiptBytes);
  // Only synthetic, non-secret evidence: the image runs as node, not the host
  // CI runner UID. mkdtemp defaults0700 and would otherwise deny this mount.
  chmodSync(evidence,0o755);chmodSync(join(evidence,'staging.json'),0o644);
  const production={...staging,DATA_DATABASE_MODE:'production',DATA_DATABASE_NAME:'visionary_product_image',
    DATA_MIGRATION_DATABASE_URL:target.DATA_MIGRATION_DATABASE_URL.replace('/visionary_data_staging_image?','/visionary_product_image?'),
    DATA_RUNTIME_DATABASE_URL:target.DATA_RUNTIME_DATABASE_URL.replace('/visionary_data_staging_image?','/visionary_product_image?'),
    DATA_STAGING_RECEIPT_PATH:'/evidence/staging.json',DATA_STAGING_RECEIPT_SHA256:createHash('sha256').update(receiptBytes).digest('hex')};
  const mount=['--mount','type=bind,source='+evidence+',target=/evidence,readonly'];
  // The currently released main registry ends at version 9.
  installPredecessor(production,9);
  psql(production.DATA_DATABASE_NAME,retainedRecords);
  const beforeProduction=retainSnapshot(psql,production.DATA_DATABASE_NAME,9);
  assert.equal(JSON.parse(run('apply',production,mount)).status,'verified');
  assert.equal(JSON.parse(run('verify',production,mount)).status,'verified');
  // A denied rollback must preserve both the original data and the new ledger.
  assert.throws(()=>run('rollback',production,mount));
  assert.equal(JSON.parse(run('verify',production,mount)).status,'verified','Denied rollback preserves the applied state.');
  assert.equal(retainSnapshot(psql,production.DATA_DATABASE_NAME,9),beforeProduction,'Production upgrade retained the original records and receipts.');
  const versions=psql('visionary_product_image',"SELECT string_agg(version::text,',' ORDER BY version) FROM product._visionary_migrations WHERE status='applied';");
  assert.ok(versions.split(/\r?\n/).some(line=>line.trim()===plan.versions.join(',')));
  const transferKinds=psql('visionary_product_image', "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='product.local_migration_items'::regclass AND conname='local_migration_items_kind_check';");
  assert.match(transferKinds, /'classworkDrafts'/);
  assert.match(transferKinds, /'reviewDrafts'/);
  assert.match(transferKinds, /'seatRequests'/);
  assert.match(transferKinds, /'preparationDrafts'/);
  assert.match(transferKinds, /'planDeferrals'/);
  assert.match(transferKinds, /'stageRecords'/);
  assert.match(transferKinds, /'mentorRecords'/);
  assert.match(transferKinds, /'curriculumDrafts'/);
  assert.match(transferKinds, /'careerDirections'/);
  assert.match(psql('visionary_product_image', "SELECT to_regclass('product.career_direction_drafts');"), /product\.career_direction_drafts/);
  assert.match(psql('visionary_product_image', "SELECT to_regclass('product.curriculum_drafts');"), /product\.curriculum_drafts/);
  assert.match(psql('visionary_product_image', "SELECT to_regclass('product.classwork_response_drafts');"), /product\.classwork_response_drafts/);
  assert.match(psql('visionary_product_image', "SELECT to_regclass('product.plan_deferrals');"), /product\.plan_deferrals/);
  const stageTables = psql('visionary_product_image',
    "SELECT to_regclass('product.stage_profile_drafts'), to_regclass('product.stage_transitions');");
  assert.match(stageTables, /product\.stage_profile_drafts/);
  assert.match(stageTables, /product\.stage_transitions/);
  assert.match(psql('visionary_product_image', "SELECT to_regclass('product.stage_transition_confirmations');"), /product\.stage_transition_confirmations/);
  const mentorRelations = psql('visionary_product_image',
    "SELECT to_regclass('product.earlier_mentor_records'), to_regclass('product.mentor_history_settings');");
  assert.match(mentorRelations, /product\.earlier_mentor_records/);
  assert.match(mentorRelations, /product\.mentor_history_settings/);
  const transferRoles = psql('visionary_product_image', "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='product.local_migrations'::regclass AND conname='local_migrations_role_check' AND convalidated;");
  assert.match(transferRoles, /'teacher'/);
  const topicReference = psql('visionary_product_image', `SELECT pg_get_constraintdef(oid)
    FROM pg_constraint WHERE conrelid='product.organization_curriculum_assignments'::regclass
    AND conname='organization_curriculum_topic_reference_check' AND convalidated;`);
  assert.match(topicReference, /char_length\(topic_id\) <= 600/);
  const organizationInbox = psql('visionary_product_image', "SELECT pg_get_viewdef('product.organization_notifications'::regclass);");
  assert.match(organizationInbox, /workspace\.membership\.revoked/);
  console.log('PASS: compiled job upgraded populated staging from migration 30 and production from migration 9. Existing records, drafts and receipts survived apply, replay and denied rollback.');
}finally{
  spawnSync('docker',['rm','--force','--volumes',server],{stdio:'ignore',timeout:20000});
  spawnSync('docker',['volume','rm',volume],{stdio:'ignore',timeout:20000});
  rmSync(evidence,{recursive:true,force:true});
}
