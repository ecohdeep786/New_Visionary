import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createImageSource } from './image-source.mjs';

// Exercise the same renderer, client and Nest entry point that ship together.
// The running container has only loopback and receives no cloud credentials.
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
assert.match(commit, /^[a-f0-9]{40}$/);
const source = createImageSource({ commit });
const id = 'visionary-api-check-' + randomUUID(), image = id + ':local';
const docker = args => execFileSync('docker', args, { encoding: 'utf8', timeout: 600000, maxBuffer: 8 * 1024 * 1024 });
try {
  const web = JSON.parse(readFileSync(join(source.context, 'infrastructure/gcp/firebase-web-config.json'), 'utf8'));
  const fields = ['API_KEY', 'APP_ID', 'AUTH_DOMAIN', 'MESSAGING_SENDER_ID', 'PROJECT_ID', 'STORAGE_BUCKET'];
  const webArgs = fields.flatMap(field => ['--build-arg', 'VITE_FIREBASE_' + field + '=' + web[field]]);
  docker(['build', '--file', join(source.context, 'infrastructure/gcp/Dockerfile'), '--tag', image,
    '--build-arg', 'VISIONARY_RELEASE_COMMIT=' + commit, '--build-arg', 'VISIONARY_SOURCE_MANIFEST_SHA256=' + source.digest,
    ...webArgs, source.context]);
  const env = { NODE_ENV: 'production', PORT: '8080', AUTH_PUBLIC_ORIGIN: 'https://visionary.org.in',
    AUTH_TRUST_PROXY_HOPS: '1', AUTH_RATE_LIMIT_KEY: 'synthetic-container-check-only-0000000000', FIREBASE_PROJECT_ID: 'visionary-research',
    FIRESTORE_DATABASE_ID: 'default', FIREBASE_AUTH_DOMAIN: 'visionary-research.firebaseapp.com', VISIONARY_RELEASE_COMMIT: commit };
  docker(['run', '--detach', '--name', id, '--network=none', '--read-only',
    ...Object.entries(env).flatMap(([k,v]) => ['--env', k + '=' + v]), image]);
  let ready = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    const probe = spawnSync('docker', ['exec', id, 'node', '-e', "fetch('http://127.0.0.1:8080/api/health').then(async r=>{if(r.status!==200||(await r.json()).status!=='ok')process.exitCode=1}).catch(()=>process.exitCode=1)"], { encoding: 'utf8', timeout: 5000 });
    if (probe.status === 0) { ready = true; break; }
    await new Promise(ok => setTimeout(ok, 500));
  }
  assert.ok(ready, 'Actual non-root production API must boot without SQL or Firebase access when provisioning is disabled.');
  docker(['exec', id, 'node', '-e', "const a=require('node:assert/strict');const p=require('@prisma/client');a.equal(p.Prisma.prismaVersion.client,'5.22.0');fetch('http://127.0.0.1:8080/api/account/workspace/provision',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({commandId:'synthetic-container'})}).then(r=>a.equal(r.status,403)).catch(e=>{console.error(e.message);process.exitCode=1})"]);
  docker(['exec', id, 'node', '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { existsSync } from 'node:fs';
    assert.notEqual(process.getuid(), 0);
    const get = path => fetch('http://127.0.0.1:8080' + path, { redirect: 'manual' });
    // AI-12 is an offline contract. Neither the old gateway path nor an
    // API-prefixed replacement may expose quality data in the release image.
    assert.ok(existsSync('/app/backend/dist/src/main-product.js'));
    assert.equal(existsSync('/app/backend/dist/src/qualityscope'), false);
    for (const path of ['/quality/export', '/api/quality/export']) {
      assert.equal((await get(path)).status, 404, path);
    }
    const collection = await fetch('http://127.0.0.1:8080/api/quality/collect', { method: 'POST', redirect: 'manual' });
    assert.equal(collection.status, 404);
    const lesson = await get('/dashboard/learn');
    assert.equal(lesson.status, 302);
    const destination = new URL(lesson.headers.get('location'), lesson.url);
    assert.equal(destination.pathname, '/login');
    assert.equal(destination.searchParams.get('returnTo'), '/dashboard/learn');
    assert.match(lesson.headers.get('cache-control'), /no-store/);
    const login = await get('/login');
    assert.equal(login.status, 200);
    const html = await login.text();
    assert.match(html, /id="root">[^]*?<h1/);
    assert.match(html, /id="visionary-server-state"/);
    for (const path of ['/server/entry-server.cjs', '/.vite/manifest.json']) assert.equal((await get(path)).status, 404);
  `]);
  console.log('PASS: the production image served the login page before JavaScript, redirected the protected dashboard, and enforced the API boundary as a non-root user.');
} catch (error) {
  const logs = spawnSync('docker', ['logs', id], { encoding: 'utf8', timeout: 5000 });
  console.error((logs.stdout + logs.stderr).slice(-6000)); throw error;
} finally {
  spawnSync('docker', ['rm', '--force', id], { stdio: 'ignore', timeout: 15000 });
  spawnSync('docker', ['image', 'rm', image], { stdio: 'ignore', timeout: 15000 });
  source.cleanup();
}
