import { Prisma } from '@prisma/client';
import { assignedCurriculum } from '../classroom/classroom-curriculum';
import { classHostAuthority, enrollmentAuthority, releasedForEnrollment } from '../classroom/classroom-scope';
import type { CurriculumReference } from '../classroom/classroom-contract';

type Actor = { uid: string; workspaceId: string };
type Source = { classId: string; assignmentId: string; assignmentVersion: number; activeVersion: number;
  title: string; curriculumReference: CurriculumReference | null };

function versionScope(actor: Actor, submission: Prisma.Sql, revision: Prisma.Sql, workspace = Prisma.sql`${actor.workspaceId}`) {
  return Prisma.sql`FROM submissions s
    JOIN classrooms c ON c.id=s.classroom_id
    JOIN assignments a ON a.id=s.assignment_id AND a.classroom_id=c.id
    JOIN classroom_enrollments e ON e.classroom_id=s.classroom_id AND e.learner_uid=s.learner_uid
      AND e.learner_workspace_id=s.learner_workspace_id
    JOIN assignment_versions v ON v.assignment_id=s.assignment_id AND v.version_no::text=${revision}
      AND v.version_no<=s.assignment_version
    WHERE s.id=${submission}
      AND s.learner_uid=${actor.uid} AND s.learner_workspace_id=${workspace}
      AND (${releasedForEnrollment}) AND ${classHostAuthority} AND ${enrollmentAuthority}`;
}

// Used by both Guide discovery and Home. Invalidated class links cannot become continuation targets.
export function visibleGuideContext(actor: Actor, classroomEnabled: boolean, activeVersionOnly = false, workspace?: Prisma.Sql) {
  const otherContext = Prisma.sql`g."contextKind" IS DISTINCT FROM 'classwork'`;
  if (!classroomEnabled) return otherContext;
  const submission = Prisma.sql`CASE WHEN g."contextKind"='classwork' THEN g."contextId"::uuid END`;
  return Prisma.sql`(${otherContext} OR EXISTS (SELECT 1
    ${versionScope(actor, submission, Prisma.sql`g."sourceRevision"`, workspace)}
    ${activeVersionOnly ? Prisma.sql`AND a.lifecycle_state='open' AND v.version_no=s.assignment_version` : Prisma.empty}))`;
}

export async function classworkGuideContext(tx: Prisma.TransactionClient, actor: Actor, id: string, sourceRevision: string) {
  const [source] = await tx.$queryRaw<Source[]>`
    SELECT s.classroom_id AS "classId", s.assignment_id AS "assignmentId", v.version_no AS "assignmentVersion",
      s.assignment_version AS "activeVersion", v.title, v.curriculum_link AS "curriculumReference"
    ${versionScope(actor, Prisma.sql`${id}::uuid`, Prisma.sql`${sourceRevision}`)}`;
  if (!source) return null;
  const { activeVersion, curriculumReference, ...published } = source;
  const curriculum = await assignedCurriculum(tx, curriculumReference);
  return { state: 'ready' as const, kind: 'classwork' as const, id, sourceRevision, ...published,
    historical: published.assignmentVersion !== activeVersion,
    curriculum: curriculum?.status === 'ready' ? { status: 'ready' as const, title: curriculum.topic.title } : curriculum && { status: 'unavailable' as const } };
}
