-- Substitute the dedicated, quoted project role and product schema at deployment.
GRANT USAGE ON SCHEMA product TO PROJECT_ROLE;
GRANT SELECT(uid), UPDATE("updatedAt") ON product.persons TO PROJECT_ROLE;
GRANT SELECT(id,uid), UPDATE("updatedAt") ON product.workspaces TO PROJECT_ROLE;
GRANT SELECT(id,uid,"workspaceId",role), UPDATE("updatedAt") ON product.workspace_memberships TO PROJECT_ROLE;
GRANT SELECT(uid,"resourceType","resourceId") ON product.deletion_tombstones TO PROJECT_ROLE;
GRANT SELECT, INSERT(id,owner_uid,workspace_id,create_key,initial_title,title,learning_origin), UPDATE(current_revision,title,status) ON product.build_projects TO PROJECT_ROLE;
GRANT SELECT, INSERT(project_id,revision_no,base_revision,save_key,payload_text,content_digest,restored_from,files_digest) ON product.build_revisions TO PROJECT_ROLE;
GRANT SELECT, INSERT(project_id,revision_no,object_id,generation,storage_generation,file_name) ON product.build_revision_files TO PROJECT_ROLE;
