import type { CatalogNodeFacts } from './catalog-adapter-types';

/** Reads within the authenticated learner's workspace and current publication grants. */
export interface CatalogAdapterLookup {
  nodesForSelection(board: string, classLevel: string, subject?: string): Promise<readonly CatalogNodeFacts[]>;
  /** At most one five-node lineage per supported rendition, all from the same authorized read. */
  conceptLineage(catalogId: string): Promise<readonly CatalogNodeFacts[]>;
}
