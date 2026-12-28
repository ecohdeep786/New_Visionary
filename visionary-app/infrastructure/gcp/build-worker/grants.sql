-- Replace the two placeholders with distinct, quoted runtime roles.
GRANT USAGE ON SCHEMA product TO BUILD_WORKER_ROLE;
GRANT SELECT(uid), UPDATE("updatedAt") ON product.persons TO BUILD_WORKER_ROLE;
GRANT SELECT(id,uid), UPDATE("updatedAt") ON product.workspaces TO BUILD_WORKER_ROLE;
GRANT SELECT(id,uid,"workspaceId",role), UPDATE("updatedAt") ON product.workspace_memberships TO BUILD_WORKER_ROLE;
GRANT SELECT(uid,"resourceType","resourceId") ON product.deletion_tombstones TO BUILD_WORKER_ROLE;
GRANT SELECT(id,owner_uid,workspace_id) ON product.build_projects TO BUILD_WORKER_ROLE;
GRANT SELECT(project_id,revision_no,payload_text,content_digest,files_digest) ON product.build_revisions TO BUILD_WORKER_ROLE;
GRANT SELECT(project_id,digest,source_files) ON product.project_source_snapshots TO BUILD_WORKER_ROLE;
GRANT SELECT ON product.build_runs TO BUILD_WORKER_ROLE;
GRANT UPDATE (status,started_at,finished_at,attempt,lease_token,lease_ends_at,event_no,result_code,preview_html)
  ON product.build_runs TO BUILD_WORKER_ROLE;
GRANT INSERT(project_id,run_id,seq,kind,message) ON product.build_run_events TO BUILD_WORKER_ROLE;
GRANT SELECT, INSERT, UPDATE(seen_at) ON product.build_runner_health TO BUILD_WORKER_ROLE;

GRANT SELECT ON product.build_runs, product.build_run_events, product.build_runner_health TO PROJECT_ROLE;
GRANT INSERT(project_id,run_id,revision_no,source_digest,content_digest),
  UPDATE(status,result_code,finished_at,lease_token,lease_ends_at,event_no) ON product.build_runs TO PROJECT_ROLE;
GRANT INSERT(project_id,run_id,seq,kind,message) ON product.build_run_events TO PROJECT_ROLE;
