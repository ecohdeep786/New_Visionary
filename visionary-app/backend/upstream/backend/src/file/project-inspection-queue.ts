import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { fileScope } from './file-store.sql';

export interface InspectionClaim {
  uploadId: string;
  uid: string;
  projectId: string;
  workspaceId: string;
  objectId: string;
  leaseToken: string;
}

/** The committed SCANNING upload is the durable submission. A worker may also recover a scan whose original is still reserved. */
export class ProjectInspectionQueue {
  constructor(private readonly db: PrismaClient) {}

  async claim(): Promise<InspectionClaim | null> {
    return this.db.$transaction(async (tx) => {
      // Serialize only the short selection step, including first claims without a lease row.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':project-inspection-claim',0))::text`;
      // Reconcile a worker lost after its terminal write. Never inspect or promote the file again.
      await tx.$executeRaw`
        WITH finished AS (
          SELECT q.upload_id, CASE
            WHEN u.state IN ('REJECTED','CANCELLED') OR (u.state='READY' AND m.state='ready') THEN 'done'
            ELSE 'failed' END AS outcome
          FROM project_upload_inspections q JOIN file_uploads u ON u.id=q.upload_id
          LEFT JOIN file_original_manifests m ON m.upload_id=u.id
          WHERE q.state IN ('leased','retry') AND q.available_at<=clock_timestamp()
            AND (u.state IN ('REJECTED','CANCELLED') OR m.state IN ('ready','collecting','collected')
              OR (u.state='SCANNING' AND u."expiresAt"<=clock_timestamp()) OR q.attempt=6)
          ORDER BY q.available_at,q.upload_id LIMIT 50 FOR UPDATE OF q SKIP LOCKED
        )
        UPDATE project_upload_inspections q SET state=f.outcome, lease_token=NULL, available_at=NULL
        FROM finished f WHERE q.upload_id=f.upload_id`;
      const token = randomUUID();
      const [row] = await tx.$queryRaw<InspectionClaim[]>`
        WITH candidate AS (
          SELECT a.upload_id, a.owner_uid, a.project_id, a.workspace_id, COALESCE(m.object_id,a.upload_id) AS object_id
          FROM file_uploads u JOIN project_file_uploads a ON a.upload_id=u.id
          LEFT JOIN project_upload_inspections q ON q.upload_id=u.id
          LEFT JOIN file_original_manifests m ON m.upload_id=u.id
          WHERE (u.state='READY' OR (u.state='SCANNING' AND u."expiresAt">clock_timestamp()))
            AND (m.state IS NULL OR m.state='reserved')
            AND (q.upload_id IS NULL OR (q.state IN ('leased','retry') AND q.attempt<6 AND q.available_at<=clock_timestamp()))
            AND ${fileScope(Prisma.sql`u.uid`, Prisma.sql`u."workspaceId"`)}
          ORDER BY COALESCE(q.available_at,u."createdAt"),a.upload_id LIMIT 1
        ), claimed AS (
          INSERT INTO project_upload_inspections AS q(upload_id,state,attempt,lease_token,available_at)
          SELECT upload_id,'leased',1,${token}::uuid,clock_timestamp()+interval '7 minutes' FROM candidate
          ON CONFLICT (upload_id) DO UPDATE SET state='leased',attempt=q.attempt+1,lease_token=EXCLUDED.lease_token,
            available_at=EXCLUDED.available_at WHERE q.state IN ('leased','retry') AND q.attempt<6 AND q.available_at<=clock_timestamp()
          RETURNING upload_id,lease_token
        )
        SELECT c.upload_id AS "uploadId", c.owner_uid AS uid, c.workspace_id AS "workspaceId", c.project_id AS "projectId",
          c.object_id AS "objectId", x.lease_token::text AS "leaseToken" FROM candidate c JOIN claimed x USING(upload_id)`;
      return row ?? null;
    });
  }

  async settle(claim: InspectionClaim, success: boolean): Promise<boolean> {
    const count = await this.db.$executeRaw`
      UPDATE project_upload_inspections SET state=CASE WHEN ${success} THEN 'done' WHEN attempt=6 THEN 'failed' ELSE 'retry' END,
        available_at=CASE WHEN ${success} OR attempt=6 THEN NULL
          ELSE clock_timestamp()+make_interval(secs => LEAST(300,15*(1 << (attempt-1)))) END, lease_token=NULL
      WHERE upload_id=${claim.uploadId} AND lease_token=${claim.leaseToken}::uuid AND state='leased' AND available_at>clock_timestamp()`;
    return count === 1;
  }
}
