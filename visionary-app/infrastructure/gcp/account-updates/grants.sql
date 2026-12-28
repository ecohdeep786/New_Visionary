-- Apply with the reviewed, quoted WORKSPACE_ROLE in an authorized environment.
GRANT SELECT, INSERT ON product.notifications, product.notification_reads, product.support_cases,
  product.support_messages, product.support_drafts, product.support_case_intakes, product.account_update_positions,
  product.account_update_commands TO WORKSPACE_ROLE;
GRANT UPDATE (closed_at,updated_at) ON product.support_cases TO WORKSPACE_ROLE;
GRANT UPDATE (text,revision,selection_start,selection_end,scroll_top,updated_at) ON product.support_drafts TO WORKSPACE_ROLE;
GRANT UPDATE (value,revision,updated_at) ON product.support_case_intakes TO WORKSPACE_ROLE;
GRANT UPDATE (position,revision) ON product.account_update_positions TO WORKSPACE_ROLE;
