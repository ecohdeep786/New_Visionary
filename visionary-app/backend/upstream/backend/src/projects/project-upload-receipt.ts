import type { Prisma } from '@prisma/client';
import { recognizedUploadScanner } from '../file/cloud-run-inspection';
import { ProjectError, type ProjectOwner } from './project-types';

export interface ProjectUploadReceipt {
  uploadId: string;
  name: string;
  declaredType: string;
  declaredSize: number;
  expectedDigest: string;
  bytesReceived: number;
  chunkBytes: number;
  expiresAt: string;
  state: 'uploading' | 'checking' | 'ready' | 'rejected' | 'cancelled' | 'expired' | 'unavailable';
}

export async function projectUploadReceipt(
  tx: Prisma.TransactionClient,
  owner: ProjectOwner,
  projectId: string,
  uploadId: string,
): Promise<ProjectUploadReceipt> {
  type ReceiptRow = Omit<ProjectUploadReceipt, 'expiresAt'> & { expiresAt: Date; scannerId: string | null };
  const [row] = await tx.$queryRaw<ReceiptRow[]>`
    SELECT f.id AS "uploadId", f.name, f."declaredType", f."declaredSize", f."expectedDigest",
      f."bytesReceived", f."chunkBytes", f."expiresAt", m.scanner_id AS "scannerId",
      CASE
        WHEN f.state = 'CANCELLED' THEN 'cancelled'
        WHEN f.state = 'REJECTED' THEN 'rejected'
        WHEN m.state IN ('collecting','collected') THEN 'unavailable'
        WHEN f.state = 'READY' AND f."scanResult" = 'clean' AND m.state = 'ready'
          AND o.uid = a.owner_uid AND o.workspace_id = a.workspace_id
          AND m.digest = f.digest AND m.size = f."declaredSize" AND m.content_type = f."sniffedType"
          AND m.upload_revision = f.revision AND m.storage_generation IS NOT NULL
          AND m.scanned_at IS NOT NULL AND m.scanner_id IS NOT NULL THEN 'ready'
        WHEN m.state = 'ready' THEN 'unavailable'
        WHEN f.state = 'READY' THEN 'checking'
        WHEN f."expiresAt" <= clock_timestamp() THEN 'expired'
        WHEN f.state = 'SCANNING' THEN 'checking'
        ELSE 'uploading'
      END AS state
    FROM project_file_uploads a JOIN file_uploads f ON f.id = a.upload_id
    LEFT JOIN file_original_manifests m ON m.upload_id = f.id
    LEFT JOIN file_original_objects o ON o.id = m.object_id
    WHERE a.project_id = ${projectId} AND a.upload_id = ${uploadId}
      AND a.owner_uid = ${owner.uid} AND a.workspace_id = ${owner.workspaceId}`;
  if (!row) throw new ProjectError('unavailable');
  const { scannerId, expiresAt, ...receipt } = row;
  if (receipt.state === 'ready' && !recognizedUploadScanner(scannerId)) receipt.state = 'unavailable';
  return { ...receipt, expiresAt: expiresAt.toISOString() };
}
