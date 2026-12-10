import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { lockClassroomScopes, type ClassroomScope, type ClassroomTx } from '../classroom/classroom-database';
import { classHostAuthority, enrollmentAuthority } from '../classroom/classroom-scope';
import type { StagePromotionReference } from './stage-transfer.contract';
import type { DeviceLessonClassroom } from './local-migration.contract';

type ClassroomMatch = ClassroomScope & { id: string; name: string; subject: string; organization: boolean };

export async function deviceClassroomMatches(tx: ClassroomTx, owner: ClassroomScope, classIds: readonly string[]) {
  if (!classIds.length) return [];
  const ids = Prisma.join([...new Set(classIds)].map(id => Prisma.sql`${id}::uuid`));
  return tx.$queryRaw<ClassroomMatch[]>`
    SELECT c.id,c.name,c.subject,c.teacher_uid AS uid,c.workspace_id AS "workspaceId",NOT w."isPersonal" AS organization
    FROM classrooms c JOIN classroom_enrollments e ON e.classroom_id=c.id
    JOIN workspaces w ON w.id=c.workspace_id
    WHERE c.id IN (${ids}) AND e.learner_uid=${owner.uid} AND e.learner_workspace_id=${owner.workspaceId}
      AND e.revoked_at IS NULL AND (${classHostAuthority}) AND (${enrollmentAuthority})
    ORDER BY c.id`;
}

export function matchStageClassrooms(classrooms: readonly ClassroomMatch[], references: readonly StagePromotionReference[]) {
  const classes = new Map(classrooms.map(row => [row.id, row]));
  return references.flatMap(({ id, promotion }) => {
    const classroom = classes.get(promotion.classId);
    return classroom && classroom.uid === promotion.teacherUid && classroom.organization === promotion.organization
      ? [{ sourceId: id, classId: classroom.id, name: classroom.name }] : [];
  });
}

export async function requireDeviceClassrooms(tx: ClassroomTx, owner: ClassroomScope, evidence: readonly string[],
  promotions: readonly StagePromotionReference[], lessons: readonly DeviceLessonClassroom[] = []) {
  const classIds = new Set([...evidence, ...promotions.map(row => row.promotion.classId), ...lessons.map(row => row.id)]);
  const classrooms = await deviceClassroomMatches(tx, owner, [...classIds]);
  if (classrooms.length !== classIds.size || matchStageClassrooms(classrooms, promotions).length !== promotions.length ||
      lessons.some(lesson => classrooms.find(row => row.id === lesson.id)?.subject !== lesson.subject)) {
    throw new ConflictException({ code: 'classroom_transfer_scope_changed',
      message: 'A classroom match is no longer available. Your earlier records were kept on this device.' });
  }
  return classrooms;
}

export async function lockDeviceClassrooms(tx: ClassroomTx, owner: ClassroomScope, evidence: readonly string[],
  promotions: readonly StagePromotionReference[], lessons: readonly DeviceLessonClassroom[] = []) {
  if (!evidence.length && !promotions.length && !lessons.length) return;
  const hosts = await requireDeviceClassrooms(tx, owner, evidence, promotions, lessons);
  await lockClassroomScopes(tx, [owner, ...hosts]);
  await requireDeviceClassrooms(tx, owner, evidence, promotions, lessons);
}

export async function confirmedLessonClassroom(tx: ClassroomTx, owner: ClassroomScope, sessionId: string,
  classroom: DeviceLessonClassroom, fingerprint: string) {
  const item = await tx.localMigrationItem.findFirst({
    where: { kind: 'learningUnits', objectId: sessionId, fingerprint,
      migration: { ...owner, completedAt: { not: null } }, batch: { appliedAt: { not: null } } },
    select: { objectId: true },
  });
  if (!item) return null;
  const [match] = await deviceClassroomMatches(tx, owner, [classroom.id]);
  return match?.subject === classroom.subject ? { id: match.id, name: match.name } : null;
}
