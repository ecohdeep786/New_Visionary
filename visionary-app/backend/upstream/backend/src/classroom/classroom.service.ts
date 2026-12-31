import { Injectable } from '@nestjs/common';
import { classroomStudio, endStudio } from './classroom-studio';
import { Prisma } from '@prisma/client';
import { randomInt, randomUUID } from 'node:crypto';
import { canReadWorkspaceFile } from '../workspace-files/workspace-files.access';
import { WorkspaceFilesService } from '../workspace-files/workspace-files.service';
import { classroomConflict, classroomRevisionConflict, classroomUnavailable, completePracticeQuestions, completeRubric, type ClassroomActor,
  type AssignmentPlan, type createClassroom, type manageClassroom, type joinClassroom, type joinApproval, type classroomCover, type classroomCodeChange, type assignmentDraft, type assignmentLifecycle, type assignmentPublish } from './classroom-contract';
import { changeAssignmentLifecycle, lifecycleFields, lifecycleView, requireAssignmentOpen, type LifecycleRow } from './assignment-lifecycle';
import { ClassroomDatabase, lockClassroomScopes, type ClassroomTx } from './classroom-database';
import { requireTeacherApproval } from './teacher-approval';
import { assignedCurriculum, requireCurriculum, sameCurriculumReference, versionWithCurriculum } from './classroom-curriculum';
import { classEnvelope, classHostAuthority, classRole, classView, classroomCommand, enrollmentAuthority,
  lockClassroom, scopedAssignment, scopedClassroom, visibleAssignment, learnerWorkMark, currentWorkMark, type ClassroomRow } from './classroom-scope';

const cursor = (id: string | null) => id ?? '00000000-0000-0000-0000-000000000000';
const pageSize = 20;
// Matches liveDocumentReference in the web client. Ordinary notes can also mention the label.
const liveDocumentMarker = '^Visionary live document · [a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$';

/* Eight digits are easy to read aloud and still leave enough space for a
   unique class code. Retry inside the same write transaction if a code is
   already taken. */
async function freshClassCode(tx: ClassroomTx) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = String(randomInt(0, 100_000_000)).padStart(8, '0');
    const [taken] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM classrooms WHERE join_code=${code}`;
    if (!taken) return code;
  }
  throw new Error('A class code could not be allocated.');
}

async function checkDistribution(tx: ClassroomTx, classId: string, plan: AssignmentPlan, dueDate: string | null) {
  if (plan.dueTime && !dueDate) throw classroomConflict('due_date_required', 'Choose a date before adding a time.');
  if (!plan.recipients.length) return;
  const [row] = await tx.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM classroom_enrollments e
    WHERE e.classroom_id=${classId}::uuid AND e.status='active' AND e.revoked_at IS NULL AND (${enrollmentAuthority})
      AND e.id IN (${Prisma.join(plan.recipients.map(id => Prisma.sql`${id}::uuid`))})`;
  if (row.total !== plan.recipients.length) throw classroomConflict('roster_changed', 'Check the class list and choose students again.');
}

type AssignmentContent = Omit<ReturnType<typeof assignmentDraft>, 'commandId' | 'expectedRevision'>;
const originalIds = (materials: AssignmentContent['materials'] = []) =>
  materials.filter(item => item.kind === 'file').map(item => item.content);

export async function insertAssignmentDraft(tx: ClassroomTx, classId: string, input: AssignmentContent) {
  await requireCurriculum(tx, input.curriculum ?? null, true);
  const id = randomUUID();
  const plan = input.plan ?? { recipients: [], topic: '', dueTime: null, releaseAt: null };
  await checkDistribution(tx, classId, plan, input.dueDate ?? null);
  await tx.$executeRaw`INSERT INTO assignments(id,classroom_id,title,instructions,max_points,practice_questions,curriculum_link,due_date,rubric,checks,materials,plan)
    VALUES (${id}::uuid,${classId}::uuid,${input.title},${input.instructions},${input.maxPoints},
      ${JSON.stringify(input.practice ?? [])}::jsonb,${input.curriculum ? JSON.stringify(input.curriculum) : null}::jsonb,
      ${input.dueDate ?? null}::date,${JSON.stringify(input.rubric ?? [])}::jsonb,${JSON.stringify(input.checks ?? [])}::jsonb,${JSON.stringify(input.materials ?? [])}::jsonb,${JSON.stringify(plan)}::jsonb)`;
  return { id, revision: 1 };
}

@Injectable()
export class ClassroomService {
  constructor(private readonly db: ClassroomDatabase, private readonly files: WorkspaceFilesService) {}

  // Called inside the classroom transaction after locking the teacher's scope.
  // An attachment does not create a grant, a version or a classroom copy.
  private async requireOriginals(tx: ClassroomTx, actor: ClassroomActor, ids: string[],
    unavailable: () => Error = () => classroomConflict('assignment_file_unavailable', 'Check the original in Visionary File or remove it from the draft.')) {
    if (!ids.length) return;
    if (!this.files.enabled()) throw unavailable();
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT original.id FROM workspace_items original
      JOIN workspaces origin ON origin.id=original.workspace_id AND origin.uid=${actor.uid}
      WHERE original.id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})
        AND original.workspace_id=${actor.workspaceId} AND original.owner_uid=${actor.uid}
        AND original.created_by=${actor.uid} AND original.kind='file'
        AND original.origin_kind IS NULL AND original.origin_id IS NULL AND original.trashed_at IS NULL
        AND (${canReadWorkspaceFile(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}::text`, Prisma.sql`original.id`)})
      ORDER BY original.id FOR SHARE OF original`;
    if (rows.length !== ids.length) throw unavailable();
  }

  // A File link can survive removal from a draft until its replacement is
  // published. Match both current versions by ID, never by title or note text.
  fileAssignments(actor: ClassroomActor, fileId: string, after: string | null) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      await this.requireOriginals(tx, actor, [fileId], classroomUnavailable);
      const link = JSON.stringify([{ kind: 'file', content: fileId }]);
      const rows = await tx.$queryRaw<{
        assignmentId: string; classId: string; className: string; title: string;
        draft: boolean; published: boolean; scheduled: boolean;
      }[]>`
        WITH uses AS (
          SELECT a.id AS "assignmentId", c.id AS "classId", c.name AS "className",
            a.title AS draft_title, v.title AS published_title,
            (a.draft_revision IS DISTINCT FROM v.draft_revision AND a.materials @> ${link}::jsonb) AS draft,
            COALESCE(v.materials @> ${link}::jsonb, false) AS published,
            COALESCE((a.plan->>'releaseAt')::timestamptz > statement_timestamp(), false) AS future
          FROM classrooms c JOIN assignments a ON a.classroom_id=c.id
          LEFT JOIN assignment_versions v ON v.assignment_id=a.id AND v.version_no=a.current_version
          WHERE c.teacher_uid=${actor.uid} AND c.workspace_id=${actor.workspaceId}
            AND (${classHostAuthority}) AND a.id>${cursor(after)}::uuid
        )
        SELECT "assignmentId", "classId", "className",
          CASE WHEN draft THEN draft_title ELSE published_title END AS title,
          draft, published, (published AND future) AS scheduled
        FROM uses WHERE draft OR published ORDER BY "assignmentId" LIMIT ${pageSize + 1}`;
      return { ...classEnvelope(actor), fileId, items: rows.slice(0, pageSize),
        nextAfter: rows.length > pageSize ? rows[pageSize - 1].assignmentId : null };
    });
  }

  list(actor: ClassroomActor, after: string | null, archived = false) {
    if (archived) classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      if (actor.role === 'teacher') await tx.$executeRaw`UPDATE classrooms SET teacher_name=${actor.name}, teacher_photo=${actor.photo}
        WHERE teacher_uid=${actor.uid} AND workspace_id=${actor.workspaceId}
          AND (teacher_name IS DISTINCT FROM ${actor.name} OR teacher_photo IS DISTINCT FROM ${actor.photo})`;
      else await tx.$executeRaw`UPDATE classroom_enrollments SET learner_name=${actor.name}, learner_photo=${actor.photo}
        WHERE learner_uid=${actor.uid} AND learner_workspace_id=${actor.workspaceId}
          AND (learner_name IS DISTINCT FROM ${actor.name} OR learner_photo IS DISTINCT FROM ${actor.photo})`;
      const scope = actor.role === 'teacher'
        ? Prisma.sql`c.teacher_uid=${actor.uid} AND c.workspace_id=${actor.workspaceId}`
        : Prisma.sql`EXISTS (SELECT 1 FROM classroom_enrollments e WHERE e.classroom_id=c.id AND e.learner_uid=${actor.uid}
            AND e.learner_workspace_id=${actor.workspaceId} AND e.status='active' AND e.revoked_at IS NULL) AND (${classHostAuthority})`;
      const teacher = actor.role === 'teacher';
      const [anchor] = teacher && after ? await tx.$queryRaw<{ sort_rank: bigint }[]>`
        SELECT c.sort_rank FROM classrooms c WHERE (${scope}) AND c.archived=${archived} AND c.id=${after}::uuid` : [];
      if (teacher && after && !anchor) throw classroomUnavailable();
      const page = teacher
        ? Prisma.sql`${anchor ? Prisma.sql`AND (c.sort_rank,c.id)>(${anchor.sort_rank},${after}::uuid)` : Prisma.empty}
             ORDER BY c.sort_rank,c.id`
        : Prisma.sql`AND c.id>${cursor(after)}::uuid ORDER BY c.id`;
      const rows = await tx.$queryRaw<ClassroomRow[]>`SELECT c.* FROM classrooms c
        WHERE (${scope}) AND c.archived=${archived} ${page} LIMIT ${pageSize + 1}`;
      /* A learner sees the classes they belong to plus any request that is
         waiting on the teacher. Pending requests stay separate from the active
         list so the client never treats an unapproved class as enterable. */
      const pending: (ClassroomRow & { requested_at: Date })[] = actor.role === 'learner'
        ? await tx.$queryRaw<(ClassroomRow & { requested_at: Date })[]>`
            SELECT c.id,c.workspace_id,c.teacher_uid,c.name,c.subject,c.join_code,c.teacher_name,c.teacher_device,c.teacher_photo,c.created_at,
              e.joined_at AS requested_at
            FROM classrooms c
            JOIN classroom_enrollments e ON e.classroom_id=c.id
            WHERE e.learner_uid=${actor.uid} AND e.learner_workspace_id=${actor.workspaceId}
              AND NOT c.archived AND e.status='pending' AND e.revoked_at IS NULL AND (${classHostAuthority})
            ORDER BY e.joined_at DESC,e.id LIMIT ${pageSize}`
        : [];
      return { ...classEnvelope(actor), items: rows.slice(0, pageSize).map(row => classView(actor, row)),
        ...(teacher && { classManagement: true, archived }),
        ...(actor.role === 'learner' && { pending: pending.map(row => ({ ...classView(actor, row),
          state: 'pending', requestedAt: row.requested_at.toISOString() })) }),
        nextAfter: rows.length > pageSize ? rows[pageSize - 1].id : null };
    });
  }

  create(actor: ClassroomActor, input: ReturnType<typeof createClassroom>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      return classroomCommand(tx, actor, 'create_class', null, input, async () => {
        const id = randomUUID();
        await tx.$executeRaw`INSERT INTO classrooms(id,workspace_id,teacher_uid,name,subject,join_code,teacher_name,teacher_device,teacher_photo)
          VALUES (${id}::uuid,${actor.workspaceId},${actor.uid},${input.name},${input.subject},${await freshClassCode(tx)},
            ${actor.name},${input.device},${actor.photo})`;
        return { id };
      });
    });
  }

  studio(actor: ClassroomActor, classId: string, input: unknown) {
    return classroomStudio(this.db,actor,classId,input);
  }

  manage(actor: ClassroomActor, classId: string, input: ReturnType<typeof manageClassroom>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      const source = await scopedClassroom(tx, actor, classId, true, [], true);
      return classroomCommand(tx, actor, 'manage_class', classId, input, async () => {
        if (source.management_revision !== input.expectedRevision || source.archived !== (input.action === 'restore')) {
          throw classroomRevisionConflict();
        }
        if (input.action === 'copy') {
          const id = randomUUID();
          await tx.$executeRaw`INSERT INTO classrooms(id,workspace_id,teacher_uid,name,subject,join_code,teacher_name,
              teacher_device,teacher_photo,cover_design,cover_tint,cover_photo)
            VALUES (${id}::uuid,${actor.workspaceId},${actor.uid},${input.name},${input.subject},${await freshClassCode(tx)},
              ${actor.name},${source.teacher_device},${actor.photo},${source.cover_design},${source.cover_tint},${source.cover_photo})`;
          // A live document is bound to the original assignment and class. Leave it there.
          await tx.$executeRaw`INSERT INTO assignments(id,classroom_id,title,instructions,max_points,practice_questions,
              curriculum_link,rubric,checks,materials,plan)
            SELECT gen_random_uuid(),${id}::uuid,title,instructions,max_points,practice_questions,curriculum_link,
              rubric,checks,COALESCE((
                SELECT jsonb_agg(item ORDER BY position)
                FROM jsonb_array_elements(materials) WITH ORDINALITY AS material(item, position)
                WHERE NOT (item->>'kind'='note' AND item->>'content' ~ ${liveDocumentMarker})
              ), '[]'::jsonb),jsonb_build_object('recipients','[]'::jsonb,'topic',coalesce(plan->>'topic',''),
                'releaseAt',null,'dueTime',null)
            FROM assignments WHERE classroom_id=${classId}::uuid`;
          return { id };
        }
        const revision = input.expectedRevision + 1;
        if (input.action === 'edit') {
          await tx.$executeRaw`UPDATE classrooms SET name=${input.name},subject=${input.subject},management_revision=${revision}
            WHERE id=${classId}::uuid`;
        } else if (input.action === 'mute' || input.action === 'unmute') {
          await tx.$executeRaw`UPDATE classrooms SET submission_alerts=${input.action === 'unmute'},management_revision=${revision}
            WHERE id=${classId}::uuid`;
        } else if (input.action === 'first' || input.action === 'last') {
          const rank = input.action === 'first' ? Prisma.sql`min(sort_rank)-1` : Prisma.sql`max(sort_rank)+1`;
          await tx.$executeRaw`UPDATE classrooms SET management_revision=${revision},
            sort_rank=(SELECT ${rank} FROM classrooms WHERE teacher_uid=${actor.uid} AND workspace_id=${actor.workspaceId}
              AND NOT archived) WHERE id=${classId}::uuid`;
        } else {
          await tx.$executeRaw`UPDATE classrooms SET archived=${input.action !== 'restore'},trashed=${input.action==='trash'},management_revision=${revision}
            WHERE id=${classId}::uuid`;
        }
        return { id: classId, revision };
      });
    }).then(result=>{
      if (input.action==='archive' || input.action==='trash') endStudio(classId);
      return result;
    });
  }

  updateCover(actor: ClassroomActor, classId: string, input: ReturnType<typeof classroomCover>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      const classroom = await scopedClassroom(tx, actor, classId, true);
      return classroomCommand(tx, actor, 'update_class_cover', classId, input, async () => {
        if (classroom.cover_revision !== input.expectedRevision) throw classroomRevisionConflict();
        const revision = input.expectedRevision + 1;
        await tx.$executeRaw`UPDATE classrooms SET cover_design=${input.design},cover_tint=${input.tint},
          cover_revision=${revision},cover_photo=${input.photo}
          WHERE id=${classId}::uuid`;
        return { id: classId, revision };
      });
    });
  }

  changeCode(actor: ClassroomActor, classId: string, input: ReturnType<typeof classroomCodeChange>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      const classroom = await scopedClassroom(tx, actor, classId, true);
      return classroomCommand(tx, actor, 'change_class_code', classId, input, async () => {
        if (classroom.code_revision !== input.expectedRevision ||
            (input.action === 'enable') === classroom.code_enabled) throw classroomRevisionConflict();
        const revision = input.expectedRevision + 1;
        // Reserve the previous number while off. Reopening always generates a different number.
        const enabled = input.action !== 'disable';
        const next = enabled ? await freshClassCode(tx) : classroom.join_code;
        await tx.$executeRaw`UPDATE classrooms SET join_code=${next},code_enabled=${enabled},
          code_revision=${revision} WHERE id=${classId}::uuid`;
        return { id: classId, revision };
      });
    });
  }

  join(actor: ClassroomActor, input: ReturnType<typeof joinClassroom>) {
    classRole(actor, 'learner');
    return this.db.transaction(async tx => {
      const [candidate] = await tx.$queryRaw<ClassroomRow[]>`SELECT * FROM classrooms WHERE join_code=${input.code}`;
      const classroom = await lockClassroom(tx, actor, candidate, true);
      // A teacher can replace the code while the learner waits for the class lock.
      if (!classroom.code_enabled || classroom.join_code !== input.code) throw classroomUnavailable();
      const [prior] = await tx.$queryRaw<{ learner_workspace_id: string; revoked_at: Date | null; status: string }[]>`
        SELECT learner_workspace_id,revoked_at,status FROM classroom_enrollments
        WHERE classroom_id=${classroom.id}::uuid AND learner_uid=${actor.uid}`;
      if (prior && (prior.revoked_at || prior.learner_workspace_id !== actor.workspaceId)) throw classroomUnavailable();
      const receipt = await classroomCommand(tx, actor, 'join_class', classroom.id, input, async () => {
        if (!prior) {
          await tx.$executeRaw`INSERT INTO classroom_enrollments(id,classroom_id,learner_uid,learner_workspace_id,learner_name,learner_photo,status,device)
            VALUES (${randomUUID()}::uuid,${classroom.id}::uuid,${actor.uid},${actor.workspaceId},${actor.name},${actor.photo},'pending',${input.device})`;
          return { id: classroom.id, state: 'pending', className: classroom.name };
        }
        return { id: classroom.id, state: prior.status === 'active' ? 'joined' : 'pending', className: classroom.name };
      });
      await requireTeacherApproval(tx, { uid: classroom.teacher_uid, workspaceId: classroom.workspace_id });
      return receipt;
    });
  }

  detail(actor: ClassroomActor, classId: string, after: string | null) {
    return this.db.transaction(async tx => {
      const classroom = await scopedClassroom(tx, actor, classId, false);
      const teacher = actor.role === 'teacher';
      if (teacher && (classroom.teacher_name !== actor.name || classroom.teacher_photo !== actor.photo)) {
        await tx.$executeRaw`UPDATE classrooms SET teacher_name=${actor.name}, teacher_photo=${actor.photo}
          WHERE id=${classId}::uuid AND teacher_uid=${actor.uid} AND workspace_id=${actor.workspaceId}`;
        classroom.teacher_name = actor.name; classroom.teacher_photo = actor.photo;
      }
      const [roster] = teacher ? await tx.$queryRaw<{ count: number }[]>`
        SELECT count(*)::integer AS count FROM classroom_enrollments e
        WHERE e.classroom_id=${classId}::uuid AND e.status='active' AND e.revoked_at IS NULL AND (${enrollmentAuthority})` : [];
      const assignments = await tx.$queryRaw<(LifecycleRow & { id: string; title: string; current_version: number | null; draft_revision: number; published_draft: number | null;
        submission_id: string | null; state: string | null; due_date: string | null; topic: string; due_time: string | null; release_at: string | null; mark: string | null })[]>`
        SELECT a.id,${teacher ? Prisma.sql`a.title` : Prisma.sql`v.title`} AS title,v.version_no AS current_version,a.draft_revision,
          v.draft_revision AS published_draft,s.id AS submission_id,s.state,
          CASE WHEN v.version_no IS NULL THEN a.plan->>'topic' ELSE v.details->>'topic' END AS topic,
          CASE WHEN v.version_no IS NULL THEN a.plan->>'dueTime' ELSE v.details->>'dueTime' END AS due_time,
          a.plan->>'releaseAt' AS release_at,${lifecycleFields},
          ${teacher ? Prisma.sql`NULL::text` : learnerWorkMark(actor)} AS mark,
          to_char(CASE WHEN v.version_no IS NULL THEN a.due_date ELSE v.due_date END,'YYYY-MM-DD') AS due_date
        FROM assignments a
        LEFT JOIN submissions s ON s.assignment_id=a.id AND s.learner_uid=${actor.uid} AND s.learner_workspace_id=${actor.workspaceId}
        LEFT JOIN assignment_versions v ON v.assignment_id=a.id
          AND v.version_no=${teacher ? Prisma.sql`a.current_version` : Prisma.sql`coalesce(s.assignment_version,a.current_version)`}
        WHERE a.classroom_id=${classId}::uuid AND a.id>${cursor(after)}::uuid
          ${teacher ? Prisma.empty : Prisma.sql`AND v.version_no IS NOT NULL AND ${visibleAssignment(actor)}`} ORDER BY a.id LIMIT ${pageSize + 1}`;
      return { ...classEnvelope(actor), classroom: classView(actor, classroom),
        announcementsAvailable: true, ...(roster && { learnerCount: roster.count }),
        assignments: assignments.slice(0, pageSize).map(row => ({ assignmentId: row.id, title: row.title, lifecycle: lifecycleView(row),
          version: row.current_version || null, dueDate: row.due_date, topic: row.topic, dueTime: row.due_time,
          ...(teacher ? { releaseAt: row.release_at, draftChanged: row.draft_revision !== row.published_draft }
            : { submissionId: row.submission_id, state: row.state, ...(row.mark && { workMark: row.mark }) }) })),
        nextAfter: assignments.length > pageSize ? assignments[pageSize - 1].id : null };
    });
  }

  roster(actor: ClassroomActor, classId: string, after: string | null, fileId?: string) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, false);
      if (fileId) {
        await this.requireOriginals(tx, actor, [fileId]);
        // File makes the same live decision on open. Only the classroom identity
        // and a yes/no result are visible in this teacher-only read.
        const rows = await tx.$queryRaw<{ id: string; learner_name: string; can_open: boolean }[]>`
          SELECT e.id,e.learner_name,
            (${canReadWorkspaceFile(Prisma.sql`e.learner_uid`, Prisma.sql`e.learner_workspace_id`, Prisma.sql`${fileId}::uuid`)}) AS can_open
          FROM classroom_enrollments e WHERE e.classroom_id=${classId}::uuid AND e.status='active'
            AND e.revoked_at IS NULL AND (${enrollmentAuthority}) AND e.id>${cursor(after)}::uuid
          ORDER BY e.id LIMIT ${pageSize + 1}`;
        return { ...classEnvelope(actor), classId, fileId, items: rows.slice(0, pageSize).map(row => ({
          enrollmentId: row.id, name: row.learner_name, canOpen: row.can_open })),
          nextAfter: rows.length > pageSize ? rows[pageSize - 1].id : null };
      }
      const rows = await tx.$queryRaw<{ id: string; learner_name: string; learner_photo: string; device: string; joined_at: Date }[]>`
        SELECT e.id,e.learner_name,e.learner_photo,e.device,e.joined_at FROM classroom_enrollments e
        WHERE e.classroom_id=${classId}::uuid AND e.status='active' AND e.revoked_at IS NULL AND (${enrollmentAuthority})
          AND e.id>${cursor(after)}::uuid ORDER BY e.id LIMIT ${pageSize + 1}`;
      return { ...classEnvelope(actor), classId, items: rows.slice(0, pageSize).map(row => ({
        enrollmentId: row.id, name: row.learner_name, photo: row.learner_photo, device: row.device, joinedAt: row.joined_at.toISOString() })),
      nextAfter: rows.length > pageSize ? rows[pageSize - 1].id : null };
    });
  }

  joinRequests(actor: ClassroomActor, classId: string, after: string | null) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, false);
      const rows = await tx.$queryRaw<{ id: string; learner_name: string; learner_photo: string; device: string; joined_at: Date }[]>`
        SELECT e.id,e.learner_name,e.learner_photo,e.device,e.joined_at FROM classroom_enrollments e
        WHERE e.classroom_id=${classId}::uuid AND e.status='pending' AND e.revoked_at IS NULL AND (${enrollmentAuthority})
          AND e.id>${cursor(after)}::uuid ORDER BY e.id LIMIT ${pageSize + 1}`;
      return { ...classEnvelope(actor), classId, approvalMode: 'reviewed_ids' as const, items: rows.slice(0, pageSize).map(row => ({
        enrollmentId: row.id, name: row.learner_name, photo: row.learner_photo, device: row.device, requestedAt: row.joined_at.toISOString() })),
      nextAfter: rows.length > pageSize ? rows[pageSize - 1].id : null };
    });
  }

  approveJoinRequests(actor: ClassroomActor, classId: string, input: ReturnType<typeof joinApproval>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, true);
      return classroomCommand(tx, actor, 'approve_join_requests', classId, input, async () => {
        const approved = await tx.$executeRaw`UPDATE classroom_enrollments e
          SET status='active',joined_at=clock_timestamp()
          WHERE e.classroom_id=${classId}::uuid AND e.status='pending' AND e.revoked_at IS NULL AND (${enrollmentAuthority})
            AND e.id IN (${Prisma.join(input.enrollmentIds.map(id => Prisma.sql`${id}::uuid`))})`;
        if (approved !== input.enrollmentIds.length) {
          throw classroomConflict('join_requests_changed', 'Check the latest join requests before approving.');
        }
        return { id: classId, state: 'joined', approved };
      });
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
      return { ...classEnvelope(actor), classroom: classView(actor, classroom), assignmentId: id, published, lifecycle: lifecycleView(assignment),
        ...await currentWorkMark(tx, actor, id),
        ...(actor.role === 'teacher' && { draft: { title: assignment.title, instructions: assignment.instructions,
          maxPoints: assignment.max_points, revision: assignment.draft_revision, practice: assignment.practice_questions,
          dueDate: assignment.due_date, rubric: assignment.rubric, materials: assignment.materials, plan: assignment.plan,
          ...(assignment.checks.length > 0 && { checks: assignment.checks }),
          curriculum: await assignedCurriculum(tx, assignment.curriculum_link) } }) };
    });
  }

  createAssignment(actor: ClassroomActor, classId: string, input: ReturnType<typeof assignmentDraft>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, classId, true);
      return classroomCommand(tx, actor, 'create_assignment', classId, input, async () => {
        await this.requireOriginals(tx, actor, originalIds(input.materials));
        return insertAssignmentDraft(tx, classId, input);
      });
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
        const plan = input.plan ?? { ...assignment.plan, dueTime: dueDate ? assignment.plan.dueTime : null };
        if (assignment.current_version && (plan.releaseAt !== assignment.plan.releaseAt ||
            plan.recipients.join(',') !== assignment.plan.recipients.join(','))) {
          throw classroomConflict('distribution_locked', 'The audience and release date are fixed after publication.');
        }
        if (!assignment.current_version) await checkDistribution(tx, assignment.classroom_id, plan, dueDate);
        if (plan.dueTime && !dueDate) throw classroomConflict('due_date_required', 'Choose a date before adding a time.');
        if (!sameCurriculumReference(curriculum, assignment.curriculum_link)) await requireCurriculum(tx, curriculum, true);
        await this.requireOriginals(tx, actor, originalIds(input.materials ?? assignment.materials));
        const [saved] = await tx.$queryRaw<{ draft_revision: number }[]>`
          UPDATE assignments SET title=${input.title},instructions=${input.instructions},max_points=${input.maxPoints},
            practice_questions=${JSON.stringify(input.practice ?? assignment.practice_questions)}::jsonb,
            curriculum_link=${curriculum ? JSON.stringify(curriculum) : null}::jsonb,
            due_date=${dueDate}::date,rubric=${JSON.stringify(input.rubric ?? assignment.rubric)}::jsonb,
            checks=${JSON.stringify(input.checks ?? assignment.checks)}::jsonb,
            materials=${JSON.stringify(input.materials ?? assignment.materials)}::jsonb,plan=${JSON.stringify(plan)}::jsonb,
            draft_revision=draft_revision+1,updated_at=clock_timestamp() WHERE id=${id}::uuid RETURNING draft_revision`;
        return { id, revision: saved.draft_revision };
      });
    });
  }

  assignmentLifecycle(actor: ClassroomActor, id: string, input: ReturnType<typeof assignmentLifecycle>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      const { assignment } = await scopedAssignment(tx, actor, id, true);
      const { id: assignmentId, ...receipt } = await classroomCommand(tx, actor, 'assignment_lifecycle', id, input,
        () => changeAssignmentLifecycle(tx, assignment, input));
      return { ...receipt, assignmentId };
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
        requireAssignmentOpen(assignment);
        await this.requireOriginals(tx, actor, originalIds(assignment.materials));
        await requireCurriculum(tx, assignment.curriculum_link, false);
        const { topic, dueTime, releaseAt } = assignment.plan;
        if (!assignment.current_version) {
          await checkDistribution(tx, assignment.classroom_id, assignment.plan, assignment.due_date);
          if (releaseAt && Date.parse(releaseAt) <= Date.now()) {
            throw classroomConflict('release_time_passed', 'Choose a future time or clear the schedule to publish now.');
          }
        }
        if (releaseAt && dueTime && assignment.due_date && Date.parse(releaseAt) > Date.now()) {
          const parts = new Intl.DateTimeFormat('en-GB', { timeZone: dueTime.slice(6),
            year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
            .formatToParts(new Date(releaseAt));
          const date = Object.fromEntries(parts.map(item => [item.type, item.value]));
          if (assignment.due_date + 'T' + dueTime.slice(0, 5) <= date.year + '-' + date.month + '-' + date.day + 'T' + date.hour + ':' + date.minute)
            throw classroomConflict('deadline_before_release', 'Choose a deadline after the release time.');
        }
        const version = assignment.current_version + 1;
        await tx.$executeRaw`INSERT INTO assignment_versions(assignment_id,version_no,draft_revision,title,instructions,max_points,practice_questions,
          curriculum_link,due_date,rubric,checks,materials,details)
          VALUES (${id}::uuid,${version},${assignment.draft_revision},${assignment.title},${assignment.instructions},${assignment.max_points},
            ${JSON.stringify(assignment.practice_questions)}::jsonb,${assignment.curriculum_link ? JSON.stringify(assignment.curriculum_link) : null}::jsonb,
            ${assignment.due_date}::date,${JSON.stringify(assignment.rubric)}::jsonb,${JSON.stringify(assignment.checks)}::jsonb,${JSON.stringify(assignment.materials)}::jsonb,
            ${JSON.stringify({ topic, dueTime })}::jsonb)`;
        await tx.$executeRaw`UPDATE assignments SET current_version=${version} WHERE id=${id}::uuid`;
        return { id, assignmentVersion: version };
      });
    });
  }
}
