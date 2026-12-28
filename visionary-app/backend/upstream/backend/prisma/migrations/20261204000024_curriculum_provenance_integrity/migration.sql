-- Source provenance is immutable by its complete identity, not only by document bytes.
-- A later verification of the same document creates a separate source row instead of
-- rewriting the provenance observed by an older release.
DROP INDEX IF EXISTS "curriculum_sources_officialUrl_sha256_key";
CREATE UNIQUE INDEX "curriculum_sources_identity_key"
  ON "curriculum_sources"("officialUrl", "sha256", "provider", "kind", "version", "medium", "verifiedOn");
