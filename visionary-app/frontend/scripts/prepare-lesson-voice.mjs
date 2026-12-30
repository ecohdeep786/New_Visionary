// Optional Windows dev fixture. No CLI text, learner records, remote services
// or public assets. Vite serves this ignored directory only in development.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { exampleModels } from '../src/lib/chapterExamples.js';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';
import { lessonApplication } from '../src/lib/lessonApplications.js';

if (process.platform !== 'win32' || process.argv.length !== 2) throw Error('Windows dev only. No arguments accepted.');
const root = fileURLToPath(new URL('../', import.meta.url));
const worker = fileURLToPath(new URL('./prepare-lesson-voice.ps1', import.meta.url));
const folder = join(root, 'lesson-audio.local');
const output = join(folder, 'en');
const index = join(output, 'index.json');
const priority = ['current', 'plates', 'frog', 'chance', 'matter', 'field', 'slope'];

function authored(model) {
  if (!exampleModels.includes(model) || model === 'reading') throw Error('Expected an authored 3D example.');
  const content = lessonContent(model, 'en');
  const task = lessonApplication(model, 'en');
  return [...lessonFrames(model, content, 'en').map(frame => frame.text),
    content.question, content.hint, task?.question, task?.hint, task?.why]
    .filter(line => typeof line === 'string' && line.trim());
}

function feedback(model) {
  const content = lessonContent(model, 'en');
  return [content.why, content.choices?.[content.correct]]
    .filter(line => typeof line === 'string' && line.trim());
}

// Only the new answer clips need these readings. Leave the original audio
// reproducible even if a formula occurs in both a question and an answer.
function spokenAnswer(line) {
  if (line === '1 / 3') return 'one third';
  return line
    .replaceAll('6 Wb', 'six webers').replaceAll('1 V', 'one volt')
    .replaceAll('10⁸', 'ten to the eighth power').replaceAll('10⁷ Hz', 'ten to the seventh power hertz')
    .replace(/\b(\d+) g\b/g, '$1 grams').replaceAll('θᵣ', 'theta R').replaceAll('θᵢ', 'theta I')
    .replaceAll('a₀', ' a nought').replaceAll('₂₁', ' row two column one')
    .replaceAll('⇒', ', so ').replaceAll('±', ' plus or minus ').replaceAll('O–H', 'oxygen hydrogen bond')
    .replaceAll('m(4v)', 'm times four V').replaceAll('4r', 'four R').replaceAll('2P', 'two P')
    .replaceAll('h(f / 2)', 'h times half of F').replaceAll('x(x − 2)', 'x times the quantity x minus two');
}

// The index retains exact UTF-8 display text. Only the spoken copy changes.
function spoken(line) {
  return line
    .replace(/\bC\/2\b/g, 'C divided by two').replace(/\bC\/3\b/g, 'C divided by three')
    .replace(/\b2d\b/g, 'twice D').replace(/\b3d\b/g, 'three times D')
    .replace(/\b(\d+) Ω/g, '$1 ohms').replace(/\b(\d+) V\b/g, '$1 volts')
    .replace(/\b(\d+) A\b/g, '$1 amperes').replace(/\b(\d+) cm\b/g, '$1 centimetres')
    .replace(/\b(\d+) m\b/g, '$1 metres').replace(/\b(\d+) s\b/g, '$1 seconds')
    .replaceAll('+q', 'positive Q').replaceAll('−q', 'negative Q')
    .replaceAll('km²', 'square kilometres').replaceAll('C=O', 'carbon oxygen double bond')
    .replaceAll('sin⁻¹', 'inverse sine').replace(/\bsin\b/g, 'sine').replace(/\bcos\b/g, 'cosine')
    .replace(/\btan\b/g, 'tangent').replace(/\|(.*?)\|/g, 'absolute value of $1')
    .replaceAll('eᵏˣ', 'e to the power k x').replaceAll('T½', 'half lives')
    .replace(/(\d)([xyY])\b/g, '$1 $2').replace(/₹(\d+)/g, '$1 rupees')
    .replaceAll(' · ', '. ').replaceAll('→', ', then ').replaceAll('∶', ' to ')
    .replaceAll('½', ' one half ').replaceAll('¼', ' one quarter ').replaceAll('¾', ' three quarters ')
    .replaceAll('²', ' squared ').replaceAll('³', ' cubed ').replaceAll('⁴', ' to the fourth power ')
    .replaceAll('°', ' degrees ').replaceAll('θ', ' theta ').replaceAll('τ', ' tau ')
    .replaceAll('μ', ' mu ').replaceAll('Δ', ' delta ').replaceAll('ε', ' epsilon ')
    .replaceAll('Φ', ' phi ').replaceAll('λ', ' lambda ').replaceAll('π', ' pie ')
    .replaceAll('√', ' square root of ').replaceAll('≈', ' is about ').replaceAll('≤', ' is at most ')
    .replaceAll('>', ' is greater than ').replaceAll('∧', ' and ').replaceAll('′', ' prime ')
    .replaceAll('×', ' times ').replace(/[÷/]/g, ' divided by ').replaceAll('−', ' minus ')
    .replaceAll('+', ' plus ').replace(/=\s*\?/g, ' equals what?').replaceAll('=', ' equals ')
    .replace(/\s+/g, ' ').trim();
}

function checkFolder() {
  const ignored = execFileSync('git', ['check-ignore', '--', 'lesson-audio.local/en/index.json',
    'lesson-audio.local/en/0.wav'], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (ignored.trim().split(/\r?\n/).length !== 2) throw Error('Pack must be ignored.');
  for (const directory of [folder, output]) {
    if (!existsSync(directory)) mkdirSync(directory);
    if (!lstatSync(directory).isDirectory()) throw Error('Expected an ordinary local directory.');
  }
}

async function render(lines, start) {
  const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', worker],
    { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  const status = new Promise(resolve => {
    child.once('error', () => resolve(-1));
    child.once('close', resolve);
  });
  child.stdin.on('error', () => child.kill());
  child.stdin.end(JSON.stringify(lines.map(spoken)), 'utf8');
  let count = 0;
  try {
    for await (const clip of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
      const wav = Buffer.from(clip, 'base64');
      if (count >= lines.length || wav.length < 1000 || wav.toString('ascii', 0, 4) !== 'RIFF'
          || wav.toString('ascii', 8, 16) !== 'WAVEfmt ' || wav.readUInt16LE(20) !== 1
          || wav.readUInt16LE(22) !== 1 || wav.readUInt32LE(24) !== 22050 || wav.readUInt16LE(34) !== 16) {
        throw Error('Expected a mono PCM wave.');
      }
      writeFileSync(join(output, (start + count) + '.wav'), wav, { flag: 'wx' });
      count++;
    }
    if (await status !== 0 || count !== lines.length) throw Error('Incomplete local voice render.');
  } finally {
    if (child.exitCode === null) child.kill();
  }
}

checkFolder();
const first = [...new Set(priority.flatMap(authored))];
const original = [...new Set([...first, ...exampleModels.flatMap(authored)])];
const answers = [...new Set([...original, ...exampleModels.flatMap(feedback),
  'Think first. Then tell a partner what you expect and why.',
  'Which observation changed your mind? Explain it in your own words.',
])];
const applications = exampleModels.map(model => lessonApplication(model, 'en')).filter(Boolean);
const withChoices = [...new Set([...answers, ...applications.map(task => task.choices[task.correct])])];
const all = [...withChoices, 'Can you explain it another way?'];
const manifest = lines => JSON.stringify({ version: 1, locale: 'en', lines }) + '\n';
const existing = new Set(readdirSync(output));
const matches = lines => existing.size === lines.length + 1 && existing.has('index.json')
  && lstatSync(index).isFile() && readFileSync(index, 'utf8') === manifest(lines)
  && lines.every((_, i) => existing.has(i + '.wav') && lstatSync(join(output, i + '.wav')).isFile());

async function append(previous, next, reading = line => line) {
  await render(next.slice(previous.length).map(reading), previous.length);
  checkFolder();
  if (!lstatSync(index).isFile() || readFileSync(index, 'utf8') !== manifest(previous)) {
    throw Error('Index changed during rendering. Preserving it.');
  }
  writeFileSync(index + '.tmp', manifest(next), { flag: 'wx' });
  // Windows may still be reading the old manifest as the last clip is
  // created. Keep the old file valid until the atomic rename succeeds.
  for (let attempt = 0; ; attempt++) {
    try { renameSync(index + '.tmp', index); break; }
    catch (error) {
      if (!['EPERM','EBUSY'].includes(error.code) || attempt >= 5) throw error;
      await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1)));
      if (readFileSync(index, 'utf8') !== manifest(previous)) throw Error('Index changed during rendering.');
    }
  }
}

if (matches(all)) {
  console.log('Local English pack already prepared:', all.length);
} else {
  const previous = matches(withChoices) ? withChoices : matches(answers) ? answers : original;
  if (existing.size === 0) {
    await render(first, 0);
    writeFileSync(index, manifest(first), { flag: 'wx' });
    console.log('Priority English clips ready:', first.length);
    await append(first, original);
  } else if (previous === original && !matches(original)) {
    throw Error('Unrecognized output folder. Preserving existing files.');
  }
  await append(previous, all, spokenAnswer);
  console.log('Full English pack ready:', all.length);
}
