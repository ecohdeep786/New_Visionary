import { Prisma } from '@prisma/client';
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

type ReceiptRow = Omit<ProjectUploadReceipt, 'expiresAt'> & { expiresAt: Date; scannerId: string | null };

function receipts(owner: ProjectOwner, projectId: string) {
  return Prisma.sql`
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
        WHEN q.state IN ('failed','done') OR (q.state='leased' AND q.attempt=6 AND q.available_at<=clock_timestamp()) THEN 'unavailable'
        WHEN f.state = 'READY' THEN 'checking'
        WHEN f."expiresAt" <= clock_timestamp() THEN 'expired'
        WHEN f.state = 'SCANNING' THEN 'checking'
        ELSE 'uploading'
      END AS state
    FROM project_file_uploads a JOIN file_uploads f ON f.id = a.upload_id
    LEFT JOIN project_upload_inspections q ON q.upload_id=f.id
    LEFT JOIN file_original_manifests m ON m.upload_id = f.id
    LEFT JOIN file_original_objects o ON o.id = m.object_id
    WHERE a.project_id = ${projectId}
      AND a.owner_uid = ${owner.uid} AND a.workspace_id = ${owner.workspaceId}`;
}

function receipt(row: ReceiptRow): ProjectUploadReceipt {
  const { scannerId, expiresAt, ...receipt } = row;
  if (receipt.state === 'ready' && !recognizedUploadScanner(scannerId)) receipt.state = 'unavailable';
  return { ...receipt, expiresAt: expiresAt.toISOString() };
}

export async function projectUploadReceipt(tx: Prisma.TransactionClient, owner: ProjectOwner, projectId: string, uploadId: string) {
  const [row] = await tx.$queryRaw<ReceiptRow[]>`${receipts(owner, projectId)} AND a.upload_id=${uploadId}`;
  if (!row) throw new ProjectError('unavailable');
  return receipt(row);
}

export async function projectUploadPage(tx: Prisma.TransactionClient, owner: ProjectOwner, projectId: string, after: string) {
  const rows = await tx.$queryRaw<ReceiptRow[]>`${receipts(owner, projectId)}
    AND a.upload_id COLLATE "C" > ${after} ORDER BY a.upload_id COLLATE "C" LIMIT 21`;
  return { items: rows.slice(0, 20).map(receipt), next: rows.length > 20 ? rows[19].uploadId : null };
}
