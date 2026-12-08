# Organization People and Audit

People reads current memberships under an approved, non-personal institution workspace. The signed-in organization owner or administrator can see member display names, roles and join dates. Audit reads recorded workspace and membership actions with an explicit period, action source and cursor. Filters, page and selected event reopen from the account's workspace membership on another device.

## Release

Apply migration 41 through the existing migration job. Use [the scoped grants](grants.sql) for the workspace runtime role. Set `DATA_ORGANIZATION_ENABLED=true` after the environment has working organization accounts and current institution approvals. A dependent readiness check verifies position access and refuses a workspace role with permission to modify or truncate the audit stream.

Existing audit timestamps use the database session's time zone. The service converts its UTC page bounds before comparing the indexed timestamps, and renders event times in UTC. A page cursor expires after seven days. An expired saved page reopens the same filters at the newest page.

Use [the browser verification](../../../frontend/scripts/qa-organization-audit.mjs) with disposable approved owner, administrator and regular member identities. The fixture needs a populated audit, an unapproved workspace and a separate workspace for the approval withdrawal exercise. Verify the intended runtime-role grants and readback using the existing staging jobs before production promotion.
