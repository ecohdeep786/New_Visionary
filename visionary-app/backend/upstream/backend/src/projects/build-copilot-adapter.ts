import { modelCapability } from '../guide/ask-adapter.contract';
import { CloudRunIntelligenceClient, cloudRunHeaders, modelServiceOrigin, withinDeadline } from '../guide/cloud-run-intelligence-client';
import { buildModelFrame, copilotModelBytes, type BuildModelInput } from './build-copilot.contract';

const unavailable = () => new Error('Build model runtime could not be verified.');

export class BuildCopilotAdapter {
  private readonly origin: string;
  private readonly client: CloudRunIntelligenceClient;

  constructor(origin: string, private readonly headers = cloudRunHeaders(), private readonly request = fetch) {
    this.origin = modelServiceOrigin(origin);
    this.client = new CloudRunIntelligenceClient(this.origin, headers, request);
  }

  async capability(signal?: AbortSignal) {
    return modelCapability(await this.client.exchange('/ml/capabilities', 2800, undefined, signal), 'build');
  }

  async *frames(input: BuildModelInput, adapterVersion: string, outer?: AbortSignal) {
    const timeout = AbortSignal.timeout(28_000);
    const signal = outer ? AbortSignal.any([outer, timeout]) : timeout;
    const headers = new Headers(await withinDeadline(this.headers(this.origin), signal));
    if (!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(headers.get('Authorization') ?? '')) throw unavailable();
    headers.set('Accept', 'application/x-ndjson');
    headers.set('Content-Type', 'application/json');
    headers.set('Idempotency-Key', input.requestId);
    const response = await this.request(this.origin + '/ml/build', {
      method: 'POST', signal, headers, body: JSON.stringify(input), redirect: 'error', cache: 'no-store',
    });
    if (!response.ok || !/^application\/x-ndjson(?:;|$)/i.test(response.headers.get('Content-Type') ?? '') || !response.body) {
      await response.body?.cancel();
      throw unavailable();
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let buffer = '';
    let bytes = 0;
    let frames = 0;
    try {
      for (;;) {
        const { value, done } = await withinDeadline(reader.read(), signal);
        bytes += value?.byteLength ?? 0;
        if (bytes > copilotModelBytes) throw unavailable();
        buffer += decoder.decode(value, { stream: !done });
        let newline = buffer.indexOf('\n');
        while (newline >= 0) {
          if (++frames > 10) throw unavailable();
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          yield buildModelFrame(JSON.parse(line) as unknown, input, adapterVersion);
          newline = buffer.indexOf('\n');
        }
        if (done) {
          if (buffer !== '' || frames < 2) throw unavailable();
          return;
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
}
