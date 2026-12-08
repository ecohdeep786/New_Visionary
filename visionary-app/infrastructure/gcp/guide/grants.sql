-- Apply with the reviewed, quoted WORKSPACE_ROLE in an authorized environment.
GRANT SELECT, INSERT ON product.guide_conversations, product.guide_drafts TO WORKSPACE_ROLE;
GRANT UPDATE ("updatedAt", "archivedAt") ON product.guide_conversations TO WORKSPACE_ROLE;
GRANT UPDATE ("text", "revision", "selectionStart", "selectionEnd", "scrollTop", "updatedAt") ON product.guide_drafts TO WORKSPACE_ROLE;
GRANT SELECT ON product.guide_turns, product.guide_runs, product.guide_run_events TO WORKSPACE_ROLE;
GRANT SELECT ("id", "uid", "workspaceId", "commandId", "kind", "status", "payloadDigest", "revision") ON product.command_results TO WORKSPACE_ROLE;
GRANT INSERT ("id", "uid", "workspaceId", "commandId", "kind", "status", "payloadDigest", "resultJson", "revision", "attemptedAt", "committedAt")
  ON product.command_results TO WORKSPACE_ROLE;
