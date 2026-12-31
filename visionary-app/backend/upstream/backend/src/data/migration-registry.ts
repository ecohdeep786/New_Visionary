import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RegisteredMigration } from './migration-types';
export function migrationChecksum(m:Omit<RegisteredMigration,'checksum'>):string {
  return createHash('sha256').update(JSON.stringify({version:m.version,name:m.name,requires:m.requires,
    statements:m.statements,down:m.down??[],reversible:m.reversible})).digest('hex');
}
export function registerMigration(m:Omit<RegisteredMigration,'checksum'>):RegisteredMigration {
  return {...m,checksum:migrationChecksum(m)};
}
/** This preparation supports transactional domain DDL and bounded INSERT/UPDATE data changes only.
 * Session/transaction control, role changes, CALL/DO and arbitrary multi-command
 * scripts cannot be allowed to escape the runner's owning transaction. */
export function assertTransactionalStatement(sql:string):void {
  if(typeof sql!=='string'||splitSql(sql).length!==1)throw Error('UNSUPPORTED_MIGRATION_STATEMENT');
  let prefix=sql.trimStart();
  for(;;){
    if(prefix.startsWith('--')){const end=prefix.indexOf('\n');prefix=end<0?'':prefix.slice(end+1).trimStart();continue;}
    if(prefix.startsWith('/*')){
      let depth=1,i=2;
      while(i<prefix.length&&depth){if(prefix.slice(i,i+2)==='/*'){depth++;i+=2;}else if(prefix.slice(i,i+2)==='*/'){depth--;i+=2;}else i++;}
      if(depth)throw Error('UNSUPPORTED_MIGRATION_STATEMENT');prefix=prefix.slice(i).trimStart();continue;
    }
    break;
  }
  // Read views inherit only the caller's privileges. Default-owner views
  // would let a runtime read audit fields outside its grants.
  const invokerView=/^CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+[A-Za-z_][A-Za-z0-9_]*\s+WITH\s*\(\s*security_invoker\s*=\s*true\s*\)\s+AS\s+SELECT\b/i;
  if(!invokerView.test(prefix)&&!/^(?:CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX|TYPE)\b|ALTER\s+TABLE\b|DROP\s+(?:TABLE|INDEX|TYPE)\b|INSERT\s+INTO\b|UPDATE\b)/i.test(prefix))
    throw Error('UNSUPPORTED_MIGRATION_STATEMENT');
}
/** Split without splitting quoted identifiers, strings, comments or dollar bodies. */
export function splitSql(sql:string):string[] {
  const out:string[]=[];let start=0,i=0,quote='',dollar='',block=0,line=false;
  while(i<sql.length){
    const c=sql[i],n=sql[i+1];
    if(line){if(c==='\n')line=false;i++;continue;}
    if(block){if(c==='/'&&n==='*'){block++;i+=2;}else if(c==='*'&&n==='/'){block--;i+=2;}else i++;continue;}
    if(dollar){if(sql.startsWith(dollar,i)){i+=dollar.length;dollar='';}else i++;continue;}
    if(quote){if(c===quote){if(n===quote)i+=2;else{quote='';i++;}}else i++;continue;}
    if(c==='-'&&n==='-'){line=true;i+=2;continue;}
    if(c==='/'&&n==='*'){block=1;i+=2;continue;}
    if(c==="'"||c==='"'){quote=c;i++;continue;}
    if(c==='$'){const tag=/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));if(tag){dollar=tag[0];i+=dollar.length;continue;}}
    if(c===';'){if(sql.slice(start,i).trim())out.push(sql.slice(start,i).trim());start=i+1;}i++;
  }
  if(quote||dollar||block)throw Error('INVALID_SQL_ARTIFACT');
  if(sql.slice(start).trim())out.push(sql.slice(start).trim());
  return out;
}
export function canonicalMigrations(backendRoot:string):readonly RegisteredMigration[] {
  const sql=readFileSync(resolve(backendRoot,'prisma/migrations/20261024000001_data_01_workspaces/migration.sql'),'utf8');
  const reissue=readFileSync(resolve(backendRoot,'prisma/migrations/20261102000002_data_04_invitation_reissue/migration.sql'),'utf8');
  const institution=readFileSync(resolve(backendRoot,'prisma/migrations/20261103000003_data_04_institution_approval/migration.sql'),'utf8');
  const downloads=readFileSync(resolve(backendRoot,'prisma/migrations/20261106000004_file_03_downloads/migration.sql'),'utf8');
  const commands=readFileSync(resolve(backendRoot,'prisma/migrations/20261106000005_data_06_command_revision/migration.sql'),'utf8');
  const admission=readFileSync(resolve(backendRoot,'prisma/migrations/20261108000006_data_09_admission/migration.sql'),'utf8');
  const delivery=readFileSync(resolve(backendRoot,'prisma/migrations/20261120000007_job_01_outbox_delivery/migration.sql'),'utf8');
  const jobs=readFileSync(resolve(backendRoot,'prisma/migrations/20261121000008_job_02_workload_jobs/migration.sql'),'utf8');
  const limits=readFileSync(resolve(backendRoot,'prisma/migrations/20261121000009_job_03_admission_events/migration.sql'),'utf8');
  const library=readFileSync(resolve(backendRoot,'prisma/migrations/20261129000010_learning_library/migration.sql'),'utf8');
  const order=readFileSync(resolve(backendRoot,'prisma/migrations/20261129000011_library_reading_order/migration.sql'),'utf8');
  const releases=readFileSync(resolve(backendRoot,'prisma/migrations/20261130000012_publication_revisions/migration.sql'),'utf8');
  const navigation=readFileSync(resolve(backendRoot,'prisma/migrations/20261130000014_library_navigation/migration.sql'),'utf8');
  const readings=readFileSync(resolve(backendRoot,'prisma/migrations/20261130000015_library_topic_readings/migration.sql'),'utf8');
  const uploads=readFileSync(resolve(backendRoot,'prisma/migrations/20261130000016_file_01_private_upload/migration.sql'),'utf8');
  const originals=readFileSync(resolve(backendRoot,'prisma/migrations/20261130000017_file_02_originals/migration.sql'),'utf8');
  const revisionFiles=readFileSync(resolve(backendRoot,'prisma/migrations/20261130000021_build_revision_files/migration.sql'),'utf8');
  const inspections=readFileSync(resolve(backendRoot,'prisma/migrations/20261130000020_project_upload_inspections/migration.sql'),'utf8');
  const projectUploads=readFileSync(resolve(backendRoot,'prisma/migrations/20261130000019_project_file_uploads/migration.sql'),'utf8');
  const projects=readFileSync(resolve(backendRoot,'prisma/migrations/20261130000018_build_private_projects/migration.sql'),'utf8');
  const entryRevision=readFileSync(resolve(backendRoot,'prisma/migrations/20261130000013_library_entry_revision/migration.sql'),'utf8');
  const ingestion=readFileSync(resolve(backendRoot,'prisma/migrations/20261130000022_curriculum_ingestion/migration.sql'),'utf8');
  const continuity=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261207000025_continuity_kernel/migration.sql'),'utf8'));
  const readingPositions=readFileSync(resolve(backendRoot,'prisma/migrations/20261208000026_library_reading_positions/migration.sql'),'utf8');
  const accountPreference=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261208000027_account_workspace_preference/migration.sql'),'utf8'));
  const localLearning=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000028_local_learning_migration/migration.sql'),'utf8'));
  const guide=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000029_guide_continuity/migration.sql'),'utf8'));
  const projectSources=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000030_project_source_drafts/migration.sql'),'utf8'));
  const buildRuns=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000031_build_runs/migration.sql'),'utf8'));
  const buildDeployments=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000032_build_deployments/migration.sql'),'utf8'));
  const classroom=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000033_classroom_classwork/migration.sql'),'utf8'));
  const classworkStudy=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000034_classroom_study_gradebook/migration.sql'),'utf8'));
  const classroomCurriculum=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000035_classroom_curriculum/migration.sql'),'utf8'));
  const classroomAssessment=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000036_classroom_assessment/migration.sql'),'utf8'));
  const classroomGuide=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000037_classroom_guide/migration.sql'),'utf8'));
  const career=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000038_career_workspace/migration.sql'),'utf8'));
  const accountUpdates=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000039_notifications_support/migration.sql'),'utf8'));
  const settings=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000040_workspace_settings/migration.sql'),'utf8'));
  const organization=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000041_organization_audit/migration.sql'),'utf8'));
  const seatRequests=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000042_organization_seat_requests/migration.sql'),'utf8'));
  const organizationCohorts=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000043_organization_cohorts/migration.sql'),'utf8'));
  const organizationCurriculum=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000044_organization_curriculum/migration.sql'),'utf8'));
  const organizationAnalytics=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000045_organization_analytics/migration.sql'),'utf8'));
  const organizationNotifications=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000046_organization_notifications/migration.sql'),'utf8'));
  const organizationReportExports=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000047_organization_report_exports/migration.sql'),'utf8'));
  const guardianReports=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000048_guardian_reports/migration.sql'),'utf8'));
  const projectDraftTransfer=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000049_project_draft_transfer/migration.sql'),'utf8'));
  const guideConversationTransfer=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000050_guide_conversation_transfer/migration.sql'),'utf8'));
  const classroomEditorPositions=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000051_classroom_editor_positions/migration.sql'),'utf8'));
  const guideSavedView=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000052_guide_saved_view/migration.sql'),'utf8'));
  const supportIntakes=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000053_support_case_intakes/migration.sql'),'utf8'));
  const roleHomeTimestamps=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000054_role_home_timestamps/migration.sql'),'utf8'));
  const projectLearningOrigin=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000055_project_learning_origin/migration.sql'),'utf8'));
  const guideAskRuns=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000056_guide_ask_runs/migration.sql'),'utf8'));
  const publishedStudies=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000057_published_topic_studies/migration.sql'),'utf8'));
  const buildCopilot=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000058_build_copilot/migration.sql'),'utf8'));
  const buildApps=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000059_interactive_build_apps/migration.sql'),'utf8'));
  const guideVoiceClips=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000060_guide_voice_clips/migration.sql'),'utf8'));
  const classworkDraftTransfer=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000061_classwork_draft_transfer/migration.sql'),'utf8'));
  const classworkStudyTransfer=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000062_classwork_study_transfer/migration.sql'),'utf8'));
  const organizationTopicReference=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000063_organization_topic_reference/migration.sql'),'utf8'));
  const organizationMembershipEvents=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261209000064_organization_membership_events/migration.sql'),'utf8'));
  const careerMentoring=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000065_career_mentoring/migration.sql'),'utf8'));
  const teacherReviewTransfer=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000066_teacher_review_transfer/migration.sql'),'utf8'));
  const organizationSeatTransfer=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000067_organization_seat_transfer/migration.sql'),'utf8'));
  const teacherPreparation=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000068_teacher_preparation/migration.sql'),'utf8'));
  const teacherPreparationTransfer=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000069_teacher_preparation_transfer/migration.sql'),'utf8'));
  const teacherGrowth=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000070_teacher_growth/migration.sql'),'utf8'));
  const planDeferrals=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000072_plan_deferrals/migration.sql'),'utf8'));
  const learningStages=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000073_learning_stage_transfer/migration.sql'),'utf8'));
  const mentorHistory=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000074_earlier_mentor_history/migration.sql'),'utf8'));
  const stageConfirmation=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000075_stage_transition_confirmation/migration.sql'),'utf8'));
  const curriculumDrafts=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000076_earlier_curriculum_drafts/migration.sql'),'utf8'));
  const writtenQuestions=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000077_classroom_written_questions/migration.sql'),'utf8'));
  const guardianReportViews=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000071_guardian_report_views/migration.sql'),'utf8'));
  const earlierCareerDirections=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000078_earlier_career_directions/migration.sql'),'utf8'));
  const earlierClassroomSubmissions=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261210000079_earlier_classroom_submissions/migration.sql'),'utf8'));
  const classroomJoinRequests=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261214000080_classroom_join_requests/migration.sql'),'utf8'));
  const classroomProfilePhotos=splitSql(readFileSync(resolve(backendRoot,'prisma/migrations/20261215000081_classroom_profile_photos/migration.sql'),'utf8'));
  const classroomUpdates = [
    { version: 82, name: 'classroom-cover', directory: '20261219000082_classroom_cover' },
    { version: 83, name: 'classroom-cover-photo', directory: '20261219000083_classroom_cover_photo' },
    { version: 84, name: 'classroom-code-revision', directory: '20261219000084_classroom_code_revision' },
    { version: 85, name: 'classroom-code-status', directory: '20261219000085_classroom_code_status' },
    { version: 86, name: 'teacher-comment-bank', directory: '20261219000086_teacher_comment_bank' },
    { version: 87, name: 'classroom-announcements', directory: '20261219000087_classroom_announcements' },
    { version: 88, name: 'classroom-assignment-materials', directory: '20261220000088_classroom_assignment_materials' },
    { version: 89, name: 'assignment-distribution', directory: '20261220000089_assignment_distribution' },
    { version: 90, name: 'unsubmitted-work-marks', directory: '20261220000090_unsubmitted_work_marks' },
    { version: 91, name: 'classroom-management', directory: '20261220000091_classroom_management' },
    { version: 92, name: 'workspace-files', directory: '20261221000092_workspace_files' },
    { version: 93, name: 'workspace-apps', directory: '20261221000093_workspace_apps' },
    { version: 94, name: 'workspace-file-flows', directory: '20261221000094_workspace_file_flows' },
    { version: 95, name: 'calendar-flows', directory: '20261221000095_calendar_flows' },
    { version: 96, name: 'task-flows', directory: '20261221000096_task_flows' },
    { version: 97, name: 'message-flows', directory: '20261221000097_message_flows' },
    { version: 98, name: 'meeting-flows', directory: '20261221000098_meeting_flows' },
    { version: 99, name: 'workspace-file-access', directory: '20261222000099_workspace_file_access' },
    { version: 100, name: 'workspace-file-cleanup', directory: '20261222000100_workspace_file_cleanup' },
    { version: 101, name: 'workspace-file-visibility', directory: '20261222000101_workspace_file_visibility' },
    { version: 102, name: 'workspace-file-share-expiry', directory: '20261222000102_workspace_file_share_expiry' },
    { version: 103, name: 'workspace-comment-collab', directory: '20261223000103_workspace_comment_collab' },
    { version: 104, name: 'task-parity-fields', directory: '20261224000104_task_parity_fields' },
    { version: 105, name: 'message-depth', directory: '20261224000105_message_depth' },
    { version: 106, name: 'form-depth', directory: '20261224000106_form_depth' },
    { version: 107, name: 'assignment-lifecycle', directory: '20261227000107_assignment_lifecycle' },
    { version: 108, name: 'self-review-versions', directory: '20261227000108_self_review_versions' },
    { version: 109, name: 'project-guided-brief', directory: '20261229000109_project_guided_brief' },
    { version: 110, name: 'ai-usage-accounting', directory: '20261229000110_ai_usage_accounting' },
    { version: 111, name: 'classroom-teacher-approvals', directory: '20261229000111_classroom_teacher_approvals' },
    { version: 112, name: 'teacher-lesson-history', directory: '20261231000112_teacher_lesson_history' },
    { version: 113, name: 'classroom-studio', directory: '20261231000113_classroom_studio' },
  ].map(({ version, name, directory }) => {
    const statements = splitSql(readFileSync(resolve(backendRoot, 'prisma/migrations', directory, 'migration.sql'), 'utf8'));
    if (statements[0]?.trim() !== 'BEGIN' || statements.at(-1)?.trim() !== 'COMMIT') throw Error('INVALID_SQL_ARTIFACT');
    return registerMigration({ version, name, requires: [version - 1], statements: statements.slice(1, -1), reversible: false });
  });
  for (const statements of [classroomProfilePhotos, classroomJoinRequests, earlierClassroomSubmissions, earlierCareerDirections, writtenQuestions, curriculumDrafts, stageConfirmation, mentorHistory, learningStages, planDeferrals, guardianReportViews, teacherGrowth, teacherPreparationTransfer, teacherPreparation, organizationSeatTransfer, teacherReviewTransfer, careerMentoring, organizationMembershipEvents, organizationTopicReference, classworkStudyTransfer, classworkDraftTransfer, guideVoiceClips, publishedStudies, guideAskRuns, projectLearningOrigin, roleHomeTimestamps, supportIntakes, guideSavedView, classroomEditorPositions, guideConversationTransfer, projectDraftTransfer, guardianReports, continuity, accountPreference, localLearning, guide, projectSources, classworkStudy, classroomCurriculum, classroomAssessment, classroomGuide, career, accountUpdates, settings, organizationNotifications, organizationReportExports]) {
    if (statements[0]?.trim() !== 'BEGIN' || statements.at(-1)?.trim() !== 'COMMIT') throw Error('INVALID_SQL_ARTIFACT');
  }
  return [registerMigration({version:1,name:'data-01-workspace-domain',requires:[],statements:splitSql(sql),reversible:false}),
    registerMigration({version:2,name:'data-04-invitation-reissue',requires:[1],statements:splitSql(reissue),reversible:false}),
    registerMigration({version:3,name:'data-04-institution-approval',requires:[2],statements:splitSql(institution),reversible:false}),
    registerMigration({version:4,name:'file-03-downloads',requires:[3],statements:splitSql(downloads),reversible:false}),
    registerMigration({version:5,name:'data-06-command-revision',requires:[4],statements:splitSql(commands),reversible:false}),
    registerMigration({version:6,name:'data-09-admission',requires:[5],statements:splitSql(admission),reversible:false}),
    registerMigration({version:7,name:'job-01-outbox-delivery',requires:[6],statements:splitSql(delivery),reversible:false}),
    registerMigration({version:8,name:'job-02-workload-jobs',requires:[7],statements:splitSql(jobs),reversible:false}),
    registerMigration({version:9,name:'job-03-admission-events',requires:[8],statements:splitSql(limits),reversible:false}),
    registerMigration({version:10,name:'learning-library',requires:[9],statements:splitSql(library),reversible:false}),
    registerMigration({version:11,name:'library-reading-order',requires:[10],statements:splitSql(order),reversible:false}),
    registerMigration({version:12,name:'library-publication-revisions',requires:[11],statements:splitSql(releases),reversible:false}),
    registerMigration({version:13,name:'library-entry-revision',requires:[12],statements:splitSql(entryRevision),reversible:false}),
    registerMigration({version:14,name:'library-navigation',requires:[13],statements:splitSql(navigation),reversible:false}),
    registerMigration({version:15,name:'library-topic-readings',requires:[14],statements:splitSql(readings),reversible:false}),
    registerMigration({version:16,name:'file-01-private-upload',requires:[15],statements:splitSql(uploads),reversible:false}),
    registerMigration({version:17,name:'file-02-originals',requires:[16],statements:splitSql(originals),reversible:false}),
    registerMigration({version:18,name:'build-private-projects',requires:[17],statements:splitSql(projects),reversible:false}),
    registerMigration({version:19,name:'project-file-uploads',requires:[18],statements:splitSql(projectUploads),reversible:false}),
    registerMigration({version:20,name:'project-upload-inspections',requires:[19],statements:splitSql(inspections),reversible:false}),
    registerMigration({version:21,name:'build-revision-files',requires:[20],statements:splitSql(revisionFiles),reversible:false}),
    registerMigration({version:22,name:'curriculum-ingestion',requires:[21],statements:splitSql(ingestion),reversible:false}),
    // Versions 23 and 24 evolve the separate curriculum master. The data job owns the workspace domain.
    registerMigration({version:25,name:'continuity-kernel',requires:[22],statements:continuity.slice(1,-1),reversible:false}),
    registerMigration({version:26,name:'library-reading-positions',requires:[15],statements:splitSql(readingPositions),reversible:false}),
    registerMigration({version:27,name:'account-workspace-preference',requires:[1],statements:accountPreference.slice(1,-1),reversible:false}),
    registerMigration({version:28,name:'local-learning-migration',requires:[1],statements:localLearning.slice(1,-1),reversible:false}),
    registerMigration({version:29,name:'guide-continuity',requires:[1],statements:guide.slice(1,-1),reversible:false}),
    registerMigration({version:30,name:'project-source-drafts',requires:[18],statements:projectSources.slice(1,-1),reversible:false}),
    registerMigration({version:31,name:'build-runs',requires:[30],statements:buildRuns.slice(1,-1),reversible:false}),
    registerMigration({version:32,name:'build-deployments',requires:[31],statements:buildDeployments.slice(1,-1),reversible:false}),
    registerMigration({version:33,name:'classroom-classwork',requires:[1],statements:classroom.slice(1,-1),reversible:false}),
    registerMigration({version:34,name:'classroom-study-gradebook',requires:[33],statements:classworkStudy.slice(1,-1),reversible:false}),
    registerMigration({version:35,name:'classroom-curriculum',requires:[34],statements:classroomCurriculum.slice(1,-1),reversible:false}),
    registerMigration({version:36,name:'classroom-assessment',requires:[35],statements:classroomAssessment.slice(1,-1),reversible:false}),
    registerMigration({version:37,name:'classroom-guide',requires:[29,36],statements:classroomGuide.slice(1,-1),reversible:false}),
    registerMigration({version:38,name:'career-workspace',requires:[18],statements:career.slice(1,-1),reversible:false}),
    registerMigration({version:39,name:'notifications-support',requires:[33],statements:accountUpdates.slice(1,-1),reversible:false}),
    registerMigration({version:40,name:'workspace-settings',requires:[25,27],statements:settings.slice(1,-1),reversible:false}),
    registerMigration({version:41,name:'organization-audit',requires:[3],statements:organization.slice(1,-1),reversible:false}),
    registerMigration({version:42,name:'organization-seat-requests',requires:[41],statements:seatRequests.slice(1,-1),reversible:false}),
    registerMigration({version:43,name:'organization-cohorts',requires:[42],statements:organizationCohorts.slice(1,-1),reversible:false}),
    registerMigration({version:44,name:'organization-curriculum',requires:[43],statements:organizationCurriculum.slice(1,-1),reversible:false}),
    registerMigration({version:45,name:'organization-analytics',requires:[44],statements:organizationAnalytics.slice(1,-1),reversible:false}),
    registerMigration({version:46,name:'organization-notifications',requires:[45],statements:organizationNotifications.slice(1,-1),reversible:false}),
    registerMigration({version:47,name:'organization-report-exports',requires:[46],statements:organizationReportExports.slice(1,-1),reversible:false}),
    registerMigration({version:48,name:'guardian-reports',requires:[33],statements:guardianReports.slice(1,-1),reversible:false}),
    registerMigration({version:49,name:'project-draft-transfer',requires:[25,28],statements:projectDraftTransfer.slice(1,-1),reversible:false}),
    registerMigration({version:50,name:'guide-conversation-transfer',requires:[29,49],statements:guideConversationTransfer.slice(1,-1),reversible:false}),
    registerMigration({version:51,name:'classroom-editor-positions',requires:[36],statements:classroomEditorPositions.slice(1,-1),reversible:false}),
    registerMigration({version:52,name:'guide-saved-view',requires:[50],statements:guideSavedView.slice(1,-1),reversible:false}),
    registerMigration({version:53,name:'support-case-intakes',requires:[39],statements:supportIntakes.slice(1,-1),reversible:false}),
    registerMigration({version:54,name:'role-home-timestamps',requires:[44,48],statements:roleHomeTimestamps.slice(1,-1),reversible:false}),
    registerMigration({version:55,name:'project-learning-origin',requires:[18],statements:projectLearningOrigin.slice(1,-1),reversible:false}),
    registerMigration({version:56,name:'guide-ask-runs',requires:[52],statements:guideAskRuns.slice(1,-1),reversible:false}),
    registerMigration({version:57,name:'published-topic-studies',requires:[1],statements:publishedStudies.slice(1,-1),reversible:false}),
    registerMigration({version:58,name:'build-copilot',requires:[30],statements:buildCopilot.slice(1,-1),reversible:false}),
    registerMigration({version:59,name:'interactive-build-apps',requires:[31,32],statements:buildApps.slice(1,-1),reversible:false}),
    registerMigration({version:60,name:'guide-voice-clips',requires:[56],statements:guideVoiceClips.slice(1,-1),reversible:false}),
    registerMigration({version:61,name:'classwork-draft-transfer',requires:[50,51],statements:classworkDraftTransfer.slice(1,-1),reversible:false}),
    registerMigration({version:62,name:'classwork-study-transfer',requires:[61],statements:classworkStudyTransfer.slice(1,-1),reversible:false}),
    registerMigration({version:63,name:'organization-topic-reference',requires:[44],statements:organizationTopicReference.slice(1,-1),reversible:false}),
    registerMigration({version:64,name:'organization-membership-events',requires:[46],statements:organizationMembershipEvents.slice(1,-1),reversible:false}),
    registerMigration({version:65,name:'career-mentoring',requires:[37,38],statements:careerMentoring.slice(1,-1),reversible:false}),
    registerMigration({version:66,name:'teacher-review-transfer',requires:[51,62],statements:teacherReviewTransfer.slice(1,-1),reversible:false}),
    registerMigration({version:67,name:'organization-seat-transfer',requires:[42,66],statements:organizationSeatTransfer.slice(1,-1),reversible:false}),
    registerMigration({version:68,name:'teacher-preparation',requires:[36,67],statements:teacherPreparation.slice(1,-1),reversible:false}),
    registerMigration({version:69,name:'teacher-preparation-transfer',requires:[68],statements:teacherPreparationTransfer.slice(1,-1),reversible:false}),
    registerMigration({version:70,name:'teacher-growth',requires:[65,69],statements:teacherGrowth.slice(1,-1),reversible:false}),
    registerMigration({version:71,name:'guardian-report-views',requires:[48,54],statements:guardianReportViews.slice(1,-1),reversible:false}),
    registerMigration({version:72,name:'plan-deferrals',requires:[27,69],statements:planDeferrals.slice(1,-1),reversible:false}),
    registerMigration({version:73,name:'learning-stage-transfer',requires:[72],statements:learningStages.slice(1,-1),reversible:false}),
    registerMigration({version:74,name:'earlier-mentor-history',requires:[73],statements:mentorHistory.slice(1,-1),reversible:false}),
    registerMigration({version:75,name:'stage-transition-confirmation',requires:[74],statements:stageConfirmation.slice(1,-1),reversible:false}),
    registerMigration({version:76,name:'earlier-curriculum-drafts',requires:[75],statements:curriculumDrafts.slice(1,-1),reversible:false}),
    registerMigration({version:77,name:'classroom-written-questions',requires:[76],statements:writtenQuestions.slice(1,-1),reversible:false}),
    registerMigration({version:78,name:'earlier-career-directions',requires:[77],statements:earlierCareerDirections.slice(1,-1),reversible:false}),
    registerMigration({version:79,name:'earlier-classroom-submissions',requires:[78],statements:earlierClassroomSubmissions.slice(1,-1),reversible:false}),
    registerMigration({version:80,name:'classroom-join-requests',requires:[79],statements:classroomJoinRequests.slice(1,-1),reversible:false}),
    registerMigration({version:81,name:'classroom-profile-photos',requires:[80],statements:classroomProfilePhotos.slice(1,-1),reversible:false}),
    ...classroomUpdates];
}
