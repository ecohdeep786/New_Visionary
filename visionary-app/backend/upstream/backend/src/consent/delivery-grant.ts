import type { Prisma } from '@prisma/client';

/** Query inside the transaction holding the subject's person lock, shared with revocation. */
export async function activeDeliveryGrant(tx: Prisma.TransactionClient, uid: string, purpose: string,
  resourceId: string | null, consentVersion: string) {
  const [grant] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT grant_row.id
      FROM consent_grants AS grant_row
      WHERE grant_row.uid = ${uid}
        AND grant_row.purpose = ${purpose}
        AND grant_row."resourceId" IS NOT DISTINCT FROM ${resourceId}::text
        AND grant_row."consentVersion" = ${consentVersion}
        AND grant_row."revokedAt" IS NULL
        AND grant_row."grantedAt" <= timezone('UTC', clock_timestamp())
        AND (grant_row."expiresAt" IS NULL OR grant_row."expiresAt" > timezone('UTC', clock_timestamp()))
        AND NOT EXISTS (
          SELECT 1 FROM deletion_tombstones AS tombstone
          WHERE tombstone.uid = grant_row.uid AND tombstone."resourceType" = 'person'
        )
      ORDER BY grant_row."grantedAt" DESC, grant_row.id LIMIT 1`;
  return grant?.id;
}
