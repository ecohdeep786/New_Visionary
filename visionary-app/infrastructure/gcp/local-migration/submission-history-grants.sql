-- Substitute the reviewed, quoted workspace runtime role after migration 79.
GRANT SELECT, INSERT ON product.earlier_classroom_submissions TO WORKSPACE_ROLE;
GRANT UPDATE (confirmed_at) ON product.earlier_classroom_submissions TO WORKSPACE_ROLE;
