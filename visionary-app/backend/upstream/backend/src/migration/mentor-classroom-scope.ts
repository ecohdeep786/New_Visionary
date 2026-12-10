import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { lockClassroomScopes, type ClassroomScope, type ClassroomTx } from '../classroom/classroom-database';
import { classHostAuthority, enrollmentAuthority } from '../classroom/classroom-scope';

export async function mentorClassroomMatches(tx: ClassroomTx, owner: ClassroomScope, classIds: readonly string[]) {
  if (!classIds.length) return [];
  const ids = Prisma.join(classIds.map(id => Prisma.sql`${id}::uuid`));
  return tx.$queryRaw<(ClassroomScope & { id: string; name: string })[]>`
    SELECT c.id,c.name,c.teacher_uid AS uid,c.workspace_id AS "workspaceId"
    FROM classrooms c JOIN classroom_enrollments e ON e.classroom_id=c.id
    WHERE c.id IN (${ids}) AND e.learner_uid=${owner.uid} AND e.learner_workspace_id=${owner.workspaceId}
      AND e.revoked_at IS NULL AND (${classHostAuthority}) AND (${enrollmentAuthority})
    ORDER BY c.id`;
}

export async function requireMentorClassrooms(tx: ClassroomTx, owner: ClassroomScope, classIds: readonly string[]) {
  const classrooms = await mentorClassroomMatches(tx, owner, classIds);
  if (classrooms.length !== classIds.length) {
    throw new ConflictException('A classroom match is no longer available. Your earlier evidence was kept on this device.');
  }
  return classrooms;
}

export async function lockMentorClassrooms(tx: ClassroomTx, owner: ClassroomScope, classIds: readonly string[]) {
  if (!classIds.length) return;
  const hosts = await requireMentorClassrooms(tx, owner, classIds);
  await lockClassroomScopes(tx, [owner, ...hosts]);
  await requireMentorClassrooms(tx, owner, classIds);
}
