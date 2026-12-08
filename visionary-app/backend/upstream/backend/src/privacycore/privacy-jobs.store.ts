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
export type PrivacyJob = PolicyReference & {
  id: string; uid: string; kind: Kind; state: State; requestedAt: number; updatedAt: number;
  workspaceId?: string; dueAt?: number; lease?: string; attempt?: number;
  artifact?: ExportArtifact; downloadUntil?: number;
};
type Claim = PrivacyJob & { kind: 'export'; lease: string; dueAt: number; attempt: number; workspaceId: string };

export function privacyJobView(job: PrivacyJob, now = Date.now()) {
  const ready = job.state === 'ready' && Boolean(job.downloadUntil && job.downloadUntil > now);
  return {
    id: job.id, kind: job.kind, state: job.state === 'ready' && !ready ? 'expired' : job.state,
    requestedAt: new Date(job.requestedAt).toISOString(), updatedAt: new Date(job.updatedAt).toISOString(),
    downloadUntil: ready ? new Date(job.downloadUntil!).toISOString() : null,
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

  async status(uid: string) {
    return this.db.runTransaction(async tx => {
      const current = (await tx.get(this.current(uid))).data();
      const [exportJob, deletionJob] = await Promise.all([
        this.read(tx, uid, current?.export, 'export'), this.read(tx, uid, current?.deletion, 'deletion'),
      ]);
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

  request(uid: string, kind: Kind, commandId: string, policy: PolicyReference, workspaceId?: string) {
    const id = createHash('sha256').update(JSON.stringify([uid, kind, commandId])).digest('hex');
    return this.db.runTransaction(async tx => {
      const now = this.now();
      const current = (await tx.get(this.current(uid))).data();
      const commandRef = this.current(uid).collection('commands').doc(id);
      const [prior, latest, alias] = await Promise.all([
        this.read(tx, uid, id, kind), this.read(tx, uid, current?.[kind], kind), tx.get(commandRef),
      ]);
      if (prior) return { job: prior, created: false };
      if (alias.exists) {
        const original = await this.read(tx, uid, alias.data()?.jobId, kind);
        if (!original) throw Error('Privacy command receipt is unavailable.');
        return { job: original, created: false };
      }
      // Converge simultaneous requests from different devices on one active job.
      if (latest && (['queued', 'processing', 'awaiting_review'].includes(latest.state) ||
        latest.state === 'ready' && (latest.downloadUntil ?? 0) > now)) {
        // Keep an alias for this command, even if its first response was lost.
        tx.create(commandRef, { jobId: latest.id });
        return { job: latest, created: false };
      }
      const job: PrivacyJob = { ...policy, id, uid, kind,
        state: kind === 'export' ? 'queued' : 'awaiting_review', requestedAt: now, updatedAt: now,
        ...(kind === 'export' && { workspaceId, dueAt: now, attempt: 0 }),
      };
      tx.create(this.jobs.doc(id), job);
      tx.set(this.current(uid), { [kind]: id }, { merge: true });
      this.audit(tx, job, 'requested', now);
      return { job, created: true };
    }, { maxAttempts: 4 });
  }

  async claim(): Promise<Claim | null> {
    const candidates = await this.jobs.where('dueAt', '<=', this.now()).orderBy('dueAt').limit(8).get();
    for (const candidate of candidates.docs) {
      const claim = await this.db.runTransaction(async tx => {
        const job = (await tx.get(candidate.ref)).data() as PrivacyJob | undefined;
        const now = this.now();
        if (!job || job.kind !== 'export' || !job.workspaceId || !Number.isSafeInteger(job.dueAt) || job.dueAt! > now ||
            !['queued', 'processing'].includes(job.state)) return null;
        const attempt = (job.attempt ?? 0) + 1;
        if (attempt > maxAttempts) {
          tx.update(candidate.ref, { state: 'failed', updatedAt: now, dueAt: FieldValue.delete(), lease: FieldValue.delete() });
          this.audit(tx, job, 'failed', now);
          return null;
        }
        const patch = { state: 'processing' as const, updatedAt: now, dueAt: now + leaseMs, lease: randomUUID(), attempt };
        tx.update(candidate.ref, patch);
        this.audit(tx, job, 'claimed', now);
        return { ...job, ...patch } as Claim;
      });
      if (claim) return claim;
    }
    return null;
  }

  settle(claim: Claim, artifact: ExportArtifact | null, retry = true) {
    return this.db.runTransaction(async tx => {
      const ref = this.jobs.doc(claim.id);
      const job = await this.read(tx, claim.uid, claim.id, 'export');
      const now = this.now();
      if (job?.state !== 'processing' || job.lease !== claim.lease || job.dueAt! <= now) return false;
      const state = artifact ? 'ready' : retry && claim.attempt < maxAttempts ? 'queued' : 'failed';
      const dueAt = state === 'queued' ? now + 15000 * 2 ** (claim.attempt - 1) : FieldValue.delete();
      tx.update(ref, { state, updatedAt: now, lease: FieldValue.delete(), dueAt,
        ...(artifact && { artifact, downloadUntil: now + exportDownloadWindow }),
      });
      this.audit(tx, job, state, now);
      return true;
    });
  }

  confirmDownload(uid: string, id: string, artifact: ExportArtifact) {
    return this.db.runTransaction(async tx => {
      const job = await this.read(tx, uid, id, 'export');
      const now = this.now();
      if (!job || job.state !== 'ready' || (job.downloadUntil ?? 0) <= now ||
          job.artifact?.generation !== artifact.generation || job.artifact.digest !== artifact.digest) return false;
      this.audit(tx, job, 'download_authorized', now);
      return true;
    });
  }
}
