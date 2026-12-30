// PRIV-03 (KAN-112) — tombstone-aware backup restore.
//
// Core responsibilities (server-owned; tombstones and current policy win):
//   1. restore: per backup record, in order —
//      a. DERIVED classes are never revived (erased derived records stay erased),
//      b. a DELETION tombstone for (owner, class) drops the record,
//      c. a CONSENT-REVOCATION tombstone drops learning-data records,
//      d. CURRENT policy re-validation: a record carrying a field the current
//         policy no longer permits is dropped (the backup-era policy does not
//         survive),
//      e. raw private text inside a backup record refuses that record
//         (`raw_private_text`),
//      f. survivors restore with the receipt recording provenance.
//   2. The receipt is HONEST: per-drop reasons and counts — recovery never
//      silently resurrects prohibited access.
//   3. Wrong users denied; fail closed.
import type {
  BackupRecord,
  RestoreError as RestoreErrorType,
  RestoreOwner,
  RestoreReceipt,
} from './restore-tombstone-types';
import { RestoreError } from './restore-tombstone-types';
import type { RestoreStore } from './restore-tombstone-lookups';

/** Learning-data classes that a consent revocation guards. */
const CONSENT_GUARDED_CLASSES = new Set(['learning_text', 'conversations']);
const scalar = (value: unknown) => value === null || typeof value === 'boolean' ||
  typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));

export class RestoreTombstoneService {
  constructor(private readonly store: RestoreStore) {}

  /** Restore a backup's records through tombstones + current policy. */
  async restore(input: {
    backupId: string;
    owner: RestoreOwner;
    records: readonly BackupRecord[];
    rawPrivateText?: readonly string[];
  }): Promise<RestoreReceipt> {
    const { owner, backupId, records, rawPrivateText } = structuredClone(input);
    // Reject a mixed-owner batch before a valid prefix can be committed.
    if (![owner?.uid, owner?.workspaceId].every(id => typeof id === 'string' && id.trim()) ||
      records.some(({ payload }) => !payload ||
        (Object.hasOwn(payload, 'uid') && payload.uid !== owner.uid) ||
        (Object.hasOwn(payload, 'workspaceId') && payload.workspaceId !== owner.workspaceId))) {
      throw new RestoreError('not_owner');
    }
    const drops: RestoreReceipt['drops'][number][] = [];
    let restored = 0;

    const fragments = rawPrivateText?.map(text => JSON.stringify(text).slice(1, -1));
    for (const { dataClass, payload } of records) {
      const reason = await this.store.restoreRecord(dataClass, owner, payload, ({ derived, tombstones, permitted }) => {
        if (derived) return 'derived_not_revived';
        if (tombstones.some(t => t.kind === 'deletion' && t.dataClass === dataClass)) return 'deletion_tombstone';
        if (CONSENT_GUARDED_CLASSES.has(dataClass) && tombstones.some(t => t.kind === 'consent_revocation')) {
          return 'consent_revocation';
        }
        // These policies grant individual scalar fields. A parent field cannot
        // carry a nested identity or an unrestricted copy of an old document.
        if (!permitted || payload.uid !== owner.uid ||
            Object.entries(payload).some(([key, value]) => !permitted.includes(key) || !scalar(value))) {
          return 'current_policy';
        }
        if (fragments?.length) {
          const serialized = JSON.stringify(payload);
          if (fragments.some(text => serialized.includes(text))) return 'raw_private_text';
        }
        return null;
      });
      if (reason === null) restored += 1;
      else drops.push({ dataClass, reason });
    }

    return {
      backupId,
      owner,
      restored,
      dropped: drops.length,
      drops,
    };
  }
}

export type { RestoreErrorType };
