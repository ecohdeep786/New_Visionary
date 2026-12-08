import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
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
type CurriculumPlaceCommand = { nodeId: string; commandId: string; expectedRevision: number; replaceUnconfirmed?: boolean };
type StoredPlace = { nodeId: string; releaseId: string; startedAt: string; updatedAt: string; revision: number };
const placeCommandKind = 'curriculum-place';
const unconfirmedPlace = () => new ServiceUnavailableException({
  code: 'curriculum_place_unconfirmed', message: 'Your saved place could not be confirmed.',
});

const limits = { subjects: 100, books: 50, chapters: 200, topics: 500, concepts: 1000, prerequisites: 100 };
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
  constructor(private readonly accounts: FirebaseProductService, private readonly store: ProductOverviewStore) {}

  private async context(uid: string) {
    const profile = await this.accounts.me(uid);
    if (!profile.onboarding_complete) throw new ForbiddenException('Finish account setup before opening a personal curriculum.');
    const selection = canonicalCurriculumSelection(profile);
    if (!selection) return { profile, selection: null };
    return { profile, selection: { ...selection, key: curriculumSelectionKey(selection) } as Selection };
  }

  private personalWorkspace(tx: Prisma.TransactionClient, uid: string, workspaceId: string, role: string | null) {
    if (!role) throw new ForbiddenException('This workspace is unavailable.');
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
      if (subject) return {
        version: 1, uid, workspaceId, status: 'ready', selection: publicSelection(selection), release: releaseSummary(release),
        trail: [child(subject, 'subject')], node: child(subject, 'subject', subject.books.length), source: sourceSummary(subject.source),
        children: bounded(subject.books, limits.books).map(book => child(book, 'book', book._count.chapters)),
      };
      const book = await tx.bookMaster.findFirst({ where: { id: nodeId, isActive: true, subject: { ...scope, isActive: true } }, include: {
        subject: { include: { source: true } },
        chapters: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], take: limits.chapters + 1, include: { _count: { select: { topics: { where: { status: 'active' } } } } } },
      } });
      if (book) return {
        version: 1, uid, workspaceId, status: 'ready', selection: publicSelection(selection), release: releaseSummary(release),
        trail: [child(book.subject, 'subject'), child(book, 'book')], node: child(book, 'book', book.chapters.length), source: sourceSummary(book.subject.source),
        children: bounded(book.chapters, limits.chapters).map(chapter => child(chapter, 'chapter', chapter._count.topics)),
      };
      const chapter = await tx.chapterMaster.findFirst({ where: { id: nodeId, isActive: true, book: { isActive: true, subject: { ...scope, isActive: true } } }, include: {
        book: { include: { subject: { include: { source: true } } } },
        topics: { where: { status: 'active' }, orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }], take: limits.topics + 1, include: { _count: { select: { subtopics: { where: { status: 'active' } } } } } },
      } });
      if (chapter) return {
        version: 1, uid, workspaceId, status: 'ready', selection: publicSelection(selection), release: releaseSummary(release),
        trail: [child(chapter.book.subject, 'subject'), child(chapter.book, 'book'), child(chapter, 'chapter')],
        node: child(chapter, 'chapter', chapter.topics.length), source: sourceSummary(chapter.book.subject.source),
        children: bounded(chapter.topics, limits.topics).map(topic => child(topic, 'topic', topic._count.subtopics)),
      };
      const topic = await tx.topicMaster.findFirst({ where: { id: nodeId, status: 'active', chapter: { isActive: true, book: { isActive: true, subject: { ...scope, isActive: true } } } }, include: {
        chapter: { include: { book: { include: { subject: { include: { source: true } } } } } },
        subtopics: { where: { status: 'active' }, orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }], take: limits.concepts + 1 },
      } });
      if (topic) return {
        version: 1, uid, workspaceId, status: 'ready', selection: publicSelection(selection), release: releaseSummary(release),
        trail: [child(topic.chapter.book.subject, 'subject'), child(topic.chapter.book, 'book'), child(topic.chapter, 'chapter'), child(topic, 'topic')],
        node: child(topic, 'topic', topic.subtopics.length), source: sourceSummary(topic.chapter.book.subject.source),
        children: bounded(topic.subtopics, limits.concepts).map(concept => child(concept, 'concept')),
      };
      const concept = await tx.subtopicMaster.findFirst({ where: { id: nodeId, status: 'active', topic: { status: 'active', chapter: { isActive: true, book: { isActive: true, subject: { ...scope, isActive: true } } } } }, include: {
        topic: { include: { chapter: { include: { book: { include: { subject: { include: { source: true } } } } } } } },
        prerequisites: {
          where: { prerequisite: { status: 'active', topic: { status: 'active', chapter: { isActive: true, book: { isActive: true, subject: { ...scope, isActive: true } } } } } },
          include: { prerequisite: true }, orderBy: { prerequisiteId: 'asc' }, take: limits.prerequisites + 1,
        },
      } });
      if (concept) return {
        version: 1, uid, workspaceId, status: 'ready', selection: publicSelection(selection), release: releaseSummary(release),
        trail: [child(concept.topic.chapter.book.subject, 'subject'), child(concept.topic.chapter.book, 'book'), child(concept.topic.chapter, 'chapter'), child(concept.topic, 'topic'), child(concept, 'concept')],
        node: child(concept, 'concept'), source: sourceSummary(concept.topic.chapter.book.subject.source),
        prerequisites: bounded(concept.prerequisites, limits.prerequisites).map(row => child(row.prerequisite, 'concept')), children: [],
      };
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
  /** A well-formed place for exactly this account and workspace, or null. */
  private storedPlace(value: any, uid: string, workspaceId: string): StoredPlace | null {
    if (!value || value.version !== 1 || value.uid !== uid || value.workspaceId !== workspaceId ||
        typeof value.nodeId !== 'string' || !/^[A-Za-z0-9_:.~-]{1,600}$/.test(value.nodeId) ||
        typeof value.releaseId !== 'string' || !Number.isFinite(Date.parse(value.startedAt)) || !Number.isFinite(Date.parse(value.updatedAt))) return null;
    // Documents written before place commands have one committed revision.
    const revision = value.revision === undefined ? 1 : value.revision;
    if (!Number.isSafeInteger(revision) || revision < 1) return null;
    const { nodeId, releaseId, startedAt, updatedAt } = value;
    return { nodeId, releaseId, startedAt, updatedAt, revision };
  }
  private savedPlace(value: any, uid: string, workspaceId: string) {
    const saved = this.storedPlace(value, uid, workspaceId);
    if (!saved) throw unconfirmedPlace();
    return saved;
  }
  private placeView(saved: StoredPlace, view: { node: any; trail: any[] }) {
    // Titles and ancestry always come from the current published release; only
    // the opaque node reference is stored with the account.
    return { nodeId: saved.nodeId, kind: view.node.kind, title: view.node.title,
      trail: view.trail.map(item => ({ id: item.id, title: item.title })), startedAt: saved.startedAt, updatedAt: saved.updatedAt };
  }

  /** A command and its place commit share the existing account transaction. */
  async start(uid: string, workspaceId: string, command: CurriculumPlaceCommand) {
    const { nodeId, commandId, expectedRevision, replaceUnconfirmed = false } = command;
    await this.authorizePersonalWorkspace(uid, workspaceId);
    const ref = this.progressDocument(uid, workspaceId);
    const receiptRef = ref.firestore.collection(`${accountPath(uid)}/learningCommands`).doc(commandId);
    const fingerprint = createHash('sha256').update(JSON.stringify([workspaceId, nodeId, expectedRevision, replaceUnconfirmed])).digest('hex');
    const at = new Date().toISOString();
    const commit = await ref.firestore.runTransaction(async tx => {
      const [current, previous] = await Promise.all([tx.get(ref), tx.get(receiptRef)]);
      if (previous.exists) {
        const record = previous.data();
        const saved = this.storedPlace(record?.receipt, uid, workspaceId);
        if (record?.uid !== uid || record.workspaceId !== workspaceId || record.kind !== placeCommandKind || record.commandId !== commandId ||
            record.fingerprint !== fingerprint || saved?.nodeId !== nodeId || !Number.isFinite(Date.parse(record.createdAt))) {
          throw new ConflictException({ code: 'command_conflict', message: 'This save was already used. Check your saved place before trying again.' });
        }
        return { saved, committedAt: record.createdAt, replayed: true };
      }
      const existing = current.exists ? this.storedPlace(current.data(), uid, workspaceId) : null;
      const revision = existing?.revision ?? 0;
      if (revision !== expectedRevision || replaceUnconfirmed && (!current.exists || existing)) {
        throw new ConflictException({
          code: 'revision_conflict', message: 'Your saved place changed on another device. Check the latest place before saving.',
          currentRevision: revision,
        });
      }
      if (current.exists && !existing && !replaceUnconfirmed) throw unconfirmedPlace();
      const view = await this.node(uid, workspaceId, nodeId);
      if (!['chapter', 'topic', 'concept'].includes(view.node.kind)) throw new BadRequestException('Start learning from a chapter or topic.');
      const same = existing?.nodeId === nodeId && existing.releaseId === view.release.id;
      const saved = same ? existing : { nodeId, releaseId: view.release.id, startedAt: at, updatedAt: at, revision: revision + 1 };
      const receipt = { version: 1, uid, workspaceId, ...saved };
      if (!same) tx.set(ref, receipt);
      tx.create(receiptRef, { uid, workspaceId, commandId, kind: placeCommandKind, fingerprint, receipt, createdAt: at });
      return { saved, committedAt: at, replayed: false };
    });
    const { revision, startedAt, updatedAt } = commit.saved;
    return { version: 1, uid, workspaceId, revision, committedAt: commit.committedAt,
      replayed: commit.replayed, progress: { nodeId, startedAt, updatedAt } };
  }

  private authorizePersonalWorkspace(uid: string, workspaceId: string) {
    // The workspace is authorized before anything stored for it is read.
    return this.store.withWorkspace(uid, workspaceId, (tx, role) => this.personalWorkspace(tx, uid, workspaceId, role));
  }

  async progress(uid: string, workspaceId: string) {
    await this.authorizePersonalWorkspace(uid, workspaceId);
    const stored = await this.progressDocument(uid, workspaceId).get();
    if (!stored.exists) return { version: 1, uid, workspaceId, revision: 0, progress: null };
    const saved = this.savedPlace(stored.data(), uid, workspaceId);
    try { return { version: 1, uid, workspaceId, revision: saved.revision, progress: this.placeView(saved, await this.node(uid, workspaceId, saved.nodeId)) }; }
    catch (error) {
      // A newer release may retire the saved node; there is then no saved place to offer.
      if (error instanceof NotFoundException) return { version: 1, uid, workspaceId, revision: saved.revision, progress: null };
      throw error;
    }
  }
}
