-- Apply after migration 60 with the reviewed, quoted roles.
GRANT SELECT (conversation_id,id,source_revision,adapter_version,audio_digest,transcript,status,created_at,updated_at),
  INSERT (conversation_id,id,source_revision,adapter_version,consent,audio_digest,audio,model_profile),
  UPDATE (status,audio,model_profile,transcript,lease_token,lease_until,updated_at)
  ON product.guide_transcriptions TO WORKSPACE_ROLE;
GRANT SELECT ON product.guide_transcription_worker_health TO WORKSPACE_ROLE;

GRANT SELECT, UPDATE (status,attempt,audio,model_profile,transcript,lease_token,lease_until,updated_at)
  ON product.guide_transcriptions TO GUIDE_WORKER_ROLE;
GRANT SELECT, INSERT, UPDATE (state,adapter_version,checked_at) ON product.guide_transcription_worker_health TO GUIDE_WORKER_ROLE;
