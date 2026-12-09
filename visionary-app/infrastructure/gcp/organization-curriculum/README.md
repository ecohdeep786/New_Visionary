# Organization Curriculum

Apply migration 44 through the existing data job after [Cohorts](../organization-cohorts/README.md). Apply [the scoped grants](grants.sql) for the approved workspace runtime role. Enable `DATA_ORGANIZATION_CURRICULUM_ENABLED=true` alongside `DATA_ORGANIZATION_ENABLED=true` and `DATA_ORGANIZATION_COHORTS_ENABLED=true` after verifying migration and grants. The workspace must have a current institution approval and a published curriculum release with an active, verified source when the feature is enabled. Migration 44 can run before the catalogue is provisioned.

An authorized owner or administrator can restore a curriculum draft, browse current published topics and confirm a cohort assignment. Confirmation checks the saved draft revision, cohort revision and source digest. Withdrawal closes the assignment and retains its historical reference. The organization curriculum audit records assignment and withdrawal metadata. When the source changes, the historical assignment retains its original title and reference while the source link becomes unavailable.

Use [the browser verification](../../../frontend/scripts/qa-organization-curriculum.mjs) with disposable owner, administrator and regular member identities and a disposable published curriculum fixture. Run release verification through the existing staging jobs before production enablement.
