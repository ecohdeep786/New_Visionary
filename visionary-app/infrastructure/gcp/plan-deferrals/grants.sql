-- Apply to the existing workspace runtime role after migration 72.
GRANT SELECT, INSERT ON product.plan_deferrals TO WORKSPACE_ROLE;
GRANT SELECT (id,uid,"workspaceId","commandId",kind,status,"payloadDigest") ON product.command_results TO WORKSPACE_ROLE;
GRANT INSERT (id,uid,"workspaceId","commandId",kind,status,"payloadDigest",revision,"resultJson","attemptedAt","committedAt")
  ON product.command_results TO WORKSPACE_ROLE;
