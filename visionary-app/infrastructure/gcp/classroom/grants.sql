-- Substitute the quoted workspace runtime role in the approved product schema.
GRANT SELECT (uid, workspace_id, approved_at, expires_at, revoked_at) ON product.classroom_teacher_approvals TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.classroom_drops TO WORKSPACE_ROLE;
GRANT UPDATE (payload) ON product.classroom_drops TO WORKSPACE_ROLE;
GRANT UPDATE (trashed,studio_groups,studio_revision) ON product.classrooms TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.classrooms, product.classroom_enrollments, product.assignments,
  product.assignment_versions, product.submissions, product.classwork_drafts, product.submission_revisions,
  product.submission_review_drafts, product.submission_reviews, product.classroom_commands, product.classwork_studies,
  product.classwork_study_attempts, product.classroom_gradebook_preferences, product.resources, product.resource_drafts,
  product.classwork_response_drafts, product.teacher_comment_banks TO WORKSPACE_ROLE;
GRANT UPDATE (comments,revision) ON product.teacher_comment_banks TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.classroom_work_marks TO WORKSPACE_ROLE;
GRANT UPDATE (status,revision) ON product.classroom_work_marks TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.classroom_announcements TO WORKSPACE_ROLE;
GRANT UPDATE (sort_at,previous_sort_at,message,revision,replies,removed) ON product.classroom_announcements TO WORKSPACE_ROLE;
GRANT UPDATE (revision,title,instructions,curriculum_link,editor_position,updated_at,checks) ON product.resource_drafts TO WORKSPACE_ROLE;
GRANT UPDATE (name,subject,management_revision,submission_alerts,archived,sort_rank,teacher_name,teacher_photo,cover_design,cover_tint,cover_photo,cover_revision,
  join_code,code_enabled,code_revision) ON product.classrooms TO WORKSPACE_ROLE;
-- Listing a learner's classes refreshes their displayed name and photo together.
GRANT UPDATE (revoked_at,status,joined_at,learner_name,learner_photo) ON product.classroom_enrollments TO WORKSPACE_ROLE;
GRANT UPDATE (title,instructions,max_points,draft_revision,current_version,updated_at,practice_questions,curriculum_link,due_date,rubric,checks,materials,plan,lifecycle_state,lifecycle_revision) ON product.assignments TO WORKSPACE_ROLE;
GRANT UPDATE (assignment_version,current_revision,state) ON product.submissions TO WORKSPACE_ROLE;
GRANT UPDATE (revision,answer,step,updated_at,editor_position) ON product.classwork_drafts TO WORKSPACE_ROLE;
GRANT UPDATE (responses) ON product.classwork_response_drafts TO WORKSPACE_ROLE;
GRANT UPDATE (revision,feedback,points,rubric_scores,updated_at,editor_position) ON product.submission_review_drafts TO WORKSPACE_ROLE;
GRANT UPDATE (question,mode,position,selected_option,revision,round,updated_at,editor_position) ON product.classwork_studies TO WORKSPACE_ROLE;
GRANT UPDATE (assignment_id,status,revision,updated_at) ON product.classroom_gradebook_preferences TO WORKSPACE_ROLE;
GRANT SELECT(uid), UPDATE("updatedAt") ON product.persons TO WORKSPACE_ROLE;
GRANT SELECT(id,uid), UPDATE("updatedAt") ON product.workspaces TO WORKSPACE_ROLE;
GRANT SELECT(id,uid,"workspaceId",role), UPDATE("updatedAt") ON product.workspace_memberships TO WORKSPACE_ROLE;
GRANT SELECT(uid,"resourceType","resourceId") ON product.deletion_tombstones TO WORKSPACE_ROLE;
GRANT SELECT ON product.curriculum_releases, product.curriculum_sources, product.board_master, product.grade_master,
  product.subject_master, product.book_master, product.chapter_master, product.topic_master TO WORKSPACE_ROLE;
