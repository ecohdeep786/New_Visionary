-- The deployer substitutes the quoted private worker role for WORKER_ROLE.
-- Execute as the owning migration role in the chosen product schema.
GRANT USAGE ON SCHEMA product TO WORKER_ROLE;
GRANT SELECT, UPDATE (state,revision,"scanResult","rejectionReason","parserOutputBytes","archiveEntries") ON product.file_uploads TO WORKER_ROLE;
GRANT SELECT ON product.file_upload_chunks TO WORKER_ROLE;
GRANT SELECT(uid), UPDATE("updatedAt") ON product.persons TO WORKER_ROLE;
GRANT SELECT(uid,"resourceType","resourceId") ON product.deletion_tombstones TO WORKER_ROLE;
GRANT SELECT(id,uid), UPDATE("updatedAt") ON product.workspaces TO WORKER_ROLE;
GRANT SELECT(id,uid,"workspaceId",role), UPDATE("updatedAt") ON product.workspace_memberships TO WORKER_ROLE;
GRANT SELECT, INSERT, UPDATE(id) ON product.file_original_objects TO WORKER_ROLE;
GRANT SELECT, INSERT, UPDATE(storage_generation,scanned_at,scanner_id,state,touched_at) ON product.file_original_manifests TO WORKER_ROLE;
GRANT SELECT ON product.project_file_uploads TO WORKER_ROLE;
GRANT SELECT, INSERT(upload_id,state,attempt,lease_token,available_at), UPDATE(state,attempt,lease_token,available_at) ON product.project_upload_inspections TO WORKER_ROLE;
