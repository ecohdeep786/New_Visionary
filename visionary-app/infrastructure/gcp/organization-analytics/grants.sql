-- Apply after migration 45 with the reviewed WORKSPACE_ROLE.
GRANT SELECT ON product.organization_cohorts, product.organization_cohort_members, product.organization_curriculum_assignments TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.organization_analytics_snapshots, product.organization_analytics_positions TO WORKSPACE_ROLE;
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER ON product.organization_analytics_snapshots, product.organization_analytics_positions FROM WORKSPACE_ROLE;
REVOKE UPDATE (id, workspace_id, approval_id, cohort_id, cohort_name, period_days, source, period_start, captured_at, source_revision, metrics, activity)
  ON product.organization_analytics_snapshots FROM WORKSPACE_ROLE;
REVOKE UPDATE (membership_id, approval_id) ON product.organization_analytics_positions FROM WORKSPACE_ROLE;
GRANT UPDATE (revision, snapshot_id, detail, history_after, activity_after) ON product.organization_analytics_positions TO WORKSPACE_ROLE;
GRANT SELECT (id, "workspaceId", operation, "resourceId", "resourceType", outcome, "createdAt"),
  INSERT (id, uid, "workspaceId", operation, "actorType", "actorUid", "resourceId", "resourceType", outcome)
  ON product.audit_events TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", revision, "resultJson"),
  INSERT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", revision, "resultJson", "attemptedAt", "committedAt")
  ON product.command_results TO WORKSPACE_ROLE;
