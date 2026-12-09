import { Prisma, type PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { lockWorkspaceWriteScope } from '../file/file-store.sql';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import type { BuildCopilotAdapter } from './build-copilot-adapter';
import { buildModelInput, buildProposal, patchedSource, proposalDigest, type BuildModelInput, type BuildPatchProposal } from './build-copilot.contract';
import { contentDigest } from './project-lookups';
import { normalizeSources } from './project-source-contract';

type Tx = Prisma.TransactionClient;
type Identity = Parameters<typeof assertWorkspaceRuntimeIdentity>[1];
type Actor = { runId: string; uid: string; workspaceId: string; projectId: string };
type QueueRow = Actor & { version: string; sourceDigest: string; projectRevision: number; requestDigest: string; request: unknown;
  attempt: number; expired: boolean };
type Claim = Actor & { token: string; version: string; input: BuildModelInput };
type LeaseRow = { attempt: number; expired: boolean };
const maximumAttempts = 3;
const queueScope = Prisma.sql`r.run_id::text AS "runId", p.id AS "projectId", p.owner_uid AS uid, p.workspace_id AS "workspaceId"`;
const expired = Prisma.sql`r.created_at < clock_timestamp() - interval '8 minutes'`;
const expiry = () => new Error('Build Copilot proposal could not be completed.');

function eligible(version: string | null) {
  return Prisma.sql`r.status IN ('queued','running') AND (j.lease_until IS NULL OR j.lease_until <= clock_timestamp())
    AND ((${expired}) OR (j.available_at <= clock_timestamp() AND
      (${version}::text = r.adapter_version OR j.attempt >= ${maximumAttempts})))`;
}

export class BuildCopilotWorker {
  constructor(private readonly db: PrismaClient, private readonly identity: Identity,
    private readonly model: Pick<BuildCopilotAdapter, 'capability' | 'frames'>) {}

  private transaction<T>(work: (tx: Tx) => Promise<T>) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT set_config('statement_timeout','3500',true)`;
      await assertWorkspaceRuntimeIdentity(tx, this.identity);
      return work(tx);
    }, { maxWait: 1000, timeout: 5000 });
  }

  async probe(signal?: AbortSignal) {
    const version = await this.model.capability(signal).catch(() => null);
    if (version) await this.transaction(async tx => {
      await tx.$executeRaw`INSERT INTO build_copilot_worker_health (id, adapter_version, checked_at)
        VALUES (true,${version},clock_timestamp()) ON CONFLICT(id) DO UPDATE SET
        adapter_version=EXCLUDED.adapter_version,checked_at=EXCLUDED.checked_at`;
    });
    return version;
  }

  private async terminal(tx: Tx, runId: string, status: 'cancelled' | 'failed') {
    await tx.$executeRaw`UPDATE build_copilot_runs SET status=${status},progress=NULL,revision=revision+1,updated_at=clock_timestamp()
      WHERE run_id=${runId}::uuid`;
    await tx.$executeRaw`DELETE FROM build_copilot_jobs WHERE run_id=${runId}::uuid`;
  }

  async claim(version: string | null): Promise<Claim | null> {
    return this.transaction(async tx => {
      const [candidate] = await tx.$queryRaw<Actor[]>`SELECT ${queueScope}
        FROM build_copilot_jobs j JOIN build_copilot_runs r USING(run_id) JOIN build_projects p ON p.id=r.project_id
        WHERE ${eligible(version)} ORDER BY j.available_at, r.run_id LIMIT 1`;
      if (!candidate) return null;
      // The product and worker lock workspace authority before attempting a run update.
      const allowed = await lockWorkspaceWriteScope(tx, candidate.uid, candidate.workspaceId);
      const [row] = await tx.$queryRaw<QueueRow[]>`SELECT ${queueScope}, r.adapter_version AS version,
        r.source_digest AS "sourceDigest", r.head_revision AS "projectRevision", r.request_digest AS "requestDigest",
        j.request,j.attempt,${expired} AS expired
        FROM build_copilot_jobs j JOIN build_copilot_runs r USING(run_id) JOIN build_projects p ON p.id=r.project_id
        WHERE r.run_id=${candidate.runId}::uuid AND p.id=${candidate.projectId} AND p.owner_uid=${candidate.uid}
          AND p.workspace_id=${candidate.workspaceId} AND ${eligible(version)} FOR UPDATE OF j,r SKIP LOCKED`;
      if (!row) return null;
      if (!allowed || row.expired || row.attempt >= maximumAttempts) {
        await this.terminal(tx, row.runId, allowed ? 'failed' : 'cancelled');
        return null;
      }
      let input: BuildModelInput;
      try {
        input = buildModelInput(row.request);
        if (input.requestId !== row.runId || input.uid !== row.uid || input.workspaceId !== row.workspaceId ||
            input.projectId !== row.projectId || input.projectRevision !== row.projectRevision ||
            input.sourceRevision !== row.sourceDigest || contentDigest(JSON.stringify(input)) !== row.requestDigest) throw expiry();
      } catch {
        await this.terminal(tx, row.runId, 'failed');
        return null;
      }
      const token = randomUUID();
      await tx.$executeRaw`UPDATE build_copilot_jobs SET attempt=attempt+1,lease_token=${token}::uuid,
        lease_until=clock_timestamp() + interval '45 seconds' WHERE run_id=${row.runId}::uuid`;
      await tx.$executeRaw`UPDATE build_copilot_runs SET status='running',progress=NULL,revision=revision+1,updated_at=clock_timestamp()
        WHERE run_id=${row.runId}::uuid`;
      return { ...candidate, token, version: row.version, input };
    });
  }

  private withLease(claim: Claim, work: (tx: Tx, row: LeaseRow) => Promise<boolean>) {
    return this.transaction(async tx => {
      const allowed = await lockWorkspaceWriteScope(tx, claim.uid, claim.workspaceId);
      const [row] = await tx.$queryRaw<LeaseRow[]>`SELECT j.attempt,${expired} AS expired
        FROM build_copilot_jobs j JOIN build_copilot_runs r USING(run_id) JOIN build_projects p ON p.id=r.project_id
        WHERE r.run_id=${claim.runId}::uuid AND r.status='running' AND j.lease_token=${claim.token}::uuid
          AND j.lease_until > clock_timestamp() AND p.id=${claim.projectId} AND p.owner_uid=${claim.uid}
          AND p.workspace_id=${claim.workspaceId} FOR UPDATE OF j,r`;
      if (!row) return false;
      if (!allowed || row.expired) {
        await this.terminal(tx, claim.runId, allowed ? 'failed' : 'cancelled');
        return false;
      }
      return work(tx, row);
    });
  }

  private publish(claim: Claim, proposal: BuildPatchProposal) {
    return this.withLease(claim, async tx => {
      await tx.$executeRaw`UPDATE build_copilot_runs SET progress=${JSON.stringify(proposal)}::jsonb,revision=revision+1,updated_at=clock_timestamp()
        WHERE run_id=${claim.runId}::uuid`;
      return true;
    });
  }

  private finish(claim: Claim, proposal: BuildPatchProposal) {
    return this.withLease(claim, async tx => {
      const updated = await tx.$executeRaw`UPDATE build_copilot_runs SET status='ready',progress=NULL,revision=revision+1,updated_at=clock_timestamp()
        WHERE run_id=${claim.runId}::uuid AND EXISTS(SELECT 1 FROM build_copilot_jobs
          WHERE run_id=${claim.runId}::uuid AND lease_token=${claim.token}::uuid AND lease_until>clock_timestamp())`;
      if (!updated) return false;
      await tx.$executeRaw`INSERT INTO build_patch_proposals (run_id,digest,proposal)
        VALUES (${claim.runId}::uuid,${proposalDigest(proposal)},${JSON.stringify(proposal)}::jsonb)`;
      await tx.$executeRaw`DELETE FROM build_copilot_jobs WHERE run_id=${claim.runId}::uuid`;
      return true;
    });
  }

  private retry(claim: Claim) {
    return this.withLease(claim, async (tx, row) => {
      if (row.attempt >= maximumAttempts) {
        await this.terminal(tx, claim.runId, 'failed');
        return false;
      }
      await tx.$executeRaw`UPDATE build_copilot_jobs SET available_at=clock_timestamp() + (attempt * interval '5 seconds'),
        lease_token=NULL,lease_until=NULL WHERE run_id=${claim.runId}::uuid`;
      await tx.$executeRaw`UPDATE build_copilot_runs SET status='queued',progress=NULL,revision=revision+1,updated_at=clock_timestamp()
        WHERE run_id=${claim.runId}::uuid`;
      return true;
    });
  }

  async runOne(version: string | null, signal?: AbortSignal) {
    const claim = await this.claim(version);
    if (!claim) return false;
    let progress: BuildPatchProposal | null = null;
    let done = false;
    try {
      for await (const frame of this.model.frames(claim.input, claim.version, signal)) {
        if (done) throw expiry();
        if (frame.type === 'done') {
          if (!progress) throw expiry();
          done = true;
        } else {
          if (frame.type === 'plan') {
            if (progress) throw expiry();
            progress = { plan: frame.plan, changes: [] };
          } else {
            if (!progress) throw expiry();
            progress = buildProposal({ ...progress, changes: [...progress.changes, frame.change] });
          }
          if (!await this.publish(claim, progress)) return true;
        }
      }
      if (!done || !progress) throw expiry();
      patchedSource(normalizeSources(claim.input.files, true), progress);
      await this.finish(claim, progress);
    } catch {
      await this.retry(claim);
    }
    return true;
  }
}
