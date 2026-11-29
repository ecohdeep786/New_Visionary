// Edition-scoped publishing records and review metadata for the content catalog.
export type ContentKind = 'curriculum' | 'book' | 'chapter' | 'topic' | 'concept';

/** Access bucket. `school` is a scoped bucket; only `public` is broadly retrievable. */
export type Visibility = 'public' | 'school' | 'private';

/** Publication lifecycle of a node (observability/history, not a separate flag). */
export type PublicationState = 'draft' | 'published' | 'withdrawn';

/**
 * Source-version approval — the release pointer gate. Forward-only:
 * pending → approved → released, or rejected (terminal). A node whose source
 * is pending/rejected is never eligible for retrieval, even if it is public.
 */
export type SourceApproval = 'pending' | 'approved' | 'released' | 'rejected';

/** Right/owner metadata: who may publish/withdraw and who may see each node. */
export interface ContentRights {
  /** Owning uid — server-authoritative, immutable after registration. */
  ownerUid: string;
  /** Visibility bucket; private content is not eligible for public retrieval. */
  visibility: Visibility;
  /** Optional license/rights string ("copyright-owner-grant", "cc-by-4.0", ...). */
  license: string | null;
}

/** Provenance: which source provider + edition/version this node came from. */
export interface SourceVersion {
  /** Source provider, e.g. "cisce", "ncert". */
  provider: string;
  /** Provider edition identifier (stable across versions of the same edition). */
  edition: string;
  /** Version tag within the edition (semver-ish); distinguishes revisions. */
  version: string;
  /** Exact original reviewed in the KAN-208 registry. Older research records can lack this binding. */
  provenance?: SourceProvenance;
  /** Approval state of this source version (the released pointer gate). */
  approval: SourceApproval;
  /** When this source version was approved (null until then). */
  approvedAt: string | null;
  /** When this source version was released (null until then). */
  releasedAt: string | null;
}

export interface SourceProvenance {
  sourceId: string;
  sha256: string;
  sourceUrl: string;
  lastVerifiedOn: string;
}

/** The rights owner checks the entire set against current, signed KAN-208 retrieval permissions. */
export interface RetrievalSource extends SourceProvenance {
  provider: string;
  edition: string;
  version: string;
  language: string;
  license: string;
}

export interface ContentNode {
  /** Stable public ID — derived once, never recycled, immutable. */
  publicId: string;
  /** Publisher's immutable identifier within this edition. Title-keyed historical rows omit it. */
  sourceNodeId?: string;
  /** A missing revision on an old row is revision zero. */
  revision?: number;
  /** Creation metadata retained for publisher retries after updates. Older rows may omit it. */
  registration?: Readonly<{
    name?: string;
    provenance?: SourceProvenance;
    version: string;
    grade: string | null;
    category: string | null;
    authoredLanguage: string;
    license: string | null;
  }>;
  kind: ContentKind;
  /** Publisher's display title. Historical title-keyed rows retain their original name. */
  name: string;
  /** Structural parent: curriculum → book → chapter → topic → concept. */
  parentId: string | null;
  rights: ContentRights;
  source: SourceVersion;
  publication: PublicationState;
  /** Grade/category metadata (e.g. school-years band or curriculum track). */
  grade: string | null;
  category: string | null;
  /** Authored language tag (BCP-47); not the interface/locale language. */
  authoredLanguage: string;
  createdAt: string;
  updatedAt: string;
  /** First publish instant; re-publication keeps the original publish time. */
  publishedAt: string | null;
  /** Last withdraw instant (null until withdrawn). */
  withdrawnAt: string | null;
}

/** The publisher keeps this receipt from the snapshot used to make a decision. */
export interface CatalogExpectation {
  publicId: string;
  revision: number;
  version: string;
  sha256: string | null;
}

/** Issued catalog revisions in curriculum-to-leaf order for a publication. */
export type CatalogLineage = readonly { publicId: string; revision: number }[];

export function catalogExpectation(node: ContentNode): CatalogExpectation {
  return { publicId: node.publicId, revision: node.revision ?? 0, version: node.source.version,
    sha256: node.source.provenance?.sha256 ?? null };
}

/** Input to register a new stable content node (idempotent by stable ID). */
export interface RegisterNodeInput {
  kind: ContentKind;
  sourceNodeId?: string;
  name: string;
  parentId: string | null;
  ownerUid: string;
  source: Pick<SourceVersion, 'provider' | 'edition' | 'version' | 'provenance'>;
  grade?: string | null;
  category?: string | null;
  authoredLanguage?: string;
  license?: string | null;
}

export const CONTENT_KINDS: ContentKind[] = ['curriculum', 'book', 'chapter', 'topic', 'concept'];

/** Which kind may be a parent of each kind (structural invariants). */
export const PARENT_OF: Record<ContentKind, ContentKind | null> = {
  curriculum: null,
  book: 'curriculum',
  chapter: 'book',
  topic: 'chapter',
  concept: 'topic',
};
