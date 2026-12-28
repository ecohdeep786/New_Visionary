-- Reviewed workspace taxonomy owns shared navigation across source editions.
CREATE TABLE library_navigation (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  id text NOT NULL CHECK (id ~ '^[A-Za-z0-9_:.~-]{1,180}$' AND id NOT LIKE 'content:%'),
  parent_id text,
  kind text NOT NULL CHECK (kind IN ('stage','board','grade','source','subject')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 256),
  position integer NOT NULL CHECK (position >= 0),
  revision integer NOT NULL CHECK (revision >= 0),
  available boolean NOT NULL,
  approval_ref text NOT NULL CHECK (length(trim(approval_ref)) BETWEEN 1 AND 256),
  PRIMARY KEY (workspace_id,id),
  CHECK ((kind='stage')=(parent_id IS NULL))
);
