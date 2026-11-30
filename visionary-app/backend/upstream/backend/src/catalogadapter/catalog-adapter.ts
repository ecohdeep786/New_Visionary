// Map complete authorized curriculum paths into the learning repository's DTOs.
import type { CatalogNodeFacts, ConceptDTO, GraphDTO, Locale, Provenance, SubjectCatalogueDTO, SyllabusDTO } from './catalog-adapter-types';
import { interfaceLanguages, releasedRenditionLanguage } from './catalog-adapter-types';
import type { CatalogAdapterLookup } from './catalog-adapter-lookups';

interface ConceptPath {
  root: CatalogNodeFacts;
  book: CatalogNodeFacts;
  chapter: CatalogNodeFacts;
  topic: CatalogNodeFacts;
  concept: CatalogNodeFacts;
  language: Locale;
}

function pathsInLanguage(nodes: readonly CatalogNodeFacts[], language: Locale, structuralRoot?: CatalogNodeFacts): ConceptPath[] {
  const byId = new Map<string, CatalogNodeFacts>();
  const ambiguous = new Set<string>();
  for (const node of nodes) {
    if (node.status !== 'official' || node !== structuralRoot && releasedRenditionLanguage(node) !== language) continue;
    if (byId.has(node.catalogId)) ambiguous.add(node.catalogId);
    byId.set(node.catalogId, node);
  }
  for (const id of ambiguous) byId.delete(id);

  const paths: ConceptPath[] = [];
  for (const concept of byId.values()) {
    if (concept.kind !== 'concept') continue;
    const parent = (node: CatalogNodeFacts, kind: CatalogNodeFacts['kind']) => {
      const value = byId.get(node.parentId ?? '');
      if (value?.kind !== kind) return undefined;
      return value.board === concept.board && value.classLevel === concept.classLevel && value.subject === concept.subject ? value : undefined;
    };
    const topic = parent(concept, 'topic');
    const chapter = topic && parent(topic, 'chapter');
    const book = chapter && parent(chapter, 'book');
    const root = book && parent(book, 'curriculum');
    if (root && root.parentId === null) paths.push({root, book, chapter, topic, concept, language});
  }
  return paths;
}

function reviewedPaths(nodes: readonly CatalogNodeFacts[]) {
  return interfaceLanguages.flatMap(language => pathsInLanguage(nodes, language));
}

function sourceProvenance({ provider, sourceId, version }: Provenance): Provenance {
  return { provider, sourceId, version };
}

function graphHierarchy(paths: readonly ConceptPath[]) {
  const books = new Map<string, SyllabusDTO['textbooks'][number]>();
  const chapters = new Map<string, SyllabusDTO['chapters'][number]>();
  const topics = new Map<string, {id:string; title:string; chapterId:string; conceptIds:string[]; status:CatalogNodeFacts['status']}>();
  for (const {book, chapter, topic, concept} of paths) {
    let textbook = books.get(book.catalogId);
    if (!textbook) {
      textbook = { id: book.catalogId, title: book.title, chapterIds: [] };
      books.set(textbook.id, textbook);
    }
    let section = chapters.get(chapter.catalogId);
    if (!section) {
      section = { id: chapter.catalogId, title: chapter.title, textbookId: textbook.id, topicIds: [], status: chapter.status };
      chapters.set(section.id, section);
      textbook.chapterIds.push(section.id);
    }
    let item = topics.get(topic.catalogId);
    if (!item) {
      item = { id: topic.catalogId, title: topic.title, chapterId: section.id, conceptIds: [], status: topic.status };
      topics.set(item.id, item);
      section.topicIds.push(item.id);
    }
    item.conceptIds.push(concept.catalogId);
  }
  return { textbooks: [...books.values()], chapters: [...chapters.values()], topics: [...topics.values()] };
}

export class CatalogDtoAdapter {
  constructor(private readonly store: CatalogAdapterLookup) {}

  private static conceptDTO(n: CatalogNodeFacts, locale: Locale, availableLocales: Locale[]): ConceptDTO {
    const rendition = n.renditionLanguage ?? n.authoredLanguage;
    const languageUnavailable = rendition !== locale;
    return {
      id: n.catalogId,
      title: n.title,
      topicId: n.parentId ?? '',
      prerequisiteIds: [...n.prerequisiteIds],
      status: n.status,
      representations: languageUnavailable ? [] : n.representations.map((r) => ({ ...r })),
      locale: rendition,
      authoredLanguage: n.authoredLanguage,
      availableLocales,
      languageUnavailable,
      provenance: sourceProvenance(n.source),
    };
  }

  /** Distinct subjects with released, eligible content — null when none exists. */
  async getSubjects(board: string, classLevel: string): Promise<SubjectCatalogueDTO | null> {
    const all = await this.store.nodesForSelection(board, classLevel);
    const subjects = new Set<string>();
    const curricula = new Map<string, SubjectCatalogueDTO['curricula'][number]>();
    const selection = all.filter(node => node.board === board && node.classLevel === classLevel);
    for (const path of reviewedPaths(selection)) {
      const root = path.root;
      subjects.add(root.subject);
      curricula.set(JSON.stringify([root.subject, root.catalogId, path.language]),
        { id: root.catalogId, subject: root.subject, title: root.title, language: path.language,
          edition: root.source.edition, provenance: sourceProvenance(root.source) });
    }
    if (subjects.size === 0) return null;
    return { board, classLevel, subjects: [...subjects].sort(), curricula: [...curricula.values()] };
  }

  /** Reviewed syllabus + graph DTO, or null (a miss is null — never invented). */
  async getSyllabus(board: string, classLevel: string, subject: string, locale: Locale = 'en',
    choice?: { curriculumId: string; language: Locale }): Promise<GraphDTO | null> {
    const all = await this.store.nodesForSelection(board, classLevel, subject);
    const selection = all.filter(n => n.board === board && n.classLevel === classLevel && n.subject === subject);
    const paths = reviewedPaths(selection).filter(path => !choice || path.root.catalogId === choice.curriculumId);
    const renditions = new Set(paths.map(path => path.language));
    const requested = choice?.language ?? locale;
    if (!renditions.has(requested) && (choice || renditions.size !== 1)) return null;
    const contentLocale = renditions.has(requested) ? requested : renditions.values().next().value;
    const matching = paths.filter(path => path.language === contentLocale);
    const roots = new Set(matching.map(path => path.root));
    if (roots.size !== 1) return null;
    const root = matching[0].root;
    const languagesByConcept = new Map<string, Set<Locale>>();
    const rootLanguages = new Set<Locale>();
    for (const path of paths) {
      if (path.root.catalogId !== root.catalogId) continue;
      rootLanguages.add(path.language);
      const languages = languagesByConcept.get(path.concept.catalogId) ?? new Set<Locale>();
      languages.add(path.language);
      languagesByConcept.set(path.concept.catalogId, languages);
    }
    const { textbooks, chapters, topics } = graphHierarchy(matching);
    const syllabusDTO: SyllabusDTO = {
      id: root.catalogId,
      board,
      classLevel,
      subject,
      status: root.status,
      textbooks,
      chapters,
      contentLocale,
      availableLocales: [...rootLanguages].sort(),
      provenance: sourceProvenance(root.source),
    };
    return {
      syllabus: syllabusDTO,
      topics,
      concepts: matching.map(path => CatalogDtoAdapter.conceptDTO(path.concept, requested, [...languagesByConcept.get(path.concept.catalogId)!].sort())),
    };
  }

  /** Reviewed concept DTO or null for an unknown/not-supported concept. */
  async getConcept(catalogId: string, locale: Locale = 'en', choice?: { curriculumId: string; language: Locale }): Promise<ConceptDTO | null> {
    const lineage = await this.store.conceptLineage(catalogId);
    if (lineage.length > 5 * interfaceLanguages.length) return null;
    const paths = reviewedPaths(lineage).filter(path => path.concept.catalogId === catalogId && (!choice || choice.curriculumId === path.root.catalogId));
    const inLanguage = paths.filter(path => path.language === (choice?.language ?? locale));
    const selected = !choice && !inLanguage.length && paths.length === 1 ? paths : inLanguage;
    if (selected.length !== 1) return null;
    const [path] = selected;
    const available = paths.filter(item => item.root.catalogId === path.root.catalogId).map(item => item.language).sort();
    return CatalogDtoAdapter.conceptDTO(path.concept, choice?.language ?? locale, available);
  }

  /** A single publisher-proven path. Only the book and its descendants are displayed
   * in the chosen source language. The curriculum can organize books in several languages. */
  static conceptInReleasedEdition(lineage:readonly CatalogNodeFacts[], language:Locale):ConceptDTO | null {
    const root = lineage[0];
    if (lineage.length !== 5 || root.kind !== 'curriculum' || !root.eligibleForRetrieval ||
        root.sourceRelease !== 'released' || !root.source.sourceId || !root.releasedLocales.includes(root.authoredLanguage)) return null;
    const [path] = pathsInLanguage(lineage,language,root);
    return path ? CatalogDtoAdapter.conceptDTO(path.concept,language,[language]) : null;
  }
}
