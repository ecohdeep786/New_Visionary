-- Apply the column reads only to the existing dedicated privacy export worker role.
GRANT SELECT (uid) ON product.persons TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, "isPersonal") ON product.workspaces TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT ("workspaceId", uid, role) ON product.workspace_memberships TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (uid, "resourceType", "resourceId") ON product.deletion_tombstones TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, owner_uid, workspace_id, title, status, current_revision, created_at, learning_origin)
  ON product.build_projects TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (project_id, revision_no, base_revision, payload_text, content_digest, restored_from, saved_at)
  ON product.build_revisions TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, "workspaceId", kind, "objectType", "objectId")
  ON product.activities TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT ("activityId", uid, "workspaceId", kind, content, revision, "updatedAt")
  ON product.activity_drafts TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (project_id, base_revision, revision, manifest_digest, source_files, selected_path, selection_start, selection_end, scroll_top, updated_at)
  ON product.project_drafts TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (project_id, revision_no, snapshot_digest, draft_revision)
  ON product.build_revision_sources TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (project_id, digest, source_files)
  ON product.project_source_snapshots TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (project_id, revision_no, file_name)
  ON product.build_revision_files TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, "workspaceId", title, "contextKind", "createdAt", "updatedAt", "archivedAt")
  ON product.guide_conversations TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT ("conversationId", text, revision, "selectionStart", "selectionEnd", "scrollTop", "updatedAt")
  ON product.guide_drafts TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT ("conversationId", sequence, role, text, "createdAt")
  ON product.guide_device_turns TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT ("conversationId", sequence, role, text, "createdAt")
  ON product.guide_turns TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, workspace_id, kind, created_at) ON product.resources TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (resource_id, revision, title, instructions, curriculum_link, editor_position, updated_at, checks)
  ON product.resource_drafts TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, workspace_id, goal_kind, revision, data, updated_at)
  ON product.career_goals TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (resource_id, revision, original, data, confirmed_at, converted_at, updated_at)
  ON product.career_direction_drafts TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, goal_id, kind, source_id, source_revision, title, note, created_at)
  ON product.career_evidence TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (goal_id, revision, body, updated_at) ON product.self_reviews TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (goal_id, revision, body, saved_at) ON product.self_review_versions TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, goal_id, project_id, project_revision, created_at, revoked_at)
  ON product.portfolio_shares TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, workspace_id, day, step_key) ON product.plan_deferrals TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, workspace_id, snapshot, imported_at)
  ON product.earlier_classroom_studies TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id,uid,workspace_id,title,snapshot,imported_at,confirmed_at)
  ON product.earlier_classroom_submissions TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, workspace_id, original, fields, revision, updated_at)
  ON product.stage_profile_drafts TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, workspace_id, recorded_at, original)
  ON product.stage_transitions TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (transition_id) ON product.stage_transition_confirmations TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, workspace_id, record, memory_record, confirmed_at)
  ON product.earlier_mentor_records TO ACCOUNT_EXPORT_WORKER_ROLE;
GRANT SELECT (id, uid, workspace_id, original, labels, revision, confirmed_at, updated_at)
  ON product.curriculum_drafts TO ACCOUNT_EXPORT_WORKER_ROLE;
