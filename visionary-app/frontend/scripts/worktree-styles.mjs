// Development only. Both role servers share public CSS, never account data,
// Vite module graphs, rendered pages or requests.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { Worker, parentPort, workerData } from 'node:worker_threads';

const require = createRequire(import.meta.url);
const hash = value => createHash('sha256').update(value).digest('hex');
const globs = new Set(['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx', '**/*.{ts,tsx,js,jsx}']);

async function fingerprint(root, css) {
  const src = join(root, 'src');
  const entries = await readdir(src, { recursive: true, withFileTypes: true });
  if (entries.some(file => file.isSymbolicLink())) return null;
  const files = entries
    .filter(entry => entry.isFile() && /\.[jt]sx?$/.test(entry.name))
    .map(entry => join(entry.parentPath, entry.name)).sort();
  files.push(...['index.html', 'tailwind.config.js', 'postcss.config.js', 'package-lock.json'].map(name => join(root, name)));
  const digests = [];
  for (let i = 0; i < files.length; i += 32) {
    digests.push(...await Promise.all(files.slice(i, i + 32).map(async file => hash(await readFile(file)))));
  }
  return hash(JSON.stringify([root, css, files, digests, hash(await readFile(new URL(import.meta.url)))]));
}

async function compile(root, css) {
  const postcss = require('postcss');
  const tailwind = require('tailwindcss');
  const output = await postcss([tailwind(join(root, 'tailwind.config.js'))])
    .process(postcss.fromJSON(css), { from: join(root, 'src/index.css') });
  return { tree: output.root.toJSON(), messages: output.messages };
}

if (workerData?.visionaryStyles) {
  parentPort.postMessage(await compile(workerData.root, workerData.css));
}

function offThread(root, css) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { visionaryStyles: true, root, css } });
    worker.once('message', resolve);
    worker.once('error', error => reject(new Error(error.message)));
    worker.once('exit', () => reject(Error('The stylesheet worker stopped without a result.')));
  });
}

// Only persist the exact content scope we fingerprint. New configuration
// dependencies or globs still compile normally, without reusing this cache.
function knownScope(root, messages) {
  const expected = ['index.html', 'tailwind.config.js'].map(file => join(root, file));
  return messages.every(message => {
    if (message.type === 'dependency') return expected.includes(resolve(message.file));
    return message.type === 'dir-dependency' && resolve(message.dir) === join(root, 'src') && globs.has(message.glob);
  });
}

async function reuse(root, css, key) {
  const directory = join(root, 'node_modules/.visionary-styles');
  const path = join(directory, hash(root) + '.json');
  try {
    const entry = JSON.parse(await readFile(path, 'utf8'));
    if (entry.key === key && entry.digest === hash(JSON.stringify(entry.result)) &&
        knownScope(root, entry.result.messages)) return entry.result;
  } catch { /* A missing or invalid local cache is a miss. */ }

  const result = await offThread(root, css);
  // Do not publish a result across a concurrent source edit.
  if (!knownScope(root, result.messages) || key !== await fingerprint(root, css)) return result;
  const temporary = path + '.' + randomUUID() + '.tmp';
  try {
    await mkdir(directory, { recursive: true });
    await writeFile(temporary, JSON.stringify({ key, digest: hash(JSON.stringify(result)), result }));
    await rename(temporary, path);
  } catch {
    await unlink(temporary).catch(() => {});
  }
  return result;
}

export function pairedPostcss(root = process.cwd(), config) {
  // If the ordinary project pipeline changes, let Vite load it as-is.
  const expected = { plugins: { tailwindcss: { config: join(root, 'tailwind.config.js') }, autoprefixer: {} } };
  if (config !== undefined && JSON.stringify(config) !== JSON.stringify(expected)) return undefined;
  const pending = new Map();
  let standard;
  const entry = join(root, 'src/index.css');
  return { plugins: [{
    postcssPlugin: 'visionary-paired-tailwind',
    async Once(tree, { result }) {
      if (resolve(result.opts.from) !== entry) {
        standard ??= require('tailwindcss')(join(root, 'tailwind.config.js'));
        for (const plugin of standard.plugins) await plugin(tree, result);
        return;
      }
      // Preserve the origin of each imported rule. Vite resolves relative
      // asset URLs from these source locations after our plugin has run.
      const css = tree.toJSON();
      const key = await fingerprint(root, css);
      if (key && !pending.has(key)) pending.set(key, reuse(root, css, key).finally(() => pending.delete(key)));
      const built = await (key ? pending.get(key) : offThread(root, css));
      result.messages.push(...built.messages);
      const parsed = require('postcss').fromJSON(built.tree);
      tree.removeAll().append(parsed);
    },
  }, require('autoprefixer')()] };
}
