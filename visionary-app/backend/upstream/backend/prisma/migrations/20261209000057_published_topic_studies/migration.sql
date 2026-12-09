BEGIN;

-- The workspace migration can run before a curriculum master is installed.
-- The publisher and the personal catalogue scope every read to an active
-- topic in the matching release and source.
CREATE TABLE published_topic_studies (
  topic_id TEXT NOT NULL CHECK (length(topic_id) BETWEEN 1 AND 600 AND topic_id ~ '^[A-Za-z0-9_.:~-]+$'),
  release_digest TEXT NOT NULL CHECK (release_digest ~ '^[a-f0-9]{64}$'),
  source_digest TEXT NOT NULL CHECK (source_digest ~ '^[a-f0-9]{64}$'),
  content_digest TEXT NOT NULL CHECK (content_digest ~ '^[a-f0-9]{64}$'),
  content JSONB NOT NULL CHECK (jsonb_typeof(content) = 'object' AND octet_length(content::text) <= 65536),
  PRIMARY KEY (topic_id, release_digest)
);

COMMIT;
