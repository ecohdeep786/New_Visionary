-- Publisher-owned CONTENT-01 and CONTENT-03 records. The product API reads
-- these tables with SELECT only. An empty migration publishes no content.
CREATE TABLE library_content_nodes (
  id text PRIMARY KEY,
  record jsonb NOT NULL,
  CHECK ((record->>'publicId' = id AND jsonb_typeof(record) = 'object') IS TRUE)
);
CREATE TABLE library_publications (
  id text PRIMARY KEY,
  record jsonb NOT NULL,
  CHECK ((record->>'publicationId' = id AND jsonb_typeof(record) = 'object') IS TRUE)
);
CREATE UNIQUE INDEX library_released_book ON library_publications ((record->>'nodeKey'))
  WHERE record->>'state' = 'released';
CREATE TABLE library_entries (
  publication_id text NOT NULL REFERENCES library_publications(id),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  id text NOT NULL CHECK (id ~ '^[A-Za-z0-9_:.~-]{1,180}$'),
  parent_id text,
  kind text NOT NULL CHECK (kind IN ('stage','board','grade','source','subject','book','chapter','topic')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 256),
  content_id text NOT NULL REFERENCES library_content_nodes(id),
  PRIMARY KEY (publication_id, digest, id),
  FOREIGN KEY (publication_id, digest, parent_id) REFERENCES library_entries(publication_id, digest, id) DEFERRABLE INITIALLY DEFERRED,
  CHECK ((kind = 'stage') = (parent_id IS NULL)),
  CHECK (kind NOT IN ('book','chapter','topic') OR id = content_id)
);
CREATE INDEX library_entry_children ON library_entries (publication_id, digest, parent_id, id);
CREATE TABLE library_grants (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  publication_id text NOT NULL REFERENCES library_publications(id),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  rights_ref text NOT NULL CHECK (length(trim(rights_ref)) BETWEEN 1 AND 256),
  roles text[] NOT NULL CHECK (cardinality(roles) > 0 AND roles <@ ARRAY['OWNER','ADMIN','MEMBER','GUEST']::text[]),
  expires_at timestamptz,
  revoked_at timestamptz,
  PRIMARY KEY (workspace_id, publication_id, digest)
);
CREATE UNIQUE INDEX library_active_source_version ON library_publications ((record->>'nodeKey'), (record#>>'{source,version}'))
  WHERE record->>'state' IN ('draft','in_review','released');
CREATE TABLE library_publication_events (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  publication_id text NOT NULL REFERENCES library_publications(id),
  event jsonb NOT NULL
);
CREATE INDEX library_publication_event_page ON library_publication_events (publication_id, seq);
