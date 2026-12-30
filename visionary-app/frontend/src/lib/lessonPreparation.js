import { exampleModels } from './chapterExamples.js';

const origins = { student: 'http://student.localhost:5197', teacher: 'http://teacher.localhost:5198' };

function normalized(row) {
  return Array.isArray(row) && row.length === 384 && row.every(Number.isFinite) &&
    Math.abs(row.reduce((sum, x) => sum + x * x, 0) - 1) < .001;
}

// The server independently reconstructs the public English example. Only
// the local comparison sees the title, evidence and expected digest.
async function requestLesson(model, teacher, { title, rows }, signal, environment, dialogue) {
  const role = teacher ? 'teacher' : 'student';
  if (environment.location?.origin !== origins[role] || !exampleModels.includes(model) || !rows.length) return null;
  signal.throwIfAborted();
  const response = await environment.fetch(dialogue ? '/__visionary/lesson/dialogue' : '/__visionary/lesson/prepare', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'origin',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: 1, model, role }), signal,
  });
  if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) return null;
  const result = await response.json();
  if (result?.version !== 1 || result.model !== model || result.role !== role || Object.keys(result).length !== 6) return null;
  const bytes = new TextEncoder().encode(JSON.stringify([title, rows]));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  signal.throwIfAborted();
  if (result.digest !== digest) return null;
  if (!dialogue) {
    return result.adapterVersion === 'minilm-l6-q8-v1' && Array.isArray(result.vectors) &&
      result.vectors.length === rows.length && result.vectors.every(normalized) ? result.vectors : null;
  }
  const { order } = result;
  const scenes = [], cues = [];
  rows.forEach(({ kind }, i) => {
    if (kind === 'explain') scenes.push(i);
    if (kind === 'idea' || kind === 'hint') cues.push(i);
  });
  const eligible = [...scenes, ...cues];
  if (result.adapterVersion !== 'smollm2-135m-q8-dialogue-v1' || !Array.isArray(order) ||
      order.length !== eligible.length || order.length < 2 || new Set(order).size !== eligible.length ||
      !order.every(i => eligible.includes(i))) return null;
  if (!(teacher ? cues : scenes).includes(order[0]) || (teacher && !scenes.includes(order[1]))) return null;
  // The model chooses two moves. Remaining scenes and cues must stay
  // in the authored sequence verified by the deployment diagnostic.
  const expected = [...new Set([order[0], order[1], ...eligible])];
  if (expected.some((index, i) => order[i] !== index)) return null;
  return order;
}

export function prepareLesson(model, teacher, params, signal, environment = window) {
  return requestLesson(model, teacher, params, signal, environment, false);
}

export function prepareDialogue(model, teacher, params, signal, environment = window) {
  return requestLesson(model, teacher, params, signal, environment, true);
}
