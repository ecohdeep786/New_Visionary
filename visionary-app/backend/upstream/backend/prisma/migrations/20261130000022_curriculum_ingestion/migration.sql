CREATE TABLE curriculum_ingestion_jobs (
  id TEXT PRIMARY KEY,
  admission_order BIGINT GENERATED ALWAYS AS IDENTITY,
  input_digest TEXT NOT NULL CHECK (input_digest ~ '^[a-f0-9]{64}$'),
  status TEXT NOT NULL CHECK (status IN ('pending','running','succeeded','failed','cancelled')),
  record JSON NOT NULL,
  artifacts JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB,
  CHECK (record->>'jobId' IS NOT DISTINCT FROM id),
  CHECK (record->>'inputDigest' IS NOT DISTINCT FROM input_digest),
  CHECK (record->>'status' IS NOT DISTINCT FROM status),
  CHECK (jsonb_typeof(artifacts) = 'object'),
  CHECK ((status = 'succeeded') = (result IS NOT NULL))
);

CREATE INDEX curriculum_ingestion_job_order_idx
  ON curriculum_ingestion_jobs (input_digest, admission_order DESC);

CREATE UNIQUE INDEX curriculum_ingestion_replayable_idx
  ON curriculum_ingestion_jobs (input_digest)
  WHERE status IN ('pending','running','succeeded');

CREATE TABLE curriculum_ingestion_events (
  seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES curriculum_ingestion_jobs(id),
  record JSONB NOT NULL,
  CHECK (record->>'jobId' IS NOT DISTINCT FROM job_id)
);

CREATE INDEX curriculum_ingestion_event_cursor_idx
  ON curriculum_ingestion_events (job_id, seq);
