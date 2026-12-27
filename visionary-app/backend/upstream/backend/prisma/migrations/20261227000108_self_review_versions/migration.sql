BEGIN;

CREATE TABLE self_review_versions (
  goal_id UUID NOT NULL REFERENCES career_goals(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  body TEXT NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 12000 AND length(btrim(body)) > 0),
  saved_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (goal_id, revision)
);

COMMIT;
