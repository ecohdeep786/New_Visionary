import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { classroomRevisionConflict, classroomUnavailable, type ClassroomActor, type learnerDirectoryQuery, type reviewQueueQuery,
  type teacherComments } from './classroom-contract';
import { ClassroomDatabase, lockClassroomScopes } from './classroom-database';
import { announcements, postAnnouncement, updateAnnouncement } from './classroom-announcements';
import type { changeAnnouncement, newAnnouncement } from './classroom-contract';
import { classroomPresence } from './classroom-studio';
import { classEnvelope, classRole, classroomCommand, enrollmentAuthority, scopedClassroom } from './classroom-scope';

const pageSize = 20;

type TeachingTotals = { classes: number; learners: number; assignments: number; pendingReviews: number };
type TeachingClass = Omit<TeachingTotals, 'classes'> & { classId: string; name: string; subject: string };

type LearnerRow = { device: string; enrollmentId: string; name: string; photo: string; classId: string; className: string; joinedAt: Date };
type QueueRow = {
  submissionId: string; assignmentId: string; enrollmentId: string; learnerName: string; learnerPhoto: string;
  title: string; revision: number; submittedAt: Date; hasDraft: boolean; state: 'submitted' | 'returned' | 'graded';
};

const activeEnrollment = Prisma.sql`e.status='active' AND e.revoked_at IS NULL AND (${enrollmentAuthority})`;

@Injectable()
export class ClassroomTeachingService {
  constructor(private readonly db: ClassroomDatabase) {}

  insights(actor: ClassroomActor, after: string | null) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      const owned = Prisma.sql`NOT c.archived AND c.workspace_id=${actor.workspaceId} AND c.teacher_uid=${actor.uid}`;
      const [boundary] = after ? await tx.$queryRaw<{ createdAt: string }[]>`
        SELECT c.created_at::text AS "createdAt" FROM classrooms c WHERE ${owned} AND c.id=${after}::uuid` : [];
      if (after && !boundary) throw classroomUnavailable();

      const [{ totals, items }] = await tx.$queryRaw<{ totals: TeachingTotals; items: TeachingClass[] }[]>`
        WITH owned_classes AS MATERIALIZED (
          SELECT c.id,c.name,c.subject,c.created_at FROM classrooms c WHERE ${owned}
        ), active_learners AS MATERIALIZED (
          SELECT e.classroom_id,e.learner_uid,e.learner_workspace_id
          FROM classroom_enrollments e JOIN owned_classes c ON c.id=e.classroom_id
          WHERE ${activeEnrollment}
        ), awaiting_review AS MATERIALIZED (
          SELECT s.classroom_id,s.id FROM submissions s
          JOIN active_learners e ON e.classroom_id=s.classroom_id AND e.learner_uid=s.learner_uid
            AND e.learner_workspace_id=s.learner_workspace_id
          JOIN submission_revisions r ON r.submission_id=s.id AND r.revision_no=s.current_revision
          WHERE s.state='submitted'
        ), class_page AS (
          SELECT c.id AS "classId",c.name,c.subject,c.created_at,
            (SELECT count(*)::int FROM active_learners e WHERE e.classroom_id=c.id) AS learners,
            (SELECT count(*)::int FROM assignments a WHERE a.classroom_id=c.id) AS assignments,
            (SELECT count(*)::int FROM awaiting_review r WHERE r.classroom_id=c.id) AS "pendingReviews"
          FROM owned_classes c
          ${boundary ? Prisma.sql`WHERE (c.created_at,c.id)<(${boundary.createdAt}::timestamptz,${after}::uuid)` : Prisma.empty}
          ORDER BY c.created_at DESC,c.id DESC LIMIT ${pageSize + 1}
        )
        SELECT jsonb_build_object(
          'classes',(SELECT count(*)::int FROM owned_classes),
          'learners',(SELECT count(DISTINCT learner_uid)::int FROM active_learners),
          'assignments',(SELECT count(*)::int FROM assignments a JOIN owned_classes c ON c.id=a.classroom_id),
          'pendingReviews',(SELECT count(*)::int FROM awaiting_review)
        ) AS totals, COALESCE((SELECT jsonb_agg(to_jsonb(p) - 'created_at' ORDER BY p.created_at DESC,p."classId" DESC)
          FROM class_page p),'[]'::jsonb) AS items`;
      return { ...classEnvelope(actor), totals, items: items.slice(0, pageSize),
        nextAfter: items.length > pageSize ? items[pageSize - 1].classId : null };
    });
  }

  learners(actor: ClassroomActor, input: ReturnType<typeof learnerDirectoryQuery>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      const classroom = input.classId ? await scopedClassroom(tx, actor, input.classId, false) : null;
      if (!classroom) await lockClassroomScopes(tx, [actor]);
      const pattern = '%' + input.query.replace(/[\\%_]/g, token => '\\' + token) + '%';
      const scope = Prisma.sql`
        FROM classrooms c JOIN classroom_enrollments e ON e.classroom_id=c.id
        WHERE NOT c.archived AND c.workspace_id=${actor.workspaceId} AND c.teacher_uid=${actor.uid} AND (${activeEnrollment})
          ${classroom ? Prisma.sql`AND c.id=${classroom.id}::uuid` : Prisma.empty}
          ${input.query ? Prisma.sql`AND e.learner_name ILIKE ${pattern}` : Prisma.empty}`;
      const [cursor] = input.after ? await tx.$queryRaw<{ name: string }[]>`
        SELECT lower(e.learner_name) AS name ${scope} AND e.id=${input.after}::uuid` : [];
      if (input.after && !cursor) throw classroomUnavailable();
      const rows = await tx.$queryRaw<LearnerRow[]>`
        SELECT e.id AS "enrollmentId",e.learner_name AS name,e.learner_photo AS photo,e.device,c.id AS "classId",c.name AS "className",e.joined_at AS "joinedAt"
        ${scope}
        ${cursor ? Prisma.sql`AND (lower(e.learner_name),e.id)>(${cursor.name},${input.after}::uuid)` : Prisma.empty}
        ORDER BY lower(e.learner_name),e.id LIMIT ${pageSize + 1}`;
      return { ...classEnvelope(actor), classId: input.classId, className: classroom?.name ?? null, query: input.query,
        items: rows.slice(0, pageSize).map(row => ({ ...row, online: classroomPresence(row.classId,row.enrollmentId), joinedAt: row.joinedAt.toISOString() })),
        nextAfter: rows.length > pageSize ? rows[pageSize - 1].enrollmentId : null };
    });
  }

  announcements(actor: ClassroomActor, classId: string, after: string | null) {
    return this.db.transaction(tx => announcements(tx, actor, classId, after));
  }

  post(actor: ClassroomActor, classId: string, input: ReturnType<typeof newAnnouncement>) {
    return this.db.transaction(tx => postAnnouncement(tx, actor, classId, input));
  }

  changePost(actor: ClassroomActor, classId: string, id: string, input: ReturnType<typeof changeAnnouncement>) {
    return this.db.transaction(tx => updateAnnouncement(tx, actor, classId, id, input));
  }

  comments(actor: ClassroomActor) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      const [bank] = await tx.$queryRaw<{ comments: string[]; revision: number }[]>`
        SELECT comments,revision FROM teacher_comment_banks
        WHERE workspace_id=${actor.workspaceId} AND uid=${actor.uid}`;
      return { ...classEnvelope(actor), ...(bank ?? { comments: [], revision: 0 }) };
    });
  }

  saveComments(actor: ClassroomActor, input: ReturnType<typeof teacherComments>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      return classroomCommand(tx, actor, 'save_comments', null, input, async () => {
        const [saved] = await tx.$queryRaw<{ revision: number }[]>`
          SELECT revision FROM teacher_comment_banks WHERE workspace_id=${actor.workspaceId} AND uid=${actor.uid} FOR UPDATE`;
        if ((saved?.revision ?? 0) !== input.expectedRevision) throw classroomRevisionConflict();
        const revision = input.expectedRevision + 1;
        await tx.$executeRaw`INSERT INTO teacher_comment_banks(workspace_id,uid,comments,revision)
          VALUES (${actor.workspaceId},${actor.uid},${JSON.stringify(input.comments)}::jsonb,${revision})
          ON CONFLICT (workspace_id,uid) DO UPDATE SET comments=excluded.comments,revision=excluded.revision`;
        return { id: input.commandId, revision };
      });
    });
  }

  reviewQueue(actor: ClassroomActor, classId: string, input: ReturnType<typeof reviewQueueQuery>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, false);
      const [learner] = input.learnerId ? await tx.$queryRaw<{ enrollmentId: string; name: string; photo: string }[]>`
        SELECT e.id AS "enrollmentId",e.learner_name AS name,e.learner_photo AS photo FROM classroom_enrollments e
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
          e.learner_photo AS "learnerPhoto",
          s.state,v.title,s.current_revision AS revision,r.submitted_at AS "submittedAt",(d.revision IS NOT NULL) AS "hasDraft"
        FROM submissions s ${enrollment}
        JOIN submission_revisions r ON r.submission_id=s.id AND r.revision_no=s.current_revision
        JOIN assignment_versions v ON v.assignment_id=s.assignment_id AND v.version_no=r.assignment_version
        LEFT JOIN submission_review_drafts d ON d.submission_id=s.id AND d.submission_revision=s.current_revision
        WHERE ${scope} AND ${input.reviewed ? Prisma.sql`s.state IN ('returned','graded')` : Prisma.sql`s.state='submitted'`}
        ${cursor ? Prisma.sql`AND (r.submitted_at,s.id)>(${cursor.submittedAt}::timestamptz,${input.after!.submissionId}::uuid)` : Prisma.empty}
        ORDER BY r.submitted_at,s.id LIMIT ${pageSize + 1}`;
      const last = rows[pageSize - 1];
      return { ...classEnvelope(actor), classId, reviewed: input.reviewed, learner: learner ?? null, assignment: assignment ?? null,
        items: rows.slice(0, pageSize).map(row => ({ ...row, submittedAt: row.submittedAt.toISOString() })),
        nextAfter: rows.length > pageSize ? last.submissionId + '.' + last.revision : null };
    });
  }
}
