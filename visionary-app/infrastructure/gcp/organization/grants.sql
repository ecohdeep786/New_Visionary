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

-- Membership revocation locks the current owner and grant, clears the member's
-- matching saved selection, and records a receipt and outbox event.
GRANT SELECT (uid), UPDATE ("updatedAt") ON product.persons TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, name, "isPersonal"), UPDATE ("updatedAt") ON product.workspaces TO WORKSPACE_ROLE;
GRANT SELECT, DELETE ON product.workspace_memberships TO WORKSPACE_ROLE;
GRANT UPDATE ("updatedAt") ON product.workspace_memberships TO WORKSPACE_ROLE;
GRANT SELECT (uid, "lastWorkspaceId", revision), UPDATE ("lastWorkspaceId", revision, "updatedAt")
  ON product.account_preferences TO WORKSPACE_ROLE;
GRANT SELECT (id, "commandId", uid, "workspaceId", kind, status, "payloadDigest"),
  INSERT (id, "commandId", uid, "workspaceId", kind, status, "payloadDigest", "committedAt", "resultJson")
  ON product.command_results TO WORKSPACE_ROLE;
GRANT INSERT (id, uid, "workspaceId", operation, "actorType", "actorUid", "resourceType", "resourceId", outcome, "createdAt")
  ON product.audit_events TO WORKSPACE_ROLE;
GRANT INSERT (id, uid, "workspaceId", topic, payload) ON product.outbox_events TO WORKSPACE_ROLE;
GRANT USAGE ON SEQUENCE product.outbox_events_cursor_seq TO WORKSPACE_ROLE;
