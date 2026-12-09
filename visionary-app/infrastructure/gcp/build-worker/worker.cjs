'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const { Pool } = require('pg');
const { executeSandbox } = require('./sandbox-process.cjs');

const codes = {
  ok: 'Run completed.',
  program_error: 'JavaScript did not complete. Check the entry file and its imports.',
  preview_limit: 'The generated HTML preview exceeds the size limit.',
  time_limit: 'The run exceeded its execution limit.',
  worker_error: 'The runner could not complete this attempt.',
  source_unavailable: 'The saved source could not be verified.',
  access_revoked: 'Project access ended before the run could complete.',
  queue_expired: 'The run could not start before its queue deadline.',
};
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');

function workerSettings(env) {
  const staging = env.BUILD_WORKER_REALM === 'staging';
  if (!staging && env.BUILD_WORKER_REALM !== 'production') throw Error('Invalid Build worker realm.');
  const url = new URL(env.BUILD_WORKER_DATABASE_URL);
  const project = staging ? 'visionary-product-dev-174851' : 'visionary-research';
  const instance = staging ? 'visionary-staging-sql' : env.BUILD_WORKER_SQL_INSTANCE;
  const database = staging ? 'visionary_data_staging_app' : env.BUILD_WORKER_DATABASE_NAME;
  const host = '/cloudsql/' + project + ':asia-south1:' + instance;
  const user = staging ? 'visionary_staging_build_worker' : 'visionary_prod_build_worker';
  if (!/^[-a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(instance ?? '') || !/^[a-z][a-z0-9_]{0,62}$/.test(database ?? '') ||
      !['postgresql:', 'postgres:'].includes(url.protocol) || url.hostname !== 'localhost' || url.port || url.hash ||
      url.pathname !== '/' + database || decodeURIComponent(url.username) !== user || !url.password ||
      url.searchParams.get('host') !== host || url.searchParams.get('schema') !== 'product' ||
      url.searchParams.size !== 2 || Buffer.byteLength(host + '/.s.PGSQL.5432') > 107) throw Error('Invalid Build worker database binding.');
  return { host, database, user, schema: 'product', password: decodeURIComponent(url.password) };
}

function createPool({ host, database, user, schema, password, port = 5432 }) {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) throw Error('Invalid Build worker schema.');
  return new Pool({ host, database, user, password, port, max: 2, connectionTimeoutMillis: 2500,
    options: '-c search_path=' + schema, statement_timeout: 2500, application_name: 'visionary-build-worker' });
}

async function verifyWorker(pool, identity) {
  const { rows: [row] } = await pool.query(
    "SELECT current_user AS uid,current_database() AS db,current_schema() AS schema, " +
    "has_table_privilege('build_runs','SELECT') AND has_column_privilege('build_runs','lease_token','UPDATE') " +
    "AND has_column_privilege('build_runs','preview_html','UPDATE') " +
    "AND has_column_privilege('build_run_events','seq','INSERT') " +
    "AND has_table_privilege('build_runner_health','SELECT') AND has_table_privilege('build_runner_health','INSERT') " +
    "AND has_column_privilege('build_runner_health','seen_at','UPDATE') " +
    "AND NOT has_any_column_privilege('build_run_events','UPDATE') " +
    "AND NOT has_any_column_privilege('build_runs','INSERT') " +
    "AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='build_runs'::regclass AND a.attnum>0 AND NOT a.attisdropped " +
    "AND a.attname NOT IN ('status','started_at','finished_at','attempt','lease_token','lease_ends_at','event_no','result_code','preview_html') " +
    "AND has_column_privilege(a.attrelid,a.attnum,'UPDATE')) " +
    "AND NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('build_runs'::regclass,'build_run_events'::regclass, " +
    "'build_runner_health'::regclass,'build_projects'::regclass,'build_revisions'::regclass,'project_source_snapshots'::regclass) " +
    "AND has_table_privilege(c.oid,'DELETE,TRUNCATE,TRIGGER')) " +
    "AND NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('build_projects'::regclass,'build_revisions'::regclass,'project_source_snapshots'::regclass) " +
    "AND has_any_column_privilege(c.oid,'INSERT,UPDATE')) " +
    "AND NOT EXISTS (SELECT 1 FROM pg_roles r WHERE pg_has_role(current_user,r.oid,'MEMBER') " +
    "AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolreplication OR has_schema_privilege(r.oid,current_schema(),'CREATE'))) AS safe");
  if (!row?.safe || row.uid !== identity.user || row.db !== identity.database || row.schema !== identity.schema)
    throw Error('Build worker database authority unavailable.');
}

async function transaction(pool, perform) {
  const conn = await pool.connect();
  let discard = false;
  try {
    await conn.query('BEGIN');
    const result = await perform(conn);
    await conn.query('COMMIT');
    return result;
  } catch (error) {
    try { await conn.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally {
    conn.release(discard);
  }
}

async function projectScope(conn, projectId) {
  const { rows: [project] } = await conn.query('SELECT owner_uid,workspace_id FROM build_projects WHERE id=$1', [projectId]);
  if (!project) return false;
  const { owner_uid: uid, workspace_id: workspace } = project;
  // Same lock order as the project API, including deletion tombstones and membership changes.
  const { rows: people } = await conn.query('SELECT p.uid FROM persons p WHERE p.uid=$1 OR p.uid=' +
    '(SELECT w.uid FROM workspaces w WHERE w.id=$2) ORDER BY p.uid FOR UPDATE', [uid, workspace]);
  if (!people.some(person => person.uid === uid)) return false;
  const { rows: [space] } = await conn.query('SELECT uid FROM workspaces WHERE id=$1 FOR SHARE', [workspace]);
  if (!space || !people.some(person => person.uid === space.uid)) return false;
  const { rows: [membership] } = await conn.query('SELECT role FROM workspace_memberships WHERE uid=$1 AND "workspaceId"=$2 FOR SHARE',
    [uid, workspace]);
  if (space.uid !== uid && !['MEMBER', 'ADMIN'].includes(membership?.role)) return false;
  const { rowCount } = await conn.query('SELECT 1 FROM deletion_tombstones t WHERE ' +
    "(t.\"resourceType\"='workspace' AND t.\"resourceId\"=$1) OR (t.\"resourceType\"='person' AND t.uid IN ($2,$3)) LIMIT 1",
  [workspace, uid, space.uid]);
  return rowCount === 0;
}

function appendEvent(conn, run, sequence, kind, message) {
  return conn.query('INSERT INTO build_run_events(project_id,run_id,seq,kind,message) VALUES ($1,$2,$3,$4,$5)',
    [run.project_id, run.run_id, sequence, kind, message]);
}

async function claimNext(pool) {
  const { rows: [candidate] } = await pool.query("SELECT project_id,run_id FROM build_runs WHERE status='queued' " +
    "OR (status='running' AND lease_ends_at<=clock_timestamp()) ORDER BY created_at,run_id LIMIT 1");
  if (!candidate) return null;
  return transaction(pool, async conn => {
    const { project_id, run_id } = candidate;
    const allowed = await projectScope(conn, project_id);
    const { rows: [queued] } = await conn.query("SELECT attempt,created_at<clock_timestamp()-INTERVAL '3 minutes' AS expired FROM build_runs " +
      "WHERE project_id=$1 AND run_id=$2 AND (status='queued' OR (status='running' AND lease_ends_at<=clock_timestamp())) FOR UPDATE",
    [project_id, run_id]);
    if (!queued) return { skip: true };
    const state = !allowed ? 'access_revoked' : queued.attempt >= 2 ? 'worker_error' : queued.expired ? 'queue_expired' : null;
    if (state) {
      const { rows: [failed] } = await conn.query("UPDATE build_runs SET status='failed',result_code=$3,finished_at=clock_timestamp(), " +
        'lease_token=NULL,lease_ends_at=NULL,event_no=event_no+1 WHERE project_id=$1 AND run_id=$2 RETURNING event_no',
      [project_id, run_id, state]);
      await appendEvent(conn, candidate, failed.event_no, 'status', codes[state]);
      return { skip: true };
    }
    const lease = randomUUID();
    const { rows: [claimed] } = await conn.query("UPDATE build_runs SET status='running',attempt=attempt+1,lease_token=$3, " +
      "lease_ends_at=clock_timestamp()+INTERVAL '18 seconds',started_at=COALESCE(started_at,clock_timestamp()),event_no=event_no+1 " +
      'WHERE project_id=$1 AND run_id=$2 RETURNING project_id,run_id,revision_no,source_digest,content_digest,lease_token,attempt,event_no',
    [project_id, run_id, lease]);
    await appendEvent(conn, claimed, claimed.event_no, 'status', claimed.attempt === 1 ? 'Running' : 'Retrying after an interrupted attempt');
    return claimed;
  });
}

async function verifiedInput(pool, run) {
  const { rows: [row] } = await pool.query('SELECT s.source_files,r.payload_text,r.content_digest,r.files_digest ' +
    'FROM project_source_snapshots s JOIN build_revisions r ON r.project_id=s.project_id AND r.revision_no=$2 ' +
    'WHERE s.project_id=$1 AND s.digest=$3', [run.project_id, run.revision_no, run.source_digest]);
  if (!row || row.files_digest || row.content_digest !== run.content_digest || sha256(row.payload_text) !== run.content_digest)
    return null;
  const files = row.source_files;
  if (!Array.isArray(files) || !files.length || files.length > 64 ||
      files.some(file => typeof file?.path !== 'string' || typeof file.text !== 'string' || Buffer.byteLength(file.text) > 8192)) return null;
  const entries = files.map(({ path, text }) => ({ path, size: Buffer.byteLength(text), digest: sha256(text) }));
  return sha256(JSON.stringify(entries)) === run.source_digest ? files : null;
}

function finishRun(pool, run, result) {
  return transaction(pool, async conn => {
    const allowed = await projectScope(conn, run.project_id);
    const code = allowed ? result.code : 'access_revoked';
    const events = allowed ? result.events : [];
    const { rows: [finished] } = await conn.query('UPDATE build_runs SET status=$4,result_code=$5,preview_html=$6, ' +
      'finished_at=clock_timestamp(),lease_token=NULL,lease_ends_at=NULL,event_no=event_no+$7::integer ' +
      "WHERE project_id=$1 AND run_id=$2 AND status='running' AND lease_token=$3 AND lease_ends_at>clock_timestamp() RETURNING event_no",
    [run.project_id, run.run_id, run.lease_token, code === 'ok' ? 'succeeded' : 'failed', code,
      code === 'ok' ? result.preview : null, events.length + 1]);
    if (!finished) return false;
    let seq = finished.event_no - events.length;
    for (const event of events) await appendEvent(conn, run, seq++, event.kind, event.message);
    await appendEvent(conn, run, finished.event_no, 'status', codes[code]);
    return true;
  });
}

async function processRun(pool, run, interactive = false) {
  const files = await verifiedInput(pool, run);
  if (!files || (!interactive && files.some(file => file.path === 'visionary.app.json')))
    return finishRun(pool, run, { code: 'source_unavailable', events: [], preview: null });
  const controller = new AbortController();
  let reading = false;
  const interval = setInterval(async () => {
    if (reading) return;
    reading = true;
    try {
      const { rowCount } = await pool.query("SELECT 1 FROM build_runs WHERE project_id=$1 AND run_id=$2 AND status='running' " +
        'AND lease_token=$3 AND lease_ends_at>clock_timestamp()', [run.project_id, run.run_id, run.lease_token]);
      if (!rowCount) controller.abort();
    } catch {
      controller.abort();
    } finally {
      reading = false;
    }
  }, 350);
  try {
    const result = await executeSandbox(files, controller.signal);
    // The SQL fence handles cancellation even when it wins after the last poll.
    return await finishRun(pool, run, result);
  } finally {
    clearInterval(interval);
  }
}

async function runQueue(pool, identity, durationMs = 54000, interactive = false) {
  await verifyWorker(pool, identity);
  const verified = await executeSandbox([{ path: 'index.js', text: 'console.log("ready")' }]);
  if (verified.code !== 'ok' || verified.events[0]?.message !== 'ready') throw Error('Build sandbox self-check failed.');
  if (interactive) {
    const app = await executeSandbox([
      { path: 'visionary.app.json', text: '{"version":1,"entry":"app.js"}' },
      { path: 'app.js', text: 'export const initialState=()=>({});export const onAction=state=>state;export const render=()=>"<p>Ready</p>";' },
    ]);
    if (app.code !== 'ok' || !app.preview?.startsWith('<!doctype html><!--visionary-build-app-v1:')) throw Error('Interactive Build sandbox self-check failed.');
  }
  const end = Date.now() + durationMs;
  let heartbeat = 0;
  while (Date.now() < end) {
    if (Date.now() >= heartbeat) {
      const profiles = interactive ? ['isolated-v1', 'interactive-v1'] : ['isolated-v1'];
      await pool.query("INSERT INTO build_runner_health(profile,seen_at) SELECT unnest($1::text[]),clock_timestamp() " +
        'ON CONFLICT(profile) DO UPDATE SET seen_at=GREATEST(build_runner_health.seen_at,EXCLUDED.seen_at)', [profiles]);
      heartbeat = Date.now() + 5000;
    }
    const run = await claimNext(pool);
    if (!run) await wait(700);
    else if (!run.skip) await processRun(pool, run, interactive);
  }
}

if (require.main === module) {
  (async () => {
    const settings = workerSettings(process.env);
    const pool = createPool(settings);
    try { await runQueue(pool, settings, 54000, process.env.BUILD_WORKER_INTERACTIVE_ENABLED === 'true'); }
    finally { await pool.end(); }
  })().catch(() => {
    process.stderr.write('Visionary Build worker unavailable.\n');
    process.exitCode = 1;
  });
}

module.exports = { verifyWorker, createPool, claimNext, finishRun, processRun, runQueue };
