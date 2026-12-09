import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { requestReference } from '../src/lib/requestReference.js';

const require = createRequire(import.meta.url);

// This middleware runs only in the Vite worktree server. Production calls the
// same renderer with Nest's verified controllers in the product process.
export function worktreeRendering(developmentApi, previewApi) {
  function install(server, compiled) {
    const api = new URL(compiled ? previewApi : developmentApi);
    const root = server.config.root;
    const clientDir = resolve(root, server.config.build.outDir);
    const rendererFile = resolve(root, process.env.VISIONARY_WORKTREE_RENDERER || 'build/server/entry-server.cjs');
    let rendererVersion;
    function loadCompiledRenderer(mtimeMs) {
      if (mtimeMs !== rendererVersion) {
        delete require.cache[rendererFile];
        rendererVersion = mtimeMs;
      }
      return require(rendererFile);
    }
    server.middlewares.use(async (req, res, next) => {
      if (!['GET', 'HEAD'].includes(req.method) || !req.headers.accept?.includes('text/html')) return next();
      const url = new URL(req.url, (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host);
      if (/^\/(?:api(?:\/|$)|@|src\/|assets\/|node_modules\/)/.test(url.pathname) || /\.[a-z\d]+$/i.test(url.pathname)) return next();
      try {
        const template = compiled
          ? await readFile(resolve(clientDir, 'index.html'), 'utf8')
          : await server.transformIndexHtml(url.pathname, await readFile(resolve(root, 'index.html'), 'utf8'));
        const renderer = compiled
          ? loadCompiledRenderer((await stat(rendererFile)).mtimeMs)
          : await server.ssrLoadModule('/src/entry-server.jsx');
        async function read(path, options = {}) {
          if (!req.headers.cookie) throw Object.assign(Error('Signed out'), { status: 401 });
          const response = await fetch(new URL('/api' + path, api), { redirect: 'error', signal: AbortSignal.timeout(6000),
            headers: { Cookie: req.headers.cookie, ...(options.accountId && { 'X-Visionary-Account': options.accountId }) } });
          if (!response.ok) throw Object.assign(Error('Account read failed'), {
            status: response.status, requestId: requestReference(response.headers.get('X-Request-Id')),
          });
          return response.json();
        }
        const manifest = compiled ? JSON.parse(await readFile(resolve(clientDir, '.vite/manifest.json'), 'utf8')) : {};
        const result = await renderer.renderPage(template, url, read, manifest);
        res.setHeader('Cache-Control', 'private, no-store');
        if (result.location) res.setHeader('Location', result.location);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.statusCode = result.status;
        res.end(req.method === 'HEAD' ? undefined : result.html);
      } catch (error) { next(error); }
    });
  }
  return { name: 'visionary-worktree-rendering', configureServer: server => { install(server, false); },
    configurePreviewServer: server => { install(server, true); } };
}
