// AI-12 (KAN-138) — replace unsafe legacy quality export before ML integration.
//
// The source review found: global Redis quality keys, raw
// query/response/retrieved-context records, fixed TTLs, weekly training-style
// dataset generation, and quality export routes mounted on the ordinary
// authenticated gateway without a distinct scoped operator policy. The feedback
// judge's generated GoldenResponse is not reviewed ground truth.
//
// The checkpoint here replaces all of that:
//   - LEGACY STAYS DISCONNECTED: any legacy-style raw-text quality export —
//     bulk raw query/response/context dumps, global-key exports, training-style
//     dataset generation — is REFUSED explicitly (`legacy_export_disconnected`).
//     The legacy path is never re-enabled by a flag or a role.
//   - Replacement collection ONLY through an APPROVED PURPOSE: a scoped
//     collection request must bind an approved purpose record (explicit scope
//     filters: concept/version/locale) that is currently active.
//   - DISTINCT SCOPED OPERATOR POLICY: collection/export requires a scoped
//     operator carrying the quality.review scope for that purpose — the
//     ordinary authenticated user identity is NOT sufficient (no accidental
//     exports from the ordinary gateway).
//   - REVIEWED GROUND TRUTH ONLY: a dataset entry's response qualifies as
//     ground truth only with a matching, active human review from the store. The
//     feedback judge's generated response is refused as ground truth.
//   - NO RAW PRIVATE TEXT: collected entries carry only the scoped fields; the
//     presence of raw query/response/context fields refuses the entry.
//
// Exit: no unsafe quality export reaches ML integration.

/** Supplied by the trusted server. Never take the operator or grants from a request body. */
export interface ReviewScope {
  approvalId: string;
  ownerId: string;
  workspaceId: string;
  destination: 'held-out-evaluation';
}

export interface QualityOperator extends ReviewScope {
  operatorId: string;
  /** The scopes this operator carries (e.g. quality.review:<purposeId>). */
  scopes: readonly string[];
}

/** An approved collection purpose with explicit scope filters. */
export interface ApprovedPurpose extends ReviewScope {
  purposeId: string;
  operatorId: string;
  consentRef: string;
  rightsRef: string;
  /** The reviewed purpose statement (why this collection exists). */
  purposeStatement: string;
  /** Explicit scope filters the collection is bound to. */
  scopeFilters: { conceptId?: string; sourceVersion?: string; locale?: string };
  status: 'active' | 'revoked';
}

/** Trusted decision from the review owner. A reference in learner input is never sufficient. */
export interface ReviewDecision extends ReviewScope {
  reviewedRef: string;
  reviewerId: string;
  origin: 'human';
  status: 'approved' | 'revoked';
  purposeId: string;
  consentRef: string;
  rightsRef: string;
  entryId: string;
  conceptId: string;
  sourceVersion: string;
  locale: string;
  verdict: 'correct' | 'incorrect' | 'partial';
}

export interface QualityAudit {
  action: 'collect' | 'export';
  operatorId: string;
  purposeId: string;
  approvalId: string;
  count: number;
  at: string;
}

/** A collected quality entry (scoped fields only). */
export interface QualityEntry {
  entryId: string;
  purposeId: string;
  conceptId: string;
  sourceVersion: string;
  locale: string;
  /** The response record — ground truth ONLY when human-reviewed. */
  response: { verdict: ReviewDecision['verdict'] };
  /** Reference to the verified human review. */
  reviewedRef: string;
  collectedAt: string;
}

export class QualityScopeError extends Error {
  constructor(
    public readonly code:
      | 'legacy_export_disconnected'
      | 'operator_scope_required'
      | 'purpose_not_active'
      | 'not_ground_truth'
      | 'raw_text_forbidden'
      | 'beyond_approved_scope'
      | 'entry_conflict'
  ) {
    super(code);
  }
}
