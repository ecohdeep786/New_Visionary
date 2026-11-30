import type {
  IngestionEvent, IngestionEventPage, IngestionJob, IngestionResult, IngestionStage, ParsedDocument, StageReceipt,
} from './ingestion-types';
import type { ChunkPlan } from './ingestion-stages';
import { IngestionError } from './ingestion-errors';
import { cancel, claim, complete, fail, REPLAYABLE, started, succeed, type IngestionChange } from './ingestion-transitions';

export interface StageArtifacts {
  parsed?: ParsedDocument;
  plan?: ChunkPlan;
  vectors?: readonly (readonly number[])[];
}

/** State, accepted artifacts and their audit event commit together in the owning store. */
export interface IngestionStore {
  createOrReplay(job: IngestionJob): Promise<{ job: IngestionJob; replay: boolean }>;
  artifacts(jobId: string): Promise<StageArtifacts>;
  findJobByInputDigest(inputDigest: string): Promise<IngestionJob | null>;
  getJob(jobId: string): Promise<IngestionJob | null>;
  claimStage(jobId: string, stage: IngestionStage, expectedAttempt: number): Promise<IngestionJob>;
  completeStage(jobId: string, attempt: number, stage: IngestionStage, receipt: StageReceipt, artifacts?: StageArtifacts, confirm?: () => Promise<void>): Promise<IngestionJob>;
  commitResult(result: IngestionResult, attempt: number, receipt: StageReceipt, confirm?: () => Promise<void>): Promise<IngestionJob>;
  failJob(jobId: string, attempt: number, stage: IngestionStage, code: string, message: string): Promise<IngestionJob>;
  cancelJob(jobId: string, requestedBy: string): Promise<IngestionJob>;
  getResult(jobId: string): Promise<IngestionResult | null>;
  listEvents(jobId: string, cursor?: number, limit?: number): Promise<IngestionEventPage>;
}

const cloneJob = (job: IngestionJob): IngestionJob => JSON.parse(JSON.stringify(job));

export class InMemoryIngestionStore implements IngestionStore {
  private readonly jobs = new Map<string, IngestionJob>();
  private readonly digests = new Map<string, string[]>();
  private readonly results = new Map<string, IngestionResult>();
  private readonly working = new Map<string, StageArtifacts>();
  private readonly events: IngestionEvent[] = [];
  private seq = 0;

  private latest(digest: string): IngestionJob | undefined {
    const id = this.digests.get(digest)?.at(-1);
    return id === undefined ? undefined : this.jobs.get(id);
  }

  private required(id: string) {
    const job = this.jobs.get(id);
    if (!job) throw new IngestionError('JOB_NOT_FOUND', id);
    return job;
  }

  private save(change: IngestionChange) {
    const job = cloneJob(change.job);
    this.jobs.set(job.jobId, job);
    this.events.push({ ...change.event, seq: ++this.seq });
    return cloneJob(job);
  }

  async createOrReplay(job: IngestionJob) {
    const existing = this.latest(job.inputDigest);
    if (existing && REPLAYABLE.has(existing.status)) return { job: cloneJob(existing), replay: true };
    if (this.jobs.has(job.jobId)) throw new IngestionError('DUPLICATE_ACTIVE_JOB', 'Job ID already exists.');
    this.digests.set(job.inputDigest, [...(this.digests.get(job.inputDigest) ?? []), job.jobId]);
    return { job: this.save(started(job)), replay: false };
  }

  async artifacts(jobId: string) {
    return structuredClone(this.working.get(jobId) ?? {});
  }

  async findJobByInputDigest(inputDigest: string) {
    const job = this.latest(inputDigest);
    return job ? cloneJob(job) : null;
  }

  async getJob(jobId: string) {
    const job = this.jobs.get(jobId);
    return job ? cloneJob(job) : null;
  }

  async claimStage(jobId: string, stage: IngestionStage, expectedAttempt: number) {
    return this.save(claim(this.required(jobId), stage, expectedAttempt, new Date().toISOString()));
  }

  async completeStage(jobId: string, attempt: number, stage: IngestionStage, receipt: StageReceipt, artifacts: StageArtifacts = {}) {
    const job = this.required(jobId);
    const change = complete(job, attempt, stage, receipt, new Date().toISOString());
    if (!change) return cloneJob(job);
    this.working.set(jobId, { ...this.working.get(jobId), ...structuredClone(artifacts) });
    return this.save(change);
  }

  async commitResult(result: IngestionResult, attempt: number, receipt: StageReceipt) {
    const change = succeed(this.required(result.jobId), attempt, result, receipt);
    this.results.set(result.jobId, structuredClone(result));
    this.working.delete(result.jobId);
    return this.save(change);
  }

  async failJob(jobId: string, attempt: number, stage: IngestionStage, code: string, message: string) {
    const change = fail(this.required(jobId), attempt, stage, code, message, new Date().toISOString());
    this.working.delete(jobId);
    return this.save(change);
  }

  async cancelJob(jobId: string, requestedBy: string) {
    const job = this.required(jobId);
    const change = cancel(job, requestedBy, new Date().toISOString());
    if (!change) return cloneJob(job);
    this.working.delete(jobId);
    return this.save(change);
  }

  async getResult(jobId: string) {
    const result = this.results.get(jobId);
    return result ? structuredClone(result) : null;
  }

  async listEvents(jobId: string, cursor?: number, limit = 50): Promise<IngestionEventPage> {
    const matching = this.events.filter(event => event.jobId === jobId && (cursor === undefined || event.seq > cursor));
    const page = matching.slice(0, Math.max(1, limit));
    return {
      events: page.map(event => ({ ...event })),
      nextCursor: matching.length > page.length ? page.at(-1)!.seq : null,
    };
  }
}
