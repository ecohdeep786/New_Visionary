// KAN-91. Offline policy checks for logging, admission, provider failure and revocation.
import type {
  MlRunCaller,
  RedactedLogRecord,
  ResilienceError as ResilienceErrorType,
  RevokedRunOutcome,
} from './ml-resilience-types';
import { ResilienceError } from './ml-resilience-types';
import type { ResilienceStore } from './ml-resilience-lookups';

export class MlResilienceService {
  constructor(
    private readonly store: ResilienceStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Redact raw private text out of a log record. Every string field that is
   * private text becomes `learner_text:<len:N>` (length noted, content gone).
   */
  redactForLog(event: string, fields: Record<string, unknown>): RedactedLogRecord {
    const redacted: RedactedLogRecord['fields'] = {};
    // Treat keys, identifiers, arbitrary metadata and supplied lengths as private.
    for (const key of ['queryText', 'responseText', 'contextText'] as const) {
      const value = Object.getOwnPropertyDescriptor(fields ?? {}, key)?.value;
      if (typeof value === 'string') redacted[key] = `learner_text:<len:${value.length}>`;
    }
    return { event: event === 'ml.teaching_turn' ? event : 'ml.unknown', fields: redacted, at: this.now().toISOString() };
  }

  /** Diagnostic only. Inspect values before JSON escaping can conceal a match. */
  static containsRawText(record: RedactedLogRecord, rawText: readonly string[]): boolean {
    const parts = [record.event, record.at, ...Object.keys(record.fields), ...Object.values(record.fields)];
    return rawText.some(text => text.length > 0 && parts.some(value => value?.includes(text)));
  }

  /** Fair shared-egress slot: one learner cannot starve the classroom. */
  async acquireProviderSlot(caller: MlRunCaller): Promise<void> {
    await this.store.consumeSlot(caller);
  }

  /** Provider 429/outage handling: honest refusal, no retry storm. */
  onProviderResponse(status: number): void {
    if (status === 429) throw new ResilienceError('provider_rate_limited');
    if (!Number.isInteger(status) || status < 200 || status >= 300) throw new ResilienceError('provider_outage');
  }

  /** Mid-run checkpoint: policy revocation stops the run honestly. */
  async checkpointRun(input: {
    runId: string;
    caller: MlRunCaller;
    partialBody: unknown | null;
  }): Promise<RevokedRunOutcome | null> {
    const { runId, caller, partialBody } = input;
    if (await this.store.policyActive(caller)) return null;
    return {
      runId,
      stopped: true,
      reason: 'policy_revoked',
      partialBody,
      final: false,
    };
  }
}

export type { ResilienceErrorType };
