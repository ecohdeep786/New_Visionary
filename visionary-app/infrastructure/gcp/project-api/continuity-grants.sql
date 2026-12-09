-- Apply after the continuity migration, with the same dedicated PROJECT_ROLE as grants.sql.
GRANT SELECT("isPersonal") ON product.workspaces TO PROJECT_ROLE;
GRANT SELECT, INSERT, UPDATE(revision, status, "currentStep", "lastCheckpointId", "lastOpenedAt", "updatedAt", "completedAt")
  ON product.activities TO PROJECT_ROLE;
GRANT SELECT, INSERT ON product.activity_checkpoints TO PROJECT_ROLE;
GRANT SELECT, INSERT, UPDATE(content, "contentDigest", revision, "updatedAt")
  ON product.activity_drafts TO PROJECT_ROLE;
GRANT SELECT(id, "commandId", uid, "workspaceId", kind, "payloadDigest", status, "resultJson"),
  INSERT(id, "commandId", uid, "workspaceId", kind, "payloadDigest", status, "resultJson", "attemptedAt",
    "objectType", "objectId", "expectedRevision", revision, "committedAt")
  ON product.command_results TO PROJECT_ROLE;
