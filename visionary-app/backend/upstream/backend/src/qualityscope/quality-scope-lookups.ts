// AI-12 (KAN-138) — the quality-scope domain's typed state seams. The owning
// store (approved purposes, collected entries) implements this at integration;
// the in-memory implementation is contract-true and fails closed.
import type { ApprovedPurpose, QualityAudit, QualityEntry, ReviewDecision } from './quality-scope-types';
import { QualityScopeError } from './quality-scope-types';

const binding = ['purposeId', 'ownerId', 'workspaceId', 'approvalId', 'destination', 'consentRef', 'rightsRef'] as const;
const reviewedFields = ['entryId', 'purposeId', 'conceptId', 'sourceVersion', 'locale', 'reviewedRef'] as const;

export function assertReviewedDecision(record: ReviewDecision | undefined, purpose: ApprovedPurpose, entry: QualityEntry): void {
  if (record?.origin !== 'human' || record.status !== 'approved' ||
      typeof record.reviewerId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:+-]{0,127}$/.test(record.reviewerId) ||
      binding.some(key => record[key] !== purpose[key]) ||
      reviewedFields.some(key => record[key] !== entry[key]) ||
      record.verdict !== entry.response.verdict) {
    throw new QualityScopeError('not_ground_truth');
  }
}

/** A persistent store must check the same approval inside its write transaction. */
export function assertCurrentPurpose(current: ApprovedPurpose | undefined, expected: ApprovedPurpose): void {
  if (current?.status !== 'active' || expected?.status !== 'active' ||
      current.operatorId !== expected.operatorId || binding.some(key => current[key] !== expected[key]) ||
      current.purposeStatement !== expected.purposeStatement) {
    throw new QualityScopeError('purpose_not_active');
  }
  const filters = current.scopeFilters;
  if (!filters || !expected.scopeFilters || Object.keys(filters).length !== Object.keys(expected.scopeFilters).length ||
      Object.entries(filters).some(([key, value]) => expected.scopeFilters[key] !== value)) {
    throw new QualityScopeError('beyond_approved_scope');
  }
}

/** No authority writes. The owner resolves current consent and rights when reading a
 * purpose. Each commit must check them and the human decisions with its audit write. */
export interface QualityScopeStore {
  purpose(purposeId: string): Promise<ApprovedPurpose | undefined>;
  review(ref: string): Promise<ReviewDecision | undefined>;
  /** Return only the original collection timestamp, including on a retry. */
  saveEntry(entry: QualityEntry, expected: ApprovedPurpose): Promise<string>;
  entriesFor(purposeId: string): Promise<QualityEntry[]>;
  confirmExport(rows: QualityEntry[], expected: ApprovedPurpose): Promise<void>;
}

/** Contract-true in-memory store; collected entries are scoped state. */
export class InMemoryQualityScopeStore implements QualityScopeStore {
  private purposes = new Map<string, ApprovedPurpose>();
  private reviews = new Map<string, ReviewDecision>();
  private entries: { entry: QualityEntry; approval: ApprovedPurpose }[] = [];
  private events: QualityAudit[] = [];

  // Only the offline fixture can provision decisions. No HTTP handler or
  // QualityScopeService operation can issue a grant or a review.
  async savePurpose(purpose: ApprovedPurpose): Promise<void> {
    this.purposes.set(purpose.purposeId, { ...purpose, scopeFilters: { ...purpose.scopeFilters } });
  }

  async saveReview(review: ReviewDecision): Promise<void> {
    this.reviews.set(review.reviewedRef, { ...review });
  }

  async review(ref: string): Promise<ReviewDecision | undefined> {
    const record = this.reviews.get(ref);
    return record && { ...record };
  }

  async purpose(purposeId: string): Promise<ApprovedPurpose | undefined> {
    const found = this.purposes.get(purposeId);
    return found ? { ...found, scopeFilters: { ...found.scopeFilters } } : undefined;
  }

  private audit(action: QualityAudit['action'], approval: ApprovedPurpose, count: number): void {
    const { operatorId, purposeId, approvalId } = approval;
    this.events.push({ action, operatorId, purposeId, approvalId, count, at: new Date().toISOString() });
  }

  auditEvents(): QualityAudit[] {
    return structuredClone(this.events);
  }

  async saveEntry(entry: QualityEntry, expected: ApprovedPurpose): Promise<string> {
    // No await between validation and commit, including on a retry.
    assertCurrentPurpose(this.purposes.get(entry.purposeId), expected);
    assertReviewedDecision(this.reviews.get(entry.reviewedRef), expected, entry);
    const found = this.entries.find(row => row.entry.entryId === entry.entryId && row.entry.purposeId === entry.purposeId);
    if (found) {
      assertCurrentPurpose(expected, found.approval);
      if (!sameEntry(found.entry, entry)) throw new QualityScopeError('entry_conflict');
      return found.entry.collectedAt;
    }
    this.entries.push(structuredClone({ entry, approval: expected }));
    this.audit('collect', expected, 1);
    return entry.collectedAt;
  }

  async entriesFor(purposeId: string): Promise<QualityEntry[]> {
    return structuredClone(this.entries.filter(row => row.entry.purposeId === purposeId).map(row => row.entry));
  }

  async confirmExport(rows: QualityEntry[], expected: ApprovedPurpose): Promise<void> {
    assertCurrentPurpose(this.purposes.get(expected.purposeId), expected);
    const current = this.entries.filter(row => row.entry.purposeId === expected.purposeId);
    if (current.length !== rows.length) throw new QualityScopeError('entry_conflict');
    for (const [index, row] of rows.entries()) {
      const { entry, approval } = current[index];
      assertCurrentPurpose(expected, approval);
      if (!sameEntry(entry, row) || entry.collectedAt !== row.collectedAt) throw new QualityScopeError('entry_conflict');
      assertReviewedDecision(this.reviews.get(row.reviewedRef), expected, row);
    }
    this.audit('export', expected, rows.length);
  }
}

function sameEntry(left: QualityEntry, right: QualityEntry): boolean {
  return reviewedFields.every(key => left[key] === right[key]) &&
    left.response.verdict === right.response.verdict;
}
