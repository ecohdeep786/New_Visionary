BEGIN;
-- New writes carry the revision seen at the start of a replacement. A
-- pre-migration session without one must be restarted to avoid overwrites.
ALTER TABLE workspace_file_uploads ADD COLUMN target_revision INTEGER;
ALTER TABLE workspace_items ADD COLUMN description TEXT NOT NULL DEFAULT '';

-- Current-revision text only. Keep search excerpts away from metadata queries
-- and delete them on replacement, including replacement by a non-text source.
CREATE TABLE workspace_file_search (
  item_id UUID PRIMARY KEY,
  revision INTEGER NOT NULL,
  excerpt TEXT NOT NULL CHECK (octet_length(excerpt) <= 65536),
  UNIQUE (item_id, revision),
  FOREIGN KEY (item_id, revision) REFERENCES workspace_item_revisions(item_id, revision) ON DELETE CASCADE ON UPDATE NO ACTION
);

-- Per-person activity, never shared with another person viewing the same item.
CREATE TABLE workspace_file_opens (
  item_id UUID NOT NULL REFERENCES workspace_items(id) ON DELETE CASCADE ON UPDATE NO ACTION,
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE ON UPDATE NO ACTION,
  opened_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (item_id, uid)
);
CREATE INDEX workspace_file_opens_actor_time ON workspace_file_opens(uid, opened_at DESC);

-- Pending requests confer no rights. Each decision retires that exact request.
CREATE TABLE workspace_file_requests (
  id UUID PRIMARY KEY,
  item_id UUID NOT NULL REFERENCES workspace_items(id) ON DELETE CASCADE ON UPDATE NO ACTION,
  recipient_uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE ON UPDATE NO ACTION,
  recipient_email TEXT NOT NULL,
  capability TEXT NOT NULL CHECK (capability IN ('viewer','commenter','editor')),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (item_id, recipient_uid)
);

-- A deleted link must never be mistaken for a direct permission.
ALTER TABLE workspace_item_shares DROP CONSTRAINT workspace_item_shares_link_id_fkey;
ALTER TABLE workspace_item_shares ADD CONSTRAINT workspace_item_shares_link_id_fkey
  FOREIGN KEY (link_id) REFERENCES workspace_item_links(id) ON DELETE CASCADE ON UPDATE NO ACTION;
COMMIT;
