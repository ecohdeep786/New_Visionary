import { HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { fileScope, lockWorkspaceWriteScope } from '../file/file-store.sql';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { classroomUnavailable } from './classroom-contract';
import { requireTeacherApproval } from './teacher-approval';

export type ClassroomTx = Prisma.TransactionClient;
export type ClassroomScope = Pick<import('./classroom-contract').ClassroomActor, 'uid' | 'workspaceId'> & {
  role?: import('./classroom-contract').ClassroomActor['role'];
};
export const classroomScopeSql = (scope: ClassroomScope) =>
  fileScope(Prisma.sql`${scope.uid}`, Prisma.sql`${scope.workspaceId}::text`);

/** Lock both sides of a classroom relationship in the same UID and workspace order. */
export async function lockClassroomScopes(tx: ClassroomTx, scopes: ClassroomScope[]) {
  await lockWorkspaces(tx, scopes);
  // A teacher and the class owner often identify the same pair. Deduplicating
  // the workspace locks must never discard the actor's requested role.
  for (const scope of scopes) if (scope.role === 'teacher') await requireTeacherApproval(tx, scope);
}

async function lockWorkspaces(tx: ClassroomTx, scopes: ClassroomScope[]) {
  const pairs = [...new Map(scopes.map(scope => [JSON.stringify([scope.uid, scope.workspaceId]), scope])).values()];
  if (pairs.length === 1) {
    if (!await lockWorkspaceWriteScope(tx, pairs[0].uid, pairs[0].workspaceId)) throw classroomUnavailable();
    return;
  }
  const actorIds = Prisma.join([...new Set(pairs.map(scope => scope.uid))]);
  const workspaceIds = Prisma.join([...new Set(pairs.map(scope => scope.workspaceId))]);
  const people = new Set((await tx.$queryRaw<{ uid: string }[]>`
    SELECT p.uid FROM persons p
    WHERE p.uid IN (${actorIds}) OR p.uid IN (SELECT w.uid FROM workspaces w WHERE w.id IN (${workspaceIds}))
    ORDER BY p.uid FOR UPDATE`).map(row => row.uid));
  const spaces = await tx.$queryRaw<{ id: string; uid: string }[]>`
    SELECT w.id,w.uid FROM workspaces w WHERE w.id IN (${workspaceIds}) ORDER BY w.id FOR SHARE`;
  if (spaces.some(space => !people.has(space.uid)) || pairs.some(scope => !people.has(scope.uid) ||
      !spaces.some(space => space.id === scope.workspaceId))) throw classroomUnavailable();
  await tx.$queryRaw`SELECT m.id FROM workspace_memberships m WHERE (${Prisma.join(pairs.map(scope =>
    Prisma.sql`(m.uid=${scope.uid} AND m."workspaceId"=${scope.workspaceId})`), ' OR ')}) ORDER BY m.id FOR SHARE`;
  const [authority] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT (${Prisma.join(pairs.map(scope => Prisma.sql`(${classroomScopeSql(scope)})`), ' AND ')}) AS allowed`;
  if (!authority?.allowed) throw classroomUnavailable();
}

export async function verifyClassroomAccess(tx: ClassroomTx) {
  const [identity] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH relations(name) AS (VALUES ('classroom_drops'),('classrooms'),('classroom_enrollments'),('assignments'),('assignment_versions'),('submissions'),
      ('classwork_drafts'),('submission_revisions'),('submission_review_drafts'),('submission_reviews'),('classroom_commands'),('teacher_comment_banks'),
      ('classroom_work_marks'),('classroom_announcements'),('classwork_studies'),('classwork_study_attempts'),('classroom_gradebook_preferences'),('resources'),('resource_drafts'),('classwork_response_drafts')),
    catalog(name) AS (VALUES ('curriculum_releases'),('curriculum_sources'),('board_master'),('grade_master'),
      ('subject_master'),('book_master'),('chapter_master'),('topic_master')),
    allowed_updates(name,col) AS (VALUES ('classrooms','name'),('classrooms','subject'),
      ('classrooms','management_revision'),('classrooms','submission_alerts'),('classrooms','archived'),('classrooms','sort_rank'),('classrooms','teacher_name'),('classrooms','teacher_photo'),
      ('classrooms','cover_design'),('classrooms','cover_tint'),('classrooms','cover_revision'),('classrooms','cover_photo'),
      ('classroom_drops','payload'),('classrooms','trashed'),('classrooms','studio_groups'),('classrooms','studio_revision'),
      ('classrooms','join_code'),('classrooms','code_enabled'),('classrooms','code_revision'),
      ('classroom_work_marks','status'),('classroom_work_marks','revision'),
      ('teacher_comment_banks','comments'),('teacher_comment_banks','revision'),
      ('classroom_announcements','sort_at'),('classroom_announcements','previous_sort_at'),('classroom_announcements','message'),
      ('classroom_announcements','revision'),('classroom_announcements','replies'),('classroom_announcements','removed'),
      ('classroom_enrollments','revoked_at'),('classroom_enrollments','status'),('classroom_enrollments','joined_at'),
      ('classroom_enrollments','learner_name'),('classroom_enrollments','learner_photo'),
      ('assignments','title'),('assignments','instructions'),('assignments','max_points'),('assignments','draft_revision'),
      ('assignments','lifecycle_state'),('assignments','lifecycle_revision'),
      ('assignments','practice_questions'),('assignments','curriculum_link'),('assignments','due_date'),('assignments','rubric'),('assignments','checks'),('assignments','materials'),('assignments','plan'),
      ('assignments','current_version'),('assignments','updated_at'),('submissions','assignment_version'),
      ('submissions','current_revision'),('submissions','state'),('classwork_drafts','revision'),('classwork_drafts','answer'),
      ('classwork_drafts','step'),('classwork_drafts','updated_at'),('classwork_drafts','editor_position'),('submission_review_drafts','revision'),
      ('submission_review_drafts','feedback'),('submission_review_drafts','points'),('submission_review_drafts','rubric_scores'),
      ('submission_review_drafts','updated_at'),('submission_review_drafts','editor_position'),
      ('classwork_studies','question'),('classwork_studies','mode'),('classwork_studies','position'),('classwork_studies','selected_option'),
      ('classwork_studies','revision'),('classwork_studies','round'),('classwork_studies','updated_at'),('classwork_studies','editor_position'),
      ('classroom_gradebook_preferences','assignment_id'),('classroom_gradebook_preferences','status'),
      ('classroom_gradebook_preferences','revision'),('classroom_gradebook_preferences','updated_at'),
      ('classwork_response_drafts','responses'),('resource_drafts','checks'),
      ('resource_drafts','revision'),('resource_drafts','title'),('resource_drafts','instructions'),
      ('resource_drafts','curriculum_link'),('resource_drafts','editor_position'),('resource_drafts','updated_at'))
    SELECT (SELECT bool_and(has_table_privilege(name,'SELECT') AND has_table_privilege(name,'INSERT')
        AND NOT has_table_privilege(name,'UPDATE,DELETE,TRUNCATE,TRIGGER')) FROM relations)
      AND (SELECT bool_and(has_column_privilege(name,col,'UPDATE')) FROM allowed_updates)
      AND (SELECT bool_and(has_column_privilege('classroom_teacher_approvals',col,'SELECT'))
        FROM (VALUES ('uid'),('workspace_id'),('approved_at'),('expires_at'),('revoked_at')) cols(col))
      AND NOT has_column_privilege('classroom_teacher_approvals','reviewer_uid','SELECT')
      AND NOT has_column_privilege('classroom_teacher_approvals','evidence_ref','SELECT')
      AND NOT has_any_column_privilege('classroom_teacher_approvals','INSERT,UPDATE,REFERENCES')
      AND NOT has_table_privilege('classroom_teacher_approvals','DELETE,TRUNCATE,TRIGGER')
      AND (SELECT bool_and(has_table_privilege(name,'SELECT') AND NOT has_any_column_privilege(name,'INSERT,UPDATE')
        AND NOT has_table_privilege(name,'DELETE,TRUNCATE,TRIGGER')) FROM catalog)
      AND NOT EXISTS (SELECT 1 FROM relations rel JOIN pg_attribute a ON a.attrelid=rel.name::regclass
        WHERE a.attnum>0 AND NOT a.attisdropped AND has_column_privilege(a.attrelid,a.attnum,'UPDATE')
          AND NOT EXISTS (SELECT 1 FROM allowed_updates r WHERE r.name=rel.name AND r.col=a.attname)) AS allowed`;
  if (!identity?.allowed) throw Error('Classroom database permissions are unavailable.');
}

@Injectable()
export class ClassroomDatabase {
  constructor(private readonly connection: WorkspaceRuntimeConnection) {}

  async transaction<T>(perform: (tx: ClassroomTx) => Promise<T>) {
    try {
      const { client, identity } = this.connection.connect();
      return await client.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('statement_timeout','4500',true)`;
        await assertWorkspaceRuntimeIdentity(tx, identity);
        return perform(tx);
      }, { maxWait: 1500, timeout: 5500 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException({ code: 'classroom_retry', message: 'The classroom is temporarily unavailable.' });
    }
  }
}
