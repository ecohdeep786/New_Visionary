BEGIN;

ALTER TABLE career_goals ADD COLUMN goal_kind TEXT NOT NULL DEFAULT 'professional'
  CHECK (goal_kind IN ('professional', 'teaching'));
CREATE INDEX career_goals_kind_scope_idx ON career_goals (uid, goal_kind, workspace_id, updated_at DESC, id DESC);

COMMIT;
