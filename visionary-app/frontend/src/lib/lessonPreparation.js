import { exampleModels } from './chapterExamples.js';

const origins = { student: 'http://student.localhost:5197', teacher: 'http://teacher.localhost:5198' };

function normalized(row) {
  return Array.isArray(row) && row.length === 384 && row.every(Number.isFinite) &&
    Math.abs(row.reduce((sum, x) => sum + x * x, 0) - 1) < .001;
}

// The server independently reconstructs the public English example. Only
// the local comparison sees the title, evidence and expected digest.
export async function prepareLesson(model, teacher, { title, rows }, signal, environment = window) {
  const role = teacher ? 'teacher' : 'student';
  if (environment.location?.origin !== origins[role] || !exampleModels.includes(model) || !rows.length) return null;
  signal.throwIfAborted();
  const response = await environment.fetch('/__visionary/lesson/prepare', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'origin',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: 1, model, role }), signal,
  });
  if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) return null;
  const result = await response.json();
  if (result?.version !== 1 || result.model !== model || result.role !== role || result.adapterVersion !== 'minilm-l6-q8-v1' ||
      !Array.isArray(result.vectors) || result.vectors.length !== rows.length || !result.vectors.every(normalized)) return null;
  const bytes = new TextEncoder().encode(JSON.stringify([title, rows]));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  signal.throwIfAborted();
  return result.digest === digest ? result.vectors : null;
}
