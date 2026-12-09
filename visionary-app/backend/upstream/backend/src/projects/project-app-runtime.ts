import { ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { cloudRunHeaders, modelServiceOrigin, withinDeadline } from '../guide/cloud-run-intelligence-client';
import { interactiveArtifact, type BuildAction } from './project-app.contract';
import type { SourceFile } from './project-source-contract';

const unavailable = () => new ServiceUnavailableException({ code: 'app_runner_unavailable', message: 'The interactive Build runner is unavailable.' });

type Step = { commandId: string; sourceDigest: string; sources: SourceFile[]; state: string; action: BuildAction };

export class BuildAppRuntime {
  private readonly origin: string | null;

  constructor(origin?: string, private readonly headers = cloudRunHeaders(), private readonly request = fetch) {
    this.origin = origin ? modelServiceOrigin(origin) : null;
  }

  get available() { return this.origin !== null; }

  async step(input: Step) {
    if (!this.origin) throw unavailable();
    const signal = AbortSignal.timeout(8500);
    let output: Record<string, unknown>;
    try {
      const headers = new Headers(await withinDeadline(this.headers(this.origin), signal));
      if (!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(headers.get('Authorization') ?? '')) throw unavailable();
      headers.set('Content-Type', 'application/json');
      const response = await this.request(this.origin + '/build/action', { method: 'POST', signal, headers, redirect: 'error', cache: 'no-store',
        body: JSON.stringify({ version: 1, requestId: input.commandId, sourceDigest: input.sourceDigest, sources: input.sources,
          step: { state: input.state, action: input.action } }) });
      if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type') ?? '') || !response.body) {
        await response.body?.cancel();
        throw unavailable();
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let buffer = '', bytes = 0;
      try {
        for (;;) {
          const { value, done } = await withinDeadline(reader.read(), signal);
          bytes += value?.byteLength ?? 0;
          if (bytes > 75_000) throw unavailable();
          buffer += decoder.decode(value, { stream: !done });
          if (done) break;
        }
        output = JSON.parse(buffer);
      } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
      if (!output || output.version !== 1 || output.requestId !== input.commandId || output.sourceDigest !== input.sourceDigest) throw unavailable();
    } catch {
      throw unavailable();
    }
    if (output.code !== 'ok') {
      if (output.preview === null && ['program_error', 'preview_limit', 'time_limit'].includes(String(output.code)))
        throw new UnprocessableEntityException({ code: 'app_action_failed', message: 'The app did not finish this action.' });
      throw unavailable();
    }
    if (typeof output.preview !== 'string' || !interactiveArtifact(output.preview)) throw unavailable();
    return output.preview;
  }
}
