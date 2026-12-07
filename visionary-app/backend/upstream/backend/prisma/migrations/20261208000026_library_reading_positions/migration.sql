CREATE TABLE library_reading_positions (
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  locale TEXT NOT NULL CHECK (locale IN ('en', 'hi', 'bn')),
  revision INTEGER NOT NULL CHECK (revision > 0),
  position JSONB NOT NULL CHECK (jsonb_typeof(position) = 'object'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (uid, workspace_id, locale)
);

CREATE INDEX library_reading_positions_workspace_idx ON library_reading_positions(workspace_id);

CREATE TABLE library_reading_commands (
  command_id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  locale TEXT NOT NULL,
  digest TEXT NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  revision INTEGER NOT NULL CHECK (revision > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (uid, workspace_id, locale) REFERENCES library_reading_positions(uid, workspace_id, locale) ON DELETE CASCADE
);

CREATE INDEX library_reading_commands_position_idx ON library_reading_commands(uid, workspace_id, locale);
