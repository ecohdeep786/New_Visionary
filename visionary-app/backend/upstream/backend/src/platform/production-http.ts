import { existsSync, readdirSync } from 'node:fs';
import { isAbsolute, join, extname } from 'node:path';
import { static as serveStatic, raw } from 'express';
import type { Request, Response, NextFunction } from 'express';
import type { RenderedPage } from './product-page';
import * as cookieParser from 'cookie-parser';
import { AUTH_SESSION_POLICY_VERSION } from '../auth/firebase-product/session-policy';
import { productJson } from './product-json';
import { beginProductRequest, continuityRequestEvent, type ContinuityRequestEvent, type RequestReference } from './product-request-reference';

type RequestObservation = {
  event: 'product.api.request' | 'product.document.request' | ContinuityRequestEvent;
  route: string;
  readStatus?: number;
};
type RequestTelemetry = RequestObservation & {
  requestId: string;
  status: number;
  latencyMs: number;
};

const immutableAsset = 'public, max-age=31536000, immutable';
const cacheHeader = /^(?:cache-control|cdn-cache-control|surrogate-control)$/i;

// A controller can replace middleware headers at writeHead, even on a streamed
// response. Keep all API results, including denials and parser errors, private.
function preventApiCaching(res: Response) {
  const writeHead = res.writeHead.bind(res);
  res.writeHead = ((statusCode: number, ...rest: any[]) => {
    const index = typeof rest[0] === 'string' ? 1 : 0;
    const headers = rest[index];
    if (Array.isArray(headers)) {
      rest[index] = headers.filter((_, i) => !cacheHeader.test(headers[i - i % 2]));
    } else if (headers) {
      rest[index] = Object.fromEntries(Object.entries(headers).filter(([key]) => !cacheHeader.test(key)));
    }
    if (res.getHeader('Cache-Control') !== 'private, no-store') res.setHeader('Cache-Control', 'no-store');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Surrogate-Control', 'no-store');
    return writeHead(statusCode, ...rest);
  }) as typeof res.writeHead;
}
const compiledAssetName = /^\/assets\/([\w.-]+-[\w-]{8}\.(?:js|css))$/;
const assetEncodings = [
  { name: 'br', suffix: '.br' },
  { name: 'gzip', suffix: '.gz' },
] as const;

function compiledAssets(publicRoot: string) {
  const root = join(publicRoot, 'assets', '.encoded');
  const names = new Set(existsSync(root) ? readdirSync(root) : []);
  return (req: Request, res: Response, path: string) => {
    const file = compiledAssetName.exec(path)?.[1];
    if (!file) return false;
    const variants = assetEncodings.filter(variant => names.has(file + variant.suffix));
    if (!variants.length) return false;
    res.vary('Accept-Encoding');
    // Keep byte ranges and their validators tied to the original asset.
    if (req.headers.range && req.acceptsEncodings('identity')) return false;
    const encoding = req.acceptsEncodings(...variants.map(variant => variant.name), 'identity');
    if (encoding === 'identity') return false;
    const variant = variants.find(candidate => candidate.name === encoding);
    if (!variant) {
      res.status(406).end();
      return true;
    }
    res.type(extname(file));
    res.sendFile(file + variant.suffix, {
      root, acceptRanges: false, lastModified: false,
      headers: {
        'Cache-Control': immutableAsset,
        'Content-Encoding': variant.name,
        ETag: `W/"${file}-${variant.name}"`,
      },
    });
    return true;
  };
}

// Separate production composition; the local auth entrypoint and its callers
// retain their current behavior. Proxy depth is explicit: one managed Cloud Run
// edge now; two only for a separately verified load-balancer deployment.
export function configureProductionHttp(app: any, options: {
  publicRoot: string;
  origin: string;
  trustedProxyHops: number;
  firebaseAuthDomain: string;
  releaseCommit: string;
  readiness: () => Promise<boolean>;
  render?: (request: Request) => Promise<RenderedPage>;
  globalLogoutEnabled?: boolean;
  microphone?: boolean;
  classroomLive?: boolean;
  clipMicrophone?: boolean;
  requestTelemetry?: (event: RequestTelemetry) => void;
}) {
  const url = new URL(options.origin);
  if (url.origin !== options.origin || url.protocol !== 'https:' || url.username || url.password || !isAbsolute(options.publicRoot) || !existsSync(join(options.publicRoot, 'index.html')) ||
      ![1, 2].includes(options.trustedProxyHops) || !/^[a-f0-9]{40}$/.test(options.releaseCommit) || !/^[a-z0-9.-]+$/.test(options.firebaseAuthDomain) || options.firebaseAuthDomain.includes('..')) throw Error('Production HTTP configuration is incomplete.');
  app.getHttpAdapter().getInstance().set('trust proxy', options.trustedProxyHops);
  const emit = options.requestTelemetry;
  function observe(res: Response, reference: RequestReference, describe: () => RequestObservation | undefined) {
    if (!emit) return;
    const start = performance.now();
    res.once('finish', () => {
      const observation = describe();
      if (!observation) return;
      const latencyMs = Math.min(3_600_000, Math.round(performance.now() - start));
      const details = { requestId: reference.id, status: res.statusCode, latencyMs };
      try {
        emit({ ...observation, ...details });
        const event = continuityRequestEvent(reference, res.statusCode);
        if (event) emit({ event, route: observation.route, ...details });
      } catch {
        // A sink outage must never interrupt product traffic.
      }
    });
  }
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    preventApiCaching(res);
    const reference = beginProductRequest(res);
    observe(res, reference, () => {
      // Express assigns the route template independently of the URL values.
      const template: unknown = req.route?.path;
      const route = typeof template === 'string' && /^\/api\/[A-Za-z0-9_:/-]{1,120}$/.test(template) ? template : 'unclassified';
      return { event: 'product.api.request', route };
    });
    next();
  });
  // Sign-in and workspace navigation can keep the original document policy.
  const workspaceFrames = options.origin + '/api/workspaces/';
  const csp = ["default-src 'self'", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'", "form-action 'self'", "manifest-src 'self'", "img-src 'self' data: blob: https://storage.googleapis.com", "media-src 'self' blob:", "font-src 'self'", "style-src 'self' 'unsafe-inline'", "script-src 'self' https://apis.google.com https://checkout.razorpay.com https://cdn.razorpay.com https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/", `frame-src ${workspaceFrames} https://${options.firebaseAuthDomain} https://api.razorpay.com https://checkout.razorpay.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/`, `connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://${options.firebaseAuthDomain} https://api.razorpay.com https://checkout.razorpay.com https://lumberjack.razorpay.com https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/`].join('; ');
  const socketOrigin = options.origin.replace(/^https:/, 'wss:');
  const voiceCsp = options.microphone ? csp.replace("connect-src 'self'", "connect-src 'self' " + socketOrigin) : csp;
  const classroomCsp = csp.replace("connect-src 'self'", "connect-src 'self' " + socketOrigin + '/api/workspaces/');
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Visionary-Revision', options.releaseCommit);
    const workspace = /^\/dashboard(?:\/|$)/.test(req.path);
    // A sign-in document can become the Ask workspace through client navigation.
    const document = !/^\/(?:api|assets)(?:\/|$)/.test(req.path) && !extname(req.path);
    const microphone = (options.microphone && workspace || options.clipMicrophone && document) ? '(self)' : '()';
    const documentCsp = options.microphone && microphone === '(self)' ? voiceCsp
      : options.classroomLive && workspace && document ? classroomCsp : csp;
    // Workspace documents host local Meetings capture. Keep other pages on the
    // original conservative policy; live voice and Guide clips retain their flags.
    const permissions = workspace && document
      ? 'camera=(self), geolocation=(), microphone=(self), display-capture=(self)'
      : 'camera=(), geolocation=(), microphone=' + microphone;
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Permissions-Policy': permissions, 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups', 'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': documentCsp, 'Strict-Transport-Security': 'max-age=31536000' }); next();
  });
  app.use('/api/billing/webhooks/razorpay', raw({ type: 'application/json', limit: '256kb' }));
  app.use(productJson); app.use(cookieParser());
  // Admission/overload responses carry explicit retry timing. Deliberate
  // throttling (429) and dependency failure (503) are typed by the services;
  // this composition adds Retry-After exactly once without changing status or
  // body, so clients back off instead of hammering a saturated dependency.
  const retryAfterSeconds: Record<number, number> = { 429: 30, 503: 15 };
  app.use((_req: Request, res: Response, next: NextFunction) => {
    const writeHead = res.writeHead.bind(res);
    res.writeHead = ((statusCode: number, ...rest: any[]) => {
      const seconds = retryAfterSeconds[statusCode];
      if (seconds && !res.getHeader('Retry-After')) res.setHeader('Retry-After', String(seconds));
      return writeHead(statusCode, ...rest);
    }) as typeof res.writeHead;
    next();
  });
  const authPolicy = { version: AUTH_SESSION_POLICY_VERSION, globalSignOut: options.globalLogoutEnabled === true };
  const health = (req: any, res: any, next: any) => ['GET', 'HEAD'].includes(req.method) && req.path === '/' ? res.status(200).json({ status: 'ok', authPolicy }) : next();
  // Keep the container-local probe and expose an API probe for hosted checks.
  app.use('/healthz', health);
  app.use('/api/health', health);
  app.getHttpAdapter().getInstance().get('/api/ready', async (_req: Request, res: Response) => {
    const ready = await options.readiness().catch(() => false);
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'unavailable' });
  });
  // The edge load balancer routes only this exact path to the candidate NEG.
  // Keeping a dedicated handler avoids rewriting arbitrary paths into health.
  app.getHttpAdapter().getInstance().get('/__deploy-check', async (req: Request, res: Response) => {
    const ready = await options.readiness().catch(() => false);
    const forwardedFor = String(req.get('X-Forwarded-For') || '').split(',').map((value: string) => value.trim());
    // The external load balancer must overwrite this caller-controlled probe
    // value before the application trusts proxy metadata.
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable', ready, authPolicy,
      forwardedForSanitized: !forwardedFor.includes('198.51.100.99') });
  });
  const encodedAsset = compiledAssets(options.publicRoot);
  const files = serveStatic(options.publicRoot, { index: false, dotfiles: 'deny', fallthrough: true, setHeaders(res, file) { res.setHeader('Cache-Control', file.includes(`${join(options.publicRoot, 'assets')}`) ? immutableAsset : 'no-cache'); } });
  app.use((req: Request, res: Response, next: NextFunction) => {
    // Unknown /api paths must remain JSON errors, never the SPA HTML document.
    if (req.path === '/api' || req.path.startsWith('/api/') || !['GET', 'HEAD'].includes(req.method)) return next();
    // Dotfiles denied by static serving must not fall through into SPA success.
    let decodedPath: string;
    try { decodedPath = decodeURIComponent(req.path); } catch { return res.status(400).end(); }
    if (decodedPath.split('/').some(part => part.startsWith('.'))) return res.status(404).end();
    if (options.render && decodedPath === '/index.html') return res.redirect(308, '/');
    if (options.render && !extname(decodedPath)) {
      const reference = beginProductRequest(res);
      const route = /^\/dashboard(?:\/|$)/.test(decodedPath) ? '/dashboard' : 'document';
      observe(res, reference, () => reference.readStatus || res.statusCode >= 500
        ? { event: 'product.document.request', route, ...(reference.readStatus && { readStatus: reference.readStatus }) }
        : undefined);
      res.setHeader('Cache-Control', 'private, no-store');
      return options.render(req).then(page => {
        if (page.location) return res.redirect(page.status, page.location);
        res.status(page.status).type('html').send(page.html ?? '');
      }).catch(() => res.status(503).type('html').send(`<!doctype html><html lang="en"><title>Visionary is temporarily unavailable</title><main><h1>This page could not be opened.</h1><p>Reload to try again. Your saved work is retained.</p><p>Request reference <code>${reference.id}</code></p></main></html>`));
    }
    if (encodedAsset(req, res, decodedPath)) return;
    files(req, res, () => {
      if (extname(req.path)) return res.status(404).end();
      res.setHeader('Cache-Control', 'no-cache'); res.sendFile(join(options.publicRoot, 'index.html'));
    });
  });
  app.setGlobalPrefix('api');
}
