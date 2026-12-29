import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { normalizePath, resolveConfig } from 'vite';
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
    assert.equal(environments.client.dev.preTransformRequests, false);
  });
}

test('the paired configuration rejects unrelated listeners', () => {
  assert.throws(() => roleServerOptions(5199), /paired development port/);
});
