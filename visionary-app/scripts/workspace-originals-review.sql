-- Read-only staging inspection. Bind a bounded inventory page as $1 (JSON).
-- Use the authoritative Workspace database with visibility across workspaces.
-- This query never authorizes retirement. Confirm generation, holds, retention
-- and references again before any separately authorized maintenance action.
WITH inventory AS (
  SELECT i.*, split_part(i.name, '/', 3) AS handle
  FROM jsonb_to_recordset($1::jsonb)
    AS i(bucket text, name text, generation text, size bigint, "timeCreated" timestamptz)
), verified AS (
  SELECT *, CASE
    WHEN bucket = 'visionary-product-dev-174851-workspace-originals'
      AND name ~ '^file-02/originals/file_[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}/[a-f0-9]{64}$'
      AND generation ~ '^[1-9][0-9]{0,18}$'
      AND size BETWEEN 1 AND 26214400
      AND "timeCreated" <= CURRENT_TIMESTAMP
    THEN substring(handle from 6)::uuid END AS upload_id
  FROM inventory
), candidates AS (
  SELECT *, 'gcs-v1:' || upload_id::text || ':' AS key_prefix FROM verified
)
SELECT name, generation, CASE
  WHEN upload_id IS NULL THEN 'unrecognized'
  WHEN EXISTS (SELECT 1 FROM workspace_file_uploads u WHERE u.id = c.upload_id
               AND u.state = 'uploading' AND u.expires_at > CURRENT_TIMESTAMP) THEN 'pending'
  -- Keep all generations for a referenced upload. Include trash and copies in
  -- every workspace. The same original can live entirely in revision history.
  WHEN EXISTS (SELECT 1 FROM workspace_items i WHERE starts_with(i.storage_key, c.key_prefix)) THEN 'item'
  WHEN EXISTS (SELECT 1 FROM workspace_item_revisions r WHERE starts_with(r.storage_key, c.key_prefix)) THEN 'revision'
  WHEN "timeCreated" > CURRENT_TIMESTAMP - interval '24 hours' THEN 'recent'
  ELSE 'review'
END AS disposition
FROM candidates c
ORDER BY name, generation
