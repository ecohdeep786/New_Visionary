# Organization Cohorts

Apply migration 43 through the existing data job and install [the scoped grants](grants.sql) for the approved workspace runtime role. Enable `DATA_ORGANIZATION_COHORTS_ENABLED=true` alongside `DATA_ORGANIZATION_ENABLED=true` after the migration and authority checks.

An approved workspace owner or administrator can save a cohort draft, confirm its creation, and add current workspace members. Membership removal from the workspace drops the cohort membership. Organization staff can revise, archive and restore a cohort. The server stores list filters, page boundaries and the selected cohort with the current membership and approval. The audit records cohort changes and roster actions with the cohort reference.

Use [the browser verification](../../../frontend/scripts/qa-organization-cohorts.mjs) with disposable organization owner, administrator and regular member accounts. Verify the published image and role grants on the existing staging infrastructure before promotion.
