-- Apply the reviewed, quoted privacy export worker role after migration 60.
GRANT SELECT (id,conversation_id,transcript,status,adapter_version,created_at,updated_at)
  ON product.guide_transcriptions TO ACCOUNT_EXPORT_WORKER_ROLE;
