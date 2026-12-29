const {randomUUID}=require('node:crypto');
const {req,backend,testUrl,client}=require('../data-01/postgres-fixture.cjs');
const {PostgresMigrationStore}=req('./dist/src/data/migration-store.js');
async function stagingDatabase(options={}){
  const base=testUrl(),admin=client(base),id=randomUUID().replaceAll('-',''),schema='data02_'+id;
  const suffix=options.iam?'@project.iam':'';
  const migrationRole='data02m_'+id+suffix,runtimeRole='data02r_'+id+suffix;
  const projectsRole=options.separateProjects?'data02p_'+id+suffix:undefined;
  const password='synthetic-local-only';
  await admin.$executeRawUnsafe('CREATE ROLE "'+migrationRole+'" LOGIN PASSWORD '+ "'" +password+"'");
  await admin.$executeRawUnsafe('CREATE ROLE "'+runtimeRole+'" LOGIN PASSWORD '+ "'" +password+"'");
  await admin.$executeRawUnsafe('CREATE SCHEMA "'+schema+'" AUTHORIZATION "'+migrationRole+'"');
  await admin.$executeRawUnsafe('REVOKE ALL ON SCHEMA "'+schema+'" FROM PUBLIC');
  await admin.$executeRawUnsafe('GRANT USAGE ON SCHEMA "'+schema+'" TO "'+runtimeRole+'"');
  function url(role){const u=new URL(base);u.username=role;u.password=password;u.searchParams.set('schema',schema);u.searchParams.set('connection_limit','3');return String(u);}
  const config={migrationUrl:url(migrationRole),runtimeUrl:url(runtimeRole),migrationRole,runtimeRole,schema};
  const stores=[];function store(){const s=new PostgresMigrationStore(config);stores.push(s);return s;}
  const db=client(config.migrationUrl),runtime=client(config.runtimeUrl);
  let projectsRuntime;
  if(projectsRole){
    await admin.$executeRawUnsafe('CREATE ROLE "'+projectsRole+'" LOGIN PASSWORD '+ "'" +password+"'");
    await admin.$executeRawUnsafe('GRANT USAGE ON SCHEMA "'+schema+'" TO "'+projectsRole+'"');
    projectsRuntime=client(url(projectsRole));
  }
  // Only the dedicated emulator database may use the product's emulator pool.
  // CI uses the restricted runtime client already created in this disposable
  // schema. Services still verify the actual role, schema and database in SQL.
  function workspaceConnection(settings) {
    if (base.pathname === '/visionary_data_test_kan42') {
      const { WorkspaceRuntimeConnection } = req('./dist/src/overview/workspace-runtime-connection.js');
      return new WorkspaceRuntimeConnection(settings);
    }
    const identity = { role: runtimeRole, schema, database: base.pathname.slice(1) };
    return { connect: () => ({ client: runtime, identity }) };
  }
  return {admin,db,runtime,schema,migrationRole,runtimeRole,projectsRole,projectsRuntime,config,store,workspaceConnection,async grantRuntime(){
    await admin.$executeRawUnsafe('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA "'+schema+'" TO "'+runtimeRole+'"');
    const [studies] = await admin.$queryRawUnsafe("SELECT to_regclass($1) IS NOT NULL AS present", schema + '.published_topic_studies');
    if (studies.present) {
      await admin.$executeRawUnsafe('REVOKE INSERT,UPDATE,DELETE ON "'+schema+'".published_topic_studies FROM "'+runtimeRole+'"');
    }
    const sequences=await admin.$queryRawUnsafe("SELECT sequencename FROM pg_sequences WHERE schemaname=$1 AND left(sequencename,11)<>'_visionary_'",schema);
    for(const sequence of sequences)await admin.$executeRawUnsafe('GRANT USAGE,SELECT ON SEQUENCE "'+schema+'"."'+sequence.sequencename+'" TO "'+runtimeRole+'"');
    // Migration/backfill receipts are not runtime-owned state.
    for(const name of ['_visionary_migrations','_visionary_backfills','_visionary_backfill_rows','_visionary_backfill_cursors'])
      await admin.$executeRawUnsafe('REVOKE ALL ON TABLE "'+schema+'"."'+name+'" FROM "'+runtimeRole+'"').catch(e=>{if(!String(e).includes('does not exist'))throw e;});
  },async close(){
    await Promise.all(stores.map(s=>s.close()));await db.$disconnect();await runtime.$disconnect();
    await projectsRuntime?.$disconnect();
    if(!/^data02_[a-f0-9]{32}$/.test(schema))throw Error('Cleanup boundary');
    await admin.$executeRawUnsafe('DROP SCHEMA "'+schema+'" CASCADE');
    await admin.$executeRawUnsafe('DROP ROLE "'+migrationRole+'"');
    await admin.$executeRawUnsafe('DROP ROLE "'+runtimeRole+'"');
    if(projectsRole)await admin.$executeRawUnsafe('DROP ROLE "'+projectsRole+'"');
    await admin.$disconnect();
  }};
}
module.exports={stagingDatabase,req,backend};
