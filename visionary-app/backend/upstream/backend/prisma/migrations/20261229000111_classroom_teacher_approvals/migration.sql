BEGIN;
-- No profile backfill. A trusted reviewer must provision the exact pair and
-- retain the evidence outside the product. Disable teaching before rollback.
CREATE TABLE classroom_teacher_approvals (
  uid TEXT NOT NULL CHECK (uid = btrim(uid) AND length(uid) BETWEEN 1 AND 128),
  workspace_id TEXT NOT NULL CHECK (length(btrim(workspace_id)) BETWEEN 1 AND 160),
  reviewer_uid TEXT NOT NULL CHECK (reviewer_uid = btrim(reviewer_uid) AND length(reviewer_uid) BETWEEN 1 AND 128 AND reviewer_uid <> uid),
  evidence_ref TEXT NOT NULL CHECK (evidence_ref ~ '^proof_[A-Za-z0-9_-]{16,128}$'),
  approved_at TIMESTAMPTZ(3) NOT NULL CHECK (isfinite(approved_at)),
  expires_at TIMESTAMPTZ(3) NOT NULL CHECK (isfinite(expires_at) AND expires_at > approved_at),
  revoked_at TIMESTAMPTZ(3),
  PRIMARY KEY (uid, workspace_id)
);
COMMIT;
