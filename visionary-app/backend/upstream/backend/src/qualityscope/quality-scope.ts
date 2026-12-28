// AI-12 (KAN-138) — scoped quality collection replacing legacy raw-text export.
//
// Core responsibilities (server-owned; legacy disconnected):
//   1. legacyExport: ALWAYS refused (`legacy_export_disconnected`) — raw
//      query/response/context dumps, global-key exports and training-style
//      dataset generation stay disconnected; no flag or role re-enables them.
//   2. collect: ONLY through an approved, active purpose AND a scoped operator
//      carrying `quality.review:<purposeId>` — the ordinary authenticated
//      identity is not sufficient. Entries carry scoped fields only; the
//      presence of raw query/response/context fields refuses the entry
//      (`raw_text_forbidden`). Ground truth requires a human review record —
//      the feedback judge's generated response is refused (`not_ground_truth`).
//   3. exportDataset: the same scoped-operator + active-purpose + scope-binding
//      rules; an export beyond the approved scope filters refuses
//      (`beyond_approved_scope`).
import type {
  ApprovedPurpose,
  QualityEntry,
  QualityOperator,
  QualityScopeError as QualityScopeErrorType,
} from './quality-scope-types';
import { QualityScopeError } from './quality-scope-types';
import type { QualityScopeStore } from './quality-scope-lookups';
import { assertCurrentPurpose } from './quality-scope-lookups';

const ENTRY_FIELDS = ['entryId', 'purposeId', 'conceptId', 'sourceVersion', 'locale', 'response', 'reviewedRef'];
const FILTERS = ['conceptId', 'sourceVersion', 'locale'] as const;

function token(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:+-]{0,127}$/.test(value);
}

/** Never copy an arbitrary response or free-form reviewer notes into a dataset. */
function reviewedEntry(input: Omit<QualityEntry, 'collectedAt'>, collectedAt: string, stored = false): QualityEntry {
  const { entryId, purposeId, conceptId, sourceVersion, locale, reviewedRef, response } = input;
  if (!token(reviewedRef)) throw new QualityScopeError('not_ground_truth');
  if (![entryId, purposeId, conceptId, sourceVersion, locale].every(token) ||
      Object.keys(input).some(k => !ENTRY_FIELDS.includes(k) && !(stored && k === 'collectedAt')) ||
      !response || typeof response !== 'object' || Array.isArray(response) ||
      Object.keys(response).some(k => k !== 'verdict' && k !== 'notes')) {
    throw new QualityScopeError('raw_text_forbidden');
  }
  const { verdict, notes } = response as Record<string, unknown>;
  if (notes !== undefined && typeof notes !== 'string') throw new QualityScopeError('raw_text_forbidden');
  if (verdict !== 'correct' && verdict !== 'incorrect' && verdict !== 'partial') {
    throw new QualityScopeError('not_ground_truth');
  }
  if (typeof collectedAt !== 'string' || !Number.isFinite(Date.parse(collectedAt)) ||
      new Date(collectedAt).toISOString() !== collectedAt) throw new QualityScopeError('raw_text_forbidden');
  return { entryId, purposeId, conceptId, sourceVersion, locale, response: { verdict }, reviewedRef, collectedAt };
}

export class QualityScopeService {
  constructor(private readonly store: QualityScopeStore) {}

  /**
   * The legacy raw-text quality export path: permanently disconnected.
   * No flag, role, or purpose re-enables it.
   */
  async legacyExport(_requestedBy: unknown, _filters: unknown): Promise<never> {
    throw new QualityScopeError('legacy_export_disconnected');
  }

  private requireScopedOperator(operator: QualityOperator, purposeId: string): void {
    if (!token(operator?.operatorId) || !token(purposeId) || !Array.isArray(operator.scopes) ||
        !operator.scopes.includes(`quality.review:${purposeId}`)) {
      throw new QualityScopeError('operator_scope_required');
    }
  }

  private async activePurpose(purposeId: string): Promise<ApprovedPurpose> {
    const purpose = await this.store.purpose(purposeId);
    if (purpose?.status !== 'active' || purpose.purposeId !== purposeId ||
        typeof purpose.purposeStatement !== 'string' || !purpose.purposeStatement.trim()) {
      throw new QualityScopeError('purpose_not_active');
    }
    const filters = Object.entries(purpose.scopeFilters ?? {});
    if (!filters.length || filters.some(([k, v]) => !FILTERS.some(key => key === k) || !token(v))) {
      throw new QualityScopeError('beyond_approved_scope');
    }
    return { ...purpose, scopeFilters: { ...purpose.scopeFilters } };
  }

  private assertWithinScope(purpose: ApprovedPurpose, entry: QualityEntry): void {
    if (entry.purposeId !== purpose.purposeId ||
        FILTERS.some(k => purpose.scopeFilters[k] !== undefined && purpose.scopeFilters[k] !== entry[k])) {
      throw new QualityScopeError('beyond_approved_scope');
    }
  }

  /** Collect one quality entry through an approved purpose + scoped operator. */
  async collect(input: {
    operator: QualityOperator;
    entry: Omit<QualityEntry, 'collectedAt'> & Record<string, unknown>;
  }): Promise<QualityEntry> {
    const entry = reviewedEntry(input.entry, new Date().toISOString());
    this.requireScopedOperator(input.operator, entry.purposeId);
    const purpose = await this.activePurpose(entry.purposeId);
    this.assertWithinScope(purpose, entry);
    await this.store.saveEntry(entry, purpose);
    return entry;
  }

  /** Export the dataset for a purpose — same scoped-operator + active rules. */
  async exportDataset(operator: QualityOperator, purposeId: string): Promise<QualityEntry[]> {
    this.requireScopedOperator(operator, purposeId);
    const purpose = await this.activePurpose(purposeId);
    const entries = await this.store.entriesFor(purposeId);
    assertCurrentPurpose(await this.activePurpose(purposeId), purpose);
    return entries.map(row => {
      const entry = reviewedEntry(row, row.collectedAt, true);
      this.assertWithinScope(purpose, entry);
      return entry;
    });
  }

  /** Record an approved purpose (product/education review decision). */
  async recordPurpose(purpose: ApprovedPurpose): Promise<void> {
    await this.store.savePurpose(purpose);
  }
}

export type { QualityScopeErrorType };
