-- Bind TUTOR_WORKER_ROLE to the separate tutor worker identity.
GRANT USAGE ON SCHEMA product TO TUTOR_WORKER_ROLE;
GRANT SELECT (uid) ON product.persons TO TUTOR_WORKER_ROLE;
GRANT SELECT (id,uid,"isPersonal") ON product.workspaces TO TUTOR_WORKER_ROLE;
GRANT SELECT (uid,"workspaceId",role) ON product.workspace_memberships TO TUTOR_WORKER_ROLE;
GRANT SELECT (uid,"resourceType","resourceId") ON product.deletion_tombstones TO TUTOR_WORKER_ROLE;
GRANT SELECT ON product.curriculum_releases, product.curriculum_sources, product.board_master, product.grade_master,
  product.subject_master, product.book_master, product.chapter_master, product.topic_master,
  product.subtopic_master, product.published_topic_studies, product.concept_prerequisites TO TUTOR_WORKER_ROLE;
