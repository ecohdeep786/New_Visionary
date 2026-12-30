// LEARN-13 (KAN-153) — the offline-learning store's typed seams. The owning
// store (pack catalog, downloads + quota, leases, consents, source withdrawal,
// staged pending attempts, protected criteria, evidence) implements these at
// integration; the in-memory implementation is contract-true and fails closed.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { OfflineError } from './offlinelearning-types';
import type {
  OfflineOwner,
  OfflinePack,
  PackDownload,
  PendingAttempt,
  AttemptVerdict,
  ReconcileOutcome,
  ReconcileResult,
} from './offlinelearning-types';

type CommandIdentity = Pick<PendingAttempt, 'owner' | 'packId' | 'commandId'>;

function commandKey({ owner, packId, commandId }: CommandIdentity): string {
  return JSON.stringify([owner.uid, owner.workspaceId, packId, commandId]);
}

function grantKey(uid: string, packId: string): string {
  return JSON.stringify([uid, packId]);
}

export interface OfflineStore {
  packById(packId: string): Promise<OfflinePack | undefined>;
  isSourceWithdrawn(packId: string): Promise<boolean>;
  consentActive(owner: OfflineOwner, packId: string): Promise<boolean>;
  leaseActive(owner: OfflineOwner, packId: string): Promise<boolean>;
  usedBytes(owner: OfflineOwner): Promise<number>;
  quotaBytes(): Promise<number>;
  hasDownload(owner: OfflineOwner, packId: string): Promise<boolean>;
  saveDownload(download: PackDownload): Promise<void>;
  byDownloadId(owner: OfflineOwner, downloadId: string): Promise<PackDownload | undefined>;
  listDownloads(owner: OfflineOwner): Promise<PackDownload[]>;
  stagePending(attempt: PendingAttempt): Promise<void>;
  pendingFor(owner: OfflineOwner, packId: string): Promise<PendingAttempt[]>;
  /** One current access snapshot, read without yielding before the response. */
  replayAuthorization(owner: OfflineOwner, packId: string): ReconcileResult['reauthorization'];
  evidenceFor(command: CommandIdentity): Promise<ReconcileOutcome | undefined>;
  /** Atomically recheck access, then insert or return the prior scoped receipt. */
  recordEvidence(command: CommandIdentity, outcome: ReconcileOutcome): Promise<ReconcileOutcome>;
  /** Check grants at the same boundary as the protected criteria lookup. */
  assessPending(command: CommandIdentity): Promise<{ verdict: AttemptVerdict; awardedPoints: number } | undefined>;
}

/** Contract-true in-memory store; bilevel owner-scoped and fail-closed. */
export class InMemoryOfflineStore implements OfflineStore {
  private packs = new Map<string, OfflinePack>();
  private withdrawals = new Set<string>();
  private consents = new Set<string>();
  private leases = new Map<string, string>();
  private downloads: PackDownload[] = [];
  private pending = new Map<string, PendingAttempt>();
  private evidence = new Map<string, ReconcileOutcome>();
  private maxQuotaBytes = 1000000;

  constructor(private readonly criteria: Record<string, { key: number; passPoints: number; retryKey: number }> = {}) {}

  setPack(pack: OfflinePack): void {
    this.packs.set(pack.packId, { ...pack });
  }

  setConsent(uid: string, packId: string, active: boolean): void {
    const k = grantKey(uid, packId);
    if (active) this.consents.add(k);
    else this.consents.delete(k);
  }

  setLease(uid: string, packId: string, active: boolean): void {
    const k = grantKey(uid, packId);
    if (active) this.leases.set(k, `lease_${k}`);
    else this.leases.delete(k);
  }

  setSourceWithdrawn(packId: string, withdrawn: boolean): void {
    if (withdrawn) this.withdrawals.add(packId);
    else this.withdrawals.delete(packId);
  }

  async packById(packId: string): Promise<OfflinePack | undefined> {
    const pack = this.packs.get(packId);
    return pack && { ...pack };
  }

  async isSourceWithdrawn(packId: string): Promise<boolean> {
    return this.withdrawals.has(packId);
  }

  async consentActive(owner: OfflineOwner, packId: string): Promise<boolean> {
    return this.consents.has(grantKey(owner.uid, packId));
  }

  async leaseActive(owner: OfflineOwner, packId: string): Promise<boolean> {
    return this.leases.has(grantKey(owner.uid, packId));
  }

  async usedBytes(owner: OfflineOwner): Promise<number> {
    return this.downloads.filter((d) => d.owner.uid === owner.uid && d.owner.workspaceId === owner.workspaceId).reduce((n, d) => n + d.sizeBytes, 0);
  }

  async quotaBytes(): Promise<number> {
    return this.maxQuotaBytes;
  }

  async hasDownload(owner: OfflineOwner, packId: string): Promise<boolean> {
    return this.downloads.some((d) => d.owner.uid === owner.uid && d.owner.workspaceId === owner.workspaceId && d.packId === packId);
  }

  async saveDownload(download: PackDownload): Promise<void> {
    this.downloads = [...this.downloads, { ...download, owner: { ...download.owner } }];
  }

  async byDownloadId(owner: OfflineOwner, downloadId: string): Promise<PackDownload | undefined> {
    const download = this.downloads.find((d) => d.downloadId === downloadId && d.owner.uid === owner.uid && d.owner.workspaceId === owner.workspaceId);
    return download && structuredClone(download);
  }

  async listDownloads(owner: OfflineOwner): Promise<PackDownload[]> {
    return structuredClone(this.downloads.filter((d) => d.owner.uid === owner.uid && d.owner.workspaceId === owner.workspaceId));
  }

  private downloadedBase({ owner, packId, baseVersion }: PendingAttempt): boolean {
    return this.downloads.some(d => d.owner.uid === owner.uid && d.owner.workspaceId === owner.workspaceId &&
      d.packId === packId && d.criteriaVersion === baseVersion);
  }

  async stagePending(attempt: PendingAttempt): Promise<void> {
    if (!this.downloadedBase(attempt)) throw new OfflineError('integrity_failed');
    const key = commandKey(attempt);
    const prior = this.pending.get(key);
    if (prior) {
      if (prior.baseVersion !== attempt.baseVersion || prior.clientClaimedPass !== attempt.clientClaimedPass ||
          !isDeepStrictEqual(prior.answer, attempt.answer)) throw new OfflineError('integrity_failed');
      return;
    }
    this.pending.set(key, structuredClone(attempt));
  }

  async pendingFor(owner: OfflineOwner, packId: string): Promise<PendingAttempt[]> {
    return [...this.pending.values()]
      .filter((p) => p.owner.uid === owner.uid && p.owner.workspaceId === owner.workspaceId && p.packId === packId)
      .map((p) => structuredClone(p))
      .sort((a, b) => a.stagedAt.localeCompare(b.stagedAt));
  }

  replayAuthorization(owner: OfflineOwner, packId: string): ReconcileResult['reauthorization'] {
    const grant = grantKey(owner.uid, packId);
    return {
      sessionEligible: true, consentActive: this.consents.has(grant),
      sourceWithdrawn: this.withdrawals.has(packId), leaseExpired: !this.leases.has(grant),
    };
  }

  private canReplay({ owner, packId }: CommandIdentity): boolean {
    const access = this.replayAuthorization(owner, packId);
    return access.sessionEligible && access.consentActive && !access.sourceWithdrawn && !access.leaseExpired;
  }

  async evidenceFor(command: CommandIdentity): Promise<ReconcileOutcome | undefined> {
    if (!this.canReplay(command)) return undefined;
    const prior = this.evidence.get(commandKey(command));
    return prior && { ...prior };
  }

  async recordEvidence(command: CommandIdentity, outcome: ReconcileOutcome): Promise<ReconcileOutcome> {
    if (!this.canReplay(command)) {
      return { ...outcome, outcome: 'denied', acceptEvidence: false, verdict: null, awardedPoints: null };
    }
    const key = commandKey(command);
    const prior = this.evidence.get(key);
    if (prior) return { ...prior, outcome: 'duplicate' };
    if (!this.pending.has(key) || command.commandId !== outcome.commandId || !outcome.acceptEvidence ||
        outcome.outcome !== 'assessed') throw new OfflineError('integrity_failed');
    this.evidence.set(key, { ...outcome });
    return outcome;
  }

  async assessPending(command: CommandIdentity): Promise<{ verdict: AttemptVerdict; awardedPoints: number } | undefined> {
    const attempt = this.pending.get(commandKey(command));
    if (!attempt || !this.downloadedBase(attempt)) throw new OfflineError('integrity_failed');
    if (!this.canReplay(attempt)) return undefined;
    return this.assess(attempt.packId, attempt.baseVersion, attempt.answer);
  }

  private async assess(packId: string, criteriaVersion: number, answer: unknown): Promise<{ verdict: AttemptVerdict; awardedPoints: number }> {
    const criteria = this.criteria[`${packId}@${criteriaVersion}`];
    const a = JSON.stringify(answer ?? null);
    if (criteria && a === String(criteria.key)) {
      return { verdict: 'pass', awardedPoints: criteria.passPoints };
    }
    if (criteria && a === String(criteria.retryKey)) {
      return { verdict: 'retry', awardedPoints: 0 };
    }
    // The server decides; a client pass claim never flips the verdict.
    return { verdict: 'needs_review', awardedPoints: 0 };
  }

}

/** Helpers shared with the service (deterministic integrity). */
export function digestBytes(payload: string | Uint8Array): string {
  const b = typeof payload === 'string' ? Buffer.from(payload, 'utf8') : Buffer.from(payload);
  return createHash('sha256').update(b).digest('hex');
}
