-- The worker role is distinct from the product, migration and model service roles.
GRANT USAGE ON SCHEMA product TO GUIDE_WORKER_ROLE;
GRANT SELECT (uid) ON product.persons TO GUIDE_WORKER_ROLE;
GRANT SELECT (id, uid, "isPersonal") ON product.workspaces TO GUIDE_WORKER_ROLE;
GRANT SELECT (uid, "workspaceId", role) ON product.workspace_memberships TO GUIDE_WORKER_ROLE;
GRANT SELECT (uid, "resourceType", "resourceId") ON product.deletion_tombstones TO GUIDE_WORKER_ROLE;

GRANT SELECT (id, uid, "workspaceId", "sourceRevision", "contextKind", "contextId", "archivedAt"),
  UPDATE ("updatedAt") ON product.guide_conversations TO GUIDE_WORKER_ROLE;
GRANT SELECT ("conversationId", "text", revision),
  UPDATE ("text", revision, "selectionStart", "selectionEnd", "scrollTop", "updatedAt")
  ON product.guide_drafts TO GUIDE_WORKER_ROLE;
GRANT SELECT (id, status, "conversationId", "adapterVersion", "draftRevision", "requestDigest"), UPDATE (status, "updatedAt")
  ON product.guide_runs TO GUIDE_WORKER_ROLE;
GRANT SELECT, DELETE ON product.guide_ask_jobs TO GUIDE_WORKER_ROLE;
GRANT UPDATE (attempt, lease_token, lease_until, requested_at) ON product.guide_ask_jobs TO GUIDE_WORKER_ROLE;
GRANT SELECT ("conversationId", sequence), INSERT ("conversationId", sequence, role, "text", sources, cards, "runId")
  ON product.guide_turns TO GUIDE_WORKER_ROLE;
GRANT SELECT ("runId", sequence), INSERT ("runId", sequence, state) ON product.guide_run_events TO GUIDE_WORKER_ROLE;
GRANT SELECT, INSERT ON product.guide_ask_worker_health TO GUIDE_WORKER_ROLE;
GRANT UPDATE (adapter_version, checked_at) ON product.guide_ask_worker_health TO GUIDE_WORKER_ROLE;
