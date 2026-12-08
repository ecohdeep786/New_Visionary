# Organization seat requests

Apply migration 42 through the existing PostgreSQL migration job after [Organization audit](../organization/README.md). Apply [the scoped grants](grants.sql) with the schema owner and substitute the approved workspace runtime role. Enable `DATA_ORGANIZATION_SEAT_REQUESTS_ENABLED=true` alongside `DATA_ORGANIZATION_ENABLED=true` once the schema, grants and institution approvals are available. Readiness checks that the runtime can save drafts and record withdrawals while submitted request fields remain immutable for that role.

The approved workspace owner can resume a saved draft, confirm a submission and withdraw a pending request. A review uses the saved draft revision. Submit and withdraw persist the command receipt alongside the request and its audit event. An organization administrator can read the billing audit metadata through their existing audit access. The workflow keeps active seats, entitlements and payments under their existing billing authority.

Use [the browser verification](../../../frontend/scripts/qa-organization-seat-requests.mjs) with a loopback product renderer and disposable approved owner, administrator and regular member identities. Run the release checks against existing staging jobs before enabling the feature for production.
