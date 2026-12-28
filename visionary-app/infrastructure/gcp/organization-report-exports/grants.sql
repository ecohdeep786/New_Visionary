-- Apply after migration 47 with distinct application and existing export worker roles.
GRANT SELECT (id, uid, name, "isPersonal") ON product.workspaces TO REPORT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, "workspaceId", role) ON product.workspace_memberships TO REPORT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, "workspaceId", "administratorUid", policy, "approvedAt", "expiresAt", "revokedAt")
  ON product.institution_approvals TO REPORT_EXPORT_WORKER_ROLE;
GRANT SELECT (uid, "resourceType", "resourceId") ON product.deletion_tombstones TO REPORT_EXPORT_WORKER_ROLE;
GRANT SELECT ON product.organization_report_exports TO WORKSPACE_ROLE, REPORT_EXPORT_WORKER_ROLE;
GRANT INSERT (id, snapshot_id, workspace_id, approval_id, source_revision, membership_id)
  ON product.organization_report_exports TO WORKSPACE_ROLE;
GRANT UPDATE (state, updated_at, due_at, lease, attempt, generation, digest, byte_size, download_until)
  ON product.organization_report_exports TO REPORT_EXPORT_WORKER_ROLE;
GRANT SELECT ON product.organization_analytics_snapshots TO WORKSPACE_ROLE, REPORT_EXPORT_WORKER_ROLE;
GRANT INSERT (id, uid, "workspaceId", operation, "actorType", "actorUid", "resourceType", "resourceId", outcome)
  ON product.audit_events TO WORKSPACE_ROLE, REPORT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", "resultJson"),
  INSERT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", "resultJson", "attemptedAt", "committedAt", revision)
  ON product.command_results TO WORKSPACE_ROLE;
