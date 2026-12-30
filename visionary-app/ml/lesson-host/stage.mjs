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

const dialogueWeights = 'HuggingFaceTB/SmolLM2-135M-Instruct';
const dialoguePins = {
  'config.json': '8eb740e8bbe4cff95ea7b4588d17a2432deb16e8075bc5828ff7ba9be94d982a',
  'LICENSE': pins.LICENSE,
  'README.md': '4f97533ad95b1b2fea15fbc075c01b94578ebdd7c8138888fa43fa3abd530dc4',
  'tokenizer.json': '9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c',
  'tokenizer_config.json': '4ec77d44f62efeb38d7e044a1db318f6a939438425312dfa333b8382dbad98df',
  'generation_config.json': '87b916edaaab66b3899b9d0dd0752727dff6666686da0504d89ae0a6e055a013',
  'onnx/model_quantized.onnx': 'ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39',
};

export function catalog(role) {
  if (!['teacher', 'student'].includes(role)) throw Error('Unknown role');
  return Object.fromEntries(exampleModels.map(model => {
    if (!validModel(model)) throw Error('Invalid example');
    const content = lessonContent(model, 'en');
    const rows = lessonEvidence({ model, content, frames: lessonFrames(model, content, 'en'), teacher: role === 'teacher' });
    if (rows.length < 1 || rows.length > 10 || (role === 'teacher' && rows.some(x => x.kind === 'reason'))) throw Error('Invalid evidence');
    return [model, { digest: hashLesson(content.name, rows), title: content.name, question: content.question, rows,
      documents: rows.map(row => [content.name, row.match, row.text].filter(Boolean).join('. ')) }];
  }));
}

export async function stage() {
  const folder = await mkdtemp(join(tmpdir(), 'visionary-lesson-build-'));
  for (const file of ['Dockerfile', 'package.json', 'package-lock.json', 'contract.mjs', 'serve.mjs', 'worker.mjs', 'check.mjs',
    'dialogue.mjs', 'tutor.mjs', 'check-tutor.mjs']) {
    await writeFile(join(folder, file), await readFile(new URL(file, import.meta.url)));
  }
  for (const [modelName, files] of [[weights, pins], [dialogueWeights, dialoguePins]]) {
    await mkdir(join(folder, 'models', modelName, 'onnx'), { recursive: true });
    for (const [name, sha] of Object.entries(files)) {
      const bytes = await readFile(new URL('../../frontend/lesson-ai.local/models/' + modelName + '/' + name, import.meta.url));
      if (createHash('sha256').update(bytes).digest('hex') !== sha) throw Error('Model file drift: ' + name);
      await writeFile(join(folder, 'models', modelName, name), bytes);
    }
  }
  for (const role of ['teacher', 'student']) {
    await writeFile(join(folder, role + '.json'), JSON.stringify(catalog(role)));
  }
  return folder;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) console.log(await stage());
