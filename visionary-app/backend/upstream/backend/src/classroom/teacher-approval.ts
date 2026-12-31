import { Prisma } from '@prisma/client';
import { classroomUnavailable } from './classroom-contract';
import type { ClassroomScope, ClassroomTx } from './classroom-database';

// Onboarding supplies the requested role only. The workspace runtime can
// read the decision window, never the reviewer's identity or the evidence.
const reviewed = (uid: Prisma.Sql, workspace: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM classroom_teacher_approvals approval
  WHERE approval.uid=${uid} AND approval.workspace_id=${workspace}
    AND approval.revoked_at IS NULL AND approval.approved_at<=clock_timestamp()
    AND approval.expires_at>clock_timestamp()
)`;

// Only the paired Windows portals have a self-service personal teaching space.
// Existing review decisions (including revocations) always take precedence.
// Both teacher requests and learner-side host predicates use this same rule.
export function teacherApproval(uid: Prisma.Sql, workspace: Prisma.Sql) {
  const decision = reviewed(uid, workspace);
  if (process.platform !== 'win32' || process.env.NODE_ENV !== 'development' ||
      process.env.VISIONARY_PAIRED_POSTGRES !== '1' || process.env.DATA_WORKSPACE_DATABASE_MODE !== 'worktree-postgres' ||
      !process.send || process.env.K_SERVICE || process.env.CLOUD_RUN_JOB) return decision;
  return Prisma.sql`(${decision} OR (
    current_database()='visionary_data_staging_app' AND inet_server_addr()='127.0.0.1'::inet AND inet_server_port()=5433
    AND EXISTS (SELECT 1 FROM workspaces teaching_space WHERE teaching_space.id=${workspace}
      AND teaching_space.uid=${uid} AND teaching_space."isPersonal")
    AND NOT EXISTS (SELECT 1 FROM classroom_teacher_approvals prior_review
      WHERE prior_review.uid=${uid} AND prior_review.workspace_id=${workspace})
  ))`;
}

export async function approvedTeacher(tx: ClassroomTx, scope: ClassroomScope) {
  const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT ${teacherApproval(Prisma.sql`${scope.uid}`, Prisma.sql`${scope.workspaceId}`)} AS allowed`;
  return row?.allowed === true;
}

export async function requireTeacherApproval(tx: ClassroomTx, scope: ClassroomScope) {
  if (!await approvedTeacher(tx, scope)) throw classroomUnavailable();
}
