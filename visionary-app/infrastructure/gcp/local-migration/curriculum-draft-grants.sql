-- Apply after migration 76 using the existing workspace runtime role.
GRANT SELECT, INSERT ON product.curriculum_drafts TO WORKSPACE_ROLE;
GRANT UPDATE (labels,revision,updated_at,confirmed_at,last_command_id,last_fingerprint)
  ON product.curriculum_drafts TO WORKSPACE_ROLE;
