CREATE TABLE project_upload_inspections (
  upload_id TEXT PRIMARY KEY REFERENCES project_file_uploads(upload_id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('leased','retry','done','failed')),
  attempt INTEGER NOT NULL CHECK (attempt BETWEEN 1 AND 6),
  lease_token UUID,
  available_at TIMESTAMPTZ,
  CHECK ((state='leased') = (lease_token IS NOT NULL)),
  CHECK ((state IN ('leased','retry')) = (available_at IS NOT NULL))
);
CREATE INDEX project_upload_inspections_due ON project_upload_inspections(available_at,upload_id)
  WHERE state IN ('leased','retry');
CREATE INDEX file_project_scan_candidates ON file_uploads ("createdAt",id)
  WHERE state IN ('SCANNING','READY');
