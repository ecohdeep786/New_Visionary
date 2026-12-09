import { GoogleAuth } from 'google-auth-library';
import { askCapability, askInput, askResult, type AskInput } from './ask-adapter.contract';

const maxReplyBytes = 48 * 1024;
const unavailable = () => new Error('Ask model runtime could not be verified.');
type IdentityHeaders = (audience: string) => Promise<HeadersInit>;

export function guideModelOrigin(value: string): string {
  const url = new URL(value);
  if (url.origin !== value || url.protocol !== 'https:' || url.port || url.username || url.password ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.run\.app$/.test(url.hostname)) throw unavailable();
  return url.origin;
}

function cloudRunHeaders(): IdentityHeaders {
  const auth = new GoogleAuth();
  return async audience => {
    const client = await auth.getIdTokenClient(audience);
    return client.getRequestHeaders();
  };
}

async function withinDeadline<T>(promise: Promise<T>, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort)).catch(() => undefined);
  });
}

async function readJson(response: Response) {
  if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type') ?? '') || !response.body) {
    await response.body?.cancel();
    throw unavailable();
  }
  const body = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let content = '';
  try {
    for (;;) {
      const { done, value } = await body.read();
      if (done) return JSON.parse(content + decoder.decode()) as unknown;
      bytes += value.byteLength;
      if (bytes > maxReplyBytes) throw unavailable();
      content += decoder.decode(value, { stream: true });
    }
  } finally {
    await body.cancel().catch(() => undefined);
    body.releaseLock();
  }
}

export class AskIntelligenceAdapter {
  private readonly origin: string;
  constructor(origin: string, private readonly headers = cloudRunHeaders(), private readonly request = fetch) {
    this.origin = guideModelOrigin(origin);
  }

  private async exchange(path: '/ml/ask' | '/ml/capabilities', deadline: number, input?: AskInput, outer?: AbortSignal) {
    const timeout = AbortSignal.timeout(deadline);
    const signal = outer ? AbortSignal.any([outer, timeout]) : timeout;
    try {
      const headers = new Headers(await withinDeadline(this.headers(this.origin), signal));
      if (!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(headers.get('Authorization') ?? '')) throw unavailable();
      headers.set('Accept', 'application/json');
      if (input) {
        headers.set('Content-Type', 'application/json');
        headers.set('Idempotency-Key', input.runId);
      }
      return await readJson(await this.request(this.origin + path, {
        headers, signal, redirect: 'error', cache: 'no-store', method: input ? 'POST' : 'GET',
        ...(input && { body: JSON.stringify(input) }),
      }));
    } catch {
      throw unavailable();
    }
  }

  async capability(signal?: AbortSignal) {
    return askCapability(await this.exchange('/ml/capabilities', 4000, undefined, signal));
  }

  async reply(input: AskInput, adapterVersion: string, signal?: AbortSignal) {
    const verified = askInput(input);
    return askResult(await this.exchange('/ml/ask', 25000, verified, signal), verified, adapterVersion);
  }
}
