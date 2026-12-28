-- Apply to the approved workspace runtime role in the same realm as migration 6.
GRANT SELECT, INSERT ON product.admission_assurances, product.guardian_admission_links TO WORKSPACE_ROLE;
GRANT UPDATE (classification, "reviewerUid", "evidenceRef", policy, "issuedAt", "expiresAt", "revokedAt", revision)
  ON product.admission_assurances TO WORKSPACE_ROLE;
GRANT UPDATE ("guardianUid", state, policy, revision, "minorAssuranceRevision", "guardianAssuranceRevision",
  "reviewerUid", "evidenceRef", "expiresAt", "confirmedAt", "revokedAt")
  ON product.guardian_admission_links TO WORKSPACE_ROLE;
GRANT SELECT (uid), INSERT (uid, "updatedAt"), UPDATE ("updatedAt") ON product.persons TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "resourceType") ON product.deletion_tombstones TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "commandId", kind, status, "payloadDigest", revision),
  INSERT (id, uid, "commandId", kind, status, "payloadDigest", "resultJson", "committedAt", revision)
  ON product.command_results TO WORKSPACE_ROLE;
GRANT SELECT (id), INSERT (id, uid, "actorType", "actorUid", operation, "resourceType", "resourceId", outcome)
  ON product.audit_events TO WORKSPACE_ROLE;
GRANT SELECT (id), INSERT (id, uid, topic, payload) ON product.outbox_events TO WORKSPACE_ROLE;
GRANT USAGE ON SEQUENCE product."outbox_events_cursor_seq" TO WORKSPACE_ROLE;
