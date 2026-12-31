import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { fileScope } from '../file/file-store.sql';
import { classroomConflict, classroomUnavailable, type ClassroomActor, type CurriculumReference, type PracticeQuestion,
  type AssignmentMaterial, type AssignmentPlan, type RubricCriterion, type WrittenQuestion } from './classroom-contract';
import { lockClassroomScopes, type ClassroomScope, type ClassroomTx } from './classroom-database';
import { requireTeacherApproval, teacherApproval } from './teacher-approval';
import { assignmentReleased, lifecycleFields, requireAssignmentOpen, type LifecycleRow, type lifecycleView } from './assignment-lifecycle';

export type ClassroomRow = {
  trashed?: boolean; management_revision: number; submission_alerts: boolean; archived: boolean; sort_rank: bigint;
  code_revision: number;
  code_enabled: boolean;
  cover_design: string; cover_tint: string; cover_revision: number; cover_photo: string;
  id: string; workspace_id: string; teacher_uid: string; name: string; subject: string; join_code: string;
  teacher_name: string; teacher_device: 'laptop' | 'tablet' | 'phone' | 'desktop'; teacher_photo: string; created_at: Date;
};
export type AssignmentRow = LifecycleRow & {
  plan: AssignmentPlan;
  id: string; classroom_id: string; title: string; instructions: string; max_points: number;
  draft_revision: number; current_version: number; practice_questions: PracticeQuestion[]; curriculum_link: CurriculumReference | null;
  due_date: string | null; rubric: RubricCriterion[]; checks: WrittenQuestion[]; materials: AssignmentMaterial[];
};
export type SubmissionRow = { id: string; classroom_id: string; assignment_id: string; learner_uid: string; learner_workspace_id: string;
  assignment_version: number; current_revision: number; state: 'draft' | 'submitted' | 'returned' | 'graded' };
export type AssignmentVersionRow = {
  details: Pick<AssignmentPlan, 'topic' | 'dueTime'>;
  assignment_id: string; version_no: number; draft_revision: number; title: string; instructions: string;
  max_points: number; published_at: Date; curriculum_link: CurriculumReference | null;
  due_date: string | null; rubric: RubricCriterion[]; checks: WrittenQuestion[]; materials: AssignmentMaterial[];
};
type Receipt = { id: string; revision?: number; assignmentVersion?: number; state?: string; lifecycle?: ReturnType<typeof lifecycleView>;
  className?: string; approved?: number };
const classFields = Prisma.sql`management_revision,submission_alerts,archived,sort_rank,id,workspace_id,teacher_uid,name,subject,join_code,teacher_name,teacher_device,teacher_photo,created_at,
  cover_design,cover_tint,cover_revision,cover_photo,code_revision,code_enabled`;
export const classHostAuthority = Prisma.sql`NOT c.archived AND (${fileScope(Prisma.sql`c.teacher_uid`, Prisma.sql`c.workspace_id`)})
  AND ${teacherApproval(Prisma.sql`c.teacher_uid`, Prisma.sql`c.workspace_id`)}`;
export const enrollmentAuthority = fileScope(Prisma.sql`e.learner_uid`, Prisma.sql`e.learner_workspace_id`);
// These predicates expect assignment alias a. Joining an active enrollment is
// required at every learner entry point, including migration previews.
export const releasedAudience = Prisma.sql`e.status='active' AND e.revoked_at IS NULL AND (${assignmentReleased})
  AND (a.plan->'recipients'='[]'::jsonb OR jsonb_exists(a.plan->'recipients',e.id::text))`;
export const releasedForEnrollment = Prisma.sql`(${releasedAudience})
  AND (a.lifecycle_state IN ('open','closed') OR (a.lifecycle_state='archived' AND EXISTS (
    SELECT 1 FROM submissions retained WHERE retained.assignment_id=a.id AND retained.classroom_id=a.classroom_id
      AND retained.learner_uid=e.learner_uid AND retained.learner_workspace_id=e.learner_workspace_id
      AND retained.current_revision>0)))`;
export const visibleAssignment = (actor: ClassroomActor) => Prisma.sql`EXISTS (
  SELECT 1 FROM classroom_enrollments e WHERE e.classroom_id=a.classroom_id
    AND e.learner_uid=${actor.uid} AND e.learner_workspace_id=${actor.workspaceId} AND (${releasedForEnrollment})
)`;
export const learnerWorkMark = (actor: ClassroomActor) => Prisma.sql`(
  SELECT m.status FROM classroom_work_marks m JOIN classroom_enrollments e ON e.id=m.enrollment_id
  WHERE m.assignment_id=a.id AND e.classroom_id=a.classroom_id AND e.status='active' AND e.revoked_at IS NULL
    AND e.learner_uid=${actor.uid} AND e.learner_workspace_id=${actor.workspaceId}
    AND NOT EXISTS (SELECT 1 FROM submissions seen WHERE seen.assignment_id=a.id AND seen.learner_uid=e.learner_uid
      AND seen.learner_workspace_id=e.learner_workspace_id AND seen.current_revision>0)
)`;

export async function currentWorkMark(tx: ClassroomTx, actor: ClassroomActor, assignmentId: string) {
  if (actor.role !== 'learner') return {};
  const [row] = await tx.$queryRaw<{ mark: string | null }[]>`
    SELECT ${learnerWorkMark(actor)} AS mark FROM assignments a WHERE a.id=${assignmentId}::uuid`;
  return row?.mark ? { workMark: row.mark } : {};
}

export const classEnvelope = (actor: ClassroomActor) => ({ version: 1, uid: actor.uid, workspaceId: actor.workspaceId, role: actor.role });

export function classRole(actor: ClassroomActor, role: ClassroomActor['role']) {
  if (actor.role !== role) throw classroomUnavailable();
}

export function classView(actor: ClassroomActor, row: ClassroomRow) {
  return { classId: row.id, name: row.name, subject: row.subject, createdAt: row.created_at.toISOString(),
    teacherName: row.teacher_name, teacherDevice: row.teacher_device, teacherPhoto: row.teacher_photo,
    ...(row.cover_design && { cover: { design: row.cover_design, tint: row.cover_tint, revision: row.cover_revision,
      ...(row.cover_photo && { photo: row.cover_photo }) } }),
    ...(actor.role === 'teacher' && { joinCode: row.code_enabled && !row.archived ? row.join_code : null,
      codeRevision: row.code_revision, archived: row.archived, ...(row.trashed && {trashed:true}), submissionAlerts: row.submission_alerts, managementRevision: row.management_revision }) };
}

export async function lockClassroom(tx: ClassroomTx, actor: ClassroomActor, candidate: ClassroomRow | undefined,
  write: boolean, additional: ClassroomScope[] = [], managing = false) {
  if (!candidate || actor.role === 'teacher' &&
      (candidate.teacher_uid !== actor.uid || candidate.workspace_id !== actor.workspaceId)) throw classroomUnavailable();
  const host = { uid: candidate.teacher_uid, workspaceId: candidate.workspace_id };
  await lockClassroomScopes(tx, [actor, host, ...additional]);
  const [current] = await tx.$queryRaw<ClassroomRow[]>`SELECT ${classFields} FROM classrooms
    WHERE id=${candidate.id}::uuid AND teacher_uid=${candidate.teacher_uid} AND workspace_id=${candidate.workspace_id}
    ${write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`;
  if (!current || (current.archived && !(managing && actor.role === 'teacher'))) throw classroomUnavailable();
  if (actor.role === 'learner') await requireTeacherApproval(tx, host);
  return current;
}

export async function enrollment(tx: ClassroomTx, classId: string, actor: ClassroomScope) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM classroom_enrollments WHERE classroom_id=${classId}::uuid
    AND learner_uid=${actor.uid} AND learner_workspace_id=${actor.workspaceId} AND status='active' AND revoked_at IS NULL`;
  if (!row) throw classroomUnavailable();
  return row;
}

export async function scopedClassroom(tx: ClassroomTx, actor: ClassroomActor, id: string, write: boolean, additional: ClassroomScope[] = [], managing = false) {
  const [candidate] = await tx.$queryRaw<ClassroomRow[]>`SELECT ${classFields} FROM classrooms WHERE id=${id}::uuid`;
  const classroom = await lockClassroom(tx, actor, candidate, write, additional, managing);
  if (actor.role === 'learner') await enrollment(tx, id, actor);
  return classroom;
}

async function assignmentById(tx: ClassroomTx, id: string, actor: ClassroomActor) {
  const [row] = await tx.$queryRaw<AssignmentRow[]>`SELECT id,classroom_id,title,instructions,max_points,draft_revision,
      current_version,plan,practice_questions,curriculum_link,to_char(due_date,'YYYY-MM-DD') AS due_date,rubric,checks,materials,
      ${lifecycleFields}
    FROM assignments a WHERE a.id=${id}::uuid ${actor.role === 'learner' ? Prisma.sql`AND ${visibleAssignment(actor)}` : Prisma.empty}`;
  if (!row) throw classroomUnavailable();
  return row;
}

async function submissionById(tx: ClassroomTx, id: string) {
  const [row] = await tx.$queryRaw<SubmissionRow[]>`SELECT * FROM submissions WHERE id=${id}::uuid`;
  if (!row) throw classroomUnavailable();
  return row;
}

// Private study locks the same records and still requires visibility. It never
// edits the learner's response or changes which assignment version they use.
export async function scopedSubmission(tx: ClassroomTx, actor: ClassroomActor, id: string, write: boolean | 'study') {
  const initial = await submissionById(tx, id);
  if (actor.role === 'learner' && (initial.learner_uid !== actor.uid || initial.learner_workspace_id !== actor.workspaceId))
    throw classroomUnavailable();
  const learner = { uid: initial.learner_uid, workspaceId: initial.learner_workspace_id };
  const classroom = await scopedClassroom(tx, actor, initial.classroom_id, Boolean(write), [learner]);
  await enrollment(tx, classroom.id, learner);
  const submission = await submissionById(tx, id);
  if (submission.classroom_id !== classroom.id || submission.assignment_id !== initial.assignment_id ||
      submission.learner_uid !== learner.uid || submission.learner_workspace_id !== learner.workspaceId ||
      (actor.role === 'teacher' && !submission.current_revision)) throw classroomUnavailable();
  const assignment = await assignmentById(tx, submission.assignment_id, actor);
  if (assignment.classroom_id !== classroom.id) throw classroomUnavailable();
  if (actor.role === 'learner' && write === true) requireAssignmentOpen(assignment);
  return { classroom, submission, assignment };
}

export async function scopedAssignment(tx: ClassroomTx, actor: ClassroomActor, id: string, write: boolean) {
  const [initial] = await tx.$queryRaw<{ classroom_id: string }[]>`SELECT classroom_id FROM assignments WHERE id=${id}::uuid`;
  if (!initial) throw classroomUnavailable();
  const classroom = await scopedClassroom(tx, actor, initial.classroom_id, write);
  const assignment = await assignmentById(tx, id, actor);
  if (assignment.classroom_id !== classroom.id) throw classroomUnavailable();
  if (actor.role === 'learner' && write) requireAssignmentOpen(assignment);
  return { classroom, assignment };
}

export async function assignmentVersion(tx: ClassroomTx, id: string, version: number) {
  const [row] = await tx.$queryRaw<AssignmentVersionRow[]>`SELECT assignment_id,version_no,draft_revision,title,instructions,
      max_points,published_at,details,curriculum_link,to_char(due_date,'YYYY-MM-DD') AS due_date,rubric,checks,materials
    FROM assignment_versions WHERE assignment_id=${id}::uuid AND version_no=${version}`;
  if (!row) throw classroomUnavailable();
  return { assignmentId: row.assignment_id, version: row.version_no, draftRevision: row.draft_revision,
    title: row.title, instructions: row.instructions, maxPoints: row.max_points, publishedAt: row.published_at.toISOString(),
    curriculumReference: row.curriculum_link, dueDate: row.due_date, rubric: row.rubric, checks: row.checks, materials: row.materials,
    topic: row.details.topic, dueTime: row.details.dueTime };
}

// Call only after current authority is confirmed. Receipts contain record coordinates, never private draft text.
export async function classroomCommand(tx: ClassroomTx, actor: ClassroomActor, action: string, target: string | null,
  command: { commandId: string }, perform: () => Promise<Receipt>) {
  const digest = createHash('sha256').update(JSON.stringify([action, target, command])).digest('hex');
  const [saved] = await tx.$queryRaw<{ request_digest: string; receipt: Receipt }[]>`
    SELECT request_digest,receipt FROM classroom_commands WHERE uid=${actor.uid} AND workspace_id=${actor.workspaceId}
      AND command_id=${command.commandId}::uuid`;
  if (saved && saved.request_digest !== digest) throw classroomConflict('command_conflict', 'This command ID was used for different work.');
  const receipt = saved?.receipt ?? await perform();
  if (actor.role === 'teacher') await requireTeacherApproval(tx, actor);
  if (!saved) await tx.$executeRaw`INSERT INTO classroom_commands(uid,workspace_id,command_id,request_digest,receipt)
    VALUES (${actor.uid},${actor.workspaceId},${command.commandId}::uuid,${digest},${JSON.stringify(receipt)}::jsonb)`;
  return { ...classEnvelope(actor), ...receipt, commandId: command.commandId };
}
