import type { Prisma, PrismaClient } from '@prisma/client';
import { PublicationService } from './publication.service';
import { PublicationError } from './publication-errors';
import { SqlPublications } from './sql-publications';
import { sqlPublicationAuthority, type LibrarySourceOwners } from './sql-publication-authority';
import type { CatalogService } from '../content/catalog.service';

export async function withLibraryPublisher<T>(db: PrismaClient, owners: LibrarySourceOwners,
  command: (catalog: CatalogService, publications: PublicationService, tx: Prisma.TransactionClient) => Promise<T>) {
  try {
    return await db.$transaction(tx => {
      const {catalog, authority} = sqlPublicationAuthority(tx, owners);
      return command(catalog, new PublicationService(new SqlPublications(tx), authority), tx);
    }, { isolationLevel: 'Serializable', maxWait: 3000, timeout: 10000 });
  } catch (error) {
    const dbError = error as { code?: string; meta?: { code?: string } };
    if (dbError.code === 'P2034' || ['40001','40P01'].includes(dbError.meta?.code ?? '')) {
      throw new PublicationError('CONCURRENT_REVISION_CONFLICT', 'Retry the command from the current edition.');
    }
    if (dbError.code === 'P2010' && dbError.meta?.code === '23505') {
      throw new PublicationError('DUPLICATE_PUBLICATION', 'An active edition already exists.');
    }
    throw error;
  }
}
