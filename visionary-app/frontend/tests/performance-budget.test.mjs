import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'visionary-budget-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ['scripts', 'dist/assets', 'dist/.vite']) mkdirSync(join(root, name), { recursive: true });
  const script = join(root, 'scripts/qa-perf.mjs');
  copyFileSync(new URL('../scripts/qa-perf.mjs', import.meta.url), script);
  const run = (...args) => spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8', windowsHide: true, env: { ...process.env, QA_PERF_QUIET: '0' },
  });
  const asset = (name, bytes) => writeFileSync(join(root, 'dist/assets', name + '.js'), bytes);
  const manifest = entries => writeFileSync(join(root, 'dist/.vite/manifest.json'), JSON.stringify(entries));
  asset('index', 'export const start = true;');
  asset('later', 'x'.repeat(640000));
  const entry = { isEntry: true, file: 'assets/index.js', dynamicImports: ['later'] };
  const later = { file: 'assets/later.js' };
  manifest({ 'index.html': entry, later });
  assert.equal(run('--record-baseline').status, 0);
  assert.equal(run().status, 0);
  return { asset, manifest, run, entry, later };
}

test('an unchanged lazy route fails the initial budget if moved to a static import', t => {
  const { manifest, run, entry, later } = fixture(t);
  manifest({ 'index.html': { ...entry, imports: ['later'] }, later });
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /initial JS/);
  assert.equal(run('--record-baseline').status, 1, 'recording cannot raise the entry limit');
});

test('baseline recording cannot bypass the compressed entry or total limit', t => {
  const { asset, run } = fixture(t);
  const data = Buffer.alloc(300000);
  // Reproducible, poorly compressible test payload.
  let seed = 1;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = seed & 255;
  }
  asset('index', data);
  assert.match(run('--record-baseline').stderr, /initial JS gzipBytes/);
  asset('index', 'small');
  asset('later', 'x'.repeat(8500000));
  const result = run('--record-baseline');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /total JS/);
});

test('an incomplete entry graph fails closed and deferred growth still counts', t => {
  const { manifest, run, asset, entry, later } = fixture(t);
  manifest({ 'index.html': { ...entry, imports: ['missing'] }, later });
  assert.equal(run().status, 1);
  manifest({ 'index.html': entry, later });
  asset('later', 'x'.repeat(670000));
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /later\.js/);
  assert.match(result.stderr, /total JS/);
});
