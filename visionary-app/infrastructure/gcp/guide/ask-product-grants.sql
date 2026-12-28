-- Apply only to the Ask-enabled product role after migration 56.
GRANT INSERT (id, "conversationId", status, "adapterVersion", "draftRevision", "requestDigest"), UPDATE (status, "updatedAt")
  ON product.guide_runs TO WORKSPACE_ROLE;
GRANT INSERT ("runId", sequence, state) ON product.guide_run_events TO WORKSPACE_ROLE;
GRANT SELECT (run_id, cancel_requested), INSERT (run_id, request), UPDATE (cancel_requested)
  ON product.guide_ask_jobs TO WORKSPACE_ROLE;
GRANT SELECT ON product.guide_ask_worker_health TO WORKSPACE_ROLE;
