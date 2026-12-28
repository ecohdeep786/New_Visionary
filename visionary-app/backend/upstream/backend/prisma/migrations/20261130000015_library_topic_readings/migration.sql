-- The reviewed passage belongs to one topic in an immutable published book.
CREATE TABLE library_topic_readings (
  publication_id text NOT NULL,
  digest text NOT NULL,
  topic_id text NOT NULL,
  id text NOT NULL CHECK (id ~ '^[0-9a-f]{64}$'),
  position integer NOT NULL CHECK (position >= 0),
  reviewer_uid text NOT NULL CHECK (length(trim(reviewer_uid)) BETWEEN 1 AND 128),
  record jsonb NOT NULL,
  withdrawn boolean NOT NULL DEFAULT false,
  PRIMARY KEY (publication_id, digest, topic_id, id),
  FOREIGN KEY (publication_id, digest, topic_id) REFERENCES library_entries(publication_id, digest, id)
);
CREATE INDEX library_topic_reading_order ON library_topic_readings(publication_id, digest, topic_id, position, id);
