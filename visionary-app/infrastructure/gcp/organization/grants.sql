-- Substitute the reviewed workspace runtime role. Run with the schema owner.
REVOKE UPDATE, DELETE, TRUNCATE ON product.audit_events FROM WORKSPACE_ROLE;
REVOKE UPDATE (id, uid, "workspaceId", operation, "actorType", "actorUid", "resourceType", "resourceId", outcome, ip, "userAgent", "createdAt")
  ON product.audit_events FROM WORKSPACE_ROLE;
GRANT SELECT (id, "workspaceId", "administratorUid", policy, "approvedAt", "expiresAt", "revokedAt")
  ON product.institution_approvals TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "workspaceId", operation, "actorType", "actorUid", "resourceType", "resourceId", outcome, "createdAt")
  ON product.audit_events TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.organization_audit_positions TO WORKSPACE_ROLE;
GRANT UPDATE (approval_id, revision, period_days, source, page_cursor, event_id, updated_at)
  ON product.organization_audit_positions TO WORKSPACE_ROLE;
