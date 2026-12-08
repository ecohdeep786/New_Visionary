-- Apply after library-reading-positions. Replace WORKSPACE_ROLE with the verified workspace runtime role.
GRANT SELECT(uid, workspace_id, locale, revision, position),
  INSERT(uid, workspace_id, locale, revision, position),
  UPDATE(revision, position, updated_at)
  ON product.library_reading_positions TO WORKSPACE_ROLE;
GRANT SELECT(command_id, uid, workspace_id, locale, digest, revision),
  INSERT(command_id, uid, workspace_id, locale, digest, revision)
  ON product.library_reading_commands TO WORKSPACE_ROLE;
