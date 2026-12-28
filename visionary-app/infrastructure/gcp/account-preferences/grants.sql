-- Bind WORKSPACE_ROLE to the account's existing restricted workspace runtime.
GRANT SELECT, INSERT, UPDATE ("lastWorkspaceId", "revision", "updatedAt")
  ON product.account_preferences TO WORKSPACE_ROLE;
