'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { executeSandbox } = require('./sandbox-process.cjs');

test('runs the saved module graph in a guest without host APIs', async () => {
  const result = await executeSandbox([
    { path: 'index.js', text: "import { sum } from './lib/sum.js'; console.log(sum(2, 3), typeof fetch, typeof require, typeof process);" },
    { path: 'lib/sum.js', text: 'export const sum = (a, b) => a + b;' },
  ]);
  assert.deepEqual(result, { code: 'ok', events: [{ kind: 'stdout', message: '5 undefined undefined undefined' }], preview: null });
});

test('compiles a static preview with local CSS and removes active HTML controls', async () => {
  const result = await executeSandbox([
    { path: 'index.html', text: '<link rel="stylesheet" href="styles/class.css"><main><h1>Notebook</h1><form><input></form><a href="https://example.test">Read more</a></main>' },
    { path: 'styles/class.css', text: 'main { padding: 1rem; }' },
  ]);
  assert.equal(result.code, 'ok');
  assert.match(result.preview, /<h1>Notebook<\/h1>/);
  assert.match(result.preview, /main \{ padding: 1rem; \}/);
  assert.match(result.preview, /default-src 'none'/);
  assert.match(result.preview, /<a>Read more<\/a>/);
  assert.doesNotMatch(result.preview, /<form|<input|https:\/\//);
});

test('renders a JavaScript result from pinned project modules through the HTML policy', async () => {
  const result = await executeSandbox([
    { path: 'index.html', text: '<main><h1>Fallback page</h1></main>' },
    { path: 'index.js', text: `import { count } from './notes.js';
      const total = await Promise.resolve(count);
      renderPreview('<link rel="stylesheet" href="report.css"><main><h1>Specimens: ' + total + '</h1><script>example()</script></main>');` },
    { path: 'notes.js', text: 'export const count = 3;' },
    { path: 'report.css', text: 'main { padding: 1rem; }' },
  ]);
  assert.equal(result.code, 'ok');
  assert.match(result.preview, /<h1>Specimens: 3<\/h1>/);
  assert.match(result.preview, /main \{ padding: 1rem; \}/);
  assert.match(result.preview, /default-src 'none'/);
  assert.doesNotMatch(result.preview, /Fallback page|<script/);
});

test('withholds generated HTML after errors and enforces the input and output limits', async () => {
  const failed = await executeSandbox([{ path: 'index.js', text: "renderPreview('<h1>Partial</h1>'); throw Error('incomplete');" }]);
  assert.equal(failed.code, 'program_error');
  assert.equal(failed.preview, null);
  const invalid = await executeSandbox([{ path: 'index.js', text: "renderPreview({ title: 'Invalid' });" }]);
  assert.equal(invalid.code, 'program_error');
  const large = await executeSandbox([{ path: 'index.js', text: "renderPreview('a'.repeat(32769));" }]);
  assert.equal(large.code, 'preview_limit');
  const escaped = await executeSandbox([{ path: 'index.js', text: "renderPreview('<p>' + '&'.repeat(8000) + '</p>');" }]);
  assert.equal(escaped.code, 'preview_limit');
  assert.equal(escaped.preview, null);
});

test('bounds guest wall time and console output', async () => {
  const expired = await executeSandbox([{ path: 'index.js', text: 'while (true) {}' }]);
  assert.equal(expired.code, 'time_limit');
  const log = await executeSandbox([{ path: 'index.js', text: "for (let i = 0; i < 200; i++) console.log('A'.repeat(900));" }]);
  assert.equal(log.code, 'ok');
  assert.equal(log.events.at(-1).message, 'Console output limit reached.');
  assert.ok(Buffer.byteLength(log.events.filter(event => event.kind === 'stdout').map(event => event.message).join('')) <= 8192);
});

test('reports an unavailable project import and interprets microtasks', async () => {
  const missing = await executeSandbox([{ path: 'index.js', text: "import thing from './missing.js'; console.log(thing);" }]);
  assert.equal(missing.code, 'program_error');
  const asyncValue = await executeSandbox([{ path: 'index.js', text: "const a = await Promise.resolve(7); console.log(a);" }]);
  assert.equal(asyncValue.code, 'ok');
  assert.equal(asyncValue.events[0]?.message, '7');
});
