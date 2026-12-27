import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ClassroomActor, WrittenQuestion, WrittenResponse } from '../classroom/classroom-contract';
import { requireCurriculum } from '../classroom/classroom-curriculum';
import { lockClassroomScopes, type ClassroomScope, type ClassroomTx } from '../classroom/classroom-database';
import { assignmentVersion, classHostAuthority, releasedAudience, enrollmentAuthority, scopedAssignment, scopedSubmission } from '../classroom/classroom-scope';
import { orderedResponses, storeWrittenDraft } from '../classroom/classwork.service';
import { migrationDigest, type LegacyClassworkDraft } from './local-migration.contract';

type ClassworkTransferItem = { id: string; sourceId: string; fingerprint: string };
type AssignmentMatch = { id: string; classId: string; assignmentVersion: number; title: string };
type WrittenSource = Pick<AssignmentMatch, 'id' | 'classId' | 'title'> & {
  teacherUid: string; instructions: string; maxPoints: number; checks: WrittenQuestion[];
};
const changed = () => new ConflictException('This assignment or its saved draft changed. Your device response was kept.');
const learner = (owner: ClassroomScope): ClassroomActor => ({ ...owner, role: 'learner', name: 'Learner', photo: '' });
const pristine = Prisma.sql`d.revision=1 AND d.answer='' AND d.step='understand' AND d.editor_position IS NULL
  AND (w.responses IS NULL OR w.responses='[]'::jsonb)`;

const writtenFingerprint = ({ id, classId, teacherUid, title, instructions, maxPoints, checks }: WrittenSource) =>
  migrationDigest([id, classId, teacherUid, title, instructions, maxPoints, checks.map(check => [check.id, check.prompt])]);

function responseFingerprint(draft: Pick<LegacyClassworkDraft, 'id' | 'classId' | 'assignmentVersion'> & { answer: string | null; step: string | null },
  responses: WrittenResponse[] | null, writtenSourceFingerprint?: string) {
  return migrationDigest({ ...draft, ...(responses?.length && {
    writtenSourceFingerprint, responses: responses.map(({ questionId, text }) => ({ questionId, text })),
  }) });
}

export async function previewDeviceClasswork(tx: ClassroomTx, owner: ClassroomScope, ids: string[]) {
  const rows = await tx.$queryRaw<(AssignmentMatch & WrittenSource & {
    writable: boolean; answer: string | null; step: string | null; responses: WrittenResponse[] | null; priorFingerprint: string | null;
  })[]>`
    SELECT a.id, c.id AS "classId", v.version_no AS "assignmentVersion", v.title, c.teacher_uid AS "teacherUid",
      v.instructions,v.max_points AS "maxPoints",v.checks,
      (s.id IS NULL OR (s.assignment_version=a.current_version AND (${pristine}))) AS writable,
      d.answer,d.step,w.responses,
      (SELECT i.fingerprint FROM local_migration_items i JOIN local_migrations m ON m.id=i."migrationId"
        JOIN local_migration_batches b ON b."migrationId"=i."migrationId" AND b."batchIndex"=i."batchIndex"
        WHERE i.kind='classworkDrafts' AND i."sourceId"=a.id::text AND i."objectId"=s.id::text
          AND m.uid=${owner.uid} AND m."workspaceId"=${owner.workspaceId} AND b."appliedAt" IS NOT NULL LIMIT 1) AS "priorFingerprint"
    FROM assignments a JOIN classrooms c ON c.id=a.classroom_id
    JOIN classroom_enrollments e ON e.classroom_id=c.id AND e.learner_uid=${owner.uid}
      AND e.learner_workspace_id=${owner.workspaceId} AND e.revoked_at IS NULL
    LEFT JOIN submissions s ON s.assignment_id=a.id AND s.learner_uid=e.learner_uid
    LEFT JOIN classwork_drafts d ON d.submission_id=s.id
    LEFT JOIN classwork_response_drafts w ON w.submission_id=s.id AND w.assignment_version=s.assignment_version
    JOIN assignment_versions v ON v.assignment_id=a.id AND v.version_no=COALESCE(s.assignment_version,a.current_version)
    WHERE a.id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))}) AND a.current_version>0
      AND a.lifecycle_state='open' AND (${classHostAuthority}) AND (${enrollmentAuthority}) AND (${releasedAudience})
      AND (s.id IS NULL OR (s.learner_workspace_id=e.learner_workspace_id AND s.state='draft' AND s.current_revision=0))
    ORDER BY a.id`;
  return rows.flatMap(row => {
    const { id, classId, assignmentVersion, title, writable, answer, step, responses, priorFingerprint } = row;
    const source = row.checks.length ? writtenFingerprint(row) : undefined;
    if (!writable && (!priorFingerprint || responseFingerprint({ id, classId, assignmentVersion, answer, step }, responses, source) !== priorFingerprint)) return [];
    return [{ id, classId, assignmentVersion, title, ...(source && { writtenSourceFingerprint: source }),
      ...(!writable && { importedFingerprint: priorFingerprint }) }];
  });
}

export async function verifyDeviceClasswork(tx: ClassroomTx, owner: ClassroomScope, item: ClassworkTransferItem, completed: boolean) {
  const { classroom, submission } = await scopedSubmission(tx, learner(owner), item.id, false);
  if (submission.assignment_id !== item.sourceId) throw changed();
  if (completed) return;
  if (submission.state !== 'draft' || submission.current_revision !== 0) throw changed();
  const [draft] = await tx.$queryRaw<(Pick<LegacyClassworkDraft, 'answer' | 'step'> & { responses: WrittenResponse[] | null })[]>`
    SELECT d.answer,d.step,w.responses FROM classwork_drafts d LEFT JOIN classwork_response_drafts w
      ON w.submission_id=d.submission_id AND w.assignment_version=${submission.assignment_version}
    WHERE d.submission_id=${item.id}::uuid`;
  if (!draft) throw changed();
  const source = draft.responses?.length
    ? writtenFingerprint({ ...await assignmentVersion(tx, submission.assignment_id, submission.assignment_version),
      id: submission.assignment_id, classId: classroom.id, teacherUid: classroom.teacher_uid }) : undefined;
  if (responseFingerprint({ id: submission.assignment_id, classId: classroom.id,
    assignmentVersion: submission.assignment_version, answer: draft.answer, step: draft.step }, draft.responses, source) !== item.fingerprint) throw changed();
}

export async function verifyDeviceClassworkBatch(tx: ClassroomTx, owner: ClassroomScope, items: ClassworkTransferItem[],
  completed: boolean, additionalHosts: ClassroomScope[] = []) {
  if (!items.length && !additionalHosts.length) return;
  const hosts = items.length ? await tx.$queryRaw<ClassroomScope[]>`
    SELECT DISTINCT c.teacher_uid AS uid, c.workspace_id AS "workspaceId" FROM submissions s
    JOIN classrooms c ON c.id=s.classroom_id AND NOT c.archived
    WHERE s.id IN (${Prisma.join(items.map(item => Prisma.sql`${item.id}::uuid`))})
      AND s.learner_uid=${owner.uid} AND s.learner_workspace_id=${owner.workspaceId}` : [];
  // Match the Classroom lock order even when the transfer spans several teachers.
  await lockClassroomScopes(tx, [owner, ...hosts, ...additionalHosts]);
  for (const item of items) await verifyDeviceClasswork(tx, owner, item, completed);
}

export async function importDeviceClasswork(tx: ClassroomTx, owner: ClassroomScope, item: ClassworkTransferItem, response: LegacyClassworkDraft) {
  const { classroom, assignment } = await scopedAssignment(tx, learner(owner), response.id, true);
  if (classroom.id !== response.classId) throw changed();
  const [existing] = await tx.$queryRaw<{ id: string; eligible: boolean; imported: boolean }[]>`
    SELECT s.id, (s.learner_workspace_id=${owner.workspaceId} AND s.state='draft' AND s.current_revision=0
      AND s.assignment_version=${response.assignmentVersion} AND (${pristine})) AS eligible,
      EXISTS (SELECT 1 FROM local_migration_items i JOIN local_migrations m ON m.id=i."migrationId"
        JOIN local_migration_batches b ON b."migrationId"=i."migrationId" AND b."batchIndex"=i."batchIndex"
        WHERE i.kind='classworkDrafts' AND i."sourceId"=${response.id} AND i."objectId"=s.id::text
          AND m.uid=${owner.uid} AND m."workspaceId"=${owner.workspaceId} AND b."appliedAt" IS NOT NULL
          AND i.fingerprint=${item.fingerprint}) AS imported
    FROM submissions s LEFT JOIN classwork_drafts d ON d.submission_id=s.id
    LEFT JOIN classwork_response_drafts w ON w.submission_id=s.id AND w.assignment_version=s.assignment_version
    WHERE s.assignment_id=${response.id}::uuid AND s.learner_uid=${owner.uid}`;
  if (existing?.imported) {
    await verifyDeviceClasswork(tx, owner, { ...item, id: existing.id }, false);
    return existing.id;
  }
  if (assignment.current_version !== response.assignmentVersion || (existing && !existing.eligible)) throw changed();
  const version = await assignmentVersion(tx, response.id, response.assignmentVersion);
  await requireCurriculum(tx, version.curriculumReference, false);
  if ('responses' in response) {
    if (response.writtenSourceFingerprint !== writtenFingerprint({ ...version, id: response.id, classId: classroom.id, teacherUid: classroom.teacher_uid }) ||
        migrationDigest(orderedResponses(version.checks, response.responses)) !== migrationDigest(response.responses)) throw changed();
  }
  const id = existing?.id ?? item.id;
  if (existing) {
    // Invalidate any editor holding the empty draft's revision.
    await tx.$executeRaw`UPDATE classwork_drafts SET revision=revision+1,answer=${response.answer},step=${response.step},
      updated_at=clock_timestamp() WHERE submission_id=${id}::uuid`;
  } else {
    await tx.$executeRaw`INSERT INTO submissions(id,classroom_id,assignment_id,learner_uid,learner_workspace_id,assignment_version)
      VALUES (${id}::uuid,${response.classId}::uuid,${response.id}::uuid,${owner.uid},${owner.workspaceId},${response.assignmentVersion})`;
    await tx.$executeRaw`INSERT INTO classwork_drafts(submission_id,answer,step) VALUES (${id}::uuid,${response.answer},${response.step})`;
  }
  if ('responses' in response) await storeWrittenDraft(tx, { id, assignment_id: response.id }, response.assignmentVersion, response.responses);
  await verifyDeviceClasswork(tx, owner, { ...item, id }, false);
  return id;
}
