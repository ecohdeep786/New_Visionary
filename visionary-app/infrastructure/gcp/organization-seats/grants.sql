-- Apply after migration 67 with the reviewed WORKSPACE_ROLE.
GRANT SELECT, INSERT ON product.billing_earlier_seat_requests TO WORKSPACE_ROLE;
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER ON product.billing_earlier_seat_requests FROM WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.billing_seat_drafts, product.billing_seat_requests TO WORKSPACE_ROLE;
REVOKE DELETE, TRUNCATE, TRIGGER ON product.billing_seat_drafts FROM WORKSPACE_ROLE;
REVOKE UPDATE ("membership_id") ON product.billing_seat_drafts FROM WORKSPACE_ROLE;
GRANT UPDATE (approval_id, revision, seat_count, purpose, updated_at) ON product.billing_seat_drafts TO WORKSPACE_ROLE;
REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER ON product.billing_seat_requests FROM WORKSPACE_ROLE;
REVOKE UPDATE (id, workspace_id, approval_id, requested_by, seats, purpose, submitted_at) ON product.billing_seat_requests FROM WORKSPACE_ROLE;
GRANT UPDATE (withdrawn_at) ON product.billing_seat_requests TO WORKSPACE_ROLE;
GRANT INSERT (id, uid, "workspaceId", operation, "actorType", "actorUid", "resourceType", "resourceId", outcome)
  ON product.audit_events TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", revision, "resultJson"),
  INSERT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", revision, "resultJson", "attemptedAt", "committedAt")
  ON product.command_results TO WORKSPACE_ROLE;
