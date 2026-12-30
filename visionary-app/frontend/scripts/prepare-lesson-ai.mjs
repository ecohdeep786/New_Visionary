// Optional dev assets only. Run this file with Node 24 and system tar.
// --check verifies an existing installation offline. Nothing starts a server.
// The browser must disable remote models and point both localModelPath and
// backends.onnx.wasm.wasmPaths at the matching same-origin directories.
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../lesson-ai.local/', import.meta.url));
const check = process.argv.includes('--check');
const partSize = 4 * 1024 * 1024;

// Immutable revisions. LFS digests are the upstream SHA-256 values. For the
// small Git files, the bytes were checked against each pinned Git blob before
// computing their SHA-256. The model cards identify Apache-2.0 except for
// English Moonshine Tiny, which uses the upstream MIT license (section 1).
const moonshine = 'onnx-community/moonshine-tiny-ONNX';
const models = [
  [moonshine, 'a6da1241cd305dcd64eab1edbd615f2bb9aabb95', {
    'README.md': [904, 'a335c967aac0a7933b210011590b89e5040b30a53e1930e1d801224df78cf153'],
    'config.json': [921, '558e1e02069137c796ace1e50c48d8fe451f04a295929138e6bea885517f0edb'],
    'tokenizer.json': [3761754, '7b913404bdd039af4756783218af4440bc07fb7d6d8258d677e34f95b3ec416f'],
    'tokenizer_config.json': [135735, 'edaee394565d428ea98a663ae7209cdcfeefc5585c42d7a570ff7c986df2cd15'],
    'generation_config.json': [147, 'f9b3f711b57be7def2e50a8942f64f36ee0a55fad5b84ff93a687b6c5bcc1d44'],
    'preprocessor_config.json': [128, 'fa43a7017ef85cd1d0fba0d9aae77c8adb16990ae6f11115631f41ec5d8aa679'],
    'onnx/encoder_model_quantized.onnx': [7937661, 'c6fc4b7bc5af75c0591fd157a1f3829b533d18e9769a888fd95a62e470dd4f4a'],
    'onnx/decoder_model_merged_quantized.onnx': [20243286, 'eed87831c3a6103534aae7d47a5d485025c659a1323901513961c39fe8a1a367'],
  }],
  ['Xenova/all-MiniLM-L6-v2', '751bff37182d3f1213fa05d7196b954e230abad9', {
    'config.json': [650, '7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7'],
    'README.md': [1767, '63ea99bf681a2e9eda4f6a537d5ed8fda95d1677111656da37e9cfd080c3af02'],
    'tokenizer.json': [711661, 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0'],
    'tokenizer_config.json': [366, '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3'],
    'onnx/model_quantized.onnx': [22972370, 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1'],
  }],
  ['HuggingFaceTB/SmolLM2-135M-Instruct', '12fd25f77366fa6b3b4b768ec3050bf629380bac', {
    'config.json': [861, '8eb740e8bbe4cff95ea7b4588d17a2432deb16e8075bc5828ff7ba9be94d982a'],
    'README.md': [6772, '4f97533ad95b1b2fea15fbc075c01b94578ebdd7c8138888fa43fa3abd530dc4'],
    'tokenizer.json': [2104556, '9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c'],
    'tokenizer_config.json': [3764, '4ec77d44f62efeb38d7e044a1db318f6a939438425312dfa333b8382dbad98df'],
    'generation_config.json': [132, '87b916edaaab66b3899b9d0dd0752727dff6666686da0504d89ae0a6e055a013'],
    'onnx/model_quantized.onnx': [137147981, 'ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39'],
  }],
];

async function present(file, size, sha) {
  try {
    if ((await stat(file)).size !== size) return false;
    const hash = createHash('sha256');
    for await (const bytes of createReadStream(file)) hash.update(bytes);
    return hash.digest('hex') === sha;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function asset(name, size, sha, load) {
  const file = join(root, name);
  if (await present(file, size, sha)) return;
  if (check) throw Error('Missing or incorrect local asset: ' + name);
  const bytes = await load();
  if (bytes.length !== size || createHash('sha256').update(bytes).digest('hex') !== sha) {
    throw Error('Incorrect asset digest: ' + name);
  }
  await mkdir(dirname(file), { recursive: true });
  const part = file + '.' + randomUUID() + '.part';
  try {
    await writeFile(part, bytes, { flag: 'wx' });
    await rename(part, file);
  } finally {
    await unlink(part).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  console.log('Prepared', name);
}

// Download sequential fixed-size ranges for weights, with no partial file
// exposed to inference. Reject short/oversized responses or a stale CDN range.
async function download(url, size, chunk = size) {
  const bytes = Buffer.alloc(size);
  for (let start = 0; start < size; start += chunk) {
    const end = Math.min(start + chunk, size);
    const range = 'bytes=' + start + '-' + (end - 1);
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url, {
          headers: chunk < size ? { Range: range } : {},
          credentials: 'omit', signal: AbortSignal.timeout(45000),
        });
        if (chunk < size ? response.status !== 206 ||
            response.headers.get('content-range') !== 'bytes ' + start + '-' + (end - 1) + '/' + size
          : response.status !== 200) {
          await response.body?.cancel();
          throw Error('Unexpected HTTP status or range: ' + response.status);
        }
        let offset = start;
        for await (const block of response.body) {
          if (offset + block.length > end) throw Error('Oversized response');
          bytes.set(block, offset);
          offset += block.length;
        }
        if (offset !== end) throw Error('Incomplete response');
        break;
      } catch (error) {
        if (attempt === 3) throw Error('Could not fetch ' + url + ' (' + range + ')', { cause: error });
      }
    }
  }
  return bytes;
}

// Read only named members of the integrity-checked npm archives via stdout.
// No package installation, install scripts or project dependency changes.
function packageFile(path, size, integrity) {
  let archive;
  return async member => {
    if (!archive) {
      archive = await download('https://registry.npmjs.org/' + path, size);
      if ('sha512-' + createHash('sha512').update(archive).digest('base64') !== integrity) {
        throw Error('Package integrity mismatch: ' + path);
      }
    }
    return execFileSync('tar', ['-xzOf', '-', 'package/' + member], {
      input: archive, windowsHide: true, timeout: 30000, maxBuffer: 24 * 1024 * 1024,
    });
  };
}

const transformers = packageFile('@huggingface/transformers/-/transformers-3.8.1.tgz', 10482401,
  'sha512-tsTk4zVjImqdqjS8/AOZg2yNLd1z9S5v+7oUPpXaasDRwEDhB+xnglK1k5cad26lL5/ZIaeREgWWy0bs9y9pPA==');
const onnx = packageFile('onnxruntime-web/-/onnxruntime-web-1.22.0-dev.20250409-89f8206ba4.tgz', 20239097,
  'sha512-0uS76OPgH0hWCPrFKlL8kYVV7ckM7t/36HfbgoFw6Nd0CZVVbQC4PkrR8mBX8LtNUFZO25IQBqV2Hx2ho3FlbQ==');
const apache = path => asset(path, 11358, 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  () => transformers('LICENSE'));
await apache('runtime/LICENSE-transformers.txt');
await asset('runtime/LICENSE-onnxruntime.txt', 1073, '2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c',
  () => download('https://raw.githubusercontent.com/microsoft/onnxruntime/89f8206ba4f1c22c39e0297fb55272e8ce8cd7d0/LICENSE', 1073));
await asset('runtime/transformers.min.js', 888173, 'aa5002b70e789798da263f5f99c62bd3e8fcd0c119258a493c40c180648365fa',
  () => transformers('dist/transformers.min.js'));
await asset('runtime/ort-wasm-simd-threaded.jsep.mjs', 44484, '08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9',
  () => onnx('dist/ort-wasm-simd-threaded.jsep.mjs'));
await asset('runtime/ort-wasm-simd-threaded.jsep.wasm', 21596019, 'c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39',
  () => onnx('dist/ort-wasm-simd-threaded.jsep.wasm'));
console.log('Verified Transformers.js and ONNX Runtime Web');

for (const [id, revision, files] of models) {
  const base = 'models/' + id + '/';
  if (id === moonshine) {
    await asset(base + 'LICENSE', 14180, 'fa7d1174dd8af6a7cd280be20b80d10095ed4c19b5b20b61a7715c3ad790dc5f',
      () => download('https://raw.githubusercontent.com/moonshine-ai/moonshine/d8d8fa29d05ca67441a7719e70099f9f48917a93/LICENSE', 14180));
  } else {
    await apache(base + 'LICENSE');
  }
  for (const [file, [size, sha]] of Object.entries(files)) {
    await asset(base + file, size, sha,
      () => download('https://huggingface.co/' + id + '/resolve/' + revision + '/' + file, size, partSize));
  }
  console.log('Verified', id, revision);
}
