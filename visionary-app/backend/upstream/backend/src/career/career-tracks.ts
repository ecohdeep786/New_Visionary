import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { careerEnvelope, careerUnavailable, type CareerActor, type CareerTrackPin, type trackQuery } from './career-contract';
import type { CareerTx } from './career-database';

const unavailableEdition = () => new ConflictException({
  code: 'career_track_changed', message: 'The published skill tracks changed. Choose from the current tracks.',
});

// Career and personal Learn both resolve the verified profile to the current published release.
async function currentEdition(tx: CareerTx, actor: CareerActor) {
  if (!actor.trackSelection) throw careerUnavailable();
  return tx.curriculumRelease.findFirst({
    where: { selectionKey: actor.trackSelection, kind: 'professional', status: 'published', isCurrent: true },
    select: { id: true, manifestDigest: true },
  });
}

const chapter = { isActive: true, topics: { some: { status: 'active' } } } satisfies Prisma.ChapterMasterWhereInput;
const book = { isActive: true, chapters: { some: chapter } } satisfies Prisma.BookMasterWhereInput;
const category = (releaseId: string) => ({ curriculumReleaseId: releaseId, isActive: true, sourceId: { not: null } });
const list = {
  select: { id: true, name: true },
  orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
} satisfies Pick<Prisma.SubjectMasterFindManyArgs, 'select' | 'orderBy'>;
const trackFields = {
  id: true, name: true, book: { select: { name: true, subject: { select: { name: true } } } },
} satisfies Prisma.ChapterMasterSelect;

function trackPin(row: Prisma.ChapterMasterGetPayload<{ select: typeof trackFields }>, edition: string): CareerTrackPin {
  return { id: row.id, edition, category: row.book.subject.name, subcategory: row.book.name, title: row.name };
}

function bounded<T>(rows: T[], limit: number) {
  if (rows.length > limit) throw new ServiceUnavailableException('The published skill tracks could not be checked.');
  return rows;
}

export async function readCareerTracks(tx: CareerTx, actor: CareerActor, query: ReturnType<typeof trackQuery>) {
  const release = await currentEdition(tx, actor);
  const edition = release?.manifestDigest ?? null;
  if (query.edition && query.edition !== edition) throw unavailableEdition();
  const envelope = { ...careerEnvelope(actor), edition, categoryId: query.categoryId, subcategoryId: query.subcategoryId };
  if (!release) return { ...envelope, items: [] };
  const subject = category(release.id);
  if (!query.categoryId) {
    const rows = await tx.subjectMaster.findMany({ ...list, where: { ...subject, books: { some: book } }, take: 101 });
    return { ...envelope, items: bounded(rows, 100) };
  }
  if (!query.subcategoryId) {
    const scoped = await tx.subjectMaster.findFirst({ where: { ...subject, id: query.categoryId }, select: { id: true } });
    if (!scoped) throw careerUnavailable();
    const rows = await tx.bookMaster.findMany({ ...list, where: { ...book, subjectId: scoped.id }, take: 51 });
    return { ...envelope, items: bounded(rows, 50) };
  }
  const scoped = await tx.bookMaster.findFirst({
    where: { id: query.subcategoryId, isActive: true, subject: { ...subject, id: query.categoryId } }, select: { id: true },
  });
  if (!scoped) throw careerUnavailable();
  const rows = await tx.chapterMaster.findMany({
    ...list, where: { ...chapter, bookId: scoped.id }, select: trackFields, take: 201,
  });
  return { ...envelope, items: bounded(rows, 200).map(row => trackPin(row, release.manifestDigest)) };
}

export async function confirmCareerTrack(tx: CareerTx, actor: CareerActor, pin: CareerTrackPin) {
  const release = await currentEdition(tx, actor);
  if (!release || pin.edition !== release.manifestDigest) throw unavailableEdition();
  const row = await tx.chapterMaster.findFirst({
    where: { ...chapter, id: pin.id, book: { isActive: true, subject: category(release.id) } }, select: trackFields,
  });
  if (!row || JSON.stringify(trackPin(row, release.manifestDigest)) !== JSON.stringify(pin)) throw careerUnavailable();
}
