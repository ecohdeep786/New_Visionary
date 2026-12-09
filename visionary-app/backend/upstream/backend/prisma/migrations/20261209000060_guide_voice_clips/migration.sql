BEGIN;

CREATE TABLE guide_transcriptions (
  conversation_id text NOT NULL REFERENCES guide_conversations(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  request_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  source_revision text CHECK (octet_length(source_revision) BETWEEN 1 AND 256),
  adapter_version text NOT NULL CHECK (adapter_version ~ '^[a-zA-Z0-9_.-]{1,80}$'),
  consent text NOT NULL CHECK (consent = 'guide-clip-v1'),
  audio_digest text NOT NULL CHECK (audio_digest ~ '^[a-f0-9]{64}$'),
  audio bytea CHECK (octet_length(audio) BETWEEN 6400 AND 480000 AND octet_length(audio) % 640 = 0),
  model_profile jsonb CHECK (jsonb_typeof(model_profile) = 'object' AND octet_length(model_profile::text) <= 1024),
  transcript text CHECK (octet_length(transcript) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','ready','failed','discarded','applied')),
  attempt integer NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 2),
  lease_token uuid,
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (conversation_id, id),
  CHECK ((status IN ('queued','running')) = (audio IS NOT NULL)),
  CHECK ((status IN ('queued','running')) = (model_profile IS NOT NULL)),
  CHECK ((status = 'ready') = (transcript IS NOT NULL)),
  CHECK ((status = 'running') = (lease_token IS NOT NULL)),
  CHECK ((status = 'running') = (lease_until IS NOT NULL))
);

CREATE UNIQUE INDEX guide_transcriptions_pending ON guide_transcriptions(conversation_id)
  WHERE status IN ('queued','running','ready');
CREATE INDEX guide_transcriptions_latest ON guide_transcriptions(conversation_id,created_at DESC,id DESC);
CREATE INDEX guide_transcriptions_worker ON guide_transcriptions(created_at,conversation_id,id)
  WHERE status IN ('queued','running');

CREATE TABLE guide_transcription_worker_health (
  id boolean PRIMARY KEY CHECK (id),
  state text NOT NULL CHECK (state IN ('ready','awaiting_model_runtime','degraded')),
  adapter_version text CHECK (adapter_version ~ '^[a-zA-Z0-9_.-]{1,80}$'),
  checked_at timestamptz NOT NULL,
  CHECK ((state = 'ready') = (adapter_version IS NOT NULL))
);

COMMIT;
