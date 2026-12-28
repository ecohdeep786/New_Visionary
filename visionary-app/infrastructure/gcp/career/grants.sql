-- Apply with the reviewed, quoted WORKSPACE_ROLE in an authorized environment.
-- Career writes use the shared account and membership row locks.
GRANT SELECT (uid), UPDATE ("updatedAt") ON product.persons TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "isPersonal"), UPDATE ("updatedAt") ON product.workspaces TO WORKSPACE_ROLE;
GRANT SELECT (id, uid, "workspaceId", role), UPDATE ("updatedAt") ON product.workspace_memberships TO WORKSPACE_ROLE;
GRANT SELECT (uid,"resourceType","resourceId") ON product.deletion_tombstones TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.career_goals, product.career_evidence, product.self_reviews,
  product.portfolio_shares, product.career_commands, product.resources, product.career_direction_drafts TO WORKSPACE_ROLE;
GRANT UPDATE (data,revision,confirmed_at,converted_at,updated_at) ON product.career_direction_drafts TO WORKSPACE_ROLE;
GRANT UPDATE (data,revision,updated_at) ON product.career_goals TO WORKSPACE_ROLE;
GRANT UPDATE (body,revision,updated_at) ON product.self_reviews TO WORKSPACE_ROLE;
GRANT SELECT, INSERT ON product.self_review_versions TO WORKSPACE_ROLE;
GRANT UPDATE (revoked_at) ON product.portfolio_shares TO WORKSPACE_ROLE;
