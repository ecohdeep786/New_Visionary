import { ConflictException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore';

export const privacyJobId = /^[a-f0-9]{64}$/;
export const exportDownloadWindow = 24 * 60 * 60 * 1000;
const leaseMs = 180000;
const maxAttempts = 4;

type Kind = 'export' | 'deletion';
type State = 'queued' | 'processing' | 'ready' | 'failed' | 'awaiting_review';
export type PolicyReference = { policyVersion: string; policyDigest: string };
export type ExportArtifact = { generation: string; size: number; digest: string };
export type ArchiveVersion = 1 | 2;
type DueField = 'dueAt' | 'workDueAt';
const exportPointer = (version: ArchiveVersion) => version === 2 ? 'workExport' : 'export';
const dueField = (version: ArchiveVersion): DueField => version === 2 ? 'workDueAt' : 'dueAt';
const commandChanged = () => new ConflictException('This privacy command was already used for a different request.');
export type PrivacyJob = PolicyReference & {
  id: string; uid: string; kind: Kind; state: State; requestedAt: number; updatedAt: number;
  workspaceId?: string; archiveVersion?: ArchiveVersion; dueAt?: number; workDueAt?: number; lease?: string; attempt?: number;
  artifact?: ExportArtifact; downloadUntil?: number; failureReason?: 'size_limit';
};
type Claim = PrivacyJob & { kind: 'export'; lease: string; dueAt: number; attempt: number; workspaceId: string };

export function archiveVersionOf(job: PrivacyJob): ArchiveVersion {
  if (job.archiveVersion === undefined || job.archiveVersion === 1) return 1;
  if (job.archiveVersion === 2 && job.kind === 'export') return 2;
  throw Error('Invalid archive version.');
}

function validDownloadWindow(job: PrivacyJob, now: number) {
  const deadline = job.downloadUntil;
  return job.state === 'ready' && typeof deadline === 'number' && Number.isSafeInteger(deadline) &&
    deadline > now && deadline <= 8640000000000000;
}

export function privacyJobView(job: PrivacyJob, now = Date.now()) {
  const ready = validDownloadWindow(job, now);
  return {
    id: job.id, kind: job.kind, state: job.state === 'ready' && !ready ? 'expired' : job.state,
    requestedAt: new Date(job.requestedAt).toISOString(), updatedAt: new Date(job.updatedAt).toISOString(),
    downloadUntil: ready ? new Date(job.downloadUntil!).toISOString() : null,
    ...(archiveVersionOf(job) === 2 && { archiveVersion: 2 as const }),
    ...(job.state === 'failed' && job.failureReason === 'size_limit' && { failureReason: job.failureReason }),
  };
}

export class PrivacyJobsStore {
  constructor(private readonly db: Firestore, private readonly now = Date.now) {}

  private get jobs() { return this.db.collection('visionary_privacy_jobs'); }
  private current(uid: string) { return this.db.collection('visionary_privacy_status').doc(uid); }

  private async read(tx: Transaction, uid: string, id: string | undefined, kind: Kind) {
    if (!id || !privacyJobId.test(id)) return null;
    const job = (await tx.get(this.jobs.doc(id))).data() as PrivacyJob | undefined;
    return job?.id === id && job.uid === uid && job.kind === kind ? job : null;
  }

  async status(uid: string, version: ArchiveVersion = 1) {
    return this.db.runTransaction(async tx => {
      const current = (await tx.get(this.current(uid))).data();
      const [preferred, deletionJob] = await Promise.all([
        this.read(tx, uid, current?.[exportPointer(version)], 'export'), this.read(tx, uid, current?.deletion, 'deletion'),
      ]);
      if (preferred && archiveVersionOf(preferred) !== version) throw Error('Privacy status version changed.');
      const exportJob = preferred ?? (version === 2 ? await this.read(tx, uid, current?.export, 'export') : null);
      return { exportJob, deletionJob };
    }, { readOnly: true });
  }

  export(uid: string, id: string) {
    return this.db.runTransaction(tx => this.read(tx, uid, id, 'export'), { readOnly: true });
  }

  private audit(tx: Transaction, job: PrivacyJob, event: string, at: number) {
    tx.create(this.jobs.doc(job.id).collection('events').doc(), {
      jobId: job.id, uid: job.uid, kind: job.kind, event, at, policyVersion: job.policyVersion, policyDigest: job.policyDigest,
    });
  }

  request(uid: string, kind: Kind, commandId: string, policy: PolicyReference, workspaceId?: string, version: ArchiveVersion = 1) {
    const pointer = kind === 'export' ? exportPointer(version) : 'deletion';
    const matches = (job: PrivacyJob) => archiveVersionOf(job) === version && job.workspaceId === workspaceId &&
      (kind !== 'export' || job.policyDigest === policy.policyDigest && job.policyVersion === policy.policyVersion);
    const id = createHash('sha256').update(JSON.stringify([uid, kind, commandId])).digest('hex');
    return this.db.runTransaction(async tx => {
      const now = this.now();
      const current = (await tx.get(this.current(uid))).data();
      const commandRef = this.current(uid).collection('commands').doc(id);
      const [prior, latest, alias] = await Promise.all([
        this.read(tx, uid, id, kind), this.read(tx, uid, current?.[pointer], kind), tx.get(commandRef),
      ]);
      if (prior) {
        if (!matches(prior)) throw commandChanged();
        return { job: prior, created: false };
      }
      if (alias.exists) {
        const original = await this.read(tx, uid, alias.data()?.jobId, kind);
        if (!original) throw Error('Privacy command receipt is unavailable.');
        if (!matches(original)) throw commandChanged();
        return { job: original, created: false };
      }
      // Converge simultaneous requests from different devices on one active job.
      if (latest && matches(latest) && (['queued', 'processing', 'awaiting_review'].includes(latest.state) ||
        validDownloadWindow(latest, now))) {
        // Keep an alias for this command, even if its first response was lost.
        tx.create(commandRef, { jobId: latest.id });
        return { job: latest, created: false };
      }
      const job: PrivacyJob = { ...policy, id, uid, kind,
        state: kind === 'export' ? 'queued' : 'awaiting_review', requestedAt: now, updatedAt: now,
        ...(kind === 'export' && { workspaceId, [dueField(version)]: now, attempt: 0 }),
        ...(kind === 'export' && version === 2 && { archiveVersion: version }),
      };
      tx.create(this.jobs.doc(id), job);
      tx.set(this.current(uid), { [pointer]: id }, { merge: true });
      this.audit(tx, job, 'requested', now);
      return { job, created: true };
    }, { maxAttempts: 4 });
  }

  async claim(): Promise<Claim | null> {
    const now = this.now();
    const queues = await Promise.all((['dueAt', 'workDueAt'] as const).map(async field => {
      const candidates = await this.jobs.where(field, '<=', now).orderBy(field).limit(8).get();
      return candidates.docs.map(candidate => ({ candidate, field, due: Number(candidate.get(field)) }));
    }));
    for (const { candidate, field } of queues.flat().sort((a, b) => a.due - b.due)) {
      const claim = await this.db.runTransaction(async tx => {
        const job = (await tx.get(candidate.ref)).data() as PrivacyJob | undefined;
        const now = this.now();
        if (!job || job.kind !== 'export' || !job.workspaceId || dueField(archiveVersionOf(job)) !== field ||
            !Number.isSafeInteger(job[field]) || job[field]! > now || !['queued', 'processing'].includes(job.state)) return null;
        const attempt = (job.attempt ?? 0) + 1;
        if (attempt > maxAttempts) {
          tx.update(candidate.ref, { state: 'failed', updatedAt: now, [field]: FieldValue.delete(), lease: FieldValue.delete() });
          this.audit(tx, job, 'failed', now);
          return null;
        }
        const dueAt = now + leaseMs;
        const patch = { state: 'processing' as const, updatedAt: now, lease: randomUUID(), attempt };
        tx.update(candidate.ref, { ...patch, [field]: dueAt });
        this.audit(tx, job, 'claimed', now);
        return { ...job, ...patch, dueAt } as Claim;
      });
      if (claim) return claim;
    }
    return null;
  }

  settle(claim: Claim, prepared: { artifact: ExportArtifact; preparedAt: number } | null, retry = true, failureReason?: 'size_limit') {
    const field = dueField(archiveVersionOf(claim));
    return this.db.runTransaction(async tx => {
      const ref = this.jobs.doc(claim.id);
      const job = await this.read(tx, claim.uid, claim.id, 'export');
      const now = this.now();
      if (job?.state !== 'processing' || job.lease !== claim.lease ||
          dueField(archiveVersionOf(job)) !== field || !Number.isSafeInteger(job[field]) || job[field]! <= now) return false;
      if (prepared && (!Number.isSafeInteger(prepared.preparedAt) || !Number.isSafeInteger(job.requestedAt) ||
          prepared.preparedAt < job.requestedAt || prepared.preparedAt > now ||
          (job.downloadUntil !== undefined && !Number.isSafeInteger(job.downloadUntil)))) {
        throw Error('Invalid export preparation window.');
      }
      // Preserve any earlier recorded deadline. Expiry is derived by privacyJobView
      // and checked again at download authorization, even after a worker restart.
      const state = prepared ? 'ready' : retry && claim.attempt < maxAttempts ? 'queued' : 'failed';
      const dueAt = state === 'queued' ? now + 15000 * 2 ** (claim.attempt - 1) : FieldValue.delete();
      tx.update(ref, { state, updatedAt: now, lease: FieldValue.delete(), [field]: dueAt,
        ...(state === 'failed' && failureReason && { failureReason }),
        ...(prepared && { artifact: prepared.artifact,
          downloadUntil: Math.min(prepared.preparedAt + exportDownloadWindow, job.downloadUntil ?? Infinity) }),
      });
      this.audit(tx, job, state, now);
      return true;
    });
  }

  confirmDownload(uid: string, id: string, expected: PrivacyJob) {
    return this.db.runTransaction(async tx => {
      const job = await this.read(tx, uid, id, 'export');
      const now = this.now();
      const artifact = expected.artifact;
      // A session check and pinned object read can outlive the authorization they started with.
      if (!job || !artifact || expected.uid !== uid || expected.id !== id || expected.kind !== 'export' ||
          expected.state !== 'ready' || !validDownloadWindow(job, now) || !job.workspaceId ||
          job.workspaceId !== expected.workspaceId || job.archiveVersion !== expected.archiveVersion ||
          job.policyDigest !== expected.policyDigest || job.policyVersion !== expected.policyVersion ||
          job.downloadUntil !== expected.downloadUntil ||
          job.artifact?.generation !== artifact.generation || job.artifact.digest !== artifact.digest ||
          job.artifact.size !== artifact.size) return false;
      this.audit(tx, job, 'download_authorized', now);
      return true;
    });
  }
}
