import { createHash } from 'node:crypto';
import type { IngestionAuthority, IngestionSource, SourceObjectReceipt, SourceProvenance } from './ingestion-types';

const CONTRACT = 'vmm-curriculum.v2';
const fileKeys = ['declaredAt', 'filename', 'format', 'objectName', 'sha256', 'sizeBytes', 'sourceId'];
const hex = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function originalName(digest: string): string {
  return `curriculum/originals/sha256/${digest.slice(0, 2)}/${digest}`;
}

export function verifiedLocation(bucket: string, binding: IngestionSource): boolean {
  const {digest, generation, objectRef, byteSize} = binding.file;
  return binding.contract === CONTRACT && hex(digest) && Number.isSafeInteger(byteSize) && byteSize > 0
    && typeof generation === 'string' && /^[1-9][0-9]{0,18}$/.test(generation)
    && BigInt(generation) <= 9223372036854775807n
    && objectRef === `gs://${bucket}/${originalName(digest)}`;
}

interface CurrentInboxEvidence {
  manifest: unknown;
  // Fresh KAN-208 validate_ingest_eligibility result from the same current owner snapshot.
  registryVersion: number;
  eligibility: {
    contract: string; manifestDigest: string; registryVersion: number; fileCount: number;
    requiredUses: readonly string[]; allSourcesApproved: boolean; readyForIngest: boolean; unapprovedSourceIds: readonly string[];
  };
  founder: {
    manifestDigest: string; reviewerUid: string; reviewerRole: string; status: string; signatureRef: string;
  };
  original: Omit<SourceObjectReceipt, 'manifestDigest'> & {workspaceId: string | null};
  permission: {
    ownerUid: string; workspaceId: string | null; grant: string; source: SourceProvenance; sha256: string;
    rightsRef: string; signatureRef: string; reviewerUid: string; status: string;
    permissions: {reference: boolean; embedding: boolean};
  };
}

export interface CurriculumInboxOwners {
  // Private, coherent decision from current file, workspace, catalog and signature owners.
  // The source owner verifies the full KAN-208 edition/license/consent binding. Uploaded claims cannot supply it.
  currentEvidence(binding: IngestionSource, purposes: readonly ['reference','embedding']): Promise<CurrentInboxEvidence | null>;
}

function manifestContains(manifest: Record<string, unknown>, binding: IngestionSource): boolean {
  const {files, contract} = manifest;
  if (contract !== CONTRACT || !Array.isArray(files) || !files.length || manifest.fileCount !== files.length
    || manifest.manifestDigest !== binding.file.manifestDigest || !text(manifest.sealedBy)
    || !text(manifest.signatureRef) || !text(manifest.sealedAt)) return false;

  const declared = new Set<string>();
  let found = false;
  // KAN-208 signs Python sort_keys=True, ensure_ascii=False, compact UTF-8 JSON.
  // Hash one row at a time, preserving the signed array order and every schema field.
  const hash = createHash('sha256').update('{"contract":"vmm-curriculum.v2","files":[');
  for (const row of files) {
    if (!record(row) || Object.keys(row).length !== fileKeys.length || !fileKeys.every(key => Object.prototype.hasOwnProperty.call(row, key))
      || !text(row.sourceId) || !text(row.filename) || !text(row.format) || !text(row.declaredAt)
      || !hex(row.sha256) || row.objectName !== originalName(row.sha256)
      || typeof row.sizeBytes !== 'number' || !Number.isSafeInteger(row.sizeBytes) || row.sizeBytes < 1) return false;
    const identity = JSON.stringify([row.sourceId, row.filename]);
    if (declared.has(identity)) return false;
    if (declared.size) hash.update(',');
    declared.add(identity);
    hash.update(JSON.stringify(Object.fromEntries(fileKeys.map(key => [key, row[key]]))));
    if (row.sourceId === binding.source.sourceId && row.sha256 === binding.file.digest
      && row.sizeBytes === binding.file.byteSize) found = true;
  }
  return found && hash.update(']}').digest('hex') === binding.file.manifestDigest;
}

export function curriculumAuthority(bucket: string, owners: CurriculumInboxOwners): IngestionAuthority {
  return async (binding, purposes) => {
    if (!verifiedLocation(bucket, binding) || !hex(binding.file.manifestDigest) || !text(binding.ownerUid)
      || !text(binding.grant) || (binding.workspaceId !== null && !text(binding.workspaceId))
      || (binding.source.contentPublicId !== null && !text(binding.source.contentPublicId))) return null;
    const digest = binding.file.manifestDigest;
    const evidence = await owners.currentEvidence(structuredClone(binding), [...purposes]);
    if (!evidence) return null;
    const {manifest, eligibility, founder, original, permission} = evidence;
    if (!record(manifest) || !manifestContains(manifest, binding) || !eligibility || eligibility.contract !== CONTRACT
      || eligibility.manifestDigest !== digest || eligibility.fileCount !== manifest.fileCount
      || !Number.isSafeInteger(evidence.registryVersion) || evidence.registryVersion < 1
      || eligibility.registryVersion !== evidence.registryVersion || eligibility.readyForIngest !== true
      || eligibility.allSourcesApproved !== true || !Array.isArray(eligibility.unapprovedSourceIds) || eligibility.unapprovedSourceIds.length !== 0
      || !Array.isArray(eligibility.requiredUses) || eligibility.requiredUses.length !== purposes.length
      || !purposes.every(use => eligibility.requiredUses.includes(use))
      || !founder || founder.status !== 'approved'
      || founder.reviewerRole !== 'founder' || founder.manifestDigest !== digest || founder.reviewerUid !== manifest.sealedBy
      || founder.signatureRef !== manifest.signatureRef || !original || original.manifestVerified !== true
      || original.scanVerdict !== 'clean' || !text(original.scannedAt) || original.ownerUid !== binding.ownerUid
      || original.workspaceId !== binding.workspaceId || original.objectRef !== binding.file.objectRef
      || original.generation !== binding.file.generation || original.digest !== binding.file.digest
      || original.byteSize !== binding.file.byteSize || original.contentType !== binding.file.contentType
      || !permission || permission.status !== 'approved' || !text(permission.rightsRef) || !text(permission.signatureRef)
      || !text(permission.reviewerUid) || permission.ownerUid !== binding.ownerUid || permission.workspaceId !== binding.workspaceId
      || permission.grant !== binding.grant || permission.sha256 !== binding.file.digest
      || !permission.source || !Object.entries(binding.source).every(([key,value]) => permission.source[key] === value)
      || !purposes.every(use => permission.permissions?.[use] === true)) return null;
    return {rightsRef: permission.rightsRef, signatureRef: permission.signatureRef, sealSignatureRef: founder.signatureRef};
  };
}
