BEGIN;

CREATE TABLE plan_deferrals (
  id uuid PRIMARY KEY,
  uid text NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  day date NOT NULL,
  step_key text NOT NULL CHECK (step_key ~ '^(classwork|review|unit|build):[A-Za-z0-9:._~-]+$'
    AND length(step_key) - strpos(step_key, ':') <= 600),
  UNIQUE (uid, workspace_id, day, step_key)
);

ALTER TABLE local_migration_items DROP CONSTRAINT local_migration_items_kind_check;
ALTER TABLE local_migration_items ADD CONSTRAINT local_migration_items_kind_check CHECK (
  kind IN ('learningUnits','projectDrafts','guideConversations','classworkDrafts','classworkStudies',
    'reviewDrafts','seatRequests','preparationDrafts','planDeferrals')
);

COMMIT;
