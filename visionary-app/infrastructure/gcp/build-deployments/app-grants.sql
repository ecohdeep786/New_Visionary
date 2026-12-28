-- Substitute the quoted product project role after migration 59.
GRANT SELECT, INSERT ON product.build_app_states TO PROJECT_ROLE;
GRANT UPDATE(revision,rendered_html,updated_at) ON product.build_app_states TO PROJECT_ROLE;
GRANT SELECT, INSERT ON product.build_app_commands TO PROJECT_ROLE;
