# Organization People and Audit

People reads current memberships under an approved, non-personal institution workspace. The signed-in organization owner or administrator can see member display names, roles and join dates. The approved owner can revoke a current membership from People. Confirmation binds the grant revision. The server removes workspace and cohort access, clears a matching active-workspace preference and records an idempotent receipt and audit entry. Earlier pending invitations for that account cannot grant access again. Audit reads recorded workspace and membership actions with an explicit period, action source and cursor. Filters, page and selected event reopen from the account's workspace membership on another device.

## Release

Use the existing migration job to apply migrations 27 and 41. Apply migration 64 before enabling organization notifications so the People inbox includes membership revocations. Use [the scoped grants](grants.sql) for the workspace runtime role. Set `DATA_ORGANIZATION_ENABLED=true` after the environment has working organization accounts and current institution approvals. A dependent readiness check verifies position access and refuses a workspace role with permission to modify or truncate the audit stream.

Existing audit timestamps use the database session's time zone. The service converts its UTC page bounds before comparing the indexed timestamps, and renders event times in UTC. A page cursor expires after seven days. An expired saved page reopens the same filters at the newest page.

### Workspace invitations

The connected invitation endpoints use the same bound workspace role as People. They require migrations 3 and 6, the [admission grants](../student-admission/grants.sql), the [People grants](grants.sql) and the [invitation grants](invitation-grants.sql). The `DATA_INSTITUTION_INVITATIONS_ENABLED` flag uses the existing Cloud SQL binding and `DATA_ADMISSION_ENABLED`. The institution reviewer roster comes from `DATA_INSTITUTION_REVIEWER_UIDS`. The age-review roster remains owned by the admission service.

The readiness check reads the current approved privacy policy from `DATA_PRIVACY_CONTROL_NAMESPACE` and verifies the `DATA_PRIVACY_APPROVER_UIDS` configuration. Issuers and recipients need current privacy acknowledgements and independent adult verification. The institution owner needs a current independent approval. The recipient's verified provider email must match the address in the invitation. People shows the code once and reads back the pending record. Administrators can withdraw a pending delivery and ask the recipient to use a fresh code.

Workspaces shows invitation requirements for the signed-in account. An eligible adult can request a private verification reference. The designated age reviewer uses the existing verification workflow. After independent verification, the account can acknowledge the current approved policy from Firestore. The acknowledgement is versioned, expires by the end of the verified age proof and is confirmed in a separate account read. A new policy revision requires a new review. The invitation still requires its matching verified account and current institution approval.

The [compiled role rehearsal](../../../frontend/scripts/qa-role-handoffs.mjs) uses disposable PostgreSQL and Firebase state. Hosted acceptance uses the existing review and staging workflow.

Use [the browser verification](../../../frontend/scripts/qa-organization-audit.mjs) with disposable approved owner, administrator and regular member identities. The fixture needs a populated audit, an unapproved workspace and a separate workspace for the approval withdrawal exercise. Verify the intended runtime-role grants and readback using the existing staging jobs before production promotion.
