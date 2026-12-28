import type { Prisma } from '@prisma/client';
import { isolatedWorkspaceAccess, isolatedWorkspaceSql } from '../data/migration-identities';
import { recognizedUploadScanner } from '../file/cloud-run-inspection';
import { originalObjectName } from '../file/manifest-types';
import type { OriginalStorage } from '../file/original-storage.gcs';

type Tx = Prisma.TransactionClient;
type Original = Pick<OriginalStorage, 'bucket' | 'generation' | 'retire'>;
type Candidate = { upload_id: string | null; storage_key: string | null; digest: string; mime_type: string; size_bytes: number };
type Selection = { id: string; uploadId: string; generation: string; digest: string };
type Reference = Readonly<Parameters<Original['retire']>[0] & { generation: string }>;
type Clearance = { authorized: boolean; retentionCleared: boolean; legalHold: boolean; generation: string };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

async function referenced(tx: Tx, uploadId: string) {
  // Preserve every generation for a referenced upload, even when a scanner
  // version differs. Check all workspaces, copies, Trash and older versions.
  const prefix = 'gcs-v1:' + uploadId + ':';
  const [row] = await tx.$queryRaw<{ retained: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM workspace_file_uploads WHERE id = ${uploadId}::uuid AND state = 'uploading')
        OR EXISTS (SELECT 1 FROM workspace_items WHERE starts_with(storage_key, ${prefix}))
        OR EXISTS (SELECT 1 FROM workspace_item_revisions WHERE starts_with(storage_key, ${prefix})) AS retained`;
  return row?.retained !== false;
}

/** Maintenance-only. No route, scheduler, default credential or API dependency.
 * A separate operator supplies a reviewed inventory match, a maintenance
 * transaction, a generation-pinned storage client and live policy clearance.
 * Leave uncertain receipts for review, including a lost retirement response.
 */
export async function retireReviewedWorkspaceOriginal(
  tx: Tx, originals: Original, selection: Selection, clearance: (target: Reference) => Promise<Clearance>,
) {
  const { id, uploadId, digest, generation } = selection;
  if (originals.bucket !== isolatedWorkspaceSql.project + '-workspace-originals' ||
      !uuid.test(id) || !uuid.test(uploadId) || !/^[a-f0-9]{64}$/.test(digest) ||
      !/^[1-9][0-9]{0,18}$/.test(generation) || BigInt(generation) > 9223372036854775807n) return 'blocked';
  // Never use the API or migration identity here. Read committed is required
  // so the second check observes changes during provider and policy checks.
  const [binding] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT current_database() = ${isolatedWorkspaceSql.database}
      AND current_schema() = ${isolatedWorkspaceAccess.schema}
      AND current_user NOT IN (${isolatedWorkspaceAccess.runtimeRole}, ${isolatedWorkspaceAccess.migrationRole})
      AND current_setting('transaction_isolation') = 'read committed'
      AND NOT row_security_active('workspace_items'::regclass)
      AND NOT row_security_active('workspace_item_revisions'::regclass)
      AND NOT row_security_active('workspace_file_uploads'::regclass) AS allowed`;
  if (binding?.allowed !== true) return 'blocked';
  const [job] = await tx.$queryRaw<Candidate[]>`
    SELECT upload_id, storage_key, digest, mime_type, size_bytes FROM workspace_file_cleanup
    WHERE id = ${id}::uuid AND backend = 'gcs' AND action = 'original'
      AND available_at <= clock_timestamp() AND created_at < clock_timestamp() - interval '24 hours'
    FOR UPDATE SKIP LOCKED`;
  if (!job || job.digest !== digest || (job.upload_id && job.upload_id !== uploadId)) return 'blocked';
  if (job.storage_key) {
    const [version, source, pinned, scanner, ...extra] = job.storage_key.split(':');
    if (version !== 'gcs-v1' || source !== uploadId || pinned !== generation ||
        extra.length || !recognizedUploadScanner(scanner)) return 'blocked';
  } else if (job.upload_id !== uploadId) return 'blocked';

  if (await referenced(tx, uploadId)) return 'retained';
  const handle = 'file_' + uploadId;
  const target = Object.freeze({
    uploadId: handle, bucket: originals.bucket, digest, size: job.size_bytes, type: job.mime_type,
    objectName: originalObjectName(handle, digest),
  });
  if (await originals.generation(target, generation, AbortSignal.timeout(5000)) !== generation) return 'blocked';
  const policy = await clearance(Object.freeze({ ...target, generation }));
  if (policy?.generation !== generation || policy.authorized !== true ||
      policy.retentionCleared !== true || policy.legalHold !== false) return 'blocked';
  if (await referenced(tx, uploadId)) return 'retained';
  if (!await originals.retire(target, generation)) return 'blocked';
  await tx.$executeRaw`DELETE FROM workspace_file_cleanup WHERE id = ${id}::uuid`;
  return 'retired';
}
