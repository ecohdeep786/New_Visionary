// PRIV-03 (KAN-112) — the restore domain's typed state seams. The owning
// stores (tombstones, current policy, permitted fields) implement these at
// integration; the in-memory implementation is contract-true and fails closed.
import type { RestoreOwner, RestoreReceipt, Tombstone } from './restore-tombstone-types';

type DropReason = RestoreReceipt['drops'][number]['reason'];
type CheckRestore = (state: {
  derived: boolean;
  tombstones: readonly Tombstone[];
  permitted: readonly string[] | null;
}) => DropReason | null;

export interface RestoreStore {
  /** Check current policy and tombstones in the same transaction as the write.
   * Return null only for a committed record. */
  restoreRecord(dataClass: string, owner: RestoreOwner, payload: Record<string, unknown>,
    check: CheckRestore): Promise<DropReason | null>;
}

/** Contract-true in-memory store; tombstones outlive backups. */
export class InMemoryRestoreStore implements RestoreStore {
  private tombs: Tombstone[] = [];
  private fieldPolicy = new Map<string, readonly string[]>();
  private derived = new Set<string>(['caches', 'model_artifacts']);
  private restored: { dataClass: string; ownerUid: string; workspaceId: string; payload: Record<string, unknown> }[] = [];

  seedTombstone(t: Tombstone): void {
    this.tombs = [...this.tombs, { ...t }];
  }

  seedFieldPolicy(dataClass: string, fields: readonly string[] | null): void {
    if (fields) this.fieldPolicy.set(dataClass, [...fields]);
    else this.fieldPolicy.delete(dataClass);
  }

  markDerived(dataClass: string): void {
    this.derived.add(dataClass);
  }

  async restoreRecord(dataClass: string, owner: RestoreOwner, payload: Record<string, unknown>,
    check: CheckRestore): Promise<DropReason | null> {
    const reason = check({
      derived: this.derived.has(dataClass),
      tombstones: this.tombs.filter(t => t.ownerUid === owner.uid),
      permitted: this.fieldPolicy.get(dataClass) ?? null,
    });
    if (reason !== null) return reason;
    this.restored.push({ dataClass, ownerUid: owner.uid, workspaceId: owner.workspaceId, payload: structuredClone(payload) });
    return null;
  }

  restoredRecords(): readonly { dataClass: string; ownerUid: string; payload: Record<string, unknown> }[] {
    return structuredClone(this.restored);
  }
}
