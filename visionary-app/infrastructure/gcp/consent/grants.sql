-- Account consent reads and revocation for the reviewed, quoted WORKSPACE_ROLE.
GRANT SELECT (uid), UPDATE ("updatedAt") ON product.persons TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "resourceType") ON product.deletion_tombstones TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, purpose, "resourceId", "consentVersion", "grantedAt", "expiresAt", "revokedAt"),
  UPDATE ("revokedAt") ON product.consent_grants TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, purpose, "resourceId", "consentVersion", "revokedAt"),
  UPDATE ("revokedAt") ON product.share_grants TO WORKSPACE_ROLE;
GRANT SELECT (id), INSERT (id, uid, operation, "actorType", "actorUid", "resourceType", "resourceId", outcome, "createdAt")
  ON product.audit_events TO WORKSPACE_ROLE;
GRANT SELECT (id), INSERT (id, uid, topic, payload, status, "createdAt") ON product.outbox_events TO WORKSPACE_ROLE;
GRANT USAGE ON SEQUENCE product.outbox_events_cursor_seq TO WORKSPACE_ROLE;
