-- Apply with the reviewed, quoted PROJECT_ROLE in an authorized environment.
GRANT SELECT, INSERT ON product.project_drafts, product.project_source_snapshots,
  product.build_revision_sources, product.project_draft_commands TO PROJECT_ROLE;
GRANT UPDATE (base_revision,revision,manifest_digest,source_files,selected_path,selection_start,
  selection_end,scroll_top,updated_at) ON product.project_drafts TO PROJECT_ROLE;
