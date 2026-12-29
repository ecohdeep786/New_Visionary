import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ClassroomActor, ClassroomStep } from './classroom-contract';
import { ClassroomDatabase, lockClassroomScopes, type ClassroomTx } from './classroom-database';
import { latestPreparation } from './classroom-preparation.service';
import { approvedTeacher } from './teacher-approval';
import { classHostAuthority, enrollmentAuthority, releasedAudience } from './classroom-scope';

type ClassroomHomeKind = 'CLASSWORK' | 'CLASSROOM_PREPARATION' | 'CLASSROOM_REVIEW' | 'CLASSROOM_ASSIGNMENT';
type ClassroomHomeStep = ClassroomStep | 'prepare' | 'study';
type WorkRow = { classId: string; assignmentId: string; submissionId: string | null; workspaceId: string;
  title: string; classroomName: string; kind: ClassroomHomeKind; step: ClassroomHomeStep; updatedAt: Date;
  dueDate?: string | null; dueSoon?: boolean };

const viewerWorkspaces = (uid: string) => Prisma.sql`
  SELECT id FROM workspaces WHERE uid=${uid}
  UNION SELECT "workspaceId" FROM workspace_memberships WHERE uid=${uid} AND role IN ('ADMIN','MEMBER')`;
const today = Prisma.sql`(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date`;

function action(row: WorkRow, currentWorkspace: string) {
  const review = row.kind === 'CLASSROOM_REVIEW';
  const query = new URLSearchParams({ ...(review && { tab: 'review' }), assignment: row.assignmentId,
    ...(row.submissionId && { submission: row.submissionId }), step: row.step });
  return { kind: row.kind, activityId: row.submissionId ?? row.assignmentId, classId: row.classId,
    assignmentId: row.assignmentId, submissionId: row.submissionId, title: row.title, subtitle: row.classroomName,
    step: row.step, updatedAt: row.updatedAt.toISOString(),
    ...(row.dueDate && { dueDate: row.dueDate }),
    ...(row.dueSoon && { dueSoon: true }),
    ...(row.workspaceId === currentWorkspace ? {} : { targetWorkspaceId: row.workspaceId }),
    route: '/dashboard/class/' + row.classId + '?' + query };
}

async function learnerHome(tx: ClassroomTx, actor: ClassroomActor) {
  const { uid, workspaceId } = actor;
  const [recent] = await tx.$queryRaw<WorkRow[]>`
    SELECT s.classroom_id AS "classId",s.assignment_id AS "assignmentId",s.id AS "submissionId",
      e.learner_workspace_id AS "workspaceId",v.title,c.name AS "classroomName",'CLASSWORK' AS kind,
      CASE WHEN st.updated_at>d.updated_at THEN 'study' ELSE d.step END AS step,
      GREATEST(st.updated_at,d.updated_at) AS "updatedAt",to_char(v.due_date,'YYYY-MM-DD') AS "dueDate"
    FROM classroom_enrollments e
    JOIN classrooms c ON c.id=e.classroom_id AND NOT c.archived
    JOIN submissions s ON s.classroom_id=e.classroom_id AND s.learner_uid=e.learner_uid
      AND s.learner_workspace_id=e.learner_workspace_id
    JOIN assignments a ON a.id=s.assignment_id AND a.classroom_id=c.id
    JOIN assignment_versions v ON v.assignment_id=s.assignment_id AND v.version_no=s.assignment_version
    JOIN classwork_drafts d ON d.submission_id=s.id
    LEFT JOIN classwork_studies st ON st.submission_id=s.id AND st.assignment_version=s.assignment_version
    WHERE e.learner_uid=${uid} AND s.state IN ('draft','returned')
      AND e.learner_workspace_id IN (${viewerWorkspaces(uid)})
      AND a.lifecycle_state='open' AND (${releasedAudience})
      AND (${classHostAuthority}) AND (${enrollmentAuthority})
      AND NOT EXISTS (SELECT 1 FROM classroom_work_marks m WHERE m.enrollment_id=e.id AND m.assignment_id=s.assignment_id
        AND m.status='excused' AND s.current_revision=0)
    ORDER BY (e.learner_workspace_id=${workspaceId}) DESC,"updatedAt" DESC,s.id DESC LIMIT 1`;
  const assignments = await tx.$queryRaw<WorkRow[]>`
    SELECT c.id AS "classId",a.id AS "assignmentId",NULL::uuid AS "submissionId",e.learner_workspace_id AS "workspaceId",
      v.title,c.name AS "classroomName",'CLASSROOM_ASSIGNMENT' AS kind,'understand' AS step,v.published_at AS "updatedAt",
      to_char(v.due_date,'YYYY-MM-DD') AS "dueDate",coalesce(v.due_date BETWEEN ${today} AND ${today}+7,false) AS "dueSoon"
    FROM classroom_enrollments e
    JOIN classrooms c ON c.id=e.classroom_id AND NOT c.archived
    JOIN assignments a ON a.classroom_id=c.id
    JOIN assignment_versions v ON v.assignment_id=a.id AND v.version_no=a.current_version
    WHERE e.learner_uid=${uid} AND e.learner_workspace_id=${workspaceId} AND a.lifecycle_state='open'
      AND (${classHostAuthority}) AND (${releasedAudience})
      AND NOT EXISTS (SELECT 1 FROM classroom_work_marks m WHERE m.enrollment_id=e.id AND m.assignment_id=a.id AND m.status='excused')
      AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.assignment_id=a.id AND s.learner_uid=e.learner_uid)
    ORDER BY "dueSoon" DESC,CASE WHEN v.due_date BETWEEN ${today} AND ${today}+7 THEN v.due_date END,
      v.published_at DESC,a.id DESC LIMIT 4`;
  return { recent: recent ? action(recent, workspaceId) : null,
    queue: assignments.map(row => ({ ...action(row, workspaceId), queued: true })), teaching: null };
}

async function teacherHome(tx: ClassroomTx, actor: ClassroomActor) {
  const { uid, workspaceId } = actor;
  const [recent] = await tx.$queryRaw<WorkRow[]>`
    WITH owned_classes AS (
      SELECT c.id,c.name,c.workspace_id FROM classrooms c WHERE NOT c.archived AND c.teacher_uid=${uid}
        AND c.workspace_id IN (${viewerWorkspaces(uid)}) AND (${classHostAuthority})
    ), edits AS (
      SELECT c.id AS "classId",a.id AS "assignmentId",NULL::uuid AS "submissionId",c.workspace_id AS "workspaceId",
        a.title,c.name AS "classroomName",'CLASSROOM_PREPARATION' AS kind,'prepare' AS step,a.updated_at AS "updatedAt"
      FROM owned_classes c JOIN assignments a ON a.classroom_id=c.id
      LEFT JOIN assignment_versions v ON v.assignment_id=a.id AND v.version_no=a.current_version
      WHERE a.lifecycle_state='open' AND a.draft_revision IS DISTINCT FROM v.draft_revision
      UNION ALL
      SELECT c.id,s.assignment_id,s.id,c.workspace_id,v.title,c.name,'CLASSROOM_REVIEW','review',d.updated_at
      FROM owned_classes c JOIN submissions s ON s.classroom_id=c.id AND s.state='submitted'
      JOIN classroom_enrollments e ON e.classroom_id=c.id AND e.learner_uid=s.learner_uid
        AND e.learner_workspace_id=s.learner_workspace_id AND e.status='active' AND e.revoked_at IS NULL
      JOIN assignment_versions v ON v.assignment_id=s.assignment_id AND v.version_no=s.assignment_version
      JOIN submission_review_drafts d ON d.submission_id=s.id AND d.submission_revision=s.current_revision
      WHERE (${enrollmentAuthority})
    )
    SELECT * FROM edits ORDER BY ("workspaceId"=${workspaceId}) DESC,"updatedAt" DESC,"assignmentId" DESC,"submissionId" DESC LIMIT 1`;
  const pending = await tx.$queryRaw<(WorkRow & { pendingReviews: number })[]>`
    SELECT c.id AS "classId",s.assignment_id AS "assignmentId",s.id AS "submissionId",c.workspace_id AS "workspaceId",
      v.title,c.name AS "classroomName",'CLASSROOM_REVIEW' AS kind,'review' AS step,r.submitted_at AS "updatedAt",
      count(*) OVER ()::int AS "pendingReviews"
    FROM classrooms c JOIN submissions s ON s.classroom_id=c.id AND s.state='submitted'
    JOIN classroom_enrollments e ON e.classroom_id=c.id AND e.learner_uid=s.learner_uid
      AND e.learner_workspace_id=s.learner_workspace_id AND e.status='active' AND e.revoked_at IS NULL
    JOIN assignment_versions v ON v.assignment_id=s.assignment_id AND v.version_no=s.assignment_version
    JOIN submission_revisions r ON r.submission_id=s.id AND r.revision_no=s.current_revision
    WHERE NOT c.archived AND c.teacher_uid=${uid} AND c.workspace_id=${workspaceId} AND (${enrollmentAuthority})
    ORDER BY r.submitted_at ASC,s.id ASC LIMIT 5`;
  const [counts] = await tx.$queryRaw<{ activeClasses: number }[]>`
    SELECT count(*)::int AS "activeClasses" FROM classrooms WHERE NOT archived AND teacher_uid=${uid} AND workspace_id=${workspaceId}`;
  const preparation = await latestPreparation(tx, actor);
  const openPreparation = preparation && (!recent || recent.workspaceId !== workspaceId || preparation.updatedAt > recent.updatedAt);
  const next = openPreparation ? { kind: 'TEACHING_PREPARATION' as const, activityId: preparation.id, title: preparation.title,
    step: 'prepare', updatedAt: preparation.updatedAt.toISOString(), targetWorkspaceId: undefined,
    route: '/dashboard/prepare?' + new URLSearchParams({ lesson: preparation.id }) }
    : recent ? action(recent, workspaceId) : null;
  return { recent: next,
    queue: pending.map(row => ({ ...action(row, workspaceId), queued: true })),
    teaching: { activeClasses: counts.activeClasses, pendingReviews: pending[0]?.pendingReviews ?? 0 } };
}

@Injectable()
export class ClassroomHomeService {
  constructor(private readonly db: ClassroomDatabase) {}

  read(actor: ClassroomActor) {
    return this.db.transaction(async tx => {
      // Keep personal learning available when there is no teaching approval.
      await lockClassroomScopes(tx, [{ uid: actor.uid, workspaceId: actor.workspaceId }]);
      if (actor.role === 'teacher' && !await approvedTeacher(tx, actor)) return null;
      return actor.role === 'teacher' ? teacherHome(tx, actor) : learnerHome(tx, actor);
    });
  }
}
