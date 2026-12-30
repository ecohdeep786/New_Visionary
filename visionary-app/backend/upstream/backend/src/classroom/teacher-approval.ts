import { Prisma } from '@prisma/client';
import { classroomUnavailable } from './classroom-contract';
import type { ClassroomScope, ClassroomTx } from './classroom-database';

// Onboarding supplies the requested role only. The workspace runtime can
// read the decision window, never the reviewer's identity or the evidence.
export const teacherApproval = (uid: Prisma.Sql, workspace: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM classroom_teacher_approvals approval
  WHERE approval.uid=${uid} AND approval.workspace_id=${workspace}
    AND approval.revoked_at IS NULL AND approval.approved_at<=clock_timestamp()
    AND approval.expires_at>clock_timestamp()
)`;

export async function approvedTeacher(tx: ClassroomTx, scope: ClassroomScope) {
  const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT ${teacherApproval(Prisma.sql`${scope.uid}`, Prisma.sql`${scope.workspaceId}`)} AS allowed`;
  return row?.allowed === true;
}

export async function requireTeacherApproval(tx: ClassroomTx, scope: ClassroomScope) {
  if (!await approvedTeacher(tx, scope)) throw classroomUnavailable();
}
