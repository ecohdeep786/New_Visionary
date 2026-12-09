import { Prisma, PrismaClient } from '@prisma/client';
import { normalizeCurriculumBundle, CurriculumBundleError, curriculumDigest, curriculumReleaseVersionCompare } from '../src/learning/curriculum-bundle';
import { curriculumGradeName } from '../src/learning/curriculum-selection';

type Store = Prisma.TransactionClient | PrismaClient;

async function importRelease(tx: Store, release: any, now: Date, allowRollback: boolean) {
  const previous = await tx.curriculumRelease.findUnique({ where: { id: release.id } });
  if (previous && ![release.manifestDigest, release.legacyManifestDigest].includes(previous.manifestDigest)) {
    throw new CurriculumBundleError(`${release.id}: an immutable release cannot be rewritten; import a new revision.`);
  }
  const collision = await tx.curriculumRelease.findFirst({
    where: { selectionKey: release.selectionKey, academicYear: release.academicYear, revision: release.revision, id: { not: release.id } },
  });
  if (collision) throw new CurriculumBundleError(`${release.id}: another release owns this selection and revision.`);
  if (previous?.isCurrent && !release.current && !allowRollback) {
    throw new CurriculumBundleError(`${release.id}: demoting the current release requires an explicit rollback.`);
  }
  if (release.current && !previous?.isCurrent && !allowRollback) {
    const others = await tx.curriculumRelease.findMany({ where: { selectionKey: release.selectionKey, id: { not: release.id } }, select: { id: true, academicYear: true, revision: true } });
    if (others.some(other => curriculumReleaseVersionCompare(other, release) > 0)) {
      throw new CurriculumBundleError(`${release.id}: activating an older release requires an explicit rollback.`);
    }
  }

  const board = release.board ? await tx.boardMaster.upsert({
    where: { name: release.board }, update: { isActive: true }, create: { name: release.board, sortOrder: 100 },
  }) : null;
  const gradeName = release.classLevel ? curriculumGradeName(release.classLevel) : null;
  const grade = gradeName ? await tx.gradeMaster.upsert({
    where: { name: gradeName }, update: { isActive: true },
    create: { name: gradeName, sortOrder: Number.parseInt(gradeName, 10) },
  }) : null;

  if (release.current) {
    await tx.curriculumRelease.updateMany({ where: { selectionKey: release.selectionKey, id: { not: release.id } }, data: { isCurrent: false } });
  }
  const data = {
    selectionKey: release.selectionKey, kind: release.kind, academicYear: release.academicYear,
    revision: release.revision, medium: release.medium, exam: release.exam ?? null, state: release.state ?? null,
    status: release.status, isCurrent: release.current, manifestDigest: release.manifestDigest,
    publishedAt: release.status === 'published' ? previous?.publishedAt ?? now : null,
    boardId: board?.id ?? null, gradeId: grade?.id ?? null,
  };
  await tx.curriculumRelease.upsert({ where: { id: release.id }, update: data, create: { id: release.id, ...data } });

  for (const subject of release.subjects) {
    const sourceData = {
      provider: subject.source.provider, officialUrl: subject.source.officialUrl, kind: subject.source.kind,
      version: subject.source.version, medium: subject.source.medium,
      verifiedOn: new Date(`${subject.source.verifiedOn}T00:00:00.000Z`), sha256: subject.source.sha256,
    };
    const source = await tx.curriculumSource.upsert({
      where: { curriculum_sources_identity_key: {
        officialUrl: sourceData.officialUrl, sha256: sourceData.sha256, provider: sourceData.provider,
        kind: sourceData.kind, version: sourceData.version, medium: sourceData.medium, verifiedOn: sourceData.verifiedOn,
      } },
      update: {},
      create: { id: `source-${curriculumDigest({ ...sourceData, verifiedOn: sourceData.verifiedOn.toISOString().slice(0, 10) }).slice(0, 32)}`, ...sourceData },
    });
    const subjectData = {
      name: subject.name, gradeId: grade?.id ?? null, boardId: board?.id ?? null,
      sortOrder: subject.sortOrder, isActive: true, curriculumReleaseId: release.id, sourceId: source.id,
    };
    await tx.subjectMaster.upsert({ where: { id: subject.dbId }, update: subjectData, create: { id: subject.dbId, ...subjectData } });
    for (const book of subject.books) {
      await tx.bookMaster.upsert({
        where: { id: book.dbId }, update: { name: book.title, subjectId: subject.dbId, sortOrder: book.sortOrder, isActive: true },
        create: { id: book.dbId, name: book.title, subjectId: subject.dbId, sortOrder: book.sortOrder },
      });
      for (const chapter of book.chapters) {
        await tx.chapterMaster.upsert({
          where: { id: chapter.dbId },
          update: { name: chapter.title, bookId: book.dbId, sortOrder: chapter.sortOrder, sourceSection: chapter.sourceSection ?? null, isActive: true },
          create: { id: chapter.dbId, name: chapter.title, bookId: book.dbId, sortOrder: chapter.sortOrder, sourceSection: chapter.sourceSection ?? null },
        });
        for (const topic of chapter.topics) {
          await tx.topicMaster.upsert({
            where: { id: topic.dbId },
            update: { title: topic.title, chapterId: chapter.dbId, pointNumber: topic.pointNumber, sortOrder: topic.sortOrder, status: 'active' },
            create: { id: topic.dbId, title: topic.title, chapterId: chapter.dbId, pointNumber: topic.pointNumber, sortOrder: topic.sortOrder },
          });
          if (topic.study) {
            const key = { topicId: topic.dbId, releaseDigest: release.manifestDigest };
            const sourceDigest = subject.source.sha256;
            const contentDigest = curriculumDigest(topic.study);
            const saved = await tx.publishedTopicStudy.upsert({
              where: { topicId_releaseDigest: key }, update: {},
              create: { ...key, sourceDigest, contentDigest, content: topic.study },
            });
            if (saved.sourceDigest !== sourceDigest || saved.contentDigest !== contentDigest ||
                curriculumDigest(saved.content) !== contentDigest) {
              throw new CurriculumBundleError(`${release.id}: stored study content differs from its immutable release.`);
            }
          }
          for (const concept of topic.concepts) {
            await tx.subtopicMaster.upsert({
              where: { id: concept.dbId },
              update: { title: concept.title, topicId: topic.dbId, pointNumber: concept.pointNumber, sortOrder: concept.sortOrder, status: 'active' },
              create: { id: concept.dbId, title: concept.title, topicId: topic.dbId, pointNumber: concept.pointNumber, sortOrder: concept.sortOrder },
            });
          }
        }
      }
    }
  }

  const concepts = release.subjects.flatMap(subject => subject.books.flatMap(book => book.chapters.flatMap(chapter => chapter.topics.flatMap(topic => topic.concepts))));
  for (const concept of concepts) {
    for (const prerequisiteId of concept.prerequisiteIds) {
      await tx.conceptPrerequisite.upsert({
        where: { conceptId_prerequisiteId: { conceptId: concept.dbId, prerequisiteId } },
        update: {}, create: { conceptId: concept.dbId, prerequisiteId },
      });
    }
  }
  for (const rule of release.examRules) {
    const concept = await tx.subtopicMaster.findUnique({ where: { id: rule.conceptId }, select: { id: true } });
    if (!concept) throw new CurriculumBundleError(`${release.id}: exam mapping references unavailable concept ${rule.conceptId}.`);
    await tx.curriculumExamRule.upsert({
      where: { releaseId_conceptId: { releaseId: release.id, conceptId: rule.conceptId } },
      update: { disposition: rule.disposition, weightage: rule.weightage ?? null, sourceSection: rule.sourceSection ?? null },
      create: { releaseId: release.id, conceptId: rule.conceptId, disposition: rule.disposition,
        weightage: rule.weightage ?? null, sourceSection: rule.sourceSection ?? null },
    });
  }
  if (release.current) {
    await tx.curriculumPreparationRequest.updateMany({
      where: { selectionKey: release.selectionKey, status: 'open' },
      data: { status: 'ready', releaseId: release.id, resolvedAt: now },
    });
  }
}

export async function importCurriculumBundle(prisma: PrismaClient, input: unknown, options: { dryRun?: boolean; now?: Date; allowRollback?: boolean } = {}) {
  const now = options.now ?? new Date();
  const normalized = normalizeCurriculumBundle(input, now);
  if (options.dryRun) return { ...normalized, dryRun: true };
  await prisma.$transaction(async tx => {
    for (const release of normalized.releases) await importRelease(tx, release, now, options.allowRollback === true);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120_000, maxWait: 15_000 });
  return { ...normalized, dryRun: false };
}
