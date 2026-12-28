BEGIN;

ALTER TABLE "local_migrations" DROP CONSTRAINT "local_migrations_role_check";
ALTER TABLE "local_migrations" ADD CONSTRAINT "local_migrations_role_check"
  CHECK ("role" IN ('student', 'professional', 'teacher', 'organization'));
ALTER TABLE "local_migration_items" DROP CONSTRAINT "local_migration_items_kind_check";
ALTER TABLE "local_migration_items" ADD CONSTRAINT "local_migration_items_kind_check"
  CHECK ("kind" IN ('learningUnits', 'projectDrafts', 'guideConversations', 'classworkDrafts', 'classworkStudies', 'reviewDrafts', 'seatRequests'));

CREATE TABLE billing_earlier_seat_requests (
  id UUID PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL,
  requested_by TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  seats INTEGER NOT NULL CHECK (seats BETWEEN 1 AND 100000),
  purpose TEXT NOT NULL CHECK (btrim(purpose) <> '' AND char_length(purpose) <= 1000 AND octet_length(purpose) <= 4000),
  earlier_status TEXT NOT NULL CHECK (earlier_status IN ('pending', 'acknowledged', 'cancelled')),
  requested_at TIMESTAMPTZ(3) NOT NULL,
  status_at TIMESTAMPTZ(3),
  recorded_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fingerprint TEXT NOT NULL CHECK (fingerprint ~ '^sha256:[a-f0-9]{64}$'),
  CHECK ((earlier_status = 'pending' AND status_at IS NULL) OR
         (earlier_status <> 'pending' AND status_at IS NOT NULL AND status_at >= requested_at)),
  FOREIGN KEY (approval_id, workspace_id) REFERENCES institution_approvals(id, "workspaceId") ON DELETE NO ACTION
);
CREATE INDEX billing_earlier_seat_requests_history
  ON billing_earlier_seat_requests (workspace_id, requested_by, requested_at DESC, id DESC);

COMMIT;
