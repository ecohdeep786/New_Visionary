import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import fixture from '../../backend/tests/contracts/data-02/postgres-fixture.cjs';
import { provisionReleaseGrants } from './release-runtime-grants.mjs';

/* Local integration realm for the personal curriculum: the real production
 * frontend build, the registered product backend module, isolated Firebase
 * emulators and a disposable PostgreSQL schema holding every migration and the
 * reviewed bundles. Identities and accounts are synthetic; this realm is never
 * cloud acceptance. The caller owns the ports it passes and must close(). */
export const curriculumRealmDefaults = {
  base: 'http://127.0.0.1:4210', apiPort: 3010,
  authHost: '127.0.0.1:59142', firestoreHost: '127.0.0.1:58142', hubPort: 44142, projectId: 'demo-visionary-kan42',
};
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const { req, backend, stagingDatabase } = fixture;

export async function startCurriculumRealm({ root, workDir, config: override = {}, databaseUrl, note = () => {} }) {
  const config = { ...curriculumRealmDefaults, ...override };
  const { base, apiPort, authHost, firestoreHost, hubPort, projectId } = config;
  const frontend = path.join(root, 'frontend');
  if (!base.startsWith('http://127.0.0.1:') && !base.startsWith('http://localhost:') || !databaseUrl.includes('/visionary_data_test_kan42')) {
    throw Error('The curriculum realm requires loopback and disposable synthetic targets.');
  }
  // The Firestore emulator needs a Java runtime; the caller names it, as with
  // the other harnesses, instead of a machine-specific path being assumed.
  const javaHome = process.env.JAVA_HOME;
  if (!javaHome) throw Error('A Java runtime is required by the Firestore emulator: install a Temurin 21+ JRE and set JAVA_HOME to its home directory.');
  let f, app, preview, emulators, previewLog = '', emulatorLog = '';

  const emulatorDirectory = path.join(workDir, 'emulator-config');
  await mkdir(emulatorDirectory, { recursive: true });
  const emulatorScratch = path.join(emulatorDirectory, 'scratch');
  await mkdir(emulatorScratch, { recursive: true });
  await writeFile(path.join(emulatorDirectory, 'firebase.json'), JSON.stringify({
    firestore: { rules: path.join(emulatorDirectory, 'firestore.rules') },
    emulators: { ui: { enabled: false }, auth: { host: '127.0.0.1', port: Number(authHost.split(':')[1]) }, firestore: { host: '127.0.0.1', port: Number(firestoreHost.split(':')[1]) }, hub: { host: '127.0.0.1', port: hubPort }, singleProjectMode: true },
  }, null, 2));
  await writeFile(path.join(emulatorDirectory, 'firestore.rules'), "rules_version = '2';\nservice cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if true; } } }\n");
  await writeFile(path.join(emulatorDirectory, '.firebaserc'), JSON.stringify({ projects: { default: projectId } }));
  emulators = spawn('npx', ['--yes', 'firebase-tools@15.33.0', 'emulators:start', '--project', projectId, '--only', 'auth,firestore', '--config', path.join(emulatorDirectory, 'firebase.json')], {
    cwd: emulatorDirectory, shell: true, windowsHide: true,
    env: { ...process.env, TEMP: emulatorScratch, TMP: emulatorScratch, TMPDIR: emulatorScratch, JAVA_HOME: javaHome, PATH: `${path.join(javaHome, 'bin')};${process.env.PATH}` }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  emulators.stdout.on('data', chunk => { emulatorLog += chunk; }); emulators.stderr.on('data', chunk => { emulatorLog += chunk; });
  for (let attempt = 0; attempt < 240; attempt++) {
    if (emulators.exitCode !== null) throw Error(`Firebase emulators exited early (${emulators.exitCode}): ${emulatorLog}`);
    try {
      const auth = await fetch(`http://${authHost}`), firestore = await fetch(`http://${firestoreHost}`), hub = await fetch(`http://127.0.0.1:${hubPort}/emulators`);
      if (auth.ok && firestore.ok && hub.ok) break;
    } catch {}
    if (attempt === 239) throw Error(`Firebase emulators did not start: ${emulatorLog}`);
    await delay(500);
  }
  await note('isolated Firebase emulators ready', { authHost, firestoreHost, projectId });

  f = await stagingDatabase({ separateProjects: Boolean(config.releaseGrantReceipt) });
  const prismaCli = req.resolve('prisma/build/index.js');
  const migration = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy', '--schema', path.join(backend, 'prisma/schema.prisma')], {
    cwd: backend, env: { ...process.env, DATABASE_URL: f.config.migrationUrl, DIRECT_URL: f.config.migrationUrl }, encoding: 'utf8', timeout: 180_000,
  });
  assert.equal(migration.status, 0, `${migration.stdout}\n${migration.stderr}`);
  const { importCurriculumBundle } = req('./dist/prisma/curriculum-import.js');
  const bundles = new Map();
  for (const name of ['cbse-secondary-2026-27.json', 'cisce-mathematics-2027.json']) {
    const bundle = JSON.parse(await readFile(path.join(backend, 'prisma/curriculum', name), 'utf8'));
    bundles.set(name, bundle);
    const result = await importCurriculumBundle(f.db, bundle);
    assert.equal(result.dryRun, false); assert.equal(result.counts.concepts, 0);
  }
  if (config.releaseGrantReceipt) {
    try {
      await provisionReleaseGrants(f, config.releaseGrantReceipt);
    } catch (error) {
      spawnSync('taskkill', ['/PID', String(emulators.pid), '/T', '/F'], { windowsHide: true });
      await f.close();
      throw error;
    }
  } else {
    await f.grantRuntime();
  }
  Object.assign(process.env, {
    NODE_ENV: 'test', FIREBASE_PROJECT_ID: projectId, FIREBASE_PROJECT_KIND: 'emulator', FIRESTORE_DATABASE_ID: '(default)',
    FIREBASE_AUTH_EMULATOR_HOST: authHost, FIRESTORE_EMULATOR_HOST: firestoreHost,
    AUTH_PUBLIC_ORIGIN: base, AUTH_RATE_LIMIT_KEY: 'curriculum-synthetic-only-key-never-for-live', AUTH_GLOBAL_LOGOUT_ENABLED: 'true',
    DATA_OVERVIEW_ENABLED: 'true', DATA_OVERVIEW_TEST_ENABLED: 'true', DATA_WORKSPACE_PROVISIONING_ENABLED: 'true', DATA_CONSENT_ENABLED: 'true',
    DATA_PERSONAL_CURRICULUM_ENABLED: 'true', DATA_WORKSPACE_DATABASE_MODE: 'synthetic', DATA_WORKSPACE_ENVIRONMENT_ID: 'curriculum-r2-local',
    DATA_WORKSPACE_RUNTIME_URL: `${f.config.runtimeUrl}&pool_timeout=5&connect_timeout=5`,
    DATA_WORKSPACE_RUNTIME_ROLE: f.runtimeRole, DATA_WORKSPACE_SCHEMA: f.schema,
  });
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (config.syntheticGuideClips) Object.assign(process.env, { DATA_GUIDE_ENABLED: 'true', DATA_GUIDE_CLIPS_ENABLED: 'true' });
  if (config.syntheticFiles) Object.assign(process.env, {
    DATA_WORKSPACE_FILES_ENABLED: 'true', DATA_WORKSPACE_FILES_STORAGE_MODE: 'local',
    DATA_WORKSPACE_FILES_STORAGE_ROOT: path.join(workDir, 'files-objects'),
  });
  req('reflect-metadata');
  const { NestFactory } = req('@nestjs/core');
  const { FirebaseProductModule } = req('./dist/src/auth/firebase-product/firebase-product.module.js');
  const { FirebaseAdminService } = req('./dist/src/auth/firebase/firebase-admin.service.js');
  app = await NestFactory.create(FirebaseProductModule, {
    logger: config.releaseGrantReceipt ? ['error'] : false, bodyParser: !config.productionDocumentsCommit,
  });
  if (config.syntheticConsents) {
    // Keep emulated identities on the disposable store. The hosted service requires its live realm.
    const { ProductConsentService } = req('./dist/src/consent/product-consent.service.js');
    const { WorkspaceRepository } = req('./dist/src/workspaces/workspace.repository.js');
    const repository = WorkspaceRepository.forConsentRuntime(f.runtime, {
      role: f.runtimeRole, schema: f.schema, database: new URL(f.config.runtimeUrl).pathname.slice(1),
    });
    app.get(ProductConsentService).store = () => repository;
  }
  if (config.syntheticProjects) {
    // The live connector requires Cloud SQL. This realm uses the same project
    // API and service with its disposable PostgreSQL runtime role.
    const projectDatabase = f.projectsRuntime ?? f.runtime;
    const { ProductProjects } = req('./dist/src/projects/product-projects.js');
    const { PrivateProjectService } = req('./dist/src/projects/project-service.js');
    process.env.DATA_BUILD_PROJECTS_ENABLED = 'true';
    let sources;
    if (config.syntheticProjectSources) {
      const { ProjectSources } = req('./dist/src/projects/project-sources.js');
      const { verifyProjectSourceAccess } = req('./dist/src/projects/project-source-authority.js');
      process.env.DATA_PROJECT_SOURCE_EDITOR_ENABLED = 'true';
      sources = new ProjectSources();
      app.get(ProductProjects).checkSourceAccess = () => projectDatabase.$transaction(verifyProjectSourceAccess);
    }
    let copilot;
    if (config.syntheticCopilot) {
      assert.ok(sources);
      const { ProjectCopilot, readyBuildCopilot } = req('./dist/src/projects/project-copilot.js');
      const { verifyProjectCopilotAccess } = req('./dist/src/projects/project-copilot-authority.js');
      process.env.DATA_BUILD_COPILOT_ENABLED = 'true';
      copilot = new ProjectCopilot();
      app.get(ProductProjects).openCopilot = async () => {
        await projectDatabase.$transaction(verifyProjectCopilotAccess);
        return projects;
      };
      app.get(ProductProjects).copilotVersion = () => projectDatabase.$transaction(readyBuildCopilot);
    }
    const projectRuntime = app.get(ProductProjects);
    let runs, deployments, apps;
    if (config.syntheticBuildAppRuntime) {
      assert.ok(sources);
      const { ProjectRuns } = req('./dist/src/projects/project-runs.js');
      const { ProjectDeployments } = req('./dist/src/projects/project-deployments.js');
      const { ProjectApps } = req('./dist/src/projects/project-apps.js');
      const { verifyProjectAppAccess } = req('./dist/src/projects/project-app-authority.js');
      const { verifyProjectRunAccess } = req('./dist/src/projects/project-run-authority.js');
      const { verifyProjectDeploymentAccess } = req('./dist/src/projects/project-deployment-authority.js');
      Object.assign(process.env, { DATA_BUILD_RUNS_ENABLED: 'true', DATA_BUILD_DEPLOYMENTS_ENABLED: 'true', DATA_BUILD_APPS_ENABLED: 'true' });
      runs = new ProjectRuns(true);
      deployments = new ProjectDeployments();
      apps = new ProjectApps(config.syntheticBuildAppRuntime, runs, deployments);
      projectRuntime.checkRunAccess = () => projectDatabase.$transaction(verifyProjectRunAccess);
      projectRuntime.checkDeploymentAccess = () => projectDatabase.$transaction(verifyProjectDeploymentAccess);
      projectRuntime.openBuildApps = async () => {
        await projectDatabase.$transaction(verifyProjectAppAccess);
        return projects;
      };
    }
    const projects = new PrivateProjectService(projectDatabase, undefined, undefined, undefined, undefined, sources, runs, deployments, copilot, apps);
    projectRuntime.open = async () => projects;
    projectRuntime.continuityConnection = async () => projectDatabase;
  }
  const admin = app.get(FirebaseAdminService).getAuth();

  const vite = path.join(frontend, 'node_modules/vite/bin/vite.js');
  const output = config.isolatedFrontendBuild ? ['--outDir', path.join(workDir, 'frontend-dist')] : [];
  const buildEnv = {
    ...process.env, VITE_FIREBASE_API_KEY: 'fake-api-key', VITE_FIREBASE_AUTH_DOMAIN: `${projectId}.firebaseapp.com`,
    VITE_FIREBASE_PROJECT_ID: projectId, VITE_FIREBASE_APP_ID: '1:000000000000:web:curriculumrealm',
    VITE_FIREBASE_EMULATOR_TEST_ENABLED: 'true', VITE_FIREBASE_AUTH_EMULATOR_URL: `http://${authHost}/`,
  };
  const build = spawnSync(process.execPath, [vite, 'build', ...output], { cwd: frontend, env: buildEnv, encoding: 'utf8', timeout: 180_000 });
  assert.equal(build.status, 0, `${build.stdout}\n${build.stderr}`);
  const serverDir = path.join(workDir, 'server');
  const renderer = spawnSync(process.execPath, [vite, 'build', '--ssr', 'src/entry-server.jsx', '--outDir', serverDir],
    { cwd: frontend, env: buildEnv, encoding: 'utf8', timeout: 180_000 });
  assert.equal(renderer.status, 0, `${renderer.stdout}\n${renderer.stderr}`);
  if (config.productionDocumentsCommit) {
    assert.ok(config.isolatedFrontendBuild, 'The product document test needs adjacent private and public builds.');
    const { configureProductionHttp } = req('./dist/src/platform/production-http.js');
    const { productPage } = req('./dist/src/platform/product-page.js');
    const { productionReadiness } = req('./dist/src/platform/production-readiness.js');
    const { ProductProjects } = req('./dist/src/projects/product-projects.js');
    const { ConfigService } = req('@nestjs/config');
    const { WorkspaceRuntimeConnection } = req('./dist/src/overview/workspace-runtime-connection.js');
    const { FirebaseProductService } = req('./dist/src/auth/firebase-product/firebase-product.service.js');
    const publicRoot = path.join(workDir, 'frontend-dist');
    const origin = 'https://' + new URL(base).host;
    configureProductionHttp(app, { publicRoot, origin, trustedProxyHops: 1,
      render: productPage(app, publicRoot, origin), releaseCommit: config.productionDocumentsCommit,
      firebaseAuthDomain: buildEnv.VITE_FIREBASE_AUTH_DOMAIN,
      microphone: config.liveVoice === true,
      clipMicrophone: config.syntheticGuideClips === true,
      requestTelemetry: config.requestTelemetry,
      readiness: productionReadiness(app.get(ConfigService), app.get(WorkspaceRuntimeConnection), app.get(FirebaseProductService), app.get(ProductProjects)),
    });
  } else {
    app.use(req('cookie-parser')());
    app.setGlobalPrefix('api');
  }
  if (config.liveVoice) {
    const { VoiceSocket } = req('./dist/src/voice/voice-socket.js');
    app.get(VoiceSocket).attach(app.getHttpServer());
  }
  await app.listen(apiPort, '127.0.0.1');
  preview = spawn(process.execPath, [vite, 'preview', '--host', new URL(base).hostname, '--port', String(new URL(base).port), '--strictPort', ...output], {
    cwd: frontend, env: { ...buildEnv, VISIONARY_WORKTREE_RENDERER: path.join(serverDir, 'entry-server.cjs'),
      VITE_FIREBASE_AUTH_EMULATOR_URL: `http://${authHost}`, VITE_PREVIEW_API_TARGET: `http://127.0.0.1:${apiPort}` },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  preview.stdout.on('data', chunk => { previewLog += chunk; }); preview.stderr.on('data', chunk => { previewLog += chunk; });
  for (let attempt = 0; attempt < 120; attempt++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    if (attempt === 119) throw Error(`Preview did not start: ${previewLog}`);
    await delay(250);
  }

  return {
    app, admin, f, bundles, importCurriculumBundle, base, apiPort,
    logs: () => ({ previewLog, emulatorLog }),
    async close() {
      if (app && (config.productionDocumentsCommit || config.syntheticBuildAppRuntime || config.syntheticGuideClips)) {
        // Drain the compiled HTTP handlers before closing their Firestore client.
        const server = app.getHttpServer();
        const deadline = setTimeout(() => server.closeAllConnections(), 7500);
        try { await new Promise(resolve => server.close(resolve)); }
        finally { clearTimeout(deadline); }
      }
      if (preview) spawnSync('taskkill', ['/PID', String(preview.pid), '/T', '/F'], { windowsHide: true });
      if (app) await app.close().catch(() => {});
      if (emulators) spawnSync('taskkill', ['/PID', String(emulators.pid), '/T', '/F'], { windowsHide: true });
      if (f) await f.close().catch(error => console.error(`Synthetic schema cleanup failed: ${error}`));
    },
  };
}
