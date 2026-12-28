# Organization Analytics

Apply migration 45 after [Organization Curriculum](../organization-curriculum/README.md). Apply [the scoped grants](grants.sql) with the schema owner and approved workspace runtime role. Enable `DATA_ORGANIZATION_ANALYTICS_ENABLED=true` alongside the organization, cohorts and curriculum flags once the data migration and role checks pass.

An approved organization owner or administrator can capture a 7, 30 or 90 day report. The period starts at midnight UTC on its first calendar day and ends at the captured database time. Census metrics come from current cohorts, curriculum assignments and distinct members at capture. Daily activity comes from committed organization cohort and curriculum audit events. The member count is withheld below five. The report contains aggregate workspace data and never projects personal learning records.

Each snapshot stores the disclosed aggregates and source revision. Reopening a saved snapshot uses its original period and counts. Insights derives the busiest day and number of active days from the same snapshot. Capturing a later report creates another record. The account can restore the chosen snapshot, activity page and history page. Review the browser and image evidence with the existing staging jobs before production enablement.
