-- Additional prerequisite for confirmed project downloads. Apply separately
-- as the schema operator with a dedicated non-login function owner.
-- Each call runs inside the gateway transaction holding the subject lock.
-- Neither account-wide grants nor ordinary upload IDs share this namespace.
BEGIN;
CREATE OR REPLACE FUNCTION product.saved_download_once(
  subject text, receipt text, scope_key text, edition text, action text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER STRICT
SET search_path = pg_catalog, pg_temp
AS $once$
DECLARE
  stamp timestamp := date_trunc('milliseconds', timezone('UTC', clock_timestamp()));
BEGIN
  IF receipt !~ '^once_[a-f0-9]{64}$' OR scope_key !~ '^saved_[1-9][0-9]{0,9}_[a-f0-9]{64}$'
     OR edition !~ '^[A-Za-z0-9._:-]{1,64}$' OR length(subject) NOT BETWEEN 1 AND 160 THEN
    RETURN false;
  END IF;
  IF action = 'issue' THEN
    INSERT INTO product.consent_grants
      (id, uid, purpose, "resourceId", "grantedAt", "expiresAt", version, "consentVersion")
    VALUES (receipt, subject, 'downloads', scope_key, stamp, stamp + interval '5 minutes', edition, edition)
    ON CONFLICT DO NOTHING;
    RETURN FOUND;
  ELSIF action = 'consume' THEN
    UPDATE product.consent_grants
       SET "expiresAt" = stamp
     WHERE id = receipt AND uid = subject AND purpose = 'downloads'
       AND "resourceId" = scope_key AND version = edition AND "consentVersion" = edition
       AND "revokedAt" IS NULL AND "grantedAt" <= stamp AND "expiresAt" > stamp
       AND "expiresAt" <= "grantedAt" + interval '5 minutes';
    RETURN FOUND;
  END IF;
  RETURN false;
END;
$once$;
REVOKE ALL ON FUNCTION product.saved_download_once(text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION product.saved_download_once(text,text,text,text,text) TO PROJECT_ROLE;
COMMIT;
