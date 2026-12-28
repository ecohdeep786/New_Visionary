import { IngestionError } from './ingestion-errors';
import { INGESTION_STAGE_ORDER, type IngestionEvent, type IngestionJob, type IngestionResult, type IngestionStage, type StageReceipt } from './ingestion-types';

export const REPLAYABLE = new Set(['pending', 'running', 'succeeded']);

export interface IngestionChange {
  job: IngestionJob;
  event: Omit<IngestionEvent, 'seq'>;
}

function change(job: IngestionJob, type: IngestionEvent['type'], stage: IngestionStage | null, detail: string, at = job.updatedAt): IngestionChange {
  return { job, event: { jobId: job.jobId, type, stage, detail, at } };
}

export function started(job: IngestionJob) {
  return change(job, 'job.started', null, 'Source admitted.', job.createdAt);
}

function terminal(job: IngestionJob) {
  return job.status === 'succeeded' || job.status === 'failed';
}

function checkAttempt(job: IngestionJob, attempt: number, stage: IngestionStage) {
  if (job.status === 'cancelled') throw new IngestionError('JOB_CANCELLED', 'The job was cancelled.', stage);
  if (job.attempt !== attempt) throw new IngestionError('STALE_ATTEMPT', 'The ingestion attempt changed.', stage);
}

export function claim(job: IngestionJob, stage: IngestionStage, attempt: number, now: string) {
  if (terminal(job)) throw new IngestionError('ALREADY_COMPLETED', 'The job has finished.', stage);
  checkAttempt(job, attempt, stage);
  if (stage !== INGESTION_STAGE_ORDER[job.completedStages.length]) {
    throw new IngestionError('INVALID_STAGE', 'Run the next incomplete stage.', stage);
  }
  return change({ ...job, attempt: attempt + 1, activeStage: stage, status: 'running', updatedAt: now },
    'stage.claimed', stage, 'Attempt ' + (attempt + 1));
}

export function complete(job: IngestionJob, attempt: number, stage: IngestionStage, receipt: StageReceipt, now: string) {
  checkAttempt(job, attempt, stage);
  const previous = job.stageReceipts.find(item => item.stage === stage);
  if (previous) {
    if (previous.outputDigest === receipt.outputDigest) return null;
    throw new IngestionError('CONCURRENT_COMPLETION_CONFLICT', 'The stage already has a different result.', stage);
  }
  if (job.status !== 'running' || job.activeStage !== stage || receipt.stage !== stage || stage === 'evaluate') {
    throw new IngestionError('INVALID_STAGE', 'Complete the claimed stage.', stage);
  }
  return change({ ...job, activeStage: null, updatedAt: now,
    stageReceipts: [...job.stageReceipts, receipt], completedStages: [...job.completedStages, stage] },
    'stage.completed', stage, 'Output ' + receipt.outputDigest, receipt.finishedAt);
}

export function succeed(job: IngestionJob, attempt: number, result: IngestionResult, receipt: StageReceipt) {
  checkAttempt(job, attempt, 'evaluate');
  if (job.status !== 'running' || job.activeStage !== 'evaluate' || receipt.stage !== 'evaluate' ||
      result.inputDigest !== job.inputDigest || !result.evaluation.passed) {
    throw new IngestionError('INVALID_STAGE', 'A passed evaluation for this active attempt is required.', 'evaluate');
  }
  return change({ ...job, status: 'succeeded', activeStage: null, updatedAt: result.finishedAt,
    stageReceipts: [...job.stageReceipts, receipt], completedStages: [...job.completedStages, 'evaluate'] },
    'job.succeeded', 'evaluate', 'Ready for review.');
}

export function fail(job: IngestionJob, attempt: number, stage: IngestionStage, code: string, message: string, at: string) {
  checkAttempt(job, attempt, stage);
  if (job.status !== 'running' || job.activeStage !== stage) {
    throw new IngestionError('INVALID_STAGE', 'Stage is no longer active.', stage);
  }
  return change({ ...job, status: 'failed', activeStage: null, failure: { stage, code, message, at }, updatedAt: at },
    'stage.failed', stage, code);
}

export function cancel(job: IngestionJob, requestedBy: string, at: string) {
  if (terminal(job)) throw new IngestionError('ALREADY_COMPLETED', 'The job has finished.');
  if (requestedBy !== job.ownerUid) throw new IngestionError('AUTHORITY_DENIED', 'Job owner required.');
  if (job.status === 'cancelled') return null;
  const stage = INGESTION_STAGE_ORDER.find(item => !job.completedStages.includes(item)) ?? null;
  return change({ ...job, status: 'cancelled', activeStage: null, cancellation: { requestedBy, at, stage }, updatedAt: at },
    'job.cancelled', stage, 'Cancelled.');
}
