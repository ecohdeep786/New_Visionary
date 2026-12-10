import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { classroomConflict, classroomRevisionConflict, classroomUnavailable, completePracticeQuestions, completeRubric, type ClassroomActor,
  type createClassroom, type joinClassroom, type assignmentDraft, type assignmentPublish } from './classroom-contract';
import { ClassroomDatabase, lockClassroomScopes, type ClassroomTx } from './classroom-database';
import { assignedCurriculum, requireCurriculum, sameCurriculumReference, versionWithCurriculum } from './classroom-curriculum';
import { classEnvelope, classHostAuthority, classRole, classView, classroomCommand, enrollmentAuthority,
  lockClassroom, scopedAssignment, scopedClassroom, type ClassroomRow } from './classroom-scope';

const cursor = (id: string | null) => id ?? '00000000-0000-0000-0000-000000000000';
const pageSize = 20;

type AssignmentContent = Omit<ReturnType<typeof assignmentDraft>, 'commandId' | 'expectedRevision'>;

export async function insertAssignmentDraft(tx: ClassroomTx, classId: string, input: AssignmentContent) {
  await requireCurriculum(tx, input.curriculum ?? null, true);
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO assignments(id,classroom_id,title,instructions,max_points,practice_questions,curriculum_link,due_date,rubric,checks)
    VALUES (${id}::uuid,${classId}::uuid,${input.title},${input.instructions},${input.maxPoints},
      ${JSON.stringify(input.practice ?? [])}::jsonb,${input.curriculum ? JSON.stringify(input.curriculum) : null}::jsonb,
      ${input.dueDate ?? null}::date,${JSON.stringify(input.rubric ?? [])}::jsonb,${JSON.stringify(input.checks ?? [])}::jsonb)`;
  return { id, revision: 1 };
}

@Injectable()
export class ClassroomService {
  constructor(private readonly db: ClassroomDatabase) {}

  list(actor: ClassroomActor, after: string | null) {
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      const scope = actor.role === 'teacher'
        ? Prisma.sql`c.teacher_uid=${actor.uid} AND c.workspace_id=${actor.workspaceId}`
        : Prisma.sql`EXISTS (SELECT 1 FROM classroom_enrollments e WHERE e.classroom_id=c.id AND e.learner_uid=${actor.uid}
            AND e.learner_workspace_id=${actor.workspaceId} AND e.revoked_at IS NULL) AND (${classHostAuthority})`;
      const rows = await tx.$queryRaw<ClassroomRow[]>`SELECT c.* FROM classrooms c WHERE (${scope})
        AND c.id>${cursor(after)}::uuid ORDER BY c.id LIMIT ${pageSize + 1}`;
      return { ...classEnvelope(actor), items: rows.slice(0, pageSize).map(row => classView(actor, row)),
        nextAfter: rows.length > pageSize ? rows[pageSize - 1].id : null };
    });
  }

  create(actor: ClassroomActor, input: ReturnType<typeof createClassroom>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      return classroomCommand(tx, actor, 'create_class', null, input, async () => {
        const id = randomUUID();
        await tx.$executeRaw`INSERT INTO classrooms(id,workspace_id,teacher_uid,name,subject,join_code)
          VALUES (${id}::uuid,${actor.workspaceId},${actor.uid},${input.name},${input.subject},${randomUUID()}::uuid)`;
        return { id };
      });
    });
  }

  join(actor: ClassroomActor, input: ReturnType<typeof joinClassroom>) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const [candidate] = await tx.$queryRaw<ClassroomRow[]>`SELECT * FROM classrooms WHERE join_code=${input.code}::uuid`;
      const classroom = await lockClassroom(tx, actor, candidate, true);
      const [prior] = await tx.$queryRaw<{ learner_workspace_id: string; revoked_at: Date | null }[]>`
        SELECT learner_workspace_id,revoked_at FROM classroom_enrollments WHERE classroom_id=${classroom.id}::uuid AND learner_uid=${actor.uid}`;
      if (prior && (prior.revoked_at || prior.learner_workspace_id !== actor.workspaceId)) throw classroomUnavailable();
      return classroomCommand(tx, actor, 'join_class', classroom.id, input, async () => {
        if (!prior) await tx.$executeRaw`INSERT INTO classroom_enrollments(id,classroom_id,learner_uid,learner_workspace_id,learner_name)
          VALUES (${randomUUID()}::uuid,${classroom.id}::uuid,${actor.uid},${actor.workspaceId},${actor.name})`;
        return { id: classroom.id };
      });
    });
  }

  detail(actor: ClassroomActor, classId: string, after: string | null) {
    return this.db.transaction(async tx => {
      const classroom = await scopedClassroom(tx, actor, classId, false);
      const teacher = actor.role === 'teacher';
      const [roster] = teacher ? await tx.$queryRaw<{ count: number }[]>`
        SELECT count(*)::integer AS count FROM classroom_enrollments e
        WHERE e.classroom_id=${classId}::uuid AND e.revoked_at IS NULL AND (${enrollmentAuthority})` : [];
      const assignments = await tx.$queryRaw<{ id: string; title: string; current_version: number | null; draft_revision: number; published_draft: number | null;
        submission_id: string | null; state: string | null; due_date: string | null }[]>`
        SELECT a.id,${teacher ? Prisma.sql`a.title` : Prisma.sql`v.title`} AS title,v.version_no AS current_version,a.draft_revision,
          v.draft_revision AS published_draft,s.id AS submission_id,s.state,
          to_char(CASE WHEN v.version_no IS NULL THEN a.due_date ELSE v.due_date END,'YYYY-MM-DD') AS due_date
        FROM assignments a
        LEFT JOIN submissions s ON s.assignment_id=a.id AND s.learner_uid=${actor.uid} AND s.learner_workspace_id=${actor.workspaceId}
        LEFT JOIN assignment_versions v ON v.assignment_id=a.id
          AND v.version_no=${teacher ? Prisma.sql`a.current_version` : Prisma.sql`coalesce(s.assignment_version,a.current_version)`}
        WHERE a.classroom_id=${classId}::uuid AND a.id>${cursor(after)}::uuid
          ${teacher ? Prisma.empty : Prisma.sql`AND v.version_no IS NOT NULL`} ORDER BY a.id LIMIT ${pageSize + 1}`;
      return { ...classEnvelope(actor), classroom: classView(actor, classroom),
        ...(roster && { learnerCount: roster.count }),
        assignments: assignments.slice(0, pageSize).map(row => ({ assignmentId: row.id, title: row.title,
          version: row.current_version || null, dueDate: row.due_date, ...(teacher ? { draftChanged: row.draft_revision !== row.published_draft }
            : { submissionId: row.submission_id, state: row.state }) })),
        nextAfter: assignments.length > pageSize ? assignments[pageSize - 1].id : null };
    });
  }

  roster(actor: ClassroomActor, classId: string, after: string | null) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, false);
      const rows = await tx.$queryRaw<{ id: string; learner_name: string; joined_at: Date }[]>`
        SELECT e.id,e.learner_name,e.joined_at FROM classroom_enrollments e
        WHERE e.classroom_id=${classId}::uuid AND e.revoked_at IS NULL AND (${enrollmentAuthority})
          AND e.id>${cursor(after)}::uuid ORDER BY e.id LIMIT ${pageSize + 1}`;
      return { ...classEnvelope(actor), classId, items: rows.slice(0, pageSize).map(row => ({
        enrollmentId: row.id, name: row.learner_name, joinedAt: row.joined_at.toISOString() })),
      nextAfter: rows.length > pageSize ? rows[pageSize - 1].id : null };
    });
  }

  revoke(actor: ClassroomActor, classId: string, id: string, input: { commandId: string }) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, true);
      const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM classroom_enrollments
        WHERE classroom_id=${classId}::uuid AND id=${id}::uuid`;
      if (!row) throw classroomUnavailable();
      return classroomCommand(tx, actor, 'revoke_enrollment', id, input, async () => {
        await tx.$executeRaw`UPDATE classroom_enrollments SET revoked_at=clock_timestamp()
          WHERE classroom_id=${classId}::uuid AND id=${id}::uuid AND revoked_at IS NULL`;
        return { id, state: 'revoked' };
      });
    });
  }

  assignment(actor: ClassroomActor, id: string) {
    return this.db.transaction(async tx => {
      const { classroom, assignment } = await scopedAssignment(tx, actor, id, false);
      const [started] = actor.role === 'learner' ? await tx.$queryRaw<{ assignment_version: number }[]>`
        SELECT assignment_version FROM submissions WHERE assignment_id=${id}::uuid
          AND learner_uid=${actor.uid} AND learner_workspace_id=${actor.workspaceId}` : [];
      const version = started?.assignment_version ?? assignment.current_version;
      const published = version ? await versionWithCurriculum(tx, id, version) : null;
      return { ...classEnvelope(actor), classroom: classView(actor, classroom), assignmentId: id, published,
        ...(actor.role === 'teacher' && { draft: { title: assignment.title, instructions: assignment.instructions,
          maxPoints: assignment.max_points, revision: assignment.draft_revision, practice: assignment.practice_questions,
          dueDate: assignment.due_date, rubric: assignment.rubric,
          ...(assignment.checks.length > 0 && { checks: assignment.checks }),
          curriculum: await assignedCurriculum(tx, assignment.curriculum_link) } }) };
    });
  }

  createAssignment(actor: ClassroomActor, classId: string, input: ReturnType<typeof assignmentDraft>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, true);
      return classroomCommand(tx, actor, 'create_assignment', classId, input, () => insertAssignmentDraft(tx, classId, input));
    });
  }

  saveAssignment(actor: ClassroomActor, id: string, input: ReturnType<typeof assignmentDraft>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      const { assignment } = await scopedAssignment(tx, actor, id, true);
      return classroomCommand(tx, actor, 'save_assignment', id, input, async () => {
        if (assignment.draft_revision !== input.expectedRevision) throw classroomRevisionConflict();
        const curriculum = input.curriculum === undefined ? assignment.curriculum_link : input.curriculum;
        const dueDate = input.dueDate === undefined ? assignment.due_date : input.dueDate;
        if (!sameCurriculumReference(curriculum, assignment.curriculum_link)) await requireCurriculum(tx, curriculum, true);
        const [saved] = await tx.$queryRaw<{ draft_revision: number }[]>`
          UPDATE assignments SET title=${input.title},instructions=${input.instructions},max_points=${input.maxPoints},
            practice_questions=${JSON.stringify(input.practice ?? assignment.practice_questions)}::jsonb,
            curriculum_link=${curriculum ? JSON.stringify(curriculum) : null}::jsonb,
            due_date=${dueDate}::date,rubric=${JSON.stringify(input.rubric ?? assignment.rubric)}::jsonb,
            checks=${JSON.stringify(input.checks ?? assignment.checks)}::jsonb,
            draft_revision=draft_revision+1,updated_at=clock_timestamp() WHERE id=${id}::uuid RETURNING draft_revision`;
        return { id, revision: saved.draft_revision };
      });
    });
  }

  publish(actor: ClassroomActor, id: string, input: ReturnType<typeof assignmentPublish>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      const { assignment } = await scopedAssignment(tx, actor, id, true);
      return classroomCommand(tx, actor, 'publish_assignment', id, input, async () => {
        if (assignment.draft_revision !== input.expectedRevision) throw classroomRevisionConflict();
        if (!assignment.instructions.trim()) throw classroomConflict('assignment_incomplete', 'Add instructions before publishing.');
        if (!completePracticeQuestions(assignment.practice_questions)) {
          throw classroomConflict('practice_incomplete', 'Finish each rehearsal question before publishing.');
        }
        if (!completeRubric(assignment.rubric, assignment.max_points)) {
          throw classroomConflict('rubric_incomplete', 'Name each criterion and match the rubric points to the assignment total.');
        }
        if (assignment.checks.some(question => !question.prompt.trim())) {
          throw classroomConflict('written_questions_incomplete', 'Finish each written question before publishing.');
        }
        const [existing] = await tx.$queryRaw<{ version_no: number }[]>`SELECT version_no FROM assignment_versions
          WHERE assignment_id=${id}::uuid AND draft_revision=${input.expectedRevision}`;
        if (existing) return { id, assignmentVersion: existing.version_no };
        await requireCurriculum(tx, assignment.curriculum_link, false);
        const version = assignment.current_version + 1;
        await tx.$executeRaw`INSERT INTO assignment_versions(assignment_id,version_no,draft_revision,title,instructions,max_points,practice_questions,
          curriculum_link,due_date,rubric,checks)
          VALUES (${id}::uuid,${version},${assignment.draft_revision},${assignment.title},${assignment.instructions},${assignment.max_points},
            ${JSON.stringify(assignment.practice_questions)}::jsonb,${assignment.curriculum_link ? JSON.stringify(assignment.curriculum_link) : null}::jsonb,
            ${assignment.due_date}::date,${JSON.stringify(assignment.rubric)}::jsonb,${JSON.stringify(assignment.checks)}::jsonb)`;
        await tx.$executeRaw`UPDATE assignments SET current_version=${version} WHERE id=${id}::uuid`;
        return { id, assignmentVersion: version };
      });
    });
  }
}
