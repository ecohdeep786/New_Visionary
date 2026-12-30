import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { createServer, normalizePath, resolveConfig } from 'vite';
import { roleServerOptions } from '../scripts/worktree-rendering.mjs';

for (const port of [5197, 5198]) {
  test('the paired watcher skips generated trees and keeps live edits on ' + port, async () => {
    const root = resolve('workspace with spaces');
    const options = roleServerOptions(port, root);
    const { server, environments, cacheDir } = await resolveConfig({
      ...options, root, configFile: false, envFile: false,
    }, 'serve');
    assert.equal(server.port, port);
    assert.equal(server.host, '127.0.0.1');
    assert.equal(server.strictPort, true);
    assert.equal(server.open, false);
    assert.ok(cacheDir.endsWith('/.vite-' + port));
    assert.equal(server.watch.usePolling, true);
    assert.ok(server.watch.interval >= 750 && server.watch.interval <= 1000);
    assert.ok(server.watch.binaryInterval >= server.watch.interval);
    const excluded = server.watch.ignored;
    const path = relative => normalizePath(resolve(root, relative));
    for (const name of ['artifacts', 'dist', 'build', 'tests']) {
      assert.ok(excluded.includes(path(name)), name);
    }
    for (const name of ['index.html', 'src/main.jsx', 'src/components/build/Button.jsx', 'public/favicon.svg', 'scripts/worktree-dev.mjs']) {
      assert.equal(excluded.some(prefix => path(name) === prefix || path(name).startsWith(prefix + '/')), false, name);
    }
    assert.equal(server.preTransformRequests, false);
    assert.deepEqual(server.warmup?.clientFiles ?? [], port === 5197 ? ['./src/index.css'] : []);
    assert.deepEqual(server.warmup?.ssrFiles ?? [], []);
    assert.equal(environments.client.dev.preTransformRequests, false);
  });

  test('the paired optimizer prepares browser dependencies without scanning every route on ' + port, async () => {
    const resolved = await resolveConfig({ ...roleServerOptions(port), envFile: false }, 'serve');
    const deps = resolved.environments.client.optimizeDeps;
    assert.deepEqual(deps.entries, []);
    assert.equal(deps.holdUntilCrawlEnd, false);
    assert.equal(Boolean(deps.noDiscovery), false);
    for (const name of ['react', 'react-dom/client', 'react-router-dom', 'firebase/app', 'firebase/auth',
      '@radix-ui/react-dialog', 'lucide-react', 'saxes', 'react-markdown']) {
      assert.ok(deps.include.includes(name), name);
    }
    assert.ok(deps.esbuildOptions.plugins.some(p => p.name === 'visionary-firebase-heartbeat'));
    assert.ok(!resolved.environments.ssr.optimizeDeps.include.includes('firebase/auth'));
  });

  test('PDF stays on demand and icon imports use the packaged bundle on ' + port, async () => {
    const resolved = await resolveConfig({ ...roleServerOptions(port), envFile: false }, 'serve');
    const deps = resolved.environments.client.optimizeDeps;
    assert.equal(deps.include.includes('pdfjs-dist'), false);
    assert.ok(deps.exclude.includes('pdfjs-dist'));
    assert.equal(deps.esbuildOptions.sourcemap, false);
    assert.ok(deps.needsInterop.includes('lucide-react'));
    assert.ok(deps.esbuildOptions.plugins.some(p => p.name === 'visionary-paired-icons'));
    const lookup = resolved.createResolver();
    const require = createRequire(import.meta.url);
    for (const [specifier, target] of [
      ['pdfjs-dist', 'pdfjs-dist/build/pdf.min.mjs'],
      ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdfjs-dist/build/pdf.worker.min.mjs'],
    ]) {
      assert.equal(await lookup(specifier), normalizePath(require.resolve(target)), specifier);
    }
  });
}

test('the browser icon entry compiles from the single-file distribution', async () => {
  const { build } = await import('esbuild');
  const { metafile } = await build({
    ...roleServerOptions(5197).optimizeDeps.esbuildOptions,
    entryPoints: ['lucide-react'], external: ['react'], bundle: true, format: 'esm', write: false, metafile: true,
  });
  assert.deepEqual(Object.keys(metafile.inputs), ['node_modules/lucide-react/dist/cjs/lucide-react.js']);
});

test('paired development can execute server-rendered icon imports', async () => {
  const options = roleServerOptions(5197);
  const server = await createServer({
    ...options, configFile: false, envFile: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [{
      name: 'viewer-controls',
      resolveId(id) { if (id === 'virtual:controls') return '\0controls'; },
      load(id) {
        if (id === '\0controls') return "import { ChevronLeft, ChevronRight } from 'lucide-react'; export default [ChevronLeft, ChevronRight];";
      },
    }],
  });
  try {
    const { default: controls } = await server.ssrLoadModule('virtual:controls');
    assert.deepEqual(controls.map(control => control.displayName), ['ChevronLeft', 'ChevronRight']);
  } finally { await server.close(); }
});

test('ordinary builds retain PDF and icon ESM entry points', async () => {
  const config = await resolveConfig({ envFile: false }, 'build');
  const lookup = config.createResolver();
  assert.match(await lookup('pdfjs-dist'), /\/build\/pdf\.mjs$/);
  assert.match(await lookup('lucide-react'), /\/esm\/lucide-react\.js$/);
});

test('the paired configuration rejects unrelated listeners', () => {
  assert.throws(() => roleServerOptions(5199), /paired development port/);
});

test('startup explains cloud reauthentication without printing credentials or CLI output', async () => {
  const { startupFailure } = await import('../scripts/worktree-rendering.mjs');
  for (const stderr of ['Reauthentication is required. cannot prompt', 'invalid_rapt', 'Please run gcloud auth login']) {
    const message = startupFailure({ code: 1, stderr: stderr + ' SYNTHETIC_SECRET' });
    assert.match(message, /gcloud auth login/);
    assert.doesNotMatch(message, /SYNTHETIC_SECRET/);
  }
  const failure = startupFailure({ code: 'ETIMEDOUT', message: 'SYNTHETIC_SECRET' });
  assert.match(failure, /timed out/i);
  assert.doesNotMatch(failure, /SYNTHETIC_SECRET|auth login/);
  assert.doesNotMatch(startupFailure(Error('SYNTHETIC_SECRET')), /SYNTHETIC_SECRET|auth login/);
  assert.equal(startupFailure({ name: 'WorktreeConfigError', message: 'Reserved port' }), 'Reserved port');
});
