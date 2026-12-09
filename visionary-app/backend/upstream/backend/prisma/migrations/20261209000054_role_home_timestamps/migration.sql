BEGIN;

ALTER TABLE guardian_report_positions ADD COLUMN saved_at TIMESTAMPTZ(3);
ALTER TABLE organization_cohort_editors ADD COLUMN draft_saved_at TIMESTAMPTZ(3);
ALTER TABLE organization_curriculum_editors ADD COLUMN draft_saved_at TIMESTAMPTZ(3);

COMMIT;
