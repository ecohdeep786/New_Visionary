// KAN-91. Server-owned references for the offline policy and provider checks.

/** Trusted server identity and egress assignment, never caller-selected. */
export interface MlRunCaller {
  uid: string;
  workspaceId: string;
  /** Shared egress identity (classroom/NAT) for fairness accounting. */
  egressId: string;
}

/** The only serialized fields are fixed labels, measured lengths and the server time. */
export interface RedactedLogRecord {
  event: 'ml.teaching_turn' | 'ml.unknown';
  /** Typed placeholders, e.g. "learner_text:<len:42>". */
  fields: Partial<Record<'queryText' | 'responseText' | 'contextText', string>>;
  at: string;
}

/** The run outcome under mid-run policy revocation. */
export interface RevokedRunOutcome {
  runId: string;
  stopped: true;
  reason: 'policy_revoked';
  /** Produced partial stays partial (never presented as final). */
  partialBody: unknown | null;
  final: false;
}

export class ResilienceError extends Error {
  constructor(
    public readonly code:
      | 'raw_text_in_log'
      | 'egress_window_exhausted'
      | 'provider_rate_limited'
      | 'provider_outage'
      | 'policy_revoked',
    public readonly retryAfterMs?: number,
  ) {
    super(code);
  }
}
