import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { classroomRevisionConflict, classroomUnavailable, type ClassroomActor, type gradebookPreference,
  type gradebookQuery } from './classroom-contract';
import { ClassroomDatabase, type ClassroomTx } from './classroom-database';
import { classEnvelope, classRole, classroomCommand, enrollmentAuthority, scopedClassroom, type SubmissionRow } from './classroom-scope';

type Preference = Pick<ReturnType<typeof gradebookPreference>, 'status' | 'assignmentId'> & { revision: number };

async function preference(tx: ClassroomTx, actor: ClassroomActor, classId: string): Promise<Preference> {
  const [row] = await tx.$queryRaw<Preference[]>`
    SELECT status,assignment_id AS "assignmentId",revision FROM classroom_gradebook_preferences
    WHERE classroom_id=${classId}::uuid AND workspace_id=${actor.workspaceId} AND uid=${actor.uid}`;
  return row ?? { status: 'all', assignmentId: null, revision: 0 };
}

async function assignmentLabel(tx: ClassroomTx, classId: string, assignmentId: string | null) {
  if (!assignmentId) return null;
  const [row] = await tx.$queryRaw<{ title: string }[]>`
    SELECT title FROM assignments WHERE classroom_id=${classId}::uuid AND id=${assignmentId}::uuid`;
  if (!row) throw classroomUnavailable();
  return row.title;
}

@Injectable()
export class ClassroomGradebookService {
  constructor(private readonly db: ClassroomDatabase) {}

  read(actor: ClassroomActor, classId: string, query: ReturnType<typeof gradebookQuery>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, false);
      const saved = await preference(tx, actor, classId);
      const { status, assignmentId } = query.explicit ? query : saved;
      const assignmentTitle = await assignmentLabel(tx, classId, assignmentId);
      const entries = await tx.$queryRaw<{ id: string; learner_name: string; title: string; state: SubmissionRow['state'];
        points: number | null; max_points: number; assignment_id: string; current_revision: number }[]>`
        SELECT s.id,s.assignment_id,e.learner_name,v.title,s.state,r.points,v.max_points,s.current_revision
        FROM submissions s JOIN classroom_enrollments e ON e.classroom_id=s.classroom_id AND e.learner_uid=s.learner_uid
          AND e.learner_workspace_id=s.learner_workspace_id AND e.revoked_at IS NULL
        JOIN assignment_versions v ON v.assignment_id=s.assignment_id AND v.version_no=s.assignment_version
        LEFT JOIN submission_reviews r ON r.submission_id=s.id AND r.submission_revision=s.current_revision
        WHERE s.classroom_id=${classId}::uuid AND s.current_revision>0 AND (${enrollmentAuthority})
          ${query.after ? Prisma.sql`AND s.id>${query.after}::uuid` : Prisma.empty}
          ${assignmentId ? Prisma.sql`AND s.assignment_id=${assignmentId}::uuid` : Prisma.empty}
          ${status === 'all' ? Prisma.empty : Prisma.sql`AND s.state=${status}`}
        ORDER BY s.id LIMIT 21`;
      return { ...classEnvelope(actor), classId, filters: { status, assignmentId, assignmentTitle }, preference: saved,
        items: entries.slice(0, 20).map(entry => ({
          submissionId: entry.id, assignmentId: entry.assignment_id, title: entry.title, learnerName: entry.learner_name,
          state: entry.state, points: entry.points, maxPoints: entry.max_points, revision: entry.current_revision,
        })), nextAfter: entries.length > 20 ? entries[19].id : null };
    });
  }

  save(actor: ClassroomActor, classId: string, input: ReturnType<typeof gradebookPreference>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, true);
      await assignmentLabel(tx, classId, input.assignmentId);
      return classroomCommand(tx, actor, 'gradebook_preference', classId, input, async () => {
        const current = await preference(tx, actor, classId);
        if (current.revision !== input.expectedRevision) throw classroomRevisionConflict();
        const revision = current.revision + 1;
        await tx.$executeRaw`
          INSERT INTO classroom_gradebook_preferences(classroom_id,workspace_id,uid,assignment_id,status,revision)
          VALUES (${classId}::uuid,${actor.workspaceId},${actor.uid},${input.assignmentId}::uuid,${input.status},${revision})
          ON CONFLICT(classroom_id,workspace_id,uid) DO UPDATE SET assignment_id=EXCLUDED.assignment_id,
            status=EXCLUDED.status,revision=EXCLUDED.revision,updated_at=clock_timestamp()`;
        return { id: classId, revision };
      });
    });
  }
}
