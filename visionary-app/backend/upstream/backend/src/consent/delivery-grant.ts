import { Prisma } from '@prisma/client';

function activeGrant(uid: string, purpose: string, version: string) {
  return Prisma.sql`grant_row.uid = ${uid} AND grant_row.purpose = ${purpose}
    AND grant_row."consentVersion" = ${version}
    AND grant_row."revokedAt" IS NULL
    AND grant_row."grantedAt" <= timezone('UTC', clock_timestamp())
    AND (grant_row."expiresAt" IS NULL OR grant_row."expiresAt" > timezone('UTC', clock_timestamp()))
    AND NOT EXISTS (
      SELECT 1 FROM deletion_tombstones t WHERE t.uid=grant_row.uid AND t."resourceType"='person'
    )`;
}

/** The caller holds the subject's person lock, shared with revocation. */
export async function activeDeliveryGrant(tx: Prisma.TransactionClient, uid: string, purpose: string,
  resourceId: string | null, consentVersion: string) {
  const [grant] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT grant_row.id FROM consent_grants AS grant_row
    WHERE ${activeGrant(uid, purpose, consentVersion)}
      AND grant_row."resourceId" IS NOT DISTINCT FROM ${resourceId}::text
    ORDER BY grant_row."grantedAt" DESC, grant_row.id LIMIT 1`;
  return grant?.id;
}

/** The database enforces a single grant for each subject, purpose, file and policy edition. */
export async function activeFileDeliveryGrants(tx: Prisma.TransactionClient, uid: string,
  uploadIds: readonly string[], consentVersion: string) {
  const rows = await tx.$queryRaw<Array<{ id: string; resourceId: string }>>`
    SELECT grant_row.id, grant_row."resourceId" FROM consent_grants AS grant_row
    WHERE ${activeGrant(uid, 'downloads', consentVersion)}
      AND grant_row."resourceId" IN (${Prisma.join([...new Set(uploadIds)])})`;
  return new Map(rows.map(row => [row.resourceId, row.id]));
}
