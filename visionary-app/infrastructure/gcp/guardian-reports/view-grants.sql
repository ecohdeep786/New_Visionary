-- Apply after migration 71 with the existing application workspace role.
GRANT SELECT, INSERT ON product.guardian_report_views TO WORKSPACE_ROLE;
GRANT UPDATE (section, scroll_top, prompt, question_id) ON product.guardian_report_views TO WORKSPACE_ROLE;
