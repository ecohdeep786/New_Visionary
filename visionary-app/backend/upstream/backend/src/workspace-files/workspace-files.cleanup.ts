import { Prisma } from '@prisma/client';
import type { WorkspaceFileStorage } from './workspace-files.storage';

type Tx = Prisma.TransactionClient;
type Backend = 'local' | 'gcs';
type Upload = { id: string; expected_digest: string; declared_size: number; declared_type: string; expires_at: Date };
type Work = {
  id: string; action: 'original' | 'parts'; upload_id: string | null;
  size_bytes: number; storage_key: string | null; digest: string | null;
};

// Called after detaching separately trashed descendants, before the FK cascade.
// Keep the evidence for every retained version in the same transaction as the
// deletion. A SQL rollback cannot leave behind a premature cleanup request.
export async function queueDeletedOriginals(tx: Tx, id: string, workspace: string) {
  await tx.$executeRaw`
    WITH RECURSIVE branch AS (
      SELECT id, storage_key, digest, mime_type, size_bytes FROM workspace_items
      WHERE id = ${id}::uuid AND workspace_id = ${workspace}
      UNION ALL
      SELECT i.id, i.storage_key, i.digest, i.mime_type, i.size_bytes
      FROM workspace_items i JOIN branch b ON b.id = i.parent_id WHERE i.workspace_id = ${workspace}
    ), originals AS (
      SELECT storage_key, digest, mime_type, size_bytes FROM branch
      UNION
      SELECT r.storage_key, r.digest, r.mime_type, r.size_bytes
      FROM workspace_item_revisions r JOIN branch b ON b.id = r.item_id
    )
    INSERT INTO workspace_file_cleanup(backend, action, storage_key, digest, mime_type, size_bytes)
    SELECT CASE WHEN starts_with(storage_key, 'gcs-v1:') THEN 'gcs' ELSE 'local' END,
      'original', storage_key, digest, mime_type, size_bytes
    FROM originals WHERE storage_key IS NOT NULL AND digest IS NOT NULL AND mime_type IS NOT NULL
      AND size_bytes BETWEEN 1 AND 26214400`;
}

export async function trackParts(tx: Tx, backend: Backend, id: string, size: number, due: Date) {
  await tx.$executeRaw`
    INSERT INTO workspace_file_cleanup(backend, action, upload_id, size_bytes, available_at)
    VALUES (${backend}, 'parts', ${id}::uuid, ${size}, ${due})
    ON CONFLICT (upload_id, action) DO UPDATE SET available_at = excluded.available_at`;
}

// Sessions started before this migration also need a durable cleanup receipt.
export async function expireUploads(tx: Tx, backend: Backend) {
  await tx.$executeRaw`
    WITH expired AS (
      SELECT id FROM workspace_file_uploads WHERE expires_at < clock_timestamp()
      ORDER BY expires_at LIMIT 16 FOR UPDATE SKIP LOCKED
    ), removed AS (
      DELETE FROM workspace_file_uploads WHERE id IN (SELECT id FROM expired)
      RETURNING id, declared_size
    )
    INSERT INTO workspace_file_cleanup(backend, action, upload_id, size_bytes)
    SELECT ${backend}, 'parts', id, declared_size FROM removed
    ON CONFLICT (upload_id, action) DO UPDATE SET available_at = clock_timestamp()`;
}

const lockName = (digest: string) => 'workspace-file-original:' + digest;

// Serialize local promotion checks with reference checks. Between these
// transactions the active upload row protects the content-addressed key.
// No transaction stays open while bytes are inspected or promoted.
export async function protectOriginal(tx: Tx, storage: WorkspaceFileStorage, upload: Upload, inspecting: boolean) {
  const key = storage.localKey(upload.expected_digest);
  if (key) await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockName(upload.expected_digest)},0))::text`;
  if (!inspecting) return;
  // Record before an external write, including a write whose response is lost.
  // GCS can recover the exact provider target from the upload ID and digest.
  await tx.$executeRaw`
    INSERT INTO workspace_file_cleanup(backend, action, upload_id, storage_key, digest, mime_type, size_bytes, available_at)
    VALUES (${storage.backend()}, 'original', ${upload.id}::uuid, ${key}, ${upload.expected_digest},
      ${upload.declared_type}, ${upload.declared_size}, ${upload.expires_at})
    ON CONFLICT (upload_id, action) DO NOTHING`;
}

export async function publishedOriginal(tx: Tx, backend: Backend, id: string, size: number) {
  await tx.$executeRaw`DELETE FROM workspace_file_cleanup WHERE upload_id = ${id}::uuid AND action = 'original'`;
  await trackParts(tx, backend, id, size, new Date());
}

export async function abandonedOriginal(tx: Tx, backend: Backend, upload: Upload, key: string | null) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    UPDATE workspace_file_uploads SET state = 'cancelled', updated_at = clock_timestamp()
    WHERE id = ${upload.id}::uuid AND state IN ('uploading','cancelled') RETURNING id`;
  if (!row) return;
  await trackParts(tx, backend, upload.id, upload.declared_size, new Date());
  await tx.$executeRaw`
    UPDATE workspace_file_cleanup SET available_at = clock_timestamp(), storage_key = coalesce(${key}, storage_key)
    WHERE upload_id = ${upload.id}::uuid AND action = 'original'`;
}

// Resolve one candidate per short transaction. A job is a reason to check,
// never permission to delete an object. A concurrent collector skips the row.
export async function recoverOne(tx: Tx, storage: WorkspaceFileStorage) {
  const backend = storage.backend();
  const [work] = await tx.$queryRaw<Work[]>`
    SELECT * FROM workspace_file_cleanup WHERE backend = ${backend}
      AND (action = 'parts' OR backend = 'local') AND available_at <= clock_timestamp()
    ORDER BY available_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`;
  if (!work) return false;
  const defer = async () => {
    await tx.$executeRaw`
      UPDATE workspace_file_cleanup SET attempts = attempts + 1,
        available_at = clock_timestamp() + least(3600, 10 * power(2, least(attempts, 9))) * interval '1 second'
      WHERE id = ${work.id}::uuid`;
    return true;
  };
  if (work.action === 'parts') {
    if (!work.upload_id) return defer();
    const [active] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM workspace_file_uploads WHERE id = ${work.upload_id}::uuid AND state = 'uploading'`;
    if (active) return defer();
    // Check all declared offsets, including an acknowledged storage write
    // whose SQL offset update was interrupted. Only pinned part generations
    // can be removed by the hosted API identity.
    try { await storage.discardUpload(work.upload_id, work.size_bytes); }
    catch { return defer(); }
  } else {
    if (backend !== 'local' || !work.digest || !work.storage_key || storage.localKey(work.digest) !== work.storage_key)
      return defer();
    const [lock] = await tx.$queryRaw<{ held: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtextextended(${lockName(work.digest)},0)) AS held`;
    if (!lock.held) return defer();
    const [refs] = await tx.$queryRaw<{ retained: boolean; pending: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM workspace_items WHERE storage_key = ${work.storage_key})
          OR EXISTS (SELECT 1 FROM workspace_item_revisions WHERE storage_key = ${work.storage_key}) AS retained,
        EXISTS (SELECT 1 FROM workspace_file_uploads WHERE expected_digest = ${work.digest} AND state = 'uploading') AS pending`;
    // A remaining item or revision will submit a new candidate on deletion.
    if (!refs.retained) {
      if (refs.pending) return defer();
      try { await storage.remove(work.storage_key); }
      catch { return defer(); }
    }
  }
  await tx.$executeRaw`DELETE FROM workspace_file_cleanup WHERE id = ${work.id}::uuid`;
  return true;
}
