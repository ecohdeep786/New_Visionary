import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { classroomUnavailable, type ClassroomActor, type learnerDirectoryQuery, type reviewQueueQuery } from './classroom-contract';
import { ClassroomDatabase, lockClassroomScopes } from './classroom-database';
import { classEnvelope, classRole, enrollmentAuthority, scopedClassroom } from './classroom-scope';

const pageSize = 20;

type LearnerRow = { enrollmentId: string; name: string; classId: string; className: string; joinedAt: Date };
type QueueRow = {
  submissionId: string; assignmentId: string; enrollmentId: string; learnerName: string;
  title: string; revision: number; submittedAt: Date; hasDraft: boolean;
};

const activeEnrollment = Prisma.sql`e.revoked_at IS NULL AND (${enrollmentAuthority})`;

@Injectable()
export class ClassroomTeachingService {
  constructor(private readonly db: ClassroomDatabase) {}

  learners(actor: ClassroomActor, input: ReturnType<typeof learnerDirectoryQuery>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      const classroom = input.classId ? await scopedClassroom(tx, actor, input.classId, false) : null;
      if (!classroom) await lockClassroomScopes(tx, [actor]);
      const pattern = '%' + input.query.replace(/[\\%_]/g, token => '\\' + token) + '%';
      const scope = Prisma.sql`
        FROM classrooms c JOIN classroom_enrollments e ON e.classroom_id=c.id
        WHERE c.workspace_id=${actor.workspaceId} AND c.teacher_uid=${actor.uid} AND (${activeEnrollment})
          ${classroom ? Prisma.sql`AND c.id=${classroom.id}::uuid` : Prisma.empty}
          ${input.query ? Prisma.sql`AND e.learner_name ILIKE ${pattern}` : Prisma.empty}`;
      const [cursor] = input.after ? await tx.$queryRaw<{ name: string }[]>`
        SELECT lower(e.learner_name) AS name ${scope} AND e.id=${input.after}::uuid` : [];
      if (input.after && !cursor) throw classroomUnavailable();
      const rows = await tx.$queryRaw<LearnerRow[]>`
        SELECT e.id AS "enrollmentId",e.learner_name AS name,c.id AS "classId",c.name AS "className",e.joined_at AS "joinedAt"
        ${scope}
        ${cursor ? Prisma.sql`AND (lower(e.learner_name),e.id)>(${cursor.name},${input.after}::uuid)` : Prisma.empty}
        ORDER BY lower(e.learner_name),e.id LIMIT ${pageSize + 1}`;
      return { ...classEnvelope(actor), classId: input.classId, className: classroom?.name ?? null, query: input.query,
        items: rows.slice(0, pageSize).map(row => ({ ...row, joinedAt: row.joinedAt.toISOString() })),
        nextAfter: rows.length > pageSize ? rows[pageSize - 1].enrollmentId : null };
    });
  }

  reviewQueue(actor: ClassroomActor, classId: string, input: ReturnType<typeof reviewQueueQuery>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, false);
      const [learner] = input.learnerId ? await tx.$queryRaw<{ enrollmentId: string; name: string }[]>`
        SELECT e.id AS "enrollmentId",e.learner_name AS name FROM classroom_enrollments e
        WHERE e.classroom_id=${classId}::uuid AND e.id=${input.learnerId}::uuid AND (${activeEnrollment})` : [];
      const [assignment] = input.assignmentId ? await tx.$queryRaw<{ assignmentId: string; title: string }[]>`
        SELECT a.id AS "assignmentId",v.title FROM assignments a
        JOIN assignment_versions v ON v.assignment_id=a.id AND v.version_no=a.current_version
        WHERE a.classroom_id=${classId}::uuid AND a.id=${input.assignmentId}::uuid` : [];
      if (input.learnerId && !learner || input.assignmentId && !assignment) throw classroomUnavailable();

      const enrollment = Prisma.sql`JOIN classroom_enrollments e ON e.classroom_id=s.classroom_id AND e.learner_uid=s.learner_uid
        AND e.learner_workspace_id=s.learner_workspace_id`;
      const scope = Prisma.sql`s.classroom_id=${classId}::uuid AND (${activeEnrollment})
        ${learner ? Prisma.sql`AND e.id=${learner.enrollmentId}::uuid` : Prisma.empty}
        ${assignment ? Prisma.sql`AND s.assignment_id=${assignment.assignmentId}::uuid` : Prisma.empty}`;
      const [cursor] = input.after ? await tx.$queryRaw<{ submittedAt: string }[]>`
        SELECT r.submitted_at::text AS "submittedAt" FROM submissions s ${enrollment}
        JOIN submission_revisions r ON r.submission_id=s.id AND r.revision_no=${input.after.revision}
        WHERE ${scope} AND s.id=${input.after.submissionId}::uuid` : [];
      if (input.after && !cursor) throw classroomUnavailable();
      const rows = await tx.$queryRaw<QueueRow[]>`
        SELECT s.id AS "submissionId",s.assignment_id AS "assignmentId",e.id AS "enrollmentId",e.learner_name AS "learnerName",
          v.title,s.current_revision AS revision,r.submitted_at AS "submittedAt",(d.revision IS NOT NULL) AS "hasDraft"
        FROM submissions s ${enrollment}
        JOIN submission_revisions r ON r.submission_id=s.id AND r.revision_no=s.current_revision
        JOIN assignment_versions v ON v.assignment_id=s.assignment_id AND v.version_no=r.assignment_version
        LEFT JOIN submission_review_drafts d ON d.submission_id=s.id AND d.submission_revision=s.current_revision
        WHERE ${scope} AND s.state='submitted'
        ${cursor ? Prisma.sql`AND (r.submitted_at,s.id)>(${cursor.submittedAt}::timestamptz,${input.after!.submissionId}::uuid)` : Prisma.empty}
        ORDER BY r.submitted_at,s.id LIMIT ${pageSize + 1}`;
      const last = rows[pageSize - 1];
      return { ...classEnvelope(actor), classId, learner: learner ?? null, assignment: assignment ?? null,
        items: rows.slice(0, pageSize).map(row => ({ ...row, submittedAt: row.submittedAt.toISOString() })),
        nextAfter: rows.length > pageSize ? last.submissionId + '.' + last.revision : null };
    });
  }
}
