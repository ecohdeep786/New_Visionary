import {production} from '../release.mjs';

const devProject = 'visionary-product-dev-174851';
// Google Cloud SQL Auth Proxy v2.28.0, pinned to its published image digest.
const proxyImage = 'gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:e0cbea7b63455c1635d354ef456696d019dd02a5db47bf1994e849823e71ae89';

/** Pure, reviewable deployment plan. Does not create resources or grant access. */
export function migrationJobPlan({project=production.project,environment,instance,database,schema,source,image,migrationRole,runtimeRole,migrationSecret,runtimeSecret,receiptSecret,receiptSha}){
  const isolated = project === devProject;
  if (isolated && (environment !== 'staging' || instance !== 'visionary-staging-sql' || database !== 'visionary_data_staging_app' ||
      schema !== 'product' || migrationRole !== 'visionary_staging_migrator' || runtimeRole !== 'visionary_staging_runtime')) throw Error('Invalid isolated SQL target.');
  if (!isolated && project !== production.project) throw Error('Unknown SQL project.');
  const imagePrefix = production.region + '-docker.pkg.dev/' + project + '/' + (isolated ? 'visionary-staging' : 'visionary-product') + '/data-job@sha256:';
  if(!['staging','production'].includes(environment)||!/^[-a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(instance??'')
    ||!/^visionary_[a-z0-9_]{1,50}$/.test(database??'')||!/^[a-z][a-z0-9_]{0,50}$/.test(schema??'')
    ||!/^[a-f0-9]{40}$/.test(source??'')
    ||typeof image !== 'string'||!image.startsWith(imagePrefix)||!/^[a-f0-9]{64}$/.test(image.slice(imagePrefix.length)))throw Error('Invalid migration deployment target.');
  if(environment==='staging'&&!/^visionary_data_staging(?:_|$)/.test(database))throw Error('Staging must use synthetic staging database.');
  if(environment==='production'&&/^visionary_data_(test|staging)(_|$)/.test(database))throw Error('Production database required.');
  for(const role of [migrationRole,runtimeRole])if(!/^[a-zA-Z_][a-zA-Z0-9_.@-]{0,62}$/.test(role??''))throw Error('Explicit SQL roles required.');
  if(migrationRole===runtimeRole)throw Error('Distinct SQL roles required.');
  for(const secret of [migrationSecret,runtimeSecret,...(environment==='production'?[receiptSecret]:[])])
    if(!/^visionary-data-(staging|production)-[a-z-]+:[1-9][0-9]*$/.test(secret??'')||!secret.startsWith('visionary-data-'+environment+'-'))throw Error('Environment-qualified immutable secret versions required.');
  if(migrationSecret===runtimeSecret)throw Error('Distinct credential secrets required.');
  if(environment==='production'&&!/^[a-f0-9]{64}$/.test(receiptSha??''))throw Error('Pinned staging receipt hash required.');
  const connection=project+':'+production.region+':'+instance;
  if(Buffer.byteLength('/cloudsql/'+connection+'/.s.PGSQL.5432','utf8')>107)throw Error('Cloud SQL Unix socket path exceeds Linux limit.');
  const env={DATA_DATABASE_MODE:environment,DATA_GCP_PROJECT:project,DATA_GCP_REGION:production.region,
    DATA_CLOUD_SQL_INSTANCE:instance,DATA_DATABASE_NAME:database,DATA_DATABASE_SCHEMA:schema,
    DATA_MIGRATION_ROLE:migrationRole,DATA_RUNTIME_ROLE:runtimeRole,DATA_MIGRATION_APPROVED_SHA:source};
  if(environment==='production'){env.DATA_STAGING_RECEIPT_PATH='/evidence/staging.json';env.DATA_STAGING_RECEIPT_SHA256=receiptSha;}
  const secrets=['DATA_MIGRATION_DATABASE_URL='+migrationSecret,'DATA_RUNTIME_DATABASE_URL='+runtimeSecret];
  if(environment==='production')secrets.push('/evidence/staging.json='+receiptSecret);
  const job='visionary-data-'+environment;
  const identity=job+'@'+project+'.iam.gserviceaccount.com';
  const mount='--add-volume-mount=volume=sql-socket,mount-path=/cloudsql';
  const network=isolated ? ['--network=visionary-staging','--subnet=visionary-staging-run','--vpc-egress=private-ranges-only',
    '--add-volume=name=sql-socket,type=in-memory,size-limit=8Mi','--container=migration',mount,'--depends-on=sql-proxy',
    '--command=node','--args=private-sql-job.mjs,apply'] : ['--set-cloudsql-instances='+connection,'--args=apply'];
  const proxy=isolated ? ['--container=sql-proxy','--image='+proxyImage,mount,'--cpu=1','--memory=512Mi',
    '--args=--private-ip,--unix-socket=/cloudsql,--health-check,--http-address=0.0.0.0,--quitquitquit,'+connection,
    '--startup-probe=httpGet.path=/readiness,httpGet.port=9090,periodSeconds=2,timeoutSeconds=1,failureThreshold=30'] : [];
  return {job,connection,identity,
    deploy:['run','jobs','deploy',job,'--project='+project,'--region='+production.region,'--service-account='+identity,
      '--tasks=1','--parallelism=1','--max-retries=0','--task-timeout=300s',...network,'--image='+image,'--cpu=1','--memory=512Mi',
      '--set-env-vars='+Object.entries(env).map(([k,v])=>k+'='+v).join(','),'--set-secrets='+secrets.join(','),...proxy],
    execute:['run','jobs','execute',job,'--project='+project,'--region='+production.region,'--wait'],
    prerequisite:'Approved instance/database/schema, separate database roles and job IAM/secret grants, backup/recovery plan and staged verification; deploy/execute are separate reviewed actions.'};
}
