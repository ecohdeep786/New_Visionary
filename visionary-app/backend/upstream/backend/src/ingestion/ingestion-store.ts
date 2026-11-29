import type { ChunkPlan } from './ingestion-stages';
import type { ParsedDocument } from './ingestion-types';
import type {
  IngestionEvent,IngestionEventPage,IngestionJob,IngestionResult,IngestionStage,StageReceipt,
} from './ingestion-types';
import { INGESTION_STAGE_ORDER } from './ingestion-types';
import { IngestionError } from './ingestion-errors';

export interface StageArtifacts {
  parsed?: ParsedDocument;
  plan?: ChunkPlan;
  vectors?: readonly (readonly number[])[];
}

/** State, accepted artifacts and their audit event commit together in the owning store. */
export interface IngestionStore {
  createOrReplay(job: IngestionJob): Promise<{ job: IngestionJob; replay: boolean }>;
  artifacts(jobId: string): Promise<StageArtifacts>;
  findJobByInputDigest(inputDigest:string):Promise<IngestionJob|null>;
  getJob(jobId:string):Promise<IngestionJob|null>;
  /** Fenced stage claim: verifies attempt, cancels and terminal states. */
  claimStage(jobId:string,stage:IngestionStage,expectedAttempt:number):Promise<IngestionJob>;
  /** Idempotent completion: same output digest is a no-op, changed conflicts. */
  completeStage(jobId:string,attempt:number,stage:IngestionStage,receipt:StageReceipt,artifacts?:StageArtifacts):Promise<IngestionJob>;
  commitResult(result: IngestionResult, attempt: number, receipt: StageReceipt): Promise<IngestionJob>;
  failJob(jobId:string,attempt:number,stage:IngestionStage,code:string,message:string):Promise<IngestionJob>;
  cancelJob(jobId:string,requestedBy:string):Promise<IngestionJob>;
  getResult(jobId:string):Promise<IngestionResult|null>;
  listEvents(jobId:string,cursor?:number,limit?:number):Promise<IngestionEventPage>;
}

const REPLAYABLE = new Set(['pending', 'running', 'succeeded']);

function cloneJob(job:IngestionJob):IngestionJob{
  return JSON.parse(JSON.stringify(job)) as IngestionJob;
}

export class InMemoryIngestionStore implements IngestionStore {
  private readonly jobs=new Map<string,IngestionJob>();
  private readonly digests=new Map<string,string[]>();
  private readonly results=new Map<string,IngestionResult>();
  private readonly working = new Map<string, StageArtifacts>();
  private readonly events:IngestionEvent[]=[];
  private seq=0;

  private latest(digest: string): IngestionJob | undefined {
    const ids = this.digests.get(digest);
    return ids?.length ? this.jobs.get(ids[ids.length - 1]) : undefined;
  }

  async createOrReplay(job: IngestionJob): Promise<{ job: IngestionJob; replay: boolean }> {
    const existing = this.latest(job.inputDigest);
    if (existing && REPLAYABLE.has(existing.status)) return { job: cloneJob(existing), replay: true };
    if (this.jobs.has(job.jobId)) throw new IngestionError('DUPLICATE_ACTIVE_JOB', 'Job ID already exists.');
    this.jobs.set(job.jobId, cloneJob(job));
    this.digests.set(job.inputDigest, [...(this.digests.get(job.inputDigest) ?? []), job.jobId]);
    this.record({ at: job.createdAt, jobId: job.jobId, type: 'job.started', stage: null, detail: 'Source admitted.' });
    return { job: cloneJob(job), replay: false };
  }

  async artifacts(jobId: string): Promise<StageArtifacts> {
    return structuredClone(this.working.get(jobId) ?? {});
  }

  async findJobByInputDigest(inputDigest: string): Promise<IngestionJob | null> {
    const job = this.latest(inputDigest);
    return job ? cloneJob(job) : null;
  }

  async getJob(jobId:string):Promise<IngestionJob|null>{
    const job=this.jobs.get(jobId);
    return job?cloneJob(job):null;
  }

  async claimStage(jobId:string,stage:IngestionStage,expectedAttempt:number):Promise<IngestionJob>{
    const job=this.jobs.get(jobId);
    if(!job)throw new IngestionError('JOB_NOT_FOUND',jobId);
    if(job.status==='cancelled')throw new IngestionError('JOB_CANCELLED','job was cancelled before stage '+stage,stage);
    if(job.status==='succeeded'||job.status==='failed')throw new IngestionError('ALREADY_COMPLETED','job is '+job.status,stage);
    if(job.attempt!==expectedAttempt)throw new IngestionError('STALE_ATTEMPT','expected attempt '+expectedAttempt+' but job holds '+job.attempt,stage);
    if (stage !== INGESTION_STAGE_ORDER[job.completedStages.length]) throw new IngestionError('INVALID_STAGE', 'Run the next incomplete stage.', stage);
    job.activeStage = stage;
    job.attempt+=1;
    job.status='running';
    job.updatedAt=new Date().toISOString();
    this.record({ at: job.updatedAt, jobId, type: 'stage.claimed', stage, detail: 'Attempt ' + job.attempt });
    this.jobs.set(jobId,cloneJob(job));
    return cloneJob(job);
  }

  async completeStage(jobId:string,attempt:number,stage:IngestionStage,receipt:StageReceipt, artifacts:StageArtifacts = {}):Promise<IngestionJob>{
    const job=this.jobs.get(jobId);
    if(!job)throw new IngestionError('JOB_NOT_FOUND',jobId);
    if(job.status==='cancelled')throw new IngestionError('JOB_CANCELLED','job was cancelled; completion refused for stage '+stage,stage);
    if(job.attempt!==attempt)throw new IngestionError('STALE_ATTEMPT','completion for attempt '+attempt+' but job holds '+job.attempt,stage);
    const previous=(job.stageReceipts as StageReceipt[]).find((r)=>r.stage===stage);
    if(previous){
      if(previous.outputDigest===receipt.outputDigest)return cloneJob(job);
      throw new IngestionError('CONCURRENT_COMPLETION_CONFLICT','stage '+stage+' already completed with a different output',stage);
    }
    if (job.status !== 'running' || job.activeStage !== stage || receipt.stage !== stage || stage === 'evaluate') {
      throw new IngestionError('INVALID_STAGE', 'Complete the claimed stage.', stage);
    }
    this.working.set(jobId, { ...this.working.get(jobId), ...structuredClone(artifacts) });
    job.activeStage = null;
    this.record({ at: receipt.finishedAt, jobId, type: 'stage.completed', stage, detail: 'Output ' + receipt.outputDigest });
    (job.stageReceipts as StageReceipt[]).push(structuredClone(receipt));
    (job.completedStages as IngestionStage[]).push(stage);
    job.updatedAt=new Date().toISOString();
    this.jobs.set(jobId,cloneJob(job));
    return cloneJob(job);
  }

  async commitResult(result: IngestionResult, attempt: number, receipt: StageReceipt): Promise<IngestionJob> {
    const id = result.jobId;
    const job = this.jobs.get(id);
    if (!job) throw new IngestionError('JOB_NOT_FOUND', id);
    if (job.status === 'cancelled') throw new IngestionError('JOB_CANCELLED', 'Job was cancelled.', 'evaluate');
    if (job.attempt !== attempt) throw new IngestionError('STALE_ATTEMPT', 'Evaluation attempt changed.', 'evaluate');
    if (job.status !== 'running' || job.activeStage !== 'evaluate' || receipt.stage !== 'evaluate'
      || result.inputDigest !== job.inputDigest || !result.evaluation.passed) {
      throw new IngestionError('INVALID_STAGE', 'A passed evaluation for this active attempt is required.', 'evaluate');
    }
    const final: IngestionJob = { ...job, status: 'succeeded', activeStage: null, updatedAt: result.finishedAt,
      stageReceipts: [...job.stageReceipts, structuredClone(receipt)], completedStages: [...job.completedStages, 'evaluate'] };
    this.results.set(id, structuredClone(result));
    this.jobs.set(id, final);
    this.working.delete(id);
    this.record({ at: final.updatedAt, jobId: id, type: 'job.succeeded', stage: 'evaluate', detail: 'Ready for review.' });
    return cloneJob(final);
  }

  async failJob(jobId:string,attempt:number,stage:IngestionStage,code:string,message:string):Promise<IngestionJob>{
    const job=this.jobs.get(jobId);
    if(!job)throw new IngestionError('JOB_NOT_FOUND',jobId);
    if(job.status==='cancelled')throw new IngestionError('JOB_CANCELLED','cancelled job cannot fail a stage',stage);
    if(job.attempt!==attempt)throw new IngestionError('STALE_ATTEMPT','failure for attempt '+attempt+' but job holds '+job.attempt,stage);
    if (job.status !== 'running' || job.activeStage !== stage) throw new IngestionError('INVALID_STAGE', 'Stage is no longer active.', stage);
    job.activeStage = null;
    job.status='failed';
    job.failure={stage,code,message,at:new Date().toISOString()};
    job.updatedAt=job.failure.at;
    this.working.delete(jobId);
    this.record({ at: job.updatedAt, jobId, type: 'stage.failed', stage, detail: code });
    this.jobs.set(jobId,cloneJob(job));
    return cloneJob(job);
  }

  async cancelJob(jobId:string,requestedBy:string):Promise<IngestionJob>{
    const job=this.jobs.get(jobId);
    if(!job)throw new IngestionError('JOB_NOT_FOUND',jobId);
    if(job.status==='succeeded'||job.status==='failed')throw new IngestionError('ALREADY_COMPLETED','cannot cancel a '+job.status+' job');
    if (requestedBy !== job.ownerUid) throw new IngestionError('AUTHORITY_DENIED', 'Job owner required.');
    if (job.status === 'cancelled') return cloneJob(job);
    const done=new Set<IngestionStage>(job.completedStages);
    const nextStage=INGESTION_STAGE_ORDER.find((s)=>!done.has(s))??null;
    job.status='cancelled';
    job.cancellation={requestedBy,at:new Date().toISOString(),stage:nextStage};
    job.updatedAt=job.cancellation.at;
    job.activeStage = null;
    this.working.delete(jobId);
    this.record({ at: job.updatedAt, jobId, type: 'job.cancelled', stage: nextStage, detail: 'Cancelled.' });
    this.jobs.set(jobId,cloneJob(job));
    return cloneJob(job);
  }

  async getResult(jobId:string):Promise<IngestionResult|null>{
    const result=this.results.get(jobId);
    return result?JSON.parse(JSON.stringify(result)) as IngestionResult:null;
  }

  private record(event:Omit<IngestionEvent,'seq'>):void{
    this.seq+=1;
    const full:IngestionEvent={...event,seq:this.seq};
    this.events.push(full);
  }

  async listEvents(jobId:string,cursor?:number,limit=50):Promise<IngestionEventPage>{
    const filtered=this.events.filter((e)=>e.jobId===jobId&&(cursor===undefined||e.seq>cursor));
    const page=filtered.slice(0,Math.max(1,limit));
    const last=page.length?page[page.length-1].seq:cursor??0;
    const hasMore=filtered.length>page.length;
    return {events:page.map((e)=>({...e})),nextCursor:hasMore?last:null};
  }
}
