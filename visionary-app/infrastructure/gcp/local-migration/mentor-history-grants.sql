-- Apply after migration 74 using the existing workspace runtime role.
GRANT SELECT, INSERT ON product.mentor_history_settings, product.earlier_mentor_records TO WORKSPACE_ROLE;
GRANT UPDATE (restore_enabled,revision,memory_cleared_at,last_command_id,last_fingerprint)
  ON product.mentor_history_settings TO WORKSPACE_ROLE;
GRANT UPDATE (confirmed_at,memory_record) ON product.earlier_mentor_records TO WORKSPACE_ROLE;
