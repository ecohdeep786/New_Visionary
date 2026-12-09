-- Apply after migration 43 with the reviewed WORKSPACE_ROLE.
GRANT SELECT, INSERT ON product.organization_cohorts, product.organization_cohort_editors, product.organization_cohort_members TO WORKSPACE_ROLE;
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER ON product.organization_cohorts, product.organization_cohort_editors FROM WORKSPACE_ROLE;
REVOKE UPDATE (id, workspace_id, approval_id, created_at) ON product.organization_cohorts FROM WORKSPACE_ROLE;
REVOKE UPDATE (membership_id, approval_id) ON product.organization_cohort_editors FROM WORKSPACE_ROLE;
GRANT UPDATE (name, purpose, revision, updated_at, archived_at) ON product.organization_cohorts TO WORKSPACE_ROLE;
GRANT UPDATE (draft_revision, draft_name, draft_purpose, draft_cohort_id, draft_base_revision, view_revision, view_status, view_search, view_after, view_cohort_id)
  ON product.organization_cohort_editors TO WORKSPACE_ROLE;
REVOKE UPDATE, TRUNCATE, TRIGGER ON product.organization_cohort_members FROM WORKSPACE_ROLE;
REVOKE UPDATE (cohort_id, workspace_id, member_uid, added_at) ON product.organization_cohort_members FROM WORKSPACE_ROLE;
GRANT DELETE ON product.organization_cohort_members TO WORKSPACE_ROLE;
GRANT INSERT (id, uid, "workspaceId", operation, "actorType", "actorUid", "resourceType", "resourceId", outcome)
  ON product.audit_events TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", revision, "resultJson"),
  INSERT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", revision, "resultJson", "attemptedAt", "committedAt")
  ON product.command_results TO WORKSPACE_ROLE;
