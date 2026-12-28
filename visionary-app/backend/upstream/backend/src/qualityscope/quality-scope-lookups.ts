// AI-12 (KAN-138) — the quality-scope domain's typed state seams. The owning
// store (approved purposes, collected entries) implements this at integration;
// the in-memory implementation is contract-true and fails closed.
import type { ApprovedPurpose, QualityEntry } from './quality-scope-types';
import { QualityScopeError } from './quality-scope-types';

/** A persistent store must check the same approval inside its write transaction. */
export function assertCurrentPurpose(current: ApprovedPurpose | undefined, expected: ApprovedPurpose): void {
  if (current?.status !== 'active' || expected?.status !== 'active' ||
      current.purposeId !== expected.purposeId || current.purposeStatement !== expected.purposeStatement) {
    throw new QualityScopeError('purpose_not_active');
  }
  const filters = current.scopeFilters;
  if (!filters || !expected.scopeFilters || Object.keys(filters).length !== Object.keys(expected.scopeFilters).length ||
      Object.entries(filters).some(([key, value]) => expected.scopeFilters[key] !== value)) {
    throw new QualityScopeError('beyond_approved_scope');
  }
}

export interface QualityScopeStore {
  savePurpose(purpose: ApprovedPurpose): Promise<void>;
  purpose(purposeId: string): Promise<ApprovedPurpose | undefined>;
  saveEntry(entry: QualityEntry, expected: ApprovedPurpose): Promise<void>;
  entriesFor(purposeId: string): Promise<QualityEntry[]>;
}

/** Contract-true in-memory store; collected entries are scoped state. */
export class InMemoryQualityScopeStore implements QualityScopeStore {
  private purposes = new Map<string, ApprovedPurpose>();
  private entries: QualityEntry[] = [];

  async savePurpose(purpose: ApprovedPurpose): Promise<void> {
    this.purposes.set(purpose.purposeId, { ...purpose, scopeFilters: { ...purpose.scopeFilters } });
  }

  async purpose(purposeId: string): Promise<ApprovedPurpose | undefined> {
    const found = this.purposes.get(purposeId);
    return found ? { ...found, scopeFilters: { ...found.scopeFilters } } : undefined;
  }

  async saveEntry(entry: QualityEntry, expected: ApprovedPurpose): Promise<void> {
    const copy = structuredClone(entry);
    assertCurrentPurpose(this.purposes.get(copy.purposeId), expected);
    this.entries.push(copy);
  }

  async entriesFor(purposeId: string): Promise<QualityEntry[]> {
    return structuredClone(this.entries.filter((e) => e.purposeId === purposeId));
  }
}
