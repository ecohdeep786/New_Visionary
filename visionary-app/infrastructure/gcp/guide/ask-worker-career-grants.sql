-- Substitute the bound Guide worker role before applying.
GRANT SELECT (id, uid, workspace_id, goal_kind, mentoring_source_revision) ON product.career_goals TO GUIDE_WORKER_ROLE;
GRANT SELECT ("isPersonal") ON product.workspaces TO GUIDE_WORKER_ROLE;
