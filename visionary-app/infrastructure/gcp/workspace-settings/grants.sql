-- Apply alongside the existing account-preference grants to WORKSPACE_ROLE.
GRANT UPDATE ("interfaceLocale",theme,accent,"reducedMotion","largerText",
  "settingsSection","profileSection","planSection","lastActivityId")
  ON product.account_preferences TO WORKSPACE_ROLE;
GRANT SELECT (id,uid,"workspaceId",status) ON product.activities TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.workspace_preferences TO WORKSPACE_ROLE;
GRANT UPDATE (revision,density,digest,"draftDensity","draftDigest","updatedAt")
  ON product.workspace_preferences TO WORKSPACE_ROLE;
