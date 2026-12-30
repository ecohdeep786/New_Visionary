import { createHash } from 'node:crypto';
export const adapterVersion = 'minilm-l6-q8-v1';
export const hashLesson = (title, rows) => createHash('sha256').update(JSON.stringify([title, rows])).digest('hex');
export const validModel = key => typeof key === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(key);

export function validRequest(request) {
  return request !== null && typeof request === 'object' && Object.keys(request).length === 3 &&
    request.version === 1 && ['teacher', 'student'].includes(request.role) && validModel(request.model);
}
export function resultFor(role, model, source, vectors) {
  if (!Array.isArray(vectors) || !vectors.length || vectors.length !== source.documents.length ||
      !vectors.every(row => Array.isArray(row) && row.length === 384 && row.every(Number.isFinite) &&
        Math.abs(Math.hypot(...row) - 1) < .002)) throw Error('Invalid lesson representation');
  return { version: 1, model, role, adapterVersion, digest: source.digest, vectors };
}
