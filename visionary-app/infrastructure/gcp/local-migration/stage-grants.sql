-- Apply after migration 73 using the existing workspace runtime role.
GRANT SELECT, INSERT ON product.stage_profile_drafts, product.stage_transitions TO WORKSPACE_ROLE;
GRANT UPDATE (fields,revision,last_command_id,last_fingerprint,updated_at) ON product.stage_profile_drafts TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.stage_transition_confirmations TO WORKSPACE_ROLE;
