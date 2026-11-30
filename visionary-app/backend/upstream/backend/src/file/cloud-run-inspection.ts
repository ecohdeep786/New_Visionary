import { setTimeout as wait } from 'node:timers/promises';
import { sha256Hex } from './file-types';

export type InspectionVerdict =
  | 'clean'
  | 'infected'
  | 'uninspectable'
  | 'archive_entry_bound'
  | 'parser_output_bound';
export interface InspectionReceipt {
  verdict: InspectionVerdict;
  scanner: string;
  parserOutputBytes: number;
  archiveEntries: number;
}

export function recognizedUploadScanner(value: string | null): boolean {
  return typeof value === 'string' && /^ClamAV\/\d+\.\d+\.\d+\/[1-9]\d*$/.test(value);
}

const maxAgeMs = 48 * 60 * 60 * 1000;
const verdicts = new Set([
  'clean',
  'infected',
  'uninspectable',
  'archive_entry_bound',
  'parser_output_bound',
]);

async function boundedText(reply: Response, limit: number): Promise<string> {
  if (reply.status !== 200 || !reply.body) {
    await reply.body?.cancel();
    throw Error('Private inspection unavailable.');
  }
  const reader = reply.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw Error('Inspection response exceeds its contract.');
      parts.push(value);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts, size));
  } finally {
    try {
      await reader.cancel();
    } finally {
      reader.releaseLock();
    }
  }
}

async function workloadToken(origin: string, signal: AbortSignal): Promise<string> {
  const url = new URL(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity',
  );
  url.searchParams.set('audience', origin);
  const response = await fetch(url, {
    headers: { 'Metadata-Flavor': 'Google' },
    signal,
    redirect: 'error',
    cache: 'no-store',
  });
  if (response.headers.get('metadata-flavor') !== 'Google') {
    await response.body?.cancel();
    throw Error('Inspection workload identity unavailable.');
  }
  return boundedText(response, 8192);
}

/** Private FILE-01 worker adapter. The audience is a deployment setting, never an upload field. */
export class CloudRunUploadInspection {
  private readonly origin: string;
  constructor(
    origin: string,
    private readonly getIdToken = workloadToken,
    private readonly request: typeof fetch = fetch,
  ) {
    const url = new URL(origin);
    if (
      url.origin !== origin ||
      url.protocol !== 'https:' ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.run\.app$/.test(url.hostname) ||
      url.port
    )
      throw Error('Invalid private inspection origin.');
    this.origin = origin;
  }

  // A format check alone cannot authenticate historical evidence. Promotion also
  // reinspects the pinned original through this adapter before accepting a replay.
  acceptsPreviousScanner(value: string | null): boolean {
    return recognizedUploadScanner(value);
  }

  async waitUntilReady(signal = AbortSignal.timeout(270_000)): Promise<void> {
    const token = await this.getIdToken(this.origin, signal);
    if (!token.trim()) throw Error('Inspection workload identity unavailable.');
    for (;;) {
      signal.throwIfAborted();
      let status: number | undefined;
      try {
        const response = await this.request(this.origin + '/ready', {
          headers: { Authorization: 'Bearer ' + token },
          signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
          redirect: 'error',
          cache: 'no-store',
        });
        status = response.status;
        await response.body?.cancel();
      } catch {
        signal.throwIfAborted();
      }
      if (status === 200) return;
      if (status !== undefined && ![429, 500, 502, 503, 504].includes(status))
        throw Error('Private inspection readiness denied.');
      await wait(1500, undefined, { signal });
    }
  }

  async inspect(bytes: Uint8Array, type: string, signal: AbortSignal): Promise<InspectionReceipt> {
    const digest = sha256Hex(bytes);
    const token = await this.getIdToken(this.origin, signal);
    signal.throwIfAborted();
    if (!token.trim()) throw Error('Inspection workload identity unavailable.');
    const response = await this.request(this.origin + '/v1/inspect', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': type },
      body: Buffer.from(bytes),
      signal,
      redirect: 'error',
      cache: 'no-store',
    });
    if (response.headers.get('content-type')?.split(';')[0] !== 'application/json') {
      await response.body?.cancel();
      throw Error('Private inspection unavailable.');
    }
    const r = JSON.parse(await boundedText(response, 2048));
    const age = Date.now() - r?.definitionsAt * 1000;
    if (
      r?.version !== 1 ||
      r.digest !== digest ||
      r.size !== bytes.length ||
      r.type !== type ||
      !verdicts.has(r.verdict) ||
      typeof r.engine !== 'string' ||
      !/^\d+\.\d+\.\d+$/.test(r.engine) ||
      !Number.isSafeInteger(r.definitions) ||
      r.definitions < 1 ||
      !Number.isSafeInteger(r.definitionsAt) ||
      age < -60000 ||
      age > maxAgeMs ||
      !Number.isSafeInteger(r.parserOutputBytes) ||
      r.parserOutputBytes < 0 ||
      !Number.isSafeInteger(r.archiveEntries) ||
      r.archiveEntries < 0
    )
      throw Error('Invalid private inspection receipt.');
    if (
      r.verdict === 'clean' &&
      ((type === 'application/pdf' && r.archiveEntries < 1) ||
        (!['application/pdf', 'application/zip'].includes(type) &&
          (r.archiveEntries !== 0 || r.parserOutputBytes !== 0)))
    )
      throw Error('Invalid document parser receipt.');
    return {
      verdict: r.verdict,
      scanner: 'ClamAV/' + r.engine + '/' + r.definitions,
      parserOutputBytes: r.parserOutputBytes,
      archiveEntries: r.archiveEntries,
    };
  }
}
