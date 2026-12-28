# Notifications and Support activation

The signed-in application serves the notification inbox and Support account history from Cloud SQL. The migration installs per-person notifications and read markers, private support cases and messages, reply drafts, and saved views. Writes require the current authenticated account and the product's normal request protections.

Apply migrations 39 and 53 through the existing reviewed data job in the target environment. Migration 53 installs a private new-case draft for each account and workspace. Run the environment's migration verification step and apply [grants.sql](grants.sql) to the designated workspace runtime role. The grants allow append-only notification and message records and restrict updates to the fields needed for case closure, draft revisions, and view restoration.

Use `DATA_NOTIFICATIONS_ENABLED=true` to enable the inbox and its header count. Classroom produces submission and review notifications when this flag is on. Use `DATA_SUPPORT_CASES_ENABLED=true` to enable case history and the server-saved new-case and reply editors. Service readiness checks storage grants for each enabled feature. Case creation commits the first message, selected case and consumed draft revision in one transaction.

Use [qa-account-updates.mjs](../../../frontend/scripts/qa-account-updates.mjs) for the disposable signed-in SSR exercise. It checks delivery across distinct accounts, unread status across two teacher sessions, the link to the exact submission, support case and caret restoration, and reply replay. Verify the applied migration and runtime grants through the existing staging jobs before promotion.

New cases retain the server reference of the request that first committed the case together with its authorized workspace. Replaying the creation command preserves that reference. Older cases retain their existing references. The case workflow is available to its owner. Staff assignment and outbound delivery require an operator integration.

With `PRODUCT_REQUEST_TELEMETRY_ENABLED=true`, look up the displayed reference in the structured `requestId` field. An API log records the registered route, HTTP status and latency. A document that rendered a recovery panel can have HTTP status 200 with a separate `readStatus` from the failed account read. These events carry the opaque reference and route classification. The support case retains its message in the private account record.
