import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import autoprefixer from 'autoprefixer';

const config = 'module.exports = { content: { relative: true, files: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"] } };';
const source = '@tailwind utilities; .test { @apply uppercase; user-select:none }';

async function fixture(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'visionary-css-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  await mkdir(join(root, 'src'));
  const write = (file, value) => writeFile(join(root, file), value);
  await write('index.html', '<main class="p-3"></main>');
  await write('src/home.jsx', '<div className="m-1">Private sample</div>');
  await write('src/index.css', source);
  await write('tailwind.config.js', config);
  await write('postcss.config.js', '');
  await write('package-lock.json', '{}');
  const { pairedPostcss } = await import('../scripts/worktree-styles.mjs');
  const processWith = (options, css = source) =>
    postcss(options.plugins).process(css, { from: join(root, 'src/index.css') }).then(result => result);
  const render = (css) => processWith(pairedPostcss(root), css);
  return { root, write, render, processWith, pairedPostcss };
}

test('the paired stylesheet matches the normal processor and retains source watching on a cache hit', async t => {
  const { root, processWith, render, pairedPostcss } = await fixture(t);
  const expected = await processWith({ plugins: [tailwind(join(root, 'tailwind.config.js')), autoprefixer()] });
  const pair = pairedPostcss(root);
  const [student, teacher] = await Promise.all([processWith(pair), processWith(pair)]);
  const cache = join(root, 'node_modules/.visionary-styles');
  const entries = await readdir(cache);
  assert.equal(entries.length, 1);
  const file = join(cache, entries[0]);
  assert.doesNotMatch(await readFile(file, 'utf8'), /Private sample/);
  const before = await stat(file);
  const hit = await render();
  assert.equal((await stat(file)).mtimeMs, before.mtimeMs);
  for (const output of [student, teacher, hit]) {
    assert.equal(output.css, expected.css);
    assert.ok(output.messages.some(m => m.type === 'dir-dependency' && m.glob.includes('jsx')));
    assert.ok(output.messages.some(m => m.type === 'dependency' && m.file.endsWith('index.html')));
  }
  await writeFile(file, '{broken');
  assert.equal((await render()).css, expected.css);
});

test('same-time edits, additions, deletions, HTML, config and merged CSS cannot serve prior utilities', async t => {
  const { root, write, render } = await fixture(t);
  const file = join(root, 'src/home.jsx');
  const saved = await stat(file);
  assert.match((await render()).css, /\.m-1\s*\{/);
  await write('src/home.jsx', '<div className="m-2">Private sample</div>');
  await utimes(file, saved.atime, saved.mtime);
  const changed = await render();
  assert.match(changed.css, /\.m-2\s*\{/);
  assert.doesNotMatch(changed.css, /\.m-1\s*\{/);
  await write('src/new.tsx', '<div className="p-7"/>');
  assert.match((await render()).css, /\.p-7\s*\{/);
  await rm(join(root, 'src/new.tsx'));
  await write('index.html', '<body class="p-8"/>');
  const removed = await render();
  assert.doesNotMatch(removed.css, /\.p-[37]\s*\{/);
  assert.match(removed.css, /\.p-8\s*\{/);
  await write('tailwind.config.js', config.replace('content:', 'prefix: "new-", content:'));
  await write('index.html', '<main class="new-p-8"/>');
  const updated = await render('@tailwind utilities; .imported { color: tomato }');
  assert.doesNotMatch(updated.css, /\.m-2\s*\{/);
  assert.match(updated.css, /color: tomato/);
  assert.match((await render('.changed { color: teal }')).css, /color: teal/);
});

test('imported declarations keep their own asset directory after compilation and reuse', async t => {
  const { root, pairedPostcss } = await fixture(t);
  const origin = join(root, 'src/styles/type.css');
  for (let pass = 0; pass < 2; pass++) {
    const entry = join(root, 'src/index.css');
    const tree = postcss.parse(source, { from: entry });
    tree.prepend(postcss.parse('@font-face{src:url(../assets/font.woff2)}', { from: origin }));
    const output = await postcss(pairedPostcss(root).plugins).process(tree, { from: entry });
    let found;
    output.root.walkDecls('src', d => { found = d.source.input.file; });
    assert.equal(found, origin);
  }
});

test('a broken transformation fails and a corrected retry never receives a failed result', async t => {
  const { render } = await fixture(t);
  await assert.rejects(render('@tailwind utilities; .bad { @apply unrecognized-sample; }'), /unrecognized-sample/);
  assert.match((await render()).css, /uppercase/);
});

test('a new PostCSS pipeline uses Vite config discovery and external class sources bypass storage', async t => {
  const { root, write, render, pairedPostcss } = await fixture(t);
  const plugins = { tailwindcss: { config: join(root, 'tailwind.config.js') }, autoprefixer: {} };
  assert.ok(pairedPostcss(root, { plugins }));
  assert.ok(pairedPostcss(root, { plugins: { ...plugins, cssnano: {} } }) === undefined);
  assert.ok(pairedPostcss(root, { plugins: { ...plugins, autoprefixer: { grid: true } } }) === undefined);
  await write('tailwind.config.js', config.replace('"./index.html"', '"./index.html", "./extra.html"'));
  await write('extra.html', '<main class="p-11"></main>');
  assert.match((await render()).css, /\.p-11\s*\{/);
  await write('extra.html', '<main class="p-12"></main>');
  const next = await render();
  assert.match(next.css, /\.p-12\s*\{/);
  assert.doesNotMatch(next.css, /\.p-11\s*\{/);
});
