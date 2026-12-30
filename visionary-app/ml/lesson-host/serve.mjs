import { fork } from 'node:child_process';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { validRequest } from './contract.mjs';
import { audience, dispatchDialogue, runOnce, validRun } from './dialogue.mjs';

export function tutor(role, root) {
  const worker = fork(new URL('./worker.mjs', import.meta.url), [role, root], { windowsHide: true });
  let active = false, closed = false;
  const pending = new Map();
  const ready = Promise.withResolvers();
  function fail() {
    if (closed) return;
    closed = true;
    ready.reject(Error('Worker unavailable'));
    for (const task of pending.values()) task.reject(Error('Worker unavailable'));
    pending.clear();
    worker.kill();
  }
  function next() {
    if (active || closed || !pending.size) return;
    active = true;
    worker.send(pending.keys().next().value);
  }
  worker.on('error', fail);
  worker.on('exit', fail);
  worker.on('message', message => {
    if (message.ready) { ready.resolve(); return; }
    const model = pending.keys().next().value;
    const task = pending.get(model);
    if (!task) return fail();
    pending.delete(model);
    if (message.failed) task.reject(Error('Inference failed'));
    else task.resolve(message.result);
    active = false;
    next();
  });
  return {
    ready: ready.promise, close: fail, healthy: () => !closed,
    async prepare(model) {
      await ready.promise;
      if (closed) throw Error('Worker closed');
      if (pending.has(model)) return pending.get(model).promise;
      if (pending.size >= 4) throw Error('Busy');
      const task = Promise.withResolvers();
      pending.set(model, task);
      next();
      return task.promise;
    },
  };
}

export async function handle(req, res, tutors, dialogue) {
  function send(status, data = {}) {
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(data));
  }
  const conversation = req.url === '/v1/dialogue' && dialogue;
  if (req.method !== 'POST' || (!conversation && (!tutors || req.url !== '/v1/prepare'))) return send(404);
  if (req.headers['content-type'] !== 'application/json' || req.headers['content-encoding']) return send(415);
  let input;
  try {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > (conversation ? 320 : 192)) return send(413);
      chunks.push(chunk);
    }
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch { return send(400); }
  if (conversation) {
    if (!validRun(input)) return send(400);
    const timer = setTimeout(() => send(503), 11000);
    try { return send(200, await dialogue(input)); }
    catch (error) { return send(error.code === 'duplicate' ? 409 : 503); }
    finally { clearTimeout(timer); }
  }
  if (!validRequest(input)) return send(400);
  const deadline = setTimeout(() => send(503), 5000);
  try {
    const result = await tutors[input.role].prepare(input.model);
    return result ? send(200, result) : send(404);
  } catch { return send(503); }
  finally { clearTimeout(deadline); }
}

// Run only as the named, IAM-protected Cloud Run development service.
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const isTutor = process.env.K_SERVICE === audience;
  if ((!isTutor && process.env.K_SERVICE !== 'visionary-dev-lesson-model') ||
      process.env.VISIONARY_DEV_PROJECT !== 'visionary-product-dev-174851' || !process.env.K_REVISION)
    throw Error('Development Cloud Run only');
  const tutors = isTutor ? null : { student: tutor('student', '/srv'), teacher: tutor('teacher', '/srv') };
  const planner = isTutor ? await (await import('./tutor.mjs')).openTutor('/srv') : null;
  const dialogue = runOnce(isTutor ? planner.run : dispatchDialogue);
  await Promise.all(Object.values(tutors ?? {}).map(t => t.ready));
  const server = createServer({ requestTimeout: 8000, headersTimeout: 5000, maxHeaderSize: 16384 },
    (req, res) => { void handle(req, res, tutors, dialogue).catch(() => res.destroy()); });
  server.listen(Number(process.env.PORT), '0.0.0.0');
  const shutdown = () => {
    server.close();
    for (const t of Object.values(tutors ?? {})) t.close();
    if (planner) server.once('close', () => { void planner.close(); });
  };
  process.once('SIGTERM', shutdown);
  if (tutors) setInterval(() => { if (Object.values(tutors).some(t => !t.healthy())) shutdown(); }, 3000).unref();
}
