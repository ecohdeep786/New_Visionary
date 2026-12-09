-- Apply after migration 46 with the reviewed WORKSPACE_ROLE.
GRANT SELECT ON product.organization_notifications TO WORKSPACE_ROLE;
GRANT SELECT ON product.organization_notification_reads TO WORKSPACE_ROLE;
GRANT INSERT (membership_id, approval_id, event_id) ON product.organization_notification_reads TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.organization_notification_positions TO WORKSPACE_ROLE;
GRANT UPDATE (revision, filter, after_id, selected_id, scroll_top) ON product.organization_notification_positions TO WORKSPACE_ROLE;
GRANT SELECT (id, "workspaceId", operation, "resourceType", "resourceId", outcome, "createdAt")
  ON product.audit_events TO WORKSPACE_ROLE;
GRANT SELECT (id, "workspaceId", "approvedAt") ON product.institution_approvals TO WORKSPACE_ROLE;
GRANT SELECT (id, workspace_id, name) ON product.organization_cohorts TO WORKSPACE_ROLE;
GRANT SELECT (id, workspace_id, topic_title) ON product.organization_curriculum_assignments TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", revision, "resultJson"),
  INSERT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", revision, "resultJson", "attemptedAt", "committedAt")
  ON product.command_results TO WORKSPACE_ROLE;
