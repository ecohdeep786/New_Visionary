import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { env, pipeline } from '@huggingface/transformers';
import { resultFor } from './contract.mjs';

// A worker can read only the requested role's authored catalog. There is no
// free-text input, learner history, network fallback or shared queue reader.
const [role, root] = process.argv.slice(2);
if (!['student', 'teacher'].includes(role)) throw Error('Invalid role');
const catalog = JSON.parse(await readFile(join(root, role + '.json'), 'utf8'));
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = resolve(root, 'models') + '/';
env.useFSCache = false;
env.useBrowserCache = false;
const embed = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
  device: 'cpu', dtype: 'q8', local_files_only: true,
  session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
});
const cache = new Map();
async function prepare(model) {
  if (!Object.hasOwn(catalog, model)) return null;
  if (cache.has(model)) return cache.get(model);
  const source = catalog[model];
  const tensor = await embed(source.documents, { pooling: 'mean', normalize: true });
  try {
    const result = resultFor(role, model, source, tensor.tolist());
    if (cache.size >= 32) cache.delete(cache.keys().next().value);
    cache.set(model, result);
    return result;
  } finally { tensor.dispose?.(); }
}
await prepare('current');
process.on('disconnect', () => process.exit(0));
process.on('message', async model => {
  try { process.send({ result: await prepare(model) }); }
  catch { process.send({ failed: true }); }
});
process.send({ ready: true });
