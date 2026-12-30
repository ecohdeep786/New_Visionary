// Package only authored English examples, pinned model files and the serving code.
// Never submit the repo, the frontend app, credentials or development recordings.
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exampleModels } from '../../frontend/src/lib/chapterExamples.js';
import { lessonContent, lessonFrames } from '../../frontend/src/lib/visualLesson.js';
import { lessonEvidence } from '../../frontend/src/lib/lessonIntelligence.js';
import { hashLesson, validModel } from './contract.mjs';

const weights = 'Xenova/all-MiniLM-L6-v2';
const pins = {
  'config.json': '7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7',
  'LICENSE': 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  'README.md': '63ea99bf681a2e9eda4f6a537d5ed8fda95d1677111656da37e9cfd080c3af02',
  'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
};

export function catalog(role) {
  if (!['teacher', 'student'].includes(role)) throw Error('Unknown role');
  return Object.fromEntries(exampleModels.map(model => {
    if (!validModel(model)) throw Error('Invalid example');
    const content = lessonContent(model, 'en');
    const rows = lessonEvidence({ model, content, frames: lessonFrames(model, content, 'en'), teacher: role === 'teacher' });
    if (rows.length < 1 || rows.length > 10 || (role === 'teacher' && rows.some(x => x.kind === 'reason'))) throw Error('Invalid evidence');
    return [model, { digest: hashLesson(content.name, rows),
      documents: rows.map(row => [content.name, row.match, row.text].filter(Boolean).join('. ')) }];
  }));
}

export async function stage() {
  const folder = await mkdtemp(join(tmpdir(), 'visionary-lesson-build-'));
  for (const file of ['Dockerfile', 'package.json', 'package-lock.json', 'contract.mjs', 'serve.mjs', 'worker.mjs', 'check.mjs']) {
    await writeFile(join(folder, file), await readFile(new URL(file, import.meta.url)));
  }
  await mkdir(join(folder, 'models', weights, 'onnx'), { recursive: true });
  for (const [name, sha] of Object.entries(pins)) {
    const bytes = await readFile(new URL('../../frontend/lesson-ai.local/models/' + weights + '/' + name, import.meta.url));
    if (createHash('sha256').update(bytes).digest('hex') !== sha) throw Error('Model file drift: ' + name);
    await writeFile(join(folder, 'models', weights, name), bytes);
  }
  for (const role of ['teacher', 'student']) {
    await writeFile(join(folder, role + '.json'), JSON.stringify(catalog(role)));
  }
  return folder;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) console.log(await stage());
