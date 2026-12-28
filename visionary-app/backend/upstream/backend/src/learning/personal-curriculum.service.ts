import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { accountPath } from '../auth/firebase-product/account-storage';
import { ProductOverviewStore } from '../overview/product-overview.store';
import { canonicalCurriculumSelection, curriculumSelectionKey, type CurriculumSelection } from './curriculum-selection';

type Release = {
  id: string; selectionKey: string; kind: string; academicYear: string; revision: number;
  medium: string; manifestDigest: string; board?: { name: string } | null;
  grade?: { name: string; sortOrder: number } | null; exam: string | null; state: string | null;
};
type Selection = CurriculumSelection & { key: string };
type ReadingReference = { nodeId: string; releaseId: string; startedAt: string; updatedAt: string };
const earlierReadingLimit = 3;
const chapterTopicPageSize = 20;
const unconfirmedReading = () => new ServiceUnavailableException({
  code: 'curriculum_place_unconfirmed',
  message: 'Your saved reading place could not be confirmed. Your history is unchanged. Contact support with the request ID.',
});

const limits = { subjects: 100, books: 50, chapters: 200, topics: 500, concepts: 1000, prerequisites: 100 };
const topicDetails = {
  chapter: { include: { book: { include: { subject: { include: { source: true } } } } } },
  subtopics: { where: { status: 'active' }, orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }], take: limits.concepts + 1 },
} satisfies Prisma.TopicMasterInclude;
type TopicDetails = Prisma.TopicMasterGetPayload<{ include: typeof topicDetails }>;
function bounded<T>(rows: T[], maximum: number): T[] {
  if (rows.length > maximum) throw new ServiceUnavailableException('This curriculum release cannot be opened safely.');
  return rows;
}
function pendingPreparation(request: { status: string; requestedAt: Date } | null) {
  // A previous ready receipt cannot make an unavailable or empty release look ready.
  return request?.status === 'open'
    ? { status: request.status, requestedAt: request.requestedAt }
    : { status: 'not_requested' };
}

export async function publishedReadingTitles(tx: Prisma.TransactionClient, releaseId: string, references: ReadingReference[]) {
  const candidates = references.filter(item => item.releaseId === releaseId);
  if (!candidates.length) return [];
  const id = { in: candidates.map(item => item.nodeId) };
  const book = { isActive: true, subject: { isActive: true, curriculumReleaseId: releaseId } };
  const chapter = { isActive: true, book };
  const topic = { status: 'active', chapter };
  // Resolve each reading's subject from this published release. Keep the
  // account record reference-only and fetch no siblings or unrelated sources.
  const named = { id: true, name: true } as const;
  const bookPath = { ...named, subject: { select: named } };
  const chapterPath = { ...named, book: { select: bookPath } };
  const topicPath = { id: true, title: true, chapter: { select: chapterPath } } as const;
  const [chapters, topics, concepts] = await Promise.all([
    tx.chapterMaster.findMany({ where: { id, ...chapter }, select: chapterPath }),
    tx.topicMaster.findMany({ where: { id, ...topic }, select: topicPath }),
    tx.subtopicMaster.findMany({ where: { id, status: 'active', topic }, select: { id: true, title: true, topic: { select: topicPath } } }),
  ]);
  const trailToChapter = (row: typeof chapters[number]) =>
    [row.book.subject, row.book, row].map(({ id, name }) => ({ id, title: name }));
  const trailToTopic = (row: typeof topics[number]) =>
    [...trailToChapter(row.chapter), { id: row.id, title: row.title }];
  const readings = new Map<string, { kind: string; title: string; trail: { id: string; title: string }[] }>();
  for (const row of chapters) readings.set(row.id, { kind: 'chapter', title: row.name, trail: trailToChapter(row) });
  for (const row of topics) readings.set(row.id, { kind: 'topic', title: row.title, trail: trailToTopic(row) });
  for (const row of concepts) readings.set(row.id, { kind: 'concept', title: row.title,
    trail: [...trailToTopic(row.topic), { id: row.id, title: row.title }] });
  return candidates.flatMap(item => {
    const reading = readings.get(item.nodeId);
    return reading ? [{ nodeId: item.nodeId, updatedAt: item.updatedAt, ...reading }] : [];
  });
}

function releaseSummary(release: Release) {
  return {
    id: release.id, academicYear: release.academicYear, revision: release.revision,
    medium: release.medium, manifestDigest: release.manifestDigest,
  };
}
function publicSelection(selection: Selection) {
  const { key: _key, subjectInterests, ...value } = selection;
  return { ...value, subjectInterests };
}
function sourceSummary(source: any) {
  if (!source) throw new ServiceUnavailableException('This curriculum source is temporarily unavailable.');
  return {
    provider: source.provider, officialUrl: source.officialUrl, kind: source.kind,
    version: source.version, medium: source.medium,
    verifiedOn: source.verifiedOn.toISOString().slice(0, 10), sha256: source.sha256,
  };
}
function child(row: any, kind: string, count?: number) {
  return {
    id: row.id, kind, title: row.title ?? row.name,
    ...(row.pointNumber ? { pointNumber: row.pointNumber } : {}),
    ...(row.sourceSection ? { sourceSection: row.sourceSection } : {}),
    ...(count === undefined ? {} : { childCount: count }),
  };
}

@Injectable()
export class PersonalCurriculumService {
  constructor(private readonly accounts: FirebaseProductService,
    @Inject(ProductOverviewStore) private readonly store: Pick<ProductOverviewStore, 'withWorkspace'>) {}

  private async context(uid: string) {
    const profile = await this.accounts.me(uid);
    if (!profile.onboarding_complete) throw new ForbiddenException('Finish account setup before opening a personal curriculum.');
    const selection = canonicalCurriculumSelection(profile);
    if (!selection) return { profile, selection: null };
    return { profile, selection: { ...selection, key: curriculumSelectionKey(selection) } as Selection };
  }

  private personalWorkspace(tx: Prisma.TransactionClient, uid: string, workspaceId: string, role: string | null) {
    if (role !== 'OWNER') throw new ForbiddenException('This workspace is unavailable.');
    return tx.workspace.findFirst({ where: { id: workspaceId, uid, isPersonal: true }, select: { id: true } })
      .then(workspace => { if (!workspace) throw new ForbiddenException('Open your personal learning workspace to use this curriculum.'); });
  }

  private currentRelease(tx: Prisma.TransactionClient, selection: Selection): Promise<Release | null> {
    return tx.curriculumRelease.findFirst({
      where: { selectionKey: selection.key, status: 'published', isCurrent: true },
      include: { board: { select: { name: true } }, grade: { select: { name: true, sortOrder: true } } },
    });
  }

  private preparation(tx: Prisma.TransactionClient, uid: string, workspaceId: string, selection: Selection) {
    return tx.curriculumPreparationRequest.findUnique({
      where: { uid_workspaceId_selectionKey: { uid, workspaceId, selectionKey: selection.key } },
    }).then(pendingPreparation);
  }

  async overview(uid: string, workspaceId: string) {
    const { selection } = await this.context(uid);
    if (!selection) return { version: 1, uid, workspaceId, status: 'not_applicable', subjects: [] };
    return this.store.withWorkspace(uid, workspaceId, async (tx, role) => {
      await this.personalWorkspace(tx, uid, workspaceId, role);
      const release = await this.currentRelease(tx, selection);
      if (!release) return {
        version: 1, uid, workspaceId, status: 'preparing', selection: publicSelection(selection),
        preparation: await this.preparation(tx, uid, workspaceId, selection), subjects: [],
      };
      const subjects = bounded(await tx.subjectMaster.findMany({
        where: { curriculumReleaseId: release.id, isActive: true },
        include: { source: true, books: {
          where: { isActive: true }, take: limits.books + 1,
          select: { id: true, _count: { select: { chapters: { where: { isActive: true } } } } },
        } },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], take: limits.subjects + 1,
      }), limits.subjects);
      const interests = new Set(selection.subjectInterests.map(value => value.toLocaleLowerCase()));
      const rows = subjects.map(subject => ({
        id: subject.id, kind: 'subject', title: subject.name,
        bookCount: bounded(subject.books, limits.books).length,
        chapterCount: subject.books.reduce((sum, book) => sum + book._count.chapters, 0),
        preferred: interests.has(subject.name.toLocaleLowerCase()), source: sourceSummary(subject.source),
      })).sort((a, b) => Number(b.preferred) - Number(a.preferred));
      return {
        version: 1, uid, workspaceId, status: rows.length ? 'ready' : 'preparing', selection: publicSelection(selection),
        release: releaseSummary(release), subjects: rows,
        ...(rows.length ? {} : { preparation: await this.preparation(tx, uid, workspaceId, selection) }),
      };
    });
  }

  async node(uid: string, workspaceId: string, nodeId: string) {
    return (await this.resolveNode(uid, workspaceId, nodeId)).view;
  }

  async lesson(uid: string, workspaceId: string, nodeId: string) {
    return this.resolveNode(uid, workspaceId, nodeId, true);
  }

  private topicView(uid: string, workspaceId: string, selection: Selection, release: Release, topic: TopicDetails) {
    const { chapter } = topic;
    const { book } = chapter;
    return {
      version: 1, uid, workspaceId, status: 'ready', selection: publicSelection(selection), release: releaseSummary(release),
      trail: [child(book.subject, 'subject'), child(book, 'book'), child(chapter, 'chapter'), child(topic, 'topic')],
      node: child(topic, 'topic', topic.subtopics.length), source: sourceSummary(book.subject.source),
      children: bounded(topic.subtopics, limits.concepts).map(concept => child(concept, 'concept')),
    };
  }

  async practiceLessons(uid: string, workspaceId: string, cursor?: { edition: string; topicId: string }) {
    const { selection } = await this.context(uid);
    const empty = { lessons: [], edition: null, nextCursor: null };
    if (!selection && !cursor) return empty;
    const pageSize = 20;
    return this.store.withWorkspace(uid, workspaceId, async (tx, role) => {
      await this.personalWorkspace(tx, uid, workspaceId, role);
      const release = selection && await this.currentRelease(tx, selection);
      if (cursor && release?.manifestDigest !== cursor.edition) throw new ConflictException({
        code: 'curriculum_source_changed', message: 'The curriculum edition changed. Reopen the current practice tracks.',
      });
      if (!release || !selection) return empty;
      const rows = await tx.$queryRaw<{ topicId: string; content: unknown; contentDigest: string; sourceDigest: string }[]>`
        SELECT p.topic_id AS "topicId", p.content, p.content_digest AS "contentDigest", p.source_digest AS "sourceDigest"
        FROM published_topic_studies p
        JOIN topic_master t ON t.id = p.topic_id AND t.status = 'active'
        JOIN chapter_master c ON c.id = t."chapterId" AND c."isActive"
        JOIN book_master b ON b.id = c."bookId" AND b."isActive"
        JOIN subject_master s ON s.id = b."subjectId" AND s."isActive"
        WHERE p.release_digest = ${release.manifestDigest} AND s."curriculumReleaseId" = ${release.id}
          AND p.topic_id > ${cursor?.topicId ?? ''}
        ORDER BY p.topic_id
        LIMIT ${pageSize + 1}
      `;
      const page = rows.slice(0, pageSize);
      const topics = page.length ? await tx.topicMaster.findMany({
        where: { id: { in: page.map(study => study.topicId) } },
        include: topicDetails,
      }) : [];
      const byId = new Map(topics.map(topic => [topic.id, topic]));
      const lessons = page.map(study => {
        const topic = byId.get(study.topicId);
        if (!topic) throw new ServiceUnavailableException('Your practice catalogue could not be checked.');
        return { view: this.topicView(uid, workspaceId, selection, release, topic), study };
      });
      return { lessons, edition: release.manifestDigest,
        nextCursor: rows.length > pageSize ? release.manifestDigest + ':' + page.at(-1)!.topicId : null };
    });
  }

  private chapter(tx: Prisma.TransactionClient, releaseId: string, chapterId: string) {
    return tx.chapterMaster.findFirst({
      where: { id: chapterId, isActive: true, book: { isActive: true, subject: { curriculumReleaseId: releaseId, isActive: true } } },
      include: {
        book: { include: { subject: { include: { source: true } } } },
        topics: {
          where: { status: 'active' }, orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }, { id: 'asc' }], take: limits.topics + 1,
          include: { _count: { select: { subtopics: { where: { status: 'active' } } } } },
        },
      },
    });
  }

  async chapterLessons(uid: string, workspaceId: string, chapterId: string, edition: string, afterTopic: string | null) {
    const { selection } = await this.context(uid);
    const unavailable = () => new NotFoundException('This chapter is unavailable in your curriculum.');
    if (!selection) throw unavailable();
    return this.store.withWorkspace(uid, workspaceId, async (tx, role) => {
      await this.personalWorkspace(tx, uid, workspaceId, role);
      const release = await this.currentRelease(tx, selection);
      if (!release) throw unavailable();
      if (release.manifestDigest !== edition) throw new ConflictException({
        code: 'curriculum_source_changed', message: 'The curriculum edition changed. Open the current chapter.',
      });
      const chapter = await this.chapter(tx, release.id, chapterId);
      if (!chapter) throw unavailable();
      const topics = bounded(chapter.topics, limits.topics);
      const cursor = afterTopic ? topics.findIndex(topic => topic.id === afterTopic) : -1;
      if (afterTopic && cursor < 0) throw new BadRequestException('Choose a page from this chapter.');
      const page = topics.slice(cursor + 1, cursor + 1 + chapterTopicPageSize);
      const nextAfter = topics.length > cursor + 1 + page.length ? page.at(-1)!.id : null;
      if (!page.length) return { lessons: [], nextAfter };

      const ids = page.map(topic => topic.id);
      const [materials, studies] = await Promise.all([
        tx.topicMaster.findMany({
          where: { id: { in: ids }, chapterId, status: 'active' }, include: topicDetails,
        }),
        tx.publishedTopicStudy.findMany({
          where: { topicId: { in: ids }, releaseDigest: edition },
          select: { topicId: true, content: true, contentDigest: true, sourceDigest: true },
        }),
      ]);
      const byId = new Map(materials.map(topic => [topic.id, topic]));
      const studyById = new Map(studies.map(study => [study.topicId, study]));
      const lessons = ids.map(id => {
        const topic = byId.get(id);
        if (!topic) throw new ServiceUnavailableException('This chapter’s study topics could not be checked.');
        return { view: this.topicView(uid, workspaceId, selection, release, topic), study: studyById.get(id) };
      });
      return { lessons, nextAfter };
    });
  }

  private async resolveNode(uid: string, workspaceId: string, nodeId: string, includeStudy = false) {
    const { selection } = await this.context(uid);
    if (!selection) throw new NotFoundException('This curriculum selection is unavailable.');
    return this.store.withWorkspace(uid, workspaceId, async (tx, role) => {
      await this.personalWorkspace(tx, uid, workspaceId, role);
      const release = await this.currentRelease(tx, selection);
      if (!release) throw new NotFoundException('This curriculum selection is unavailable.');
      const scope = { curriculumReleaseId: release.id };
      const subject = await tx.subjectMaster.findFirst({ where: { id: nodeId, ...scope, isActive: true }, include: {
        source: true, books: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], take: limits.books + 1, include: { _count: { select: { chapters: { where: { isActive: true } } } } } },
      } });
      if (subject) return { view: {
        version: 1, uid, workspaceId, status: 'ready', selection: publicSelection(selection), release: releaseSummary(release),
        trail: [child(subject, 'subject')], node: child(subject, 'subject', subject.books.length), source: sourceSummary(subject.source),
        children: bounded(subject.books, limits.books).map(book => child(book, 'book', book._count.chapters)),
      } };
      const book = await tx.bookMaster.findFirst({ where: { id: nodeId, isActive: true, subject: { ...scope, isActive: true } }, include: {
        subject: { include: { source: true } },
        chapters: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], take: limits.chapters + 1, include: { _count: { select: { topics: { where: { status: 'active' } } } } } },
      } });
      if (book) return { view: {
        version: 1, uid, workspaceId, status: 'ready', selection: publicSelection(selection), release: releaseSummary(release),
        trail: [child(book.subject, 'subject'), child(book, 'book')], node: child(book, 'book', book.chapters.length), source: sourceSummary(book.subject.source),
        children: bounded(book.chapters, limits.chapters).map(chapter => child(chapter, 'chapter', chapter._count.topics)),
      } };
      const chapter = await this.chapter(tx, release.id, nodeId);
      if (chapter) return { view: {
        version: 1, uid, workspaceId, status: 'ready', selection: publicSelection(selection), release: releaseSummary(release),
        trail: [child(chapter.book.subject, 'subject'), child(chapter.book, 'book'), child(chapter, 'chapter')],
        node: child(chapter, 'chapter', chapter.topics.length), source: sourceSummary(chapter.book.subject.source),
        children: bounded(chapter.topics, limits.topics).map(topic => child(topic, 'topic', topic._count.subtopics)),
      } };
      const topic = await tx.topicMaster.findFirst({ where: { id: nodeId, status: 'active', chapter: { isActive: true, book: { isActive: true, subject: { ...scope, isActive: true } } } },
        include: topicDetails });
      if (topic) {
        const study = includeStudy ? await tx.publishedTopicStudy.findUnique({
          where: { topicId_releaseDigest: { topicId: topic.id, releaseDigest: release.manifestDigest } },
          select: { content: true, contentDigest: true, sourceDigest: true },
        }) : null;
        return { study, view: this.topicView(uid, workspaceId, selection, release, topic) };
      }
      const concept = await tx.subtopicMaster.findFirst({ where: { id: nodeId, status: 'active', topic: { status: 'active', chapter: { isActive: true, book: { isActive: true, subject: { ...scope, isActive: true } } } } }, include: {
        topic: { include: { chapter: { include: { book: { include: { subject: { include: { source: true } } } } } } } },
        prerequisites: {
          where: { prerequisite: { status: 'active', topic: { status: 'active', chapter: { isActive: true, book: { isActive: true, subject: { ...scope, isActive: true } } } } } },
          include: { prerequisite: true }, orderBy: { prerequisiteId: 'asc' }, take: limits.prerequisites + 1,
        },
      } });
      if (concept) return { view: {
        version: 1, uid, workspaceId, status: 'ready', selection: publicSelection(selection), release: releaseSummary(release),
        trail: [child(concept.topic.chapter.book.subject, 'subject'), child(concept.topic.chapter.book, 'book'), child(concept.topic.chapter, 'chapter'), child(concept.topic, 'topic'), child(concept, 'concept')],
        node: child(concept, 'concept'), source: sourceSummary(concept.topic.chapter.book.subject.source),
        prerequisites: bounded(concept.prerequisites, limits.prerequisites).map(row => child(row.prerequisite, 'concept')), children: [],
      } };
      throw new NotFoundException('This curriculum selection is unavailable.');
    });
  }

  async prepare(uid: string, workspaceId: string) {
    const { selection } = await this.context(uid);
    if (!selection) throw new BadRequestException('This account has no curriculum context to prepare.');
    return this.store.withWorkspace(uid, workspaceId, async (tx, role) => {
      await this.personalWorkspace(tx, uid, workspaceId, role);
      const release = await this.currentRelease(tx, selection);
      if (release) {
        const subjectCount = await tx.subjectMaster.count({ where: { curriculumReleaseId: release.id, isActive: true } });
        if (subjectCount > limits.subjects) throw new ServiceUnavailableException('This curriculum release cannot be opened safely.');
        if (subjectCount > 0) {
          await tx.curriculumPreparationRequest.updateMany({ where: { uid, workspaceId, selectionKey: selection.key, status: 'open' },
            data: { status: 'ready', releaseId: release.id, resolvedAt: new Date() } });
          return { version: 1, uid, workspaceId, status: 'ready', selection: publicSelection(selection), release: releaseSummary(release) };
        }
      }
      const key = { uid, workspaceId, selectionKey: selection.key };
      const id = `preparation-${createHash('sha256').update(JSON.stringify(key)).digest('hex').slice(0, 48)}`;
      const context = JSON.parse(JSON.stringify(publicSelection(selection)));
      const request = await tx.curriculumPreparationRequest.upsert({
        where: { uid_workspaceId_selectionKey: key },
        update: { status: 'open', releaseId: null, resolvedAt: null },
        create: { id, ...key, context },
      });
      return { version: 1, uid, workspaceId, status: 'preparing', preparation: { status: request.status, requestedAt: request.requestedAt } };
    });
  }

  private progressDocument(uid: string, workspaceId: string) {
    return this.accounts.getDatabase().collection(`${accountPath(uid)}/learningCurriculumProgress`).doc(workspaceId);
  }
  /** Only diagnose reading data after the stored schema and owner are confirmed. */
  private storedPlace(value: any, uid: string, workspaceId: string) {
    if (!value || value.version !== 1 || value.uid !== uid || value.workspaceId !== workspaceId) {
      throw new ServiceUnavailableException('Your saved place could not be confirmed.');
    }
    if (typeof value.nodeId !== 'string' || !/^[A-Za-z0-9_:.~-]{1,600}$/.test(value.nodeId) ||
        typeof value.releaseId !== 'string' || !value.releaseId || typeof value.startedAt !== 'string' || typeof value.updatedAt !== 'string' ||
        !Number.isFinite(Date.parse(value.startedAt)) || !Number.isFinite(Date.parse(value.updatedAt)) ||
        (value.revision !== undefined && (!Number.isSafeInteger(value.revision) || value.revision < 1))) return null;
    return { version: 1, uid, workspaceId, nodeId: value.nodeId as string, releaseId: value.releaseId as string,
      startedAt: value.startedAt as string, updatedAt: value.updatedAt as string,
      ...(value.revision === undefined ? {} : { revision: value.revision as number }) };
  }
  private savedPlace(value: any, uid: string, workspaceId: string) {
    const saved = this.storedPlace(value, uid, workspaceId);
    if (!saved) throw unconfirmedReading();
    return saved;
  }
  private placeView(saved: { nodeId: string; startedAt: string; updatedAt: string }, view: { node: any; trail: any[] }) {
    // Titles and ancestry always come from the current published release; only
    // the opaque node reference is stored with the account.
    return { nodeId: saved.nodeId, kind: view.node.kind, title: view.node.title,
      trail: view.trail.map(item => ({ id: item.id, title: item.title })), startedAt: saved.startedAt, updatedAt: saved.updatedAt };
  }

  private previousPlaces(value: unknown, uid: string, workspaceId: string, currentNodeId: string | undefined): ReadingReference[] {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > earlierReadingLimit) throw unconfirmedReading();
    // The current chapter must not also appear among its predecessors.
    const seen = new Set<string>(currentNodeId ? [currentNodeId] : []);
    return value.map(row => {
      const place = this.savedPlace({ version: 1, uid, workspaceId, ...row }, uid, workspaceId);
      if (seen.has(place.nodeId)) throw unconfirmedReading();
      seen.add(place.nodeId);
      return { nodeId: place.nodeId, releaseId: place.releaseId, startedAt: place.startedAt, updatedAt: place.updatedAt };
    });
  }

  private async publishedPrevious(uid: string, workspaceId: string, previous: ReadingReference[]) {
    if (!previous.length) return [];
    const { selection } = await this.context(uid);
    return this.store.withWorkspace(uid, workspaceId, async (tx, role) => {
      await this.personalWorkspace(tx, uid, workspaceId, role);
      const release = selection && await this.currentRelease(tx, selection);
      return release ? publishedReadingTitles(tx, release.id, previous) : [];
    });
  }

  /** Keep the command receipt even after the learner moves to another chapter. */
  async start(uid: string, workspaceId: string, nodeId: string, command?: { commandId: string; expectedRevision: number }) {
    const view = await this.node(uid, workspaceId, nodeId);
    if (!['chapter', 'topic', 'concept'].includes(view.node.kind)) throw new BadRequestException('Start learning from a chapter or topic.');
    const ref = this.progressDocument(uid, workspaceId);
    const receiptRef = command && ref.firestore.collection(`${accountPath(uid)}/learningCommands`).doc(command.commandId);
    const { saved, committedAt, replayed } = await ref.firestore.runTransaction(async tx => {
      if (receiptRef) {
        const receipt = (await tx.get(receiptRef)).data();
        if (receipt) {
          if (receipt.kind !== 'curriculum-place' || receipt.uid !== uid || receipt.workspaceId !== workspaceId ||
              receipt.nodeId !== nodeId || receipt.expectedRevision !== command.expectedRevision) {
            throw new ConflictException('This reading place command has different content.');
          }
          // A corrupt command receipt says nothing about the current bookmark.
          const saved = this.storedPlace(receipt.place, uid, workspaceId);
          if (!saved?.revision || saved.nodeId !== nodeId || typeof receipt.committedAt !== 'string' ||
              !Number.isFinite(Date.parse(receipt.committedAt))) throw new ServiceUnavailableException('Your saved place could not be confirmed.');
          return { saved, committedAt: receipt.committedAt, replayed: true };
        }
      }
      const current = await tx.get(ref);
      const at = (current.readTime?.toDate() ?? new Date()).toISOString();
      const existing = current.exists ? this.savedPlace(current.data(), uid, workspaceId) : null;
      const revision = existing?.revision ?? 0;
      const same = existing?.nodeId === nodeId && existing.releaseId === view.release.id;
      if (command ? command.expectedRevision !== revision : revision > 0 && !same) {
        throw new ConflictException({ message: 'Your reading place changed on another device.', currentRevision: revision });
      }
      const previous = this.previousPlaces(current.data()?.previousPlaces, uid, workspaceId, existing?.nodeId);
      const earlierVisit = previous.find(item => item.nodeId === nodeId && item.releaseId === view.release.id);
      const saved = same && (!command || revision > 0) ? existing : {
        version: 1, uid, workspaceId, nodeId, releaseId: view.release.id,
        startedAt: same ? existing.startedAt : earlierVisit?.startedAt ?? at, updatedAt: same ? existing.updatedAt : at,
        ...(command ? { revision: revision + 1 } : {}),
      };
      if (saved !== existing) {
        const history = existing ? [existing, ...previous] : previous;
        const previousPlaces = history.filter(item => item.nodeId !== nodeId && item.releaseId === view.release.id)
          .slice(0, earlierReadingLimit).map(({ nodeId, releaseId, startedAt, updatedAt }) => ({ nodeId, releaseId, startedAt, updatedAt }));
        tx.set(ref, { ...saved, ...(previousPlaces.length ? { previousPlaces } : {}) });
      }
      if (receiptRef) tx.set(receiptRef, { kind: 'curriculum-place', uid, workspaceId, nodeId, expectedRevision: command.expectedRevision,
        place: saved, committedAt: at });
      return { saved, committedAt: at, replayed: false };
    });
    await this.store.withWorkspace(uid, workspaceId, (tx, role) => this.personalWorkspace(tx, uid, workspaceId, role));
    return { version: 1, uid, workspaceId, progress: this.placeView(saved, view),
      ...(saved.revision ? { revision: saved.revision } : {}), ...(command ? { committedAt, replayed, commandId: command.commandId } : {}) };
  }

  async progress(uid: string, workspaceId: string, includeRecent = false) {
    // The workspace is authorized before anything stored for it is read.
    await this.store.withWorkspace(uid, workspaceId, async (tx, role) => { await this.personalWorkspace(tx, uid, workspaceId, role); });
    const stored = await this.progressDocument(uid, workspaceId).get();
    if (!stored.exists) return { version: 1, uid, workspaceId, progress: null, ...(includeRecent ? { previous: [] } : {}) };
    const saved = this.savedPlace(stored.data(), uid, workspaceId);
    const scope = { version: 1, uid, workspaceId, ...(saved.revision ? { revision: saved.revision } : {}) };
    let progress: ReturnType<PersonalCurriculumService['placeView']> | null = null;
    try {
      const view = await this.node(uid, workspaceId, saved.nodeId);
      if (view.release.id === saved.releaseId) progress = this.placeView(saved, view);
    }
    catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
    }
    if (!includeRecent) return { ...scope, progress };
    const previous = await this.publishedPrevious(uid, workspaceId, this.previousPlaces(stored.data()?.previousPlaces, uid, workspaceId, saved.nodeId));
    return { ...scope, progress, previous };
  }
}
