import { ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { CatalogError } from '../content/catalog.service';
import { IngestionError } from '../ingestion/ingestion-errors';
import { PublicationError } from '../publication/publication-errors';
import { readPublicationPointer } from '../publication/publication.service';
import { SqlPublicationReader } from '../publication/sql-publications';
import { sqlPublicationAuthority, type LibraryGrant, type LibrarySourceOwners } from '../publication/sql-publication-authority';

export const LIBRARY_SOURCE_OWNERS = Symbol('LIBRARY_SOURCE_OWNERS');
export type Candidate = LibraryGrant & { ownerUid: string; nodeKey: string };

function noLongerEligible(error: unknown) {
  if (error instanceof PublicationError) return ['PUB_NOT_RELEASED','AUTHORITY_DENIED','INGESTION_INCOMPLETE','CONCURRENT_REVISION_CONFLICT'].includes(error.code);
  if (error instanceof IngestionError) return ['AUTHORITY_DENIED','CONSENT_DENIED','JOB_NOT_FOUND','OBJECT_UNVERIFIED','SCAN_NOT_CLEAN'].includes(error.code);
  return error instanceof CatalogError && ['unknown_node','invalid_parent','revision_conflict','unauthorized','not_approved','source_rejected'].includes(error.code);
}

export async function verifyLibraryRole(tx: Prisma.TransactionClient) {
  const [access] = await tx.$queryRawUnsafe<{allowed:boolean}[]>(`
    WITH relations AS (
      SELECT oid,relname IN ('library_publication_commands','library_publication_events') AS private
      FROM pg_class WHERE relnamespace=current_schema()::regnamespace AND relkind='r' AND relname IN
      ('library_content_nodes','library_publications','library_entries','library_grants','library_catalog_releases',
       'library_publication_heads','library_publication_commands','library_publication_events','library_navigation','library_topic_readings'))
    SELECT count(*)=10 AND bool_and((private OR has_table_privilege(current_user,oid,'SELECT')) AND
      NOT EXISTS (SELECT 1 FROM pg_roles r WHERE pg_has_role(current_user,r.oid,'MEMBER') AND
        (has_table_privilege(r.oid,relations.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         OR has_any_column_privilege(r.oid,relations.oid,'INSERT,UPDATE,REFERENCES')
         OR (private AND has_any_column_privilege(r.oid,relations.oid,'SELECT'))))) AS allowed FROM relations`);
  if (!access?.allowed) throw new ServiceUnavailableException('The library is unavailable.');
}

export function editionVerifier(tx: Prisma.TransactionClient, uid: string, owners?: LibrarySourceOwners) {
  const reader = new SqlPublicationReader(tx);
  const authority = owners && sqlPublicationAuthority(tx,owners).authority;
  const results = new Map<string,boolean>();
  return async ({ownerUid,nodeKey,...grant}: Candidate): Promise<boolean> => {
    if (!owners || !authority) throw new ServiceUnavailableException('Edition verification is temporarily unavailable.');
    if (grant.expiresAt && grant.expiresAt.getTime() <= Date.now()) return false;
    const cached = results.get(grant.publicationId);
    if (cached !== undefined) return cached;
    let permitted = false;
    try {
      if (await owners.permitsWorkspaceGrant(ownerUid,grant) === true) {
        const pointer = await readPublicationPointer(reader,authority,nodeKey,uid);
        permitted = pointer.targetDigest === grant.digest && (!grant.expiresAt || grant.expiresAt.getTime() > Date.now());
      }
    } catch (error) {
      if (!noLongerEligible(error)) throw error;
    }
    results.set(grant.publicationId,permitted);
    return permitted;
  };
}
