// Reviewed catalog facts and source-language metadata used by CONTENT-04.
/** Reviewed content status (mirror of the frontend contract). */
export type Status = 'sample' | 'provisional' | 'official';

/** Provenance: which approved source backs a node (provider/sourceId/version). */
export interface Provenance {
  provider: string;
  sourceId: string;
  version: string;
}

/** BCP-47 interface/requested locale. */
export type Locale = string;
export const interfaceLanguages = ['en', 'hi', 'bn'] as const;

/** Source-release state mirrored from the catalog (CONTENT-01/06). */
export type SourceReleaseState = 'pending' | 'approved' | 'released' | 'rejected';

/** Authoring representation passed through unchanged (frontend contract shape). */
export interface Representation {
  id: string;
  kind: 'text' | 'diagram' | 'cube' | 'number-line' | 'scene';
  alternative: string;
  assetId?: string;
  numberLine?: { minimum: number; maximum: number; divisions: number; initial: number };
  series?: { label: string; value: number }[];
}

/** Reviewed concept DTO (subset produced by this adapter). */
export interface ConceptDTO {
  id: string;
  title: string;
  topicId: string;
  prerequisiteIds: readonly string[];
  status: Status;
  officialId?: string;
  representations: readonly Representation[];
  /** The language of the reviewed title and representations in this DTO. */
  locale: Locale;
  authoredLanguage: Locale;
  /** Locales the released source actually supports (never invented). */
  availableLocales: readonly Locale[];
  /** True when the concept is released+eligible but not in the requested locale. */
  languageUnavailable: boolean;
  provenance: Provenance;
}

/** Reviewed syllabus DTO (graph root). */
export interface SyllabusDTO {
  id: string;
  board: string;
  classLevel: string;
  subject: string;
  status: Status;
  textbooks: readonly { id: string; title: string; chapterIds: string[] }[];
  chapters: readonly { id: string; title: string; textbookId: string; topicIds: string[]; status: Status }[];
  contentLocale?: Locale;
  availableLocales?: readonly Locale[];
  provenance: Provenance;
}

/** Reviewed graph DTO (a full syllabus response). */
export interface GraphDTO {
  syllabus: SyllabusDTO;
  topics: readonly { id: string; title: string; chapterId: string; conceptIds: readonly string[]; status: Status }[];
  concepts: readonly ConceptDTO[];
}

/** Reviewed subjects catalogue DTO. */
export interface SubjectCatalogueDTO {
  board: string;
  classLevel: string;
  subjects: readonly string[];
  curricula: readonly { id: string; subject: string; title: string; language: Locale; edition: string; provenance: Provenance }[];
}

/** A stable catalog node as the adapter sees it (CONTENT-01 store shape). */
export interface CatalogNodeFacts {
  /** Stable public ID — `content:<sha256>`, never recycled (CONTENT-01). */
  nodeKey: string;
  /** Stable concept/topic/chapter id used in DTOs. */
  catalogId: string;
  kind: 'curriculum' | 'book' | 'chapter' | 'topic' | 'concept';
  title: string;
  parentId: string | null;
  subject: string;
  board: string;
  classLevel: string;
  status: Status;
  authoredLanguage: Locale;
  /** A translated edition identifies the actual rendition supplied by its owner. */
  renditionLanguage?: Locale;
  /** Released locales of this node's published pointer (CONTENT-03/05). */
  releasedLocales: readonly Locale[];
  sourceRelease: SourceReleaseState;
  /** Catalog eligibility: node + every ancestor published & public + approved/released. */
  eligibleForRetrieval: boolean;
  prerequisiteIds: readonly string[];
  representations: readonly Representation[];
  source: Provenance & { edition: string };
}

export function releasedRenditionLanguage(node: CatalogNodeFacts): Locale | undefined {
  const language = node.renditionLanguage ?? node.authoredLanguage;
  if (!interfaceLanguages.some(supported => supported === language) || !node.source?.sourceId?.trim() ||
      !node.source.provider?.trim() || !node.source.version?.trim() || !node.source.edition?.trim()) return undefined;
  if (!node.eligibleForRetrieval || node.sourceRelease !== 'released' || !node.releasedLocales.includes(language)) return undefined;
  return language;
}
