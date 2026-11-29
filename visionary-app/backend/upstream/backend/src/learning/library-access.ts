import { ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { CatalogError } from '../content/catalog.service';
import { IngestionError } from '../ingestion/ingestion-errors';
import { PublicationError } from '../publication/publication-errors';
import { readPublicationPointer } from '../publication/publication.service';
import { SqlPublicationReader } from '../publication/sql-publications';
import { sqlPublicationAuthority, type LibraryGrant, type LibrarySourceOwners } from '../publication/sql-publication-authority';

export const LIBRARY_SOURCE_OWNERS = Symbol('LIBRARY_SOURCE_OWNERS');
type Candidate = LibraryGrant & { ownerUid: string; nodeKey: string };

function noLongerEligible(error: unknown) {
  if (error instanceof PublicationError) return ['PUB_NOT_RELEASED','AUTHORITY_DENIED','INGESTION_INCOMPLETE','CONCURRENT_REVISION_CONFLICT'].includes(error.code);
  if (error instanceof IngestionError) return ['AUTHORITY_DENIED','CONSENT_DENIED','JOB_NOT_FOUND','OBJECT_UNVERIFIED','SCAN_NOT_CLEAN'].includes(error.code);
  return error instanceof CatalogError && ['unknown_node','invalid_parent','revision_conflict','unauthorized','not_approved','source_rejected'].includes(error.code);
}

export async function authorizedReleases(tx: Prisma.TransactionClient, uid: string, role: string, workspaceId: string,
  node: string | null, owners?: LibrarySourceOwners) {
  const [access] = await tx.$queryRawUnsafe<{allowed:boolean}[]>(`
    WITH relations AS (
      SELECT oid,relname IN ('library_publication_commands','library_publication_events') AS private
      FROM pg_class WHERE relnamespace=current_schema()::regnamespace AND relkind='r' AND relname IN
      ('library_content_nodes','library_publications','library_entries','library_grants','library_catalog_releases',
       'library_publication_heads','library_publication_commands','library_publication_events'))
    SELECT count(*)=8 AND bool_and((private OR has_table_privilege(current_user,oid,'SELECT')) AND
      NOT EXISTS (SELECT 1 FROM pg_roles r WHERE pg_has_role(current_user,r.oid,'MEMBER') AND
        (has_table_privilege(r.oid,relations.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         OR has_any_column_privilege(r.oid,relations.oid,'INSERT,UPDATE,REFERENCES')
         OR (private AND has_any_column_privilege(r.oid,relations.oid,'SELECT'))))) AS allowed FROM relations`);
  if (!access?.allowed) throw new ServiceUnavailableException('The library is unavailable.');
  const reader = new SqlPublicationReader(tx);
  const authority = owners && sqlPublicationAuthority(tx, owners).authority;
  const allowed: string[] = [];
  let after = '';
  for (;;) {
    const rows = await tx.$queryRaw<Candidate[]>`SELECT g.publication_id AS "publicationId",g.digest,g.rights_ref AS "rightsRef",
      g.workspace_id AS "workspaceId",g.roles,g.expires_at AS "expiresAt",h.owner_uid AS "ownerUid",h.node_key AS "nodeKey"
      FROM library_grants g JOIN library_publication_heads h ON h.publication_id=g.publication_id
      JOIN library_publications p ON p.id=h.publication_id
      WHERE g.workspace_id=${workspaceId} AND ${role}=ANY(g.roles)
        AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at>clock_timestamp())
        AND p.record->>'state'='released' AND g.digest=p.record#>>'{pointer,targetDigest}'
        AND h.owner_uid=p.record->>'ownerUid' AND h.node_key=p.record->>'nodeKey'
        AND p.record ? 'workspaceId' AND h.workspace_id IS NOT DISTINCT FROM (p.record->>'workspaceId')
        AND (h.workspace_id IS NULL OR h.workspace_id=g.workspace_id)
        AND (${node}::text IS NULL OR EXISTS (SELECT 1 FROM library_entries e WHERE e.publication_id=g.publication_id AND e.digest=g.digest AND e.id=${node}))
        AND g.publication_id>${after} ORDER BY g.publication_id LIMIT 32`;
    if (!rows.length) break;
    if (!owners || !authority) throw new ServiceUnavailableException('Edition verification is temporarily unavailable.');
    for (const {ownerUid,nodeKey,...grant} of rows) {
      try {
        if (await owners.permitsWorkspaceGrant(ownerUid,grant) !== true) continue;
        const pointer = await readPublicationPointer(reader,authority,nodeKey,uid);
        if (pointer.targetDigest === grant.digest) allowed.push(grant.publicationId);
      } catch (error) {
        if (!noLongerEligible(error)) throw error;
      }
    }
    after = rows[rows.length-1].publicationId;
    if (rows.length < 32) break;
  }
  return allowed;
}
