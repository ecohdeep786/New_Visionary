-- This addition is required when the worker handles Classroom questions.
GRANT SELECT (id, classroom_id, assignment_id, assignment_version, learner_uid, learner_workspace_id)
  ON product.submissions TO GUIDE_WORKER_ROLE;
GRANT SELECT (id, workspace_id, teacher_uid) ON product.classrooms TO GUIDE_WORKER_ROLE;
GRANT SELECT (classroom_id, learner_uid, learner_workspace_id, revoked_at) ON product.classroom_enrollments TO GUIDE_WORKER_ROLE;
GRANT SELECT (assignment_id, version_no, title, curriculum_link) ON product.assignment_versions TO GUIDE_WORKER_ROLE;
GRANT SELECT ON product.curriculum_releases, product.curriculum_sources, product.board_master, product.grade_master,
  product.subject_master, product.book_master, product.chapter_master, product.topic_master TO GUIDE_WORKER_ROLE;
