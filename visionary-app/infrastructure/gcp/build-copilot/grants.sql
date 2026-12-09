-- Bind the two placeholders to separate, quoted runtime roles.
GRANT USAGE ON SCHEMA product TO COPILOT_WORKER_ROLE;
GRANT SELECT(uid), UPDATE("updatedAt") ON product.persons TO COPILOT_WORKER_ROLE;
GRANT SELECT(id,uid), UPDATE("updatedAt") ON product.workspaces TO COPILOT_WORKER_ROLE;
GRANT SELECT(id,uid,"workspaceId",role), UPDATE("updatedAt") ON product.workspace_memberships TO COPILOT_WORKER_ROLE;
GRANT SELECT(uid,"resourceType","resourceId") ON product.deletion_tombstones TO COPILOT_WORKER_ROLE;
GRANT SELECT(id,owner_uid,workspace_id) ON product.build_projects TO COPILOT_WORKER_ROLE;
GRANT SELECT, DELETE ON product.build_copilot_jobs TO COPILOT_WORKER_ROLE;
GRANT UPDATE(attempt,lease_token,lease_until,available_at) ON product.build_copilot_jobs TO COPILOT_WORKER_ROLE;
GRANT SELECT ON product.build_copilot_runs TO COPILOT_WORKER_ROLE;
GRANT UPDATE(status,revision,progress,updated_at) ON product.build_copilot_runs TO COPILOT_WORKER_ROLE;
GRANT INSERT(run_id,digest,proposal) ON product.build_patch_proposals TO COPILOT_WORKER_ROLE;
GRANT SELECT, INSERT, UPDATE(adapter_version,checked_at) ON product.build_copilot_worker_health TO COPILOT_WORKER_ROLE;

GRANT SELECT ON product.build_copilot_prompts, product.build_copilot_runs, product.build_patch_proposals,
  product.build_copilot_worker_health TO PROJECT_ROLE;
GRANT INSERT(project_id,revision,prompt,last_command), UPDATE(revision,prompt,last_command,updated_at)
  ON product.build_copilot_prompts TO PROJECT_ROLE;
GRANT INSERT(run_id,project_id,head_revision,prompt_revision,prompt,source_digest,command_digest,request_digest,adapter_version),
  UPDATE(status,revision,progress,updated_at,apply_command,applied_revision,applied_digest) ON product.build_copilot_runs TO PROJECT_ROLE;
GRANT SELECT(run_id), INSERT(run_id,request), DELETE ON product.build_copilot_jobs TO PROJECT_ROLE;
