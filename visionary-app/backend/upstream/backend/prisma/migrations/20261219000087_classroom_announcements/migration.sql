BEGIN;
CREATE TABLE classroom_announcements (
  id UUID PRIMARY KEY,
  classroom_id UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  publish_at TIMESTAMPTZ(6) NOT NULL,
  sort_at TIMESTAMPTZ(6) NOT NULL,
  previous_sort_at TIMESTAMPTZ(6),
  replies JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(replies) = 'array' AND jsonb_array_length(replies) <= 24),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  removed BOOLEAN NOT NULL DEFAULT false,
  CHECK ((removed AND message = '' AND replies = '[]'::jsonb) OR
    (NOT removed AND length(message) BETWEEN 1 AND 1500))
);
CREATE INDEX classroom_announcements_order_idx ON classroom_announcements(classroom_id, sort_at, id);
COMMIT;
