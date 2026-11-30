// CONTENT-02 — ingestion orchestration. The service is the only mutation
// entrypoint: it enforces authority/consent/scan/digest gating at start, drives
// the stage order over the durable store with attempt fencing, keeps idempotent
// start semantics (same input digest never duplicates work), supports
// cancellation between stages, and releases results only to the owner of a
// succeeded evaluation.
//
// The file owner supplies immutable bytes. Accepted stage artifacts and attempt revisions belong to the ingestion store.
import { randomUUID, createHash } from 'node:crypto';
import type { ResolvedBounds } from './ingestion-stages';
import {
  assembleChunks,chunkStage,digestOf,embedStage,evaluateStage,parseStage,resolveBounds,scanGate,
} from './ingestion-stages';
import { TRANSFORMATION_VERSIONS } from './ingestion-bounds';
import { IngestionError } from './ingestion-errors';
import type { IngestionStore, StageArtifacts } from './ingestion-store';
import type { EmbeddingAdapter } from './embedding-adapter';
import type {
  ChunkRecord,EmbeddingModelDescriptor,EvaluationReceipt,IngestionEventPage,
  IngestionAdmission, IngestionAuthority, IngestionDecision, IngestionSource,
  IngestionJob,IngestionResult,IngestionStage,SourceAuthorization,
  SourceObjectReceipt,SourceProvenance,StageReceipt,
} from './ingestion-types';
import type { IngestionBounds } from './ingestion-bounds';
import { INGESTION_STAGE_ORDER } from './ingestion-types';

export interface StartIngestionRequest {
  requesterUid:string;
  authorization:SourceAuthorization;
  object:SourceObjectReceipt;
  /** The verified source bytes; sha-256 must match the receipt digest. */
  content:Buffer;
  provenance:SourceProvenance;
  /** Defaults to the attached adapter's descriptor when omitted. */
  model?:EmbeddingModelDescriptor;
}

export interface StartIngestionOutcome {
  job:IngestionJob;
  /** True when an existing active/succeeded job with the same input was reused. */
  idempotentReplay:boolean;
}

interface StageOutput {
  receipt: StageReceipt;
  artifacts?: StageArtifacts;
}

export class IngestionService {
  private readonly bounds:ResolvedBounds;
  private readonly authority?: IngestionAuthority;
  private readonly now:()=>string;
  private readonly readOriginal?: (binding: IngestionSource) => Promise<Buffer>;

  constructor(
    private readonly store:IngestionStore,
    private readonly embedder:EmbeddingAdapter,
    options:{ bounds?:Partial<IngestionBounds>; now?:()=>Date; authority?:IngestionAuthority; readOriginal?: (binding: IngestionSource) => Promise<Buffer> }={},
  ){
    this.bounds=resolveBounds(options.bounds);
    this.authority = options.authority;
    this.readOriginal = options.readOriginal;
    const clock = options.now ?? (() => new Date());
    this.now = () => clock().toISOString();
  }

  /**
   * Start an ingestion job. Denies at the boundary: requester must be the
   * declared owner, consent must be present, the object must be a clean,
   * verified generation, and the presented bytes must hash to the receipt
   * digest. Starting is idempotent per input digest: an active or succeeded job
   * with the same digest is returned, not duplicated. A failed or cancelled job
   * does not block a fresh attempt (the old record stays for audit); the new
   * attempt re-runs every stage over the same immutable bytes.
   */
  async startIngestion(request:StartIngestionRequest):Promise<StartIngestionOutcome>{
    return this.start(request, {bytes: request.content});
  }

  /** Private workers start from the scanned generation. No caller-supplied page text is accepted. */
  async startFromOriginal(request: Omit<StartIngestionRequest, 'content'>): Promise<StartIngestionOutcome> {
    return this.start(request);
  }

  private async start(request: Omit<StartIngestionRequest, 'content'>, supplied?: {bytes: Buffer}): Promise<StartIngestionOutcome> {
    const { requesterUid } = request;
    const authorization = { ...request.authorization };
    const object = { ...request.object };
    const { sourceId, language, provider, edition, version, contentPublicId } = request.provenance;
    const provenance = { sourceId, language, provider, edition, version, contentPublicId };
    if(requesterUid!==authorization.ownerUid)throw new IngestionError('AUTHORITY_DENIED','requester '+requesterUid+' is not the source owner '+authorization.ownerUid);
    if(requesterUid!==object.ownerUid)throw new IngestionError('AUTHORITY_DENIED','object generation belongs to '+object.ownerUid+', not the requester');
    if(!authorization.rightsGrant||!authorization.rightsGrant.trim())throw new IngestionError('CONSENT_DENIED','ingestion requires a non-empty rights grant');
    if(!authorization.processingConsent)throw new IngestionError('CONSENT_DENIED','rights-holder processing consent is required for ingestion');
    if(![sourceId, language, provider, edition, version].every(value => typeof value === 'string' && value.trim()))throw new IngestionError('MALFORMED_PROVENANCE','provider, edition and version are required provenance');

    scanGate(object,this.bounds); // deny before any record is written

    if (supplied) this.verifiedBytes(supplied.bytes, object);

    const model = { model: this.embedder.descriptor.model, dimension: this.embedder.descriptor.dimension };
    if (request.model) this.requireModel(request.model);
    if(!model.model||!Number.isSafeInteger(model.dimension)||model.dimension<1)throw new IngestionError('EMBEDDING_DIMENSION_MISMATCH','invalid embedding model descriptor');

    if (typeof object.generation !== 'string' || !object.generation.trim() || !/^[a-f0-9]{64}$/.test(object.manifestDigest)) {
      throw new IngestionError('OBJECT_UNVERIFIED', 'A verified file generation and v2 manifest digest are required.');
    }
    const binding: IngestionSource = {
      contract: 'vmm-curriculum.v2', ownerUid: requesterUid, workspaceId: authorization.workspaceId,
      source: provenance, grant: authorization.rightsGrant,
      file: { objectRef: object.objectRef, generation: object.generation, digest: object.digest,
        byteSize: object.byteSize, contentType: object.contentType, manifestDigest: object.manifestDigest },
    };
    const admission = { binding, decision: await this.currentDecision(binding) };
    if (!supplied) {
      await this.verifiedOriginal(binding);
      await this.confirmAdmission(admission);
    }
    const inputDigest=digestOf({
      pipeline:TRANSFORMATION_VERSIONS.pipeline,
      admission,
      bounds:this.bounds,
      model,
    });

    const at=this.now();
    const job:IngestionJob={
      jobId:'ing_'+randomUUID(),
      ownerUid:authorization.ownerUid,
      workspaceId:authorization.workspaceId,
      admission, model, activeStage: null, pipelineVersion: TRANSFORMATION_VERSIONS.pipeline, bounds: { ...this.bounds },
      status:'pending',
      attempt:0,
      inputDigest,
      completedStages:[],
      stageReceipts:[],
      failure:null,
      cancellation:null,
      createdAt:at,
      updatedAt:at,
    };
    const accepted = await this.store.createOrReplay(job);
    return { job: accepted.job, idempotentReplay: accepted.replay };
  }

  /** Run every remaining stage; stops on the first failure, refusal or cancellation. */
  async run(jobId:string):Promise<IngestionJob>{
    let job=await this.mustGet(jobId);
    for(const stage of INGESTION_STAGE_ORDER){
      if(job.completedStages.includes(stage))continue;
      if(job.status==='cancelled'||job.status==='failed'||job.status==='succeeded')return job;
      job=await this.runStage(jobId,stage);
      if(job.status!=='running'&&job.status!=='pending')return job;
    }
    return job;
  }

  /**
   * Advance exactly one fenced stage. Claims bump the attempt; completions must
   * carry the claim's attempt, so a second concurrent runner invalidates the
   * first one's completion (stale attempts are refused, not merged). A runner
   * that lost its working set raises RUNNER_CONTEXT_LOST without failing the
   * job; real stage failures fail the job durably.
   */
  async runStage(jobId:string,stage:IngestionStage):Promise<IngestionJob>{
    if(!INGESTION_STAGE_ORDER.includes(stage))throw new IngestionError('ALREADY_COMPLETED','unknown stage '+stage,stage);
    const current=await this.mustGet(jobId);
    if(current.status==='cancelled')throw new IngestionError('JOB_CANCELLED','job was cancelled',stage);
    if(current.status==='succeeded'||current.status==='failed')throw new IngestionError('ALREADY_COMPLETED','job is '+current.status,stage);

    await this.confirmAdmission(current.admission);
    if (current.pipelineVersion !== TRANSFORMATION_VERSIONS.pipeline || !current.bounds || digestOf(current.bounds) !== digestOf(this.bounds)) {
      throw new IngestionError('RUNNER_CONTEXT_LOST', 'Resume with the admitted transformation version and limits.', stage);
    }
    const claimed=await this.store.claimStage(jobId,stage,current.attempt);

    if(stage==='evaluate')return this.finalize(jobId,claimed.attempt);

    const startedAt=this.now();
    try{
      const output = await this.executeStage(claimed, stage, startedAt);
      await this.confirmAdmission(claimed.admission);
      const completed = await this.store.completeStage(jobId, claimed.attempt, stage, output.receipt, output.artifacts,
        () => this.confirmAdmission(claimed.admission));
      return completed;
    }catch(error){
      if (error instanceof IngestionError && ['RUNNER_CONTEXT_LOST', 'STALE_ATTEMPT', 'JOB_CANCELLED'].includes(error.code)) throw error;
      const code=error instanceof IngestionError?error.code:'PIPELINE_ERROR';
      const message=error instanceof Error?error.message:String(error);
      const failed=await this.store.failJob(jobId,claimed.attempt,stage,code,message);
      return failed;
    }
  }

  /** Owner-only cancellation; terminal jobs refuse. */
  async cancel(jobId:string,requesterUid:string):Promise<IngestionJob>{
    const job=await this.mustGet(jobId);
    if(requesterUid!==job.ownerUid)throw new IngestionError('AUTHORITY_DENIED','only the owner may cancel this job');
    const cancelled=await this.store.cancelJob(jobId,requesterUid);
    return cancelled;
  }

  /** Durable job status; readable only by the owner (opaque to everyone else). */
  async getStatus(jobId:string,requesterUid:string):Promise<IngestionJob>{
    const job=await this.mustGet(jobId);
    if(requesterUid!==job.ownerUid)throw new IngestionError('AUTHORITY_DENIED','job status is owner-scoped');
    return job;
  }

  /** The committed ingestion result; only a succeeded job has one, owner-only. */
  async getEvaluatedJob(jobId: string, ownerUid: string): Promise<IngestionJob> {
    const job = await this.getStatus(jobId, ownerUid);
    if (job.status !== 'succeeded' || !job.stageReceipts.some(receipt => receipt.stage === 'evaluate')) {
      throw new IngestionError('ALREADY_COMPLETED', 'A committed evaluation is required.');
    }
    await this.confirmAdmission(job.admission);
    return job;
  }

  /** Fetch the full result only for consumers that need the extracted chunks and embeddings. */
  async getResult(jobId:string,requesterUid:string):Promise<IngestionResult>{
    const job=await this.mustGet(jobId);
    if(requesterUid!==job.ownerUid)throw new IngestionError('AUTHORITY_DENIED','ingestion results are owner-scoped');
    if(job.status!=='succeeded')throw new IngestionError('ALREADY_COMPLETED','job '+job.status+' has no result; a succeeded evaluation is required',job.failure?.stage??null);
    await this.confirmAdmission(job.admission);
    const result=await this.store.getResult(jobId);
    if(!result)throw new IngestionError('ALREADY_COMPLETED','succeeded job is missing its result record');
    await this.confirmAdmission(job.admission);
    return result;
  }

  /** Durable observation events with cursor-based refetch; owner-only. */
  async listEvents(jobId:string,requesterUid:string,cursor?:number,limit?:number):Promise<IngestionEventPage>{
    const job=await this.mustGet(jobId);
    if(requesterUid!==job.ownerUid)throw new IngestionError('AUTHORITY_DENIED','job events are owner-scoped');
    return this.store.listEvents(jobId,cursor,limit);
  }

  // -------------------------------------------------------------------------

  private async executeStage(job: IngestionJob, stage: IngestionStage, startedAt: string): Promise<StageOutput> {
    const jobId = job.jobId;
    const finish = (output: unknown, notes: readonly string[], artifacts?: StageArtifacts): StageOutput => ({
      receipt: { stage, startedAt, finishedAt: this.now(), transformationVersion: TRANSFORMATION_VERSIONS[stage],
        outputDigest: digestOf({ stage, output }), notes }, artifacts,
    });
    if (stage === 'scan') return finish(job.inputDigest, ['Verified source generation.']);
    if (stage === 'parse') {
      if (!job.admission) throw new IngestionError('CONSENT_DENIED', 'Source admission evidence is unavailable.', stage);
      const { binding } = job.admission;
      const bytes = await this.verifiedOriginal(binding);
      await this.confirmAdmission(job.admission);
      const parsed = parseStage(bytes, binding.file.contentType, this.bounds);
      return finish(parsed, parsed.parseWarnings, { parsed });
    }
    const artifacts = await this.store.artifacts(jobId);
    if (stage === 'chunk' && artifacts.parsed) {
      const plan = chunkStage(artifacts.parsed, this.bounds);
      return finish(plan.chunks, plan.warnings, { plan });
    }
    if (stage === 'embed' && artifacts.plan && job.model) {
      this.requireModel(job.model);
      const texts = artifacts.plan.chunks.map(chunk => chunk.text);
      const vectors = await embedStage(texts, this.embedder, this.bounds, async () => {
        await this.confirmAdmission(job.admission);
        const active = await this.mustGet(jobId);
        if (active.status === 'cancelled') throw new IngestionError('JOB_CANCELLED', 'Embedding was cancelled.', stage);
        if (active.status !== 'running' || active.attempt !== job.attempt || active.activeStage !== 'embed') {
          throw new IngestionError('STALE_ATTEMPT', 'Embedding attempt changed.', stage);
        }
      });
      this.requireModel(job.model);
      return finish({ model: job.model, vectors }, ['Embedding complete.'], { vectors });
    }
    throw new IngestionError('RUNNER_CONTEXT_LOST', 'The previous stage output is unavailable.', stage);
  }

  /**
   * The evaluate stage: assembles chunks, runs the deterministic quality gates
   * and, only on a passed receipt, commits the result and succeeds the job. A
   * failed evaluation fails the job — an incomplete ingestion can never present
   * itself as ready (publication is CONTENT-03's atomic pointer anyway).
   */
  private async finalize(jobId:string,attempt:number):Promise<IngestionJob>{
    const startedAt=this.now();
    try{
      const job = await this.mustGet(jobId);
      const { parsed, plan, vectors } = await this.store.artifacts(jobId);
      if (!job.admission || !job.model || !parsed || !plan || !vectors) throw new IngestionError('RUNNER_CONTEXT_LOST', 'The accepted stage outputs are unavailable.', 'evaluate');
      const model = job.model;
      const provenance = job.admission.binding.source;
      const chunks:ChunkRecord[]=assembleChunks({plan,parsed,vectors,model,provenance});
      const evaluation:EvaluationReceipt=evaluateStage({chunks,parsed,model,bounds:this.bounds});
      if(!evaluation.passed){
        return await this.store.failJob(jobId,attempt,'evaluate','EVALUATION_FAILED',evaluation.failedReasons.join('; '));
      }
      const finishedAt=this.now();
      const current = await this.mustGet(jobId);
      await this.confirmAdmission(current.admission);
      const result:IngestionResult={
        jobId, admission: current.admission,
        inputDigest:current.inputDigest,
        provenance,
        model,
        transformationVersions:{
          scan:TRANSFORMATION_VERSIONS.scan,parse:TRANSFORMATION_VERSIONS.parse,chunk:TRANSFORMATION_VERSIONS.chunk,
          embed:TRANSFORMATION_VERSIONS.embed,evaluate:TRANSFORMATION_VERSIONS.evaluate,
        },
        chunks,
        evaluation,
        finishedAt,
      };
      return await this.store.commitResult(result, attempt, {
        stage: 'evaluate', transformationVersion: TRANSFORMATION_VERSIONS.evaluate, startedAt, finishedAt,
        outputDigest: digestOf({ checks: evaluation.checks, input: result.inputDigest, chunks }), notes: ['Evaluation passed.'],
      }, () => this.confirmAdmission(job.admission));
    }catch(error){
      if (error instanceof IngestionError && ['RUNNER_CONTEXT_LOST', 'STALE_ATTEMPT', 'JOB_CANCELLED'].includes(error.code)) throw error;
      const code=error instanceof IngestionError?error.code:'PIPELINE_ERROR';
      const message=error instanceof Error?error.message:String(error);
      const failed=await this.store.failJob(jobId,attempt,'evaluate',code,message);
      return failed;
    }
  }

  private verifiedBytes(input: Buffer, file: Pick<SourceObjectReceipt, 'byteSize'|'digest'>): Buffer {
    if (!Buffer.isBuffer(input) || input.byteLength !== file.byteSize || input.byteLength > this.bounds.maxBytes) {
      throw new IngestionError('OBJECT_UNVERIFIED', 'Source length differs from its verified object generation.');
    }
    const bytes = Buffer.from(input);
    if (createHash('sha256').update(bytes).digest('hex') !== file.digest) {
      throw new IngestionError('OBJECT_UNVERIFIED', 'Source digest differs from its verified object generation.');
    }
    return bytes;
  }

  private async verifiedOriginal(binding: IngestionSource): Promise<Buffer> {
    if (!this.readOriginal) throw new IngestionError('RUNNER_CONTEXT_LOST', 'The verified file generation is unavailable.');
    let bytes: Buffer;
    try { bytes = await this.readOriginal(structuredClone(binding)); }
    catch (error) {
      if (error instanceof IngestionError) throw error;
      throw new IngestionError('RUNNER_CONTEXT_LOST', 'Retry the immutable object read.');
    }
    return this.verifiedBytes(bytes, binding.file);
  }

  private async currentDecision(binding: IngestionSource): Promise<IngestionDecision> {
    let decision: IngestionDecision | null | undefined;
    try { decision = await this.authority?.(structuredClone(binding), ['reference', 'embedding']); }
    catch { throw new IngestionError('CONSENT_DENIED', 'Could not verify current source permissions.'); }
    if (!decision || ![decision.rightsRef, decision.signatureRef, decision.sealSignatureRef]
      .every(value => typeof value === 'string' && value.trim().length > 0)) {
      throw new IngestionError('CONSENT_DENIED', 'This source requires a current signed decision and verified source manifest.');
    }
    return { rightsRef: decision.rightsRef, signatureRef: decision.signatureRef, sealSignatureRef: decision.sealSignatureRef };
  }

  private async confirmAdmission(admission?: IngestionAdmission): Promise<void> {
    if (!admission) throw new IngestionError('CONSENT_DENIED', 'Source admission evidence is unavailable.');
    const decision = await this.currentDecision(admission.binding);
    if (decision.rightsRef !== admission.decision.rightsRef || decision.signatureRef !== admission.decision.signatureRef
      || decision.sealSignatureRef !== admission.decision.sealSignatureRef) {
      throw new IngestionError('CONSENT_DENIED', 'The source permission or reviewed manifest has changed.');
    }
  }

  private requireModel(expected: EmbeddingModelDescriptor): void {
    const current = this.embedder.descriptor;
    if (current.model !== expected.model || current.dimension !== expected.dimension) {
      throw new IngestionError('EMBEDDER_UNAVAILABLE', 'The requested embedding model and dimension must match the active adapter.', 'embed');
    }
  }

  private async mustGet(jobId:string):Promise<IngestionJob>{
    const job=await this.store.getJob(jobId);
    if(!job)throw new IngestionError('JOB_NOT_FOUND',jobId);
    return job;
  }
}
