import type { Prisma, PrismaClient } from '@prisma/client';
import { artifactKeys, loadArtifact, saveArtifact, type ArtifactKey, type ArtifactPointer, type IngestionArtifactStorage } from './ingestion-artifacts';
import { IngestionError } from './ingestion-errors';
import type { IngestionStore, StageArtifacts } from './ingestion-store';
import { cancel, claim, complete, fail, REPLAYABLE, started, succeed, type IngestionChange } from './ingestion-transitions';
import type { IngestionEvent, IngestionEventPage, IngestionJob, IngestionResult, IngestionStage, StageReceipt } from './ingestion-types';

type Tx = Prisma.TransactionClient;
type Pointers = Partial<Record<ArtifactKey, ArtifactPointer>>;
interface JobRow {
  // Preserve the admitted JSON key order used by the existing receipt hashes.
  record: string;
  artifacts: Pointers;
  result: ArtifactPointer | null;
}

const stageArtifact = { parse: 'parsed', chunk: 'plan', embed: 'vectors' } as const;
const now = () => new Date().toISOString();

/** Only checkpoints and immutable object references are stored in SQL. */
export class PostgresIngestionStore implements IngestionStore {
  constructor(private readonly db: PrismaClient, private readonly storage: IngestionArtifactStorage) {}

  async createOrReplay(job: IngestionJob) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':ingestion:' || ${job.inputDigest},0))::text`;
      const existing = await this.latest(tx, job.inputDigest);
      if (existing && REPLAYABLE.has(existing.status)) return { job: existing, replay: true };
      const inserted = await tx.$executeRaw`INSERT INTO curriculum_ingestion_jobs(id,input_digest,status,record)
        VALUES(${job.jobId},${job.inputDigest},${job.status},${JSON.stringify(job)}::json) ON CONFLICT (id) DO NOTHING`;
      if (!inserted) throw new IngestionError('DUPLICATE_ACTIVE_JOB', 'Job ID already exists.');
      await this.event(tx, started(job));
      return { job: structuredClone(job), replay: false };
    });
  }

  private async latest(tx: Tx, digest: string) {
    const [row] = await tx.$queryRaw<{ record: string }[]>`SELECT record::text AS record FROM curriculum_ingestion_jobs
      WHERE input_digest=${digest} ORDER BY admission_order DESC LIMIT 1 FOR UPDATE`;
    return row ? JSON.parse(row.record) as IngestionJob : null;
  }

  async findJobByInputDigest(inputDigest: string) {
    return this.latest(this.db, inputDigest);
  }

  private async row(id: string) {
    const [row] = await this.db.$queryRaw<JobRow[]>`SELECT record::text AS record,artifacts,result FROM curriculum_ingestion_jobs WHERE id=${id}`;
    return row ?? null;
  }

  async getJob(jobId: string) {
    const row = await this.row(jobId);
    return row ? JSON.parse(row.record) as IngestionJob : null;
  }

  private async required(id: string) {
    const job = await this.getJob(id);
    if (!job) throw new IngestionError('JOB_NOT_FOUND', id);
    return job;
  }

  async artifacts(jobId: string): Promise<StageArtifacts> {
    const pointers = (await this.row(jobId))?.artifacts ?? {};
    const results = await Promise.all(artifactKeys.filter(key => key !== 'result').map(async key => {
      const pointer = pointers[key];
      return pointer ? [key, await loadArtifact(this.storage, jobId, key, pointer)] as const : null;
    }));
    return Object.fromEntries(results.filter(entry => entry !== null));
  }

  async getResult(jobId: string): Promise<IngestionResult | null> {
    const pointer = (await this.row(jobId))?.result;
    return pointer ? loadArtifact(this.storage, jobId, 'result', pointer) : null;
  }

  private async event(tx: Tx, { event }: IngestionChange) {
    await tx.$executeRaw`INSERT INTO curriculum_ingestion_events(job_id,record)
      VALUES(${event.jobId},${JSON.stringify(event)}::jsonb)`;
  }

  private async update(id: string, decide: (job: IngestionJob) => IngestionChange | null, artifacts: Pointers = {}, result: ArtifactPointer | null = null, confirm?: () => Promise<void>) {
    return this.db.$transaction(async tx => {
      const [row] = await tx.$queryRaw<{ record: string }[]>`SELECT record::text AS record FROM curriculum_ingestion_jobs WHERE id=${id} FOR UPDATE`;
      if (!row) throw new IngestionError('JOB_NOT_FOUND', id);
      const current = JSON.parse(row.record) as IngestionJob;
      const change = decide(current);
      if (!change) return current;
      await confirm?.();
      const { job } = change;
      await tx.$executeRaw`UPDATE curriculum_ingestion_jobs SET record=${JSON.stringify(job)}::json,status=${job.status},
        artifacts=CASE WHEN ${job.status}='running' THEN artifacts || ${JSON.stringify(artifacts)}::jsonb ELSE '{}'::jsonb END,
        result=${result ? JSON.stringify(result) : null}::jsonb WHERE id=${id}`;
      await this.event(tx, change);
      return job;
    });
  }

  claimStage(id: string, stage: IngestionStage, attempt: number) {
    return this.update(id, job => claim(job, stage, attempt, now()));
  }

  async completeStage(id: string, attempt: number, stage: IngestionStage, receipt: StageReceipt, next: StageArtifacts = {}, confirm?: () => Promise<void>) {
    const decide = (job: IngestionJob) => complete(job, attempt, stage, receipt, now());
    if (!decide(await this.required(id))) return this.update(id, decide);
    const key = stage === 'scan' || stage === 'evaluate' ? null : stageArtifact[stage];
    if (Object.keys(next).length !== (key ? 1 : 0) || (key && next[key] === undefined)) {
      throw new IngestionError('INVALID_STAGE', 'The expected stage output is required.', stage);
    }
    const artifacts = key ? { [key]: await saveArtifact(this.storage, id, key, next[key]) } : {};
    // Publish the object first. A stale attempt can leave an unreferenced object,
    // but it cannot update the checkpoint, replace output or emit an event.
    return this.update(id, decide, artifacts, null, confirm);
  }

  async commitResult(result: IngestionResult, attempt: number, receipt: StageReceipt, confirm?: () => Promise<void>) {
    const id = result.jobId;
    const decide = (job: IngestionJob) => succeed(job, attempt, result, receipt);
    decide(await this.required(id));
    const pointer = await saveArtifact(this.storage, id, 'result', result);
    return this.update(id, decide, {}, pointer, confirm);
  }

  failJob(id: string, attempt: number, stage: IngestionStage, code: string, message: string) {
    return this.update(id, job => fail(job, attempt, stage, code, message, now()));
  }

  cancelJob(id: string, requestedBy: string) {
    return this.update(id, job => cancel(job, requestedBy, now()));
  }

  async listEvents(id: string, cursor = 0, limit = 50): Promise<IngestionEventPage> {
    const bounded = Math.max(1, Math.min(250, Math.floor(limit)));
    const rows = await this.db.$queryRaw<{ seq: bigint; record: Omit<IngestionEvent, 'seq'> }[]>`
      SELECT seq,record FROM curriculum_ingestion_events WHERE job_id=${id} AND seq>${cursor} ORDER BY seq LIMIT ${bounded + 1}`;
    const events = rows.slice(0, bounded).map(({seq, record}) => {
      const number = Number(seq);
      if (!Number.isSafeInteger(number)) throw new Error('Invalid ingestion event cursor.');
      return { ...record, seq: number };
    });
    return { events, nextCursor: rows.length > bounded ? events.at(-1)!.seq : null };
  }
}
