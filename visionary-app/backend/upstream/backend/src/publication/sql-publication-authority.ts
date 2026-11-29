import type { Prisma } from '@prisma/client';
import { CatalogService } from '../content/catalog.service';
import type { RetrievalSource } from '../content/content-types';
import type { IngestionService } from '../ingestion/ingestion.service';
import { PublicationAuthority, type PublicationAccess } from './publication-evidence';
import { SqlCatalog } from './sql-catalog';

/** Trusted service bindings. No evidence or permission is read from browser input. */
export interface LibraryGrant {
  publicationId: string; digest: string; workspaceId: string; rightsRef: string;
  roles: readonly ('OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST')[]; expiresAt: Date | null;
}

export interface LibrarySourceOwners {
  ingestion: Pick<IngestionService, 'getEvaluatedJob' | 'getResult'>;
  access: PublicationAccess;
  permitsRetrieval(sources: readonly RetrievalSource[]): Promise<boolean>;
  permitsWorkspaceGrant(ownerUid: string, grant: LibraryGrant): Promise<boolean>;
}

export function sqlPublicationAuthority(tx: Prisma.TransactionClient, owners: LibrarySourceOwners) {
  const catalog = new CatalogService(new SqlCatalog(tx), sources => owners.permitsRetrieval(sources));
  return { catalog, authority: new PublicationAuthority(catalog, owners.ingestion, owners.access) };
}
