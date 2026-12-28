-- Apply to the reviewed WORKSPACE_ROLE after migration 48.
GRANT SELECT, INSERT ON product.guardian_links, product.guardian_report_snapshots,
  product.guardian_questions, product.guardian_report_positions, product.guardian_notifications TO WORKSPACE_ROLE;
GRANT UPDATE (guardian_uid, guardian_workspace, guardian_name, reviewer_uid, proof_ref, verified_until,
  consented_at, consent_until, learner_name, period_from, period_to, revoked_at, revision)
  ON product.guardian_links TO WORKSPACE_ROLE;
GRANT UPDATE (link_id, snapshot_id, section, scroll_top, prompt, question_id, revision)
  ON product.guardian_report_positions TO WORKSPACE_ROLE;
GRANT UPDATE (read_at) ON product.guardian_notifications TO WORKSPACE_ROLE;
GRANT SELECT (id, learner_uid, learner_workspace_id) ON product.submissions TO WORKSPACE_ROLE;
GRANT SELECT (submission_id, released_at) ON product.submission_reviews TO WORKSPACE_ROLE;
GRANT INSERT (id, uid, "workspaceId", operation, "actorType", "actorUid", "resourceType", "resourceId", outcome)
  ON product.audit_events TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", "resultJson"),
  INSERT (id, uid, "workspaceId", "commandId", kind, status, "payloadDigest", "resultJson", "attemptedAt", "committedAt", revision)
  ON product.command_results TO WORKSPACE_ROLE;
