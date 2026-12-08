# Account and workspace settings activation

Apply migration 40 through the existing reviewed migration job and verify the receipt. Apply [grants.sql](grants.sql) to the restricted workspace runtime role alongside the account preference grants. When `DATA_WORKSPACE_SETTINGS_ENABLED=true`, service readiness confirms the tables and scoped column privileges. Existing account locale and accent values remain the defaults until the person saves a new preference.

Workspace display and digest settings belong to the current member. A draft remains separate from the applied display setting until the user applies it. Removing the membership invalidates the saved workspace selection and removes that membership's settings. Choosing a digest schedule records the preference for the delivery service.

Run [the signed-in rehearsal](../../../frontend/scripts/qa-workspace-settings.mjs) against the disposable preview for independent browser and membership checks. Use the existing staging jobs for the hosted migration and grants verification.
