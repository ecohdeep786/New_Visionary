'use strict';
// Launched only by the two Windows development portals. No TCP server, no
// service account keys and no SQL credentials in the Vite process.
const { createRequire } = require('node:module');
const { join, resolve } = require('node:path');
const { readFileSync, lstatSync, realpathSync } = require('node:fs');
const { randomBytes } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const apiRoot = resolve(__dirname, '../upstream/backend');
const runtime = createRequire(join(apiRoot, 'package.json'));
const source = file => runtime('./dist-worktree/src/' + file);
const project = 'visionary-product-dev-174851';
const execute = promisify(execFile);
let phase = 'configuration';
let app, inspectionDb, timer, stopped = false;
function settings() {
  const env = process.env;
  if (process.platform !== 'win32' || !process.send || env.K_SERVICE || env.CLOUD_RUN_JOB ||
      env.NODE_ENV !== 'development' || env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST ||
      env.GOOGLE_APPLICATION_CREDENTIALS || env.VISIONARY_PAIRED_POSTGRES !== '1') throw Error();
  const file = join(env.LOCALAPPDATA, 'Visionary', 'PostgresDevelopment', 'runtime.json');
  if (realpathSync.native(file) !== file || !lstatSync(file).isFile()) throw Error();
  const cfg = JSON.parse(readFileSync(file, 'utf8'));
  if (!/^[a-f0-9]{72}$/.test(cfg.rateKey) || !/^postgresql:\/\/visionary_local_inspection:[\w-]{40,80}@127\.0\.0\.1:5433\/visionary_data_staging_app\?schema=product&connection_limit=1&pool_timeout=5&connect_timeout=5$/.test(cfg.inspection)) throw Error();
  Object.assign(env, {
    FIREBASE_PROJECT_ID: project, GOOGLE_CLOUD_PROJECT: project, GOOGLE_CLOUD_QUOTA_PROJECT: project, FIREBASE_PROJECT_KIND: 'staging',
    FIREBASE_AUTH_DOMAIN: project + '.firebaseapp.com', FIRESTORE_DATABASE_ID: 'default',
    AUTH_RATE_LIMIT_KEY: cfg.rateKey, AUTH_PUBLIC_ORIGIN: 'https://visionary-staging-911732943361.asia-south1.run.app',
    AUTH_GLOBAL_LOGOUT_ENABLED: 'false', AUTH_PHONE_SIGNIN_ENABLED: 'true', AUTH_SESSION_POLICY_VERSION: '1',
    DATA_WORKSPACE_DATABASE_MODE: 'worktree-postgres', DATA_PROJECTS_DATABASE_MODE: 'worktree-postgres',
    DATA_WORKSPACE_SQL_INSTANCE: 'visionary-staging-sql', DATA_WORKSPACE_DATABASE_NAME: 'visionary_data_staging_app',
    DATA_WORKSPACE_ENVIRONMENT_ID: project, DATA_WORKSPACE_RUNTIME_ROLE: 'visionary_staging_runtime',
    DATA_WORKSPACE_SCHEMA: 'product', DATA_WORKSPACE_RUNTIME_URL: cfg.workspace, DATA_PROJECTS_RUNTIME_URL: cfg.projects,
    DATA_PROJECT_UPLOAD_BUCKET: project + '-file-quarantine', DATA_PROJECT_DOWNLOAD_CONSENT_VERSION: 'dev-qa-saved-file-v1',
    DATA_WORKSPACE_FILES_ENABLED: 'false', DATA_WORKSPACE_FILES_STORAGE_MODE: 'gcs', BILLING_MODE: 'test'
  });
  for (const capability of [
    'WORKSPACE_PROVISIONING','OVERVIEW','PUBLISHED_LIBRARY','PERSONAL_CURRICULUM','LIBRARY_READING_RESUME',
    'PLAN_DEFERRALS','CONTINUITY','GUIDE','BUILD_PROJECTS','PROJECT_UPLOADS','PROJECT_REVISION_FILES','PROJECT_DOWNLOADS',
    'CONSENT','CLASSROOM','CAREER','ORGANIZATION','ORGANIZATION_COHORTS','ORGANIZATION_CURRICULUM',
    'ORGANIZATION_ANALYTICS','ORGANIZATION_NOTIFICATIONS','ORGANIZATION_SEAT_REQUESTS','WORKSPACE_SETTINGS',
    'NOTIFICATIONS','SUPPORT_CASES'
  ]) env['DATA_' + capability + '_ENABLED'] = 'true';
  return cfg.inspection;
}

// Only SQL queue coordination runs here. The scanner, originals and quarantine
// remain in the development cloud project. Never trigger the hosted SQL worker.
function scanner(url, token) {
  const { PrismaClient } = runtime('@prisma/client');
  const files = source('file');
  const { ProjectInspectionQueue, GcsQuarantineStorage, OriginalStorage,
    UploadService, PostgresFileStore, ManifestService, PostgresManifestStore } = files;
  inspectionDb = new PrismaClient({ datasources: {db:{url}} });
  const queue = new ProjectInspectionQueue(inspectionDb);
  const quarantine = new GcsQuarantineStorage(project + '-file-quarantine', token);
  const originals = new OriginalStorage(project + '-file-originals', token);
  const inspector = require('./paired-inspection.cjs')(token,files);
  // Two independent inspections (scan and promotion) fit one seven-minute lease.
  const policy = {...files.DEFAULT_FILE_POLICY,inspectionTimeoutMs:180000};
  let running;
  async function drain() {
    for (let n=0;n<3 && !stopped;n++) {
      const claim = await queue.claim();
      if (!claim) return;
      try {
        const uploads = new UploadService(new PostgresFileStore(inspectionDb, claim), quarantine, inspector, policy);
        const file = await uploads.scan(claim.uploadId, claim.uid);
        if (file.state !== 'REJECTED') {
          const manifest = new ManifestService(new PostgresManifestStore(inspectionDb, claim), uploads, originals);
          await manifest.promote(claim.uid,claim.uploadId,claim.objectId);
        }
        await queue.settle(claim,true);
      } catch {
        await queue.settle(claim,false);
        throw Error('Inspection will retry');
      }
    }
  }
  return () => {
    if (!running) running = drain().finally(() => { running = undefined; });
    return running;
  };
}

function googleIdentity() {
  const { GoogleAuth, OAuth2Client } = runtime('google-auth-library');
  const { Firestore } = runtime('firebase-admin/firestore');
  const client = new OAuth2Client();
  client.quotaProjectId = project;
  let refreshing;
  client.refreshHandler = () => {
    if (!refreshing) refreshing = execute(process.env.ComSpec,
      ['/d','/s','/c','gcloud.cmd auth print-access-token --quiet'],
      {windowsHide:true,timeout:30000,maxBuffer:32768})
      .then(({stdout}) => ({access_token: stdout.trim(), expiry_date:Date.now()+600000}))
      .catch(() => {throw Error('Cloud authentication failed');})
      .finally(() => {refreshing = undefined;});
    return refreshing;
  };
  const auth = new GoogleAuth({ authClient:client, projectId:project });
  const storageToken = async () => {
    const result = await client.getAccessToken();
    if (!result.token) throw Error('Cloud authentication unavailable');
    return result.token;
  };
  return {
    firestore:new Firestore({auth,projectId:project,databaseId:'default'}),
    credential:{getAccessToken:async () => ({access_token:await storageToken(),expires_in:300})},
    storageToken,
  };
}

async function start() {
  const inspection = settings();
  phase = 'compiled NestJS modules';
  runtime('reflect-metadata');
  const google = googleIdentity();
  source('auth/firebase/paired-identity').registerPairedIdentity(google);
  const { NestFactory } = runtime('@nestjs/core');
  const { FirebaseProductModule } = source('auth/firebase-product/firebase-product.module');
  const { FirebaseProductService } = source('auth/firebase-product/firebase-product.service');
  const { WorkspaceRuntimeConnection } = source('overview/workspace-runtime-connection');
  const { assertWorkspaceRuntimeIdentity } = source('workspaces/workspace-runtime-identity');
  const { ProductProjects } = source('projects/product-projects');
  const { productJson } = source('platform/product-json');
  const { beginProductRequest } = source('platform/product-request-reference');
  const secret = randomBytes(32).toString('hex');
  const pipe = '\\\\.\\pipe\\visionary-' + randomBytes(20).toString('hex');
  phase = 'NestJS initialization';
  app = await NestFactory.create(FirebaseProductModule,{bodyParser:false,logger:false,abortOnError:false});
  app.use((req,res,next) => {
    if (req.headers['x-visionary-pipe'] !== secret || !req.url.startsWith('/api/')) {
      res.writeHead(403);res.end();return;
    }
    delete req.headers['x-visionary-pipe'];
    beginProductRequest(res);
    res.setHeader('Cache-Control','private, no-store');
    next();
  });
  app.use(productJson);
  app.use(runtime('cookie-parser')());
  app.setGlobalPrefix('api');
  await app.init();
  // WebSocket upgrades do not pass through Express middleware. Admit only
  // requests from the paired proxy, then let the normal ticket check run.
  const { VoiceSocket } = source('voice/voice-socket');
  const { EventEmitter } = require('node:events');
  const voiceServer = new EventEmitter();
  app.get(VoiceSocket).attach(voiceServer);
  app.getHttpServer().on('upgrade', (req, socket, head) => {
    if (req.headers['x-visionary-pipe'] !== secret ||
        !/^\/api\/workspaces\/[^/?#]+\/voice\/sessions\/[^/?#]+$/.test(req.url)) return socket.destroy();
    delete req.headers['x-visionary-pipe'];
    voiceServer.emit('upgrade',req,socket,head);
  });
  phase = 'development database ownership';
  const {client,identity} = app.get(WorkspaceRuntimeConnection).connect();
  await client.$transaction(tx => assertWorkspaceRuntimeIdentity(tx, identity));
  phase = 'development project grants';
  const projects = app.get(ProductProjects);
  const wake = scanner(inspection, google.storageToken);
  projects.setDevelopmentScanner(async () => { void wake().catch(() => console.warn('Inspection retry pending.')); });
  await projects.openUploads();
  await projects.openDownloads();
  phase = 'Firebase development credentials';
  const accounts = app.get(FirebaseProductService);
  await accounts.confirmDatabaseIdentity();
  await accounts.getDatabase().collection('visionary_auth_limits').doc('development-readiness').get();
  phase = 'private transport';
  await app.listen(pipe);
  process.send({pipe,secret});
  const recover = () => void wake().catch(() => console.warn('Local inspection queue unavailable.'));
  timer = setInterval(recover, 60000);
  recover();
}
async function close() {
  if (stopped) return;
  stopped = true;
  clearInterval(timer);
  setTimeout(() => process.exit(1),7000).unref();
  await app?.close();
  await inspectionDb?.$disconnect();
  process.exit(0);
}
process.on('disconnect',close);
process.on('message',msg=>{ if(msg==='stop') void close(); });
start().catch(error=>{
  const code = /^(P\d{4}|\d{1,3}|MODULE_NOT_FOUND|[A-Z_]{3,50})$/.test(String(error.code)) ? error.code : '';
  console.error('Development backend failed at ' + phase,code);
  process.exit(1);
});
