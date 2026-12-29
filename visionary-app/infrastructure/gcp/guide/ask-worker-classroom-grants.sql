-- This addition is required when the worker handles Classroom questions.
GRANT SELECT (uid, workspace_id, approved_at, expires_at, revoked_at) ON product.classroom_teacher_approvals TO GUIDE_WORKER_ROLE;
GRANT SELECT (id, classroom_id, assignment_id, assignment_version, learner_uid, learner_workspace_id, current_revision)
  ON product.submissions TO GUIDE_WORKER_ROLE;
GRANT SELECT (id, workspace_id, teacher_uid, archived) ON product.classrooms TO GUIDE_WORKER_ROLE;
GRANT SELECT (id, classroom_id, learner_uid, learner_workspace_id, status, revoked_at) ON product.classroom_enrollments TO GUIDE_WORKER_ROLE;
GRANT SELECT (id, classroom_id, current_version, lifecycle_state, plan) ON product.assignments TO GUIDE_WORKER_ROLE;
GRANT SELECT (assignment_id, version_no, title, curriculum_link) ON product.assignment_versions TO GUIDE_WORKER_ROLE;
GRANT SELECT ON product.curriculum_releases, product.curriculum_sources, product.board_master, product.grade_master,
  product.subject_master, product.book_master, product.chapter_master, product.topic_master TO GUIDE_WORKER_ROLE;
