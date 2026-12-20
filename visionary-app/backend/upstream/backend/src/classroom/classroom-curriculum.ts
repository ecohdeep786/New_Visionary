import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { classroomConflict, classroomUnavailable, type classroomCurriculumQuery, type ClassroomActor, type CurriculumReference } from './classroom-contract';
import { ClassroomDatabase, lockClassroomScopes, type ClassroomTx } from './classroom-database';
import { assignmentVersion, classEnvelope, classRole, scopedClassroom, visibleAssignment } from './classroom-scope';

type ReleaseRow = {
  releaseId: string; kind: string; academicYear: string; revision: number; medium: string;
  board: string | null; grade: string | null; exam: string | null; state: string | null;
};
type TopicRow = {
  topicId: string; point: string; title: string; chapterId: string; chapter: string; section: string | null;
  bookId: string; book: string; subjectId: string; subject: string;
};
type SourceRow = { sourceId: string; provider: string; sourceKind: string; officialUrl: string; sourceVersion: string; verifiedOn: Date; sha256: string };

const releases = Prisma.sql`
  FROM curriculum_releases r
  LEFT JOIN board_master board ON board.id=r."boardId"
  LEFT JOIN grade_master grade ON grade.id=r."gradeId"`;
const releaseFields = Prisma.sql`r.id AS "releaseId",r.kind,r."academicYear",r.revision,r.medium,
  board.name AS board,grade.name AS grade,r.exam,r.state`;
const subjectSource = Prisma.sql`JOIN curriculum_sources src ON src.id=s."sourceId"
    AND src.medium=r.medium AND src."officialUrl" LIKE 'https://%' AND btrim(src.provider)<>''
    AND btrim(src.version)<>''`;
const subjectTopics = Prisma.sql`
  ${subjectSource}
  JOIN book_master b ON b."subjectId"=s.id AND b."isActive"
  JOIN chapter_master c ON c."bookId"=b.id AND c."isActive"
  JOIN topic_master t ON t."chapterId"=c.id AND t.status='active'`;
const graph = Prisma.sql`JOIN subject_master s ON s."curriculumReleaseId"=r.id AND s."isActive" ${subjectTopics}`;
const topicFields = Prisma.sql`t.id AS "topicId",t."pointNumber" AS point,t.title,c.id AS "chapterId",c.name AS chapter,
  c."sourceSection" AS section,b.id AS "bookId",b.name AS book,s.id AS "subjectId",s.name AS subject`;
const firstPage = 20;

const releaseView = (r: ReleaseRow) => ({ id: r.releaseId, kind: r.kind, academicYear: r.academicYear, revision: r.revision,
  medium: r.medium, board: r.board, grade: r.grade, exam: r.exam, state: r.state });
const topicView = (t: TopicRow) => ({ id: t.topicId, point: t.point, title: t.title, subject: t.subject, book: t.book, chapter: t.chapter, section: t.section });

function verifiedAddress(value: string) {
  if (value.length > 2048 || /[\u0000-\u0020\u007f]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && Boolean(url.hostname);
  } catch { return false; }
}

export async function publishedCurriculumTopic(tx: ClassroomTx, releaseId: string, topicId: string, current: boolean) {
  const [row] = await tx.$queryRaw<(ReleaseRow & TopicRow & SourceRow & { manifestDigest: string })[]>`
    SELECT ${releaseFields},${topicFields},r."manifestDigest",src.id AS "sourceId",src.provider,src.kind AS "sourceKind",
      src."officialUrl",src.version AS "sourceVersion",src."verifiedOn",src.sha256
    ${releases} ${graph}
    WHERE r.id=${releaseId} AND t.id=${topicId} AND r.status='published'
      ${current ? Prisma.sql`AND r."isCurrent"` : Prisma.empty}`;
  if (!row || !verifiedAddress(row.officialUrl)) return null;
  const topic = topicView(row);
  const release = releaseView(row);
  const source = { provider: row.provider, kind: row.sourceKind, officialUrl: row.officialUrl, version: row.sourceVersion,
    verifiedOn: row.verifiedOn.toISOString().slice(0, 10), sha256: row.sha256 };
  const digest = createHash('sha256').update(JSON.stringify([
    release, row.manifestDigest, row.subjectId, row.bookId, row.chapterId, topic, row.sourceId, source,
  ])).digest('hex');
  return { reference: { releaseId, topicId, digest }, release, topic, source };
}

export const sameCurriculumReference = (left: CurriculumReference | null, right: CurriculumReference | null) =>
  left === null || right === null ? left === right
    : left.releaseId === right.releaseId && left.topicId === right.topicId && left.digest === right.digest;

export async function assignedCurriculum(tx: ClassroomTx, reference: CurriculumReference | null) {
  if (!reference) return null;
  const loaded = await publishedCurriculumTopic(tx, reference.releaseId, reference.topicId, false);
  return loaded && sameCurriculumReference(reference, loaded.reference)
    ? { status: 'ready' as const, ...loaded } : { status: 'unavailable' as const, reference };
}

export async function versionWithCurriculum(tx: ClassroomTx, assignmentId: string, version: number) {
  const { curriculumReference, checks, ...published } = await assignmentVersion(tx, assignmentId, version);
  return { ...published, curriculum: await assignedCurriculum(tx, curriculumReference), ...(checks.length > 0 && { checks }) };
}

export async function requireCurriculum(tx: ClassroomTx, reference: CurriculumReference | null, current: boolean) {
  if (!reference) return;
  const topic = await publishedCurriculumTopic(tx, reference.releaseId, reference.topicId, current);
  if (!topic || !sameCurriculumReference(reference, topic.reference)) {
    throw classroomConflict('curriculum_source_changed', 'The attached curriculum changed. Open a published topic to attach it again.');
  }
}

export async function browsePublishedCurriculum(tx: ClassroomTx, input: ReturnType<typeof classroomCurriculumQuery>) {
  if (!input.releaseId) {
    const rows = await tx.$queryRaw<ReleaseRow[]>`
      SELECT ${releaseFields} ${releases}
      WHERE r.status='published' AND r."isCurrent"
        ${input.after ? Prisma.sql`AND r.id>${input.after}` : Prisma.empty}
        AND EXISTS(SELECT 1 FROM subject_master s ${subjectTopics} WHERE s."curriculumReleaseId"=r.id AND s."isActive")
      ORDER BY r.id LIMIT ${firstPage + 1}`;
    return { releases: rows.slice(0, firstPage).map(releaseView), topics: [], release: null, material: null,
      nextAfter: rows.length > firstPage ? rows[firstPage - 1].releaseId : null };
  }
  if (input.topicId) {
    const material = await publishedCurriculumTopic(tx, input.releaseId, input.topicId, true);
    if (!material) return null;
    return { releases: [], topics: [], release: material.release, material, nextAfter: null };
  }
  const [release] = await tx.$queryRaw<ReleaseRow[]>`
    SELECT ${releaseFields} ${releases}
    WHERE r.id=${input.releaseId} AND r.status='published' AND r."isCurrent"`;
  if (!release) return null;
  const pattern = '%' + input.query.replace(/[\\%_]/g, token => '\\' + token) + '%';
  const topics = await tx.$queryRaw<TopicRow[]>`
    SELECT ${topicFields} FROM curriculum_releases r ${graph}
    WHERE r.id=${input.releaseId} AND r.status='published' AND r."isCurrent"
      ${input.after ? Prisma.sql`AND t.id>${input.after}` : Prisma.empty}
      ${input.query ? Prisma.sql`AND (t.title ILIKE ${pattern} OR s.name ILIKE ${pattern}
        OR b.name ILIKE ${pattern} OR c.name ILIKE ${pattern})` : Prisma.empty}
    ORDER BY t.id LIMIT ${firstPage + 1}`;
  return { releases: [], topics: topics.slice(0, firstPage).map(topicView), release: releaseView(release),
    material: null, nextAfter: topics.length > firstPage ? topics[firstPage - 1].topicId : null };
}

@Injectable()
export class ClassroomCurriculumService {
  constructor(private readonly db: ClassroomDatabase) {}

  browse(actor: ClassroomActor, input: ReturnType<typeof classroomCurriculumQuery>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      const catalogue = await browsePublishedCurriculum(tx, input);
      if (!catalogue) throw classroomUnavailable();
      return { ...classEnvelope(actor), ...input, ...catalogue };
    });
  }

  resources(actor: ClassroomActor, classId: string, after: string | null) {
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, false);
      const learner = actor.role === 'learner';
      const rows = await tx.$queryRaw<{ assignmentId: string; submissionId: string | null; version: number; title: string; reference: CurriculumReference }[]>`
        SELECT a.id AS "assignmentId",v.version_no AS version,v.title,v.curriculum_link AS reference,
          ${learner ? Prisma.sql`s.id` : Prisma.sql`NULL::uuid`} AS "submissionId"
        FROM assignments a
        ${learner ? Prisma.sql`LEFT JOIN submissions s ON s.assignment_id=a.id AND s.learner_uid=${actor.uid}
          AND s.learner_workspace_id=${actor.workspaceId}` : Prisma.empty}
        JOIN assignment_versions v ON v.assignment_id=a.id
          AND v.version_no=${learner ? Prisma.sql`coalesce(s.assignment_version,a.current_version)` : Prisma.sql`a.current_version`}
        WHERE a.classroom_id=${classId}::uuid AND v.curriculum_link IS NOT NULL
          ${learner ? Prisma.sql`AND ${visibleAssignment(actor)}` : Prisma.empty}
          ${after ? Prisma.sql`AND a.id>${after}::uuid` : Prisma.empty}
        ORDER BY a.id LIMIT ${firstPage + 1}`;
      const materials = new Map<string, ReturnType<typeof assignedCurriculum>>();
      const items = await Promise.all(rows.slice(0, firstPage).map(async ({ reference, ...row }) => {
        if (!materials.has(reference.digest)) materials.set(reference.digest, assignedCurriculum(tx, reference));
        return { ...row, curriculum: await materials.get(reference.digest)! };
      }));
      return { ...classEnvelope(actor), classId, items, nextAfter: rows.length > firstPage ? rows[firstPage - 1].assignmentId : null };
    });
  }
}
