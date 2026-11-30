import { isDeepStrictEqual } from 'node:util';
import type { CatalogService } from '../content/catalog.service';
import type { CatalogLineage, RetrievalSource } from '../content/content-types';
import type { IngestionService } from '../ingestion/ingestion.service';
import type { IngestionAdmission, IngestionDecision } from '../ingestion/ingestion-types';
import { PublicationError } from './publication-errors';
import type { PublicationEvidence, PublicationRecord, PublicationScope } from './publication-types';

export interface PublicationAccess {
  publicationGrant(admission: IngestionAdmission, catalog: RetrievalSource,
    purposes: readonly ['retrieval', 'redistribution']): Promise<IngestionDecision | null>;
  reviewerAssigned(uid: string, scope: PublicationScope): Promise<boolean>;
  learnerAllowed(uid: string, scope: PublicationScope): Promise<boolean>;
}

export function hasText(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0; }
function signed(value: IngestionDecision | null): value is IngestionDecision {
  return !!value && [value.rightsRef, value.signatureRef, value.sealSignatureRef].every(hasText);
}

function incomplete(): never {
  throw new PublicationError('INGESTION_INCOMPLETE', 'A completed evaluation for this exact edition and original is required.');
}

/** Evidence is read from service owners, never supplied by the publication command. */
export class PublicationAuthority {
  constructor(private readonly catalog: Pick<CatalogService, 'lineage' | 'eligibleForRetrieval'>,
    private readonly ingestion: Pick<IngestionService, 'getEvaluatedJob' | 'getResult'>, readonly access: PublicationAccess) {}

  async evidence(scope: PublicationScope, inspectResult = false, released?: CatalogLineage): Promise<PublicationEvidence> {
    const { jobId, ownerUid, workspaceId, nodeKey, source } = scope;
    const job = await this.ingestion.getEvaluatedJob(jobId, ownerUid);
    if (job.jobId !== jobId || job.ownerUid !== ownerUid || job.workspaceId !== workspaceId || job.status !== 'succeeded') incomplete();
    const receipt = job.stageReceipts.find(stage => stage.stage === 'evaluate');
    const hex = (value: string) => /^[0-9a-f]{64}$/.test(value);
    if (!receipt || !hex(receipt.outputDigest) || !hex(job.inputDigest)) incomplete();
    const admission = job.admission;
    if (!admission || !signed(admission.decision)) incomplete();
    if (inspectResult) {
      const result = await this.ingestion.getResult(jobId, ownerUid);
      if (!isDeepStrictEqual(result.admission, admission) || !isDeepStrictEqual(result.provenance, admission.binding.source)
        || !result.evaluation.passed || result.jobId !== jobId || result.inputDigest !== job.inputDigest) incomplete();
    }
    const binding = admission.binding;
    const original = binding.source;
    if (binding.contract !== 'vmm-curriculum.v2' || binding.ownerUid !== ownerUid || binding.workspaceId !== workspaceId
      || original.contentPublicId !== nodeKey
      || source.provider !== original.provider || source.edition !== original.edition || source.version !== original.version
      || !hasText(original.sourceId) || !hasText(original.language) || !hasText(binding.file.objectRef)
      || !hasText(binding.file.generation) || !hex(binding.file.digest) || !hex(binding.file.manifestDigest)) incomplete();
    const chain = await this.catalog.lineage(nodeKey, released);
    const node = chain[chain.length - 1];
    if (!node || node.publicId !== nodeKey || node.rights.ownerUid !== ownerUid || !node.sourceNodeId
      || node.source.provenance?.sourceId !== original.sourceId || node.source.provenance.sha256 !== binding.file.digest
      || node.source.provider !== source.provider || node.source.edition !== source.edition || node.source.version !== source.version
      || node.authoredLanguage !== original.language || !hasText(node.rights.license)
      || !['approved', 'released'].includes(node.source.approval) || node.publication === 'withdrawn') incomplete();
    const grant = await this.access.publicationGrant(admission, { ...source, ...node.source.provenance,
      language: node.authoredLanguage, license: node.rights.license }, ['retrieval', 'redistribution']);
    if (!signed(grant) || grant.sealSignatureRef !== admission.decision.sealSignatureRef) {
      throw new PublicationError('AUTHORITY_DENIED', 'Current signed permission to distribute this original is required.');
    }
    return { catalogLineage: chain.map(row => ({ publicId: row.publicId, revision: row.revision ?? 0 })),
      catalogRevision: node.revision ?? 0, inputDigest: job.inputDigest, evaluationDigest: receipt.outputDigest,
      admission, publicationGrant: grant };
  }

  async learnerAllowed(uid: string, record: PublicationRecord): Promise<boolean> {
    const eligibility = await this.catalog.eligibleForRetrieval(record.nodeKey, record.evidence.catalogLineage);
    if (['catalog_unavailable','rights_unavailable','authority_unavailable'].includes(eligibility.reason)) {
      throw new PublicationError('AUTHORITY_UNAVAILABLE','Edition permissions could not be verified.');
    }
    if (!eligibility.ok) return false;
    return await this.access.learnerAllowed(uid, record) === true;
  }

  async catalogReleased(scope: PublicationScope): Promise<boolean> {
    return (await this.catalog.eligibleForRetrieval(scope.nodeKey)).ok === true;
  }
}
