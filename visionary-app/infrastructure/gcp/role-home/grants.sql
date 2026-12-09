-- Apply after migration 54 and the existing Guardian, Cohort and Curriculum grants.
GRANT UPDATE (saved_at) ON product.guardian_report_positions TO WORKSPACE_ROLE;
GRANT UPDATE (draft_saved_at) ON product.organization_cohort_editors TO WORKSPACE_ROLE;
GRANT UPDATE (draft_saved_at) ON product.organization_curriculum_editors TO WORKSPACE_ROLE;
