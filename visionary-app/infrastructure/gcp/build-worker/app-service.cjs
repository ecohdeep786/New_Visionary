'use strict';

const { createServer } = require('node:http');
const { createHash } = require('node:crypto');
const { executeSandbox } = require('./sandbox-process.cjs');

const limit = 1350000;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sha256 = value => createHash('sha256').update(value, 'utf8').digest('hex');

function send(res, status, output) {
  if (res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(output));
}

async function requestInput(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > limit) throw Error('Invalid app command size.');
    chunks.push(chunk);
  }
  const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  if (!body || body.version !== 1 || !uuid.test(body.requestId ?? '') || !/^[a-f0-9]{64}$/.test(body.sourceDigest ?? '') ||
      Object.keys(body).length !== 5 || !body.step || !Array.isArray(body.sources) || body.sources.length < 1 || body.sources.length > 64)
    throw Error('Invalid app command.');
  const entries = body.sources.map(file => {
    if (!file || typeof file.path !== 'string' || file.path.length > 220 || typeof file.text !== 'string' ||
        Buffer.byteLength(file.text) > 8192 || Object.keys(file).length !== 2) throw Error('Invalid source file.');
    return { path: file.path, size: Buffer.byteLength(file.text), digest: sha256(file.text) };
  });
  if (sha256(JSON.stringify(entries)) !== body.sourceDigest) throw Error('Source manifest changed.');
  return body;
}

// This server is bound to the reviewed IAM-authenticated Cloud Run service. It
// holds no datastore credentials. The subprocess receives only the current app input.
function createAppServer() {
  let active = 0;
  return createServer({ requestTimeout: 12_000, headersTimeout: 5000 }, async (req, res) => {
    if (req.method === 'GET' && req.url === '/build/health') return send(res, 200, { version: 1, profile: 'interactive-v1' });
    if (req.method !== 'POST' || req.url !== '/build/action') return send(res, 404, { code: 'unavailable' });
    if (active >= 4) return send(res, 503, { code: 'runner_busy' });
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '') ||
        (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity')) return send(res, 415, { code: 'invalid_app_input' });
    if (Number(req.headers['content-length']) > limit) return send(res, 413, { code: 'invalid_app_input' });
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    active++;
    try {
      const body = await requestInput(req);
      const result = await executeSandbox(body.sources, controller.signal, body.step);
      send(res, 200, { version: 1, requestId: body.requestId, sourceDigest: body.sourceDigest, code: result.code, preview: result.preview });
    } catch {
      send(res, 400, { code: 'invalid_app_input' });
    } finally { active--; }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid Build app port.');
  const server = createAppServer().listen(port, '0.0.0.0');
  process.once('SIGTERM', () => server.close());
}

module.exports = { createAppServer };
