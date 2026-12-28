-- Substitute the reviewed, quoted workspace runtime role for WORKSPACE_ROLE.
GRANT SELECT, INSERT ON product.local_migrations, product.local_migration_batches, product.local_migration_items TO WORKSPACE_ROLE;
GRANT UPDATE ("commitCommandId", "receiptDigest", "completedAt") ON product.local_migrations TO WORKSPACE_ROLE;
GRANT UPDATE ("appliedAt") ON product.local_migration_batches TO WORKSPACE_ROLE;
GRANT INSERT ("id", "uid", "workspaceId", "operation", "actorType", "resourceType", "resourceId", "outcome", "createdAt")
  ON product.audit_events TO WORKSPACE_ROLE;
GRANT SELECT ("id") ON product.audit_events TO WORKSPACE_ROLE;
