-- Additional privileges for a project API authorized to accept private upload intents.
-- Only the inspection worker records a verdict and promotes an original.
GRANT SELECT, INSERT(upload_id,project_id,owner_uid,workspace_id,command_id) ON product.project_file_uploads TO PROJECT_ROLE;
GRANT SELECT(id,uid,"workspaceId",name,"declaredType","declaredSize","expectedDigest",state,revision,"expiresAt","bytesReceived","chunkBytes",digest,"scanResult","sniffedType"), INSERT(id,uid,"workspaceId",name,"declaredType","declaredSize","expectedDigest","createdAt","expiresAt","chunkBytes","maxParserOutputBytes","maxArchiveEntries") ON product.file_uploads TO PROJECT_ROLE;
GRANT SELECT(id,uid,workspace_id) ON product.file_original_objects TO PROJECT_ROLE;
GRANT SELECT(object_id,generation,upload_id,upload_revision,state,digest,size,content_type,storage_generation,scanned_at,scanner_id,bucket,object_name) ON product.file_original_manifests TO PROJECT_ROLE;
GRANT SELECT(upload_id,state,attempt,available_at) ON product.project_upload_inspections TO PROJECT_ROLE;
