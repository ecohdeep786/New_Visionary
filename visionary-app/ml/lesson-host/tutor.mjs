import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { AutoModelForCausalLM, AutoTokenizer, env } from '@huggingface/transformers';
import { adapterVersion, validRun } from './dialogue.mjs';

const modelName = 'HuggingFaceTB/SmolLM2-135M-Instruct';
const letter = index => String.fromCharCode(65 + index);
const distinct = values => [...new Set(values)];

// Decode a teaching exchange in a finite grammar. One letter per move,
// mapped to a real passage in the role's catalog, with no generated facts.
export async function exchange(role, source, choose) {
  const { title, question, rows } = source;
  const scenes = [], cues = [];
  rows.forEach((row, index) => {
    if (row.kind === 'explain') scenes.push(index);
    if (row.kind === 'hint' || row.kind === 'idea') cues.push(index);
  });
  if (!scenes.length || !cues.length) throw Error('No teaching moves');
  const teacher = role === 'teacher';
  const task = teacher ? 'Help the teacher lead a demonstration. Select a cue before discussing the solution.'
    : 'Tutor a student who wants to understand the answer. Choose a concrete illustration.';
  const opening = teacher ? cues : scenes;
  const turn = async (indices, context) => {
    if (indices.length === 1) return indices[0];
    const choices = indices.map((id, i) => letter(i) + '. ' + rows[id].text).join('\n');
    const prompt = task + '\nLesson: ' + title + '\nQuestion: ' + question + '\n' + context +
      '\nChoose the next teaching move. Reply with one letter.\n' + choices + '\nAnswer:';
    const pick = await choose(prompt, indices.length);
    if (!Number.isInteger(pick) || !indices.includes(indices[pick])) throw Error('No grounded continuation');
    return indices[pick];
  };
  const first = await turn(opening, teacher ? 'Class: Where should we look?' : 'Student: Can you show me how this works?');
  const alternatives = (teacher ? scenes : [...cues, ...scenes]).filter(id => id !== first);
  const second = await turn(alternatives, 'Last explanation: ' + rows[first].text +
    (teacher ? '\nTeacher: Which scene should I show next?' : '\nStudent: Why? Explain it another way.'));
  return distinct([first, second, ...scenes, ...cues]);
}

export async function openTutor(root) {
  const sources = new Map();
  for (const role of ['student','teacher']) {
    sources.set(role, JSON.parse(await readFile(resolve(root, role + '.json'), 'utf8')));
  }
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = resolve(root, 'models') + '/';
  env.useFSCache = env.useBrowserCache = false;
  const tokenizer = await AutoTokenizer.from_pretrained(modelName, { local_files_only: true });
  const model = await AutoModelForCausalLM.from_pretrained(modelName, {
    dtype: 'q8', device: 'cpu', local_files_only: true,
    session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
  });
  const tokens = Array.from({ length: 10 }, (_, i) => {
    const ids = tokenizer.encode(' ' + letter(i), { add_special_tokens: false });
    if (ids.length !== 1) throw Error('Tokenizer mismatch');
    return ids[0];
  });
  const cache = new Map();
  let chain = Promise.resolve();
  async function infer(input) {
    if (!validRun(input)) throw Error('Expired');
    const catalog = sources.get(input.role);
    if (!Object.hasOwn(catalog, input.model)) throw Error('Unknown lesson');
    const source = catalog[input.model];
    const key = input.role + '/' + input.model;
    const choose = async (prompt, count) => {
      if (!validRun(input) || count > tokens.length) throw Error('Invalid turn');
      const data = tokenizer(prompt, { truncation: true, max_length: 420 });
      let output;
      try {
        output = await model(data);
        const scores = output.logits.data.subarray(-output.logits.dims.at(-1));
        const valid = tokens.slice(0, count).map(id => scores[id]);
        if (!valid.every(Number.isFinite)) throw Error('Invalid inference');
        return valid.indexOf(Math.max(...valid));
      } finally {
        for (const value of Object.values(output ?? {})) value?.dispose?.();
        for (const value of Object.values(data)) value?.dispose?.();
      }
    };
    let order = cache.get(key);
    if (!order) {
      order = await exchange(input.role, source, choose);
      if (!validRun(input)) throw Error('Expired');
      if (cache.size >= 64) cache.delete(cache.keys().next().value);
      cache.set(key, order);
    }
    return { ...input, digest: source.digest, adapterVersion, order: [...order] };
  }
  return {
    run(input) {
      const next = chain.then(() => infer(input));
      chain = next.catch(() => {});
      return next;
    },
    close: () => model.dispose(),
  };
}
