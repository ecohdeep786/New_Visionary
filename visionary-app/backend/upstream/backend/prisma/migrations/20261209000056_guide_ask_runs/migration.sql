BEGIN;

ALTER TABLE guide_runs ADD COLUMN "draftRevision" integer CHECK ("draftRevision" > 0);
ALTER TABLE guide_runs ADD COLUMN "requestDigest" text CHECK ("requestDigest" ~ '^[a-f0-9]{64}$');

CREATE TABLE guide_ask_jobs (
  run_id text PRIMARY KEY REFERENCES guide_runs(id) ON DELETE CASCADE ON UPDATE CASCADE,
  request jsonb NOT NULL CHECK (jsonb_typeof(request) = 'object' AND octet_length(request::text) <= 52000),
  attempt integer NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 3),
  lease_token uuid,
  lease_until timestamptz,
  enqueued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  cancel_requested boolean NOT NULL DEFAULT false,
  CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);

CREATE INDEX guide_ask_jobs_claim_idx ON guide_ask_jobs (requested_at, run_id);

CREATE TABLE guide_ask_worker_health (
  id boolean PRIMARY KEY CHECK (id),
  adapter_version text NOT NULL CHECK (adapter_version ~ '^[a-zA-Z0-9._-]{1,100}$'),
  checked_at timestamptz NOT NULL
);

ALTER TABLE guide_turns ADD COLUMN cards jsonb;
ALTER TABLE guide_turns ADD CONSTRAINT guide_turn_cards_valid CHECK (
  cards IS NULL OR (role = 'guide' AND jsonb_typeof(cards) = 'array' AND octet_length(cards::text) <= 15000)
);

COMMIT;
