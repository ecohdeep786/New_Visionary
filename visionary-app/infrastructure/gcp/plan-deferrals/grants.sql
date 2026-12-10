-- Apply to the existing workspace runtime role after migration 72.
GRANT SELECT, INSERT ON product.plan_deferrals TO WORKSPACE_ROLE;
