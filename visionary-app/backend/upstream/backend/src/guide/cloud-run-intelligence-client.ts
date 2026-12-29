import { GoogleAuth } from 'google-auth-library';

const maxReplyBytes = 48 * 1024;
const unavailable = () => new Error('Model runtime could not be verified.');
type IdentityHeaders = (audience: string) => Promise<HeadersInit>;

export function modelServiceOrigin(value: string): string {
  // A native URL parse error retains its input, including malformed credentials.
  let url: URL;
  try { url = new URL(value); } catch { throw unavailable(); }
  if (url.origin !== value || url.protocol !== 'https:' || url.port || url.username || url.password ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.run\.app$/.test(url.hostname)) throw unavailable();
  return url.origin;
}

export function cloudRunHeaders(): IdentityHeaders {
  const auth = new GoogleAuth();
  return async audience => {
    const client = await auth.getIdTokenClient(audience);
    return client.getRequestHeaders();
  };
}

export async function withinDeadline<T>(promise: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort)).catch(() => undefined);
    if (signal.aborted) abort();
  });
}

// The durable job owns the deadline. A retry or a fresh worker cannot extend it.
export async function teachingReply<T>(
  remainingMs: number, outer: AbortSignal | undefined,
  observe: (cancel: () => void) => () => void,
  send: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  outer?.throwIfAborted();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) throw unavailable();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const signal = outer ? AbortSignal.any([outer, controller.signal]) : controller.signal;
  const timer = setTimeout(cancel, Math.min(25000, remainingMs));
  let unsubscribe: (() => void) | undefined;
  try {
    unsubscribe = observe(cancel);
    signal.throwIfAborted();
    const result = await withinDeadline(send(signal), signal);
    signal.throwIfAborted();
    return result;
  } finally {
    clearTimeout(timer);
    unsubscribe?.();
  }
}

// Carry only a delay into the private Ask queue. Never propagate the provider body or headers.
export class AskRetryAfter extends Error {
  constructor(readonly seconds: number | null) {
    super('Model runtime could not be verified.');
  }
}

function retrySeconds(value: string): number | null {
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return Number.isSafeInteger(seconds) ? seconds : null;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toUTCString() !== value) return null;
  return Math.max(0, Math.ceil((date.getTime() - Date.now()) / 1000));
}

// The launch path authorizes every request. Even a matching run id cannot
// establish that a reused result still has permission to leave the service.
function sharedResult(headers: Headers) {
  if (headers.has('Age') || /;\s*hit(?:\s*[;,]|\s*$)/i.test(headers.get('Cache-Status') ?? '')) return true;
  for (const name of ['X-Cache', 'CF-Cache-Status']) {
    if (/\b(?:hit|stale|revalidated|updating|refresh_hit|tcp_hit)\b/i.test(headers.get(name) ?? '')) return true;
  }
  return ['Cache-Control', 'CDN-Cache-Control', 'Surrogate-Control'].some(name =>
    /(?:^|,)\s*(?:public\b|(?:s-maxage|max-age)\s*=\s*"?0*[1-9])/i.test(headers.get(name) ?? ''));
}

async function readJson(response: Response, ask: boolean, signal: AbortSignal) {
  if (signal.aborted || response.ok && sharedResult(response.headers)) {
    void response.body?.cancel().catch(() => undefined);
    throw unavailable();
  }
  if (ask && (response.status === 429 || response.status === 503)) {
    const delay = response.headers.get('Retry-After');
    if (delay !== null) {
      await response.body?.cancel().catch(() => undefined);
      throw new AskRetryAfter(retrySeconds(delay));
    }
  }
  if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type') ?? '') || !response.body) {
    await response.body?.cancel();
    throw unavailable();
  }
  const body = response.body.getReader();
  const cancel = () => { void body.cancel().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let content = '';
  try {
    for (;;) {
      const { done, value } = await body.read();
      signal.throwIfAborted();
      if (done) return JSON.parse(content + decoder.decode()) as unknown;
      bytes += value.byteLength;
      if (bytes > maxReplyBytes) throw unavailable();
      content += decoder.decode(value, { stream: true });
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    if (!signal.aborted) await body.cancel().catch(() => undefined);
    body.releaseLock();
  }
}

export class CloudRunIntelligenceClient {
  private readonly origin: string;
  constructor(origin: string, private readonly headers = cloudRunHeaders(), private readonly request = fetch) {
    this.origin = modelServiceOrigin(origin);
  }

  async exchange(path: '/ml/ask' | '/ml/tutor' | '/ml/practice' | '/ml/capabilities' | '/ml/voice/transcriptions',
    deadline: number, input?: { key: string; body: unknown }, outer?: AbortSignal) {
    const timeout = AbortSignal.timeout(deadline);
    const signal = outer ? AbortSignal.any([outer, timeout]) : timeout;
    try {
      signal.throwIfAborted();
      const headers = new Headers(await withinDeadline(this.headers(this.origin), signal));
      signal.throwIfAborted();
      if (!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(headers.get('Authorization') ?? '')) throw unavailable();
      headers.set('Accept', 'application/json');
      headers.set('Cache-Control', 'no-cache, no-store');
      if (input) {
        headers.set('Content-Type', 'application/json');
        headers.set('Idempotency-Key', input.key);
      }
      const exchange = this.request(this.origin + path, {
        headers, signal, redirect: 'error', cache: 'no-store', method: input ? 'POST' : 'GET',
        ...(input && { body: JSON.stringify(input.body) }),
      }).then(response => readJson(response, path === '/ml/ask', signal));
      return await withinDeadline(exchange, signal);
    } catch (error) {
      if (error instanceof AskRetryAfter) throw error;
      throw unavailable();
    }
  }
}
