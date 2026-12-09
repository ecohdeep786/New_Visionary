-- Apply after migration 44 with the reviewed WORKSPACE_ROLE.
GRANT SELECT ON product.curriculum_releases, product.curriculum_sources, product.board_master, product.grade_master,
  product.subject_master, product.book_master, product.chapter_master, product.topic_master TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.organization_curriculum_assignments, product.organization_curriculum_editors TO WORKSPACE_ROLE;
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER ON product.organization_curriculum_assignments, product.organization_curriculum_editors FROM WORKSPACE_ROLE;
REVOKE UPDATE (id, workspace_id, cohort_id, approval_id, cohort_revision, release_id, topic_id, source_digest, topic_title, release_revision, assigned_at)
  ON product.organization_curriculum_assignments FROM WORKSPACE_ROLE;
REVOKE UPDATE (membership_id, approval_id) ON product.organization_curriculum_editors FROM WORKSPACE_ROLE;
GRANT UPDATE (revision, withdrawn_at) ON product.organization_curriculum_assignments TO WORKSPACE_ROLE;
GRANT UPDATE (draft_revision, draft, view_revision, view) ON product.organization_curriculum_editors TO WORKSPACE_ROLE;
GRANT INSERT (id, uid, "workspaceId", operation, "actorType", "actorUid", "resourceType", "resourceId", outcome)
  ON product.audit_events TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", revision, "resultJson"),
  INSERT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", revision, "resultJson", "attemptedAt", "committedAt")
  ON product.command_results TO WORKSPACE_ROLE;
