'use strict';
// Run after compiling tsconfig.worktree.json. These checks open no new listener.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { workspaceDatabaseUrl } = require('../upstream/backend/dist-worktree/src/workspaces/workspace-sql-target');
const { isolatedWorkspaceSql: sql, isolatedWorkspaceAccess: access } =
  require('../upstream/backend/dist-worktree/src/data/migration-identities');

const paired = {
  NODE_ENV:'development', DATA_WORKSPACE_DATABASE_MODE:'worktree-postgres',
  DATA_PROJECTS_DATABASE_MODE:'worktree-postgres', DATA_WORKSPACE_SQL_INSTANCE:sql.instance,
  DATA_WORKSPACE_DATABASE_NAME:sql.database, DATA_WORKSPACE_ENVIRONMENT_ID:sql.project,
  DATA_WORKSPACE_RUNTIME_ROLE:access.runtimeRole, DATA_WORKSPACE_SCHEMA:access.schema,
  FIREBASE_PROJECT_ID:sql.project, FIREBASE_PROJECT_KIND:'staging', FIRESTORE_DATABASE_ID:'default'
};
const check = (url,role='workspace',change={}) => {
  const values = {...paired,...change};
  return workspaceDatabaseUrl({get:key=>values[key]},url,role);
};
const projectRole = 'visionary_staging_projects';
const url = new URL('postgresql://127.0.0.1:5433/' + sql.database +
  '?schema=product&connection_limit=2&pool_timeout=5&connect_timeout=5');
url.username=access.runtimeRole;
url.password=require('node:crypto').randomBytes(35).toString('hex');

test('worktree SQL is confined to the selected development process, realm, role and bounded pool', t=>{
  const previous = {...process.env};
  t.after(()=>{process.env=previous;});
  process.env={NODE_ENV:'development',VISIONARY_PAIRED_POSTGRES:'1'};
  assert.equal(check(String(url)).username,access.runtimeRole);
  assert.equal(check(String(url).replace(access.runtimeRole,projectRole),'projects').username,projectRole);
  assert.throws(()=>check(String(url),'projects'));
  for(const change of [
    {NODE_ENV:'production'}, {FIREBASE_PROJECT_ID:'visionary-research',FIREBASE_PROJECT_KIND:'production'},
    {DATA_PROJECTS_DATABASE_MODE:'cloud-sql'}, {DATA_WORKSPACE_DATABASE_MODE:'cloud-sql'},
    {FIRESTORE_DATABASE_ID:'(default)'}, {DATA_WORKSPACE_RUNTIME_ROLE:projectRole},
    {DATA_WORKSPACE_DATABASE_NAME:'other'}, {DATA_WORKSPACE_SQL_INSTANCE:'visionary-product-db'}
  ]) assert.throws(()=>check(String(url),'workspace',change));
  for(const wrong of [
    String(url).replace('127.0.0.1','remote.invalid'),String(url).replace(':5433',':5432'),
    String(url).replace(sql.database,'postgres'),String(url).replace('limit=2','limit=20'),
    String(url)+'&host=other', String(url)+'&schema=product',String(url)+'#fragment'
  ]) assert.throws(()=>check(wrong));
  process.env.K_SERVICE='cloud';
  assert.throws(()=>check(String(url)));
});
