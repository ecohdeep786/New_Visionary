-- Private publisher state. Historical releases acquire a head only through a reviewed publication command.
CREATE TABLE library_catalog_releases (
  content_id text NOT NULL REFERENCES library_content_nodes(id),
  revision integer NOT NULL CHECK (revision >= 0),
  record jsonb NOT NULL,
  PRIMARY KEY (content_id, revision),
  CHECK ((record->>'publicId' = content_id AND COALESCE((record->>'revision')::integer, 0) = revision
    AND record->>'publication' = 'published' AND record#>>'{rights,visibility}' = 'public'
    AND record#>>'{source,approval}' = 'released') IS TRUE)
);
CREATE TABLE library_publication_heads (
  node_key text PRIMARY KEY REFERENCES library_content_nodes(id),
  owner_uid text NOT NULL CHECK (length(trim(owner_uid)) > 0),
  workspace_id text REFERENCES workspaces(id),
  revision bigint NOT NULL CHECK (revision BETWEEN 0 AND 9007199254740991),
  publication_id text UNIQUE REFERENCES library_publications(id),
  CHECK (publication_id IS NULL OR revision > 0)
);
CREATE TABLE library_publication_commands (
  actor_uid text NOT NULL CHECK (length(trim(actor_uid)) > 0),
  command_id text NOT NULL CHECK (length(trim(command_id)) > 0 AND length(command_id) <= 128),
  payload_digest text NOT NULL CHECK (payload_digest ~ '^[0-9a-f]{64}$'),
  publication_id text NOT NULL REFERENCES library_publications(id),
  response jsonb NOT NULL,
  PRIMARY KEY (actor_uid, command_id),
  CHECK ((jsonb_typeof(response) = 'object' AND response->>'publicationId' = publication_id) IS TRUE)
);
