# Private upload inspection

The trusted worker accepts a verified upload ID, its owning UID and the destination object ID. It reads the existing quarantine parts, checks the current workspace membership, and sends the verified bytes to the private inspector. A clean result lets the manifest service preserve the reviewed generation. The database records the scanner version and signature revision. A temporary outage leaves the command retryable.

## Development deployment

Build the worker from the product root with `upload-worker/Dockerfile` under `infrastructure/gcp`. Build the inspector using its own directory as the context. Both development plans take a digest-pinned Artifact Registry image. The worker plan also checks the inspector's assigned Cloud Run origin. The inspector uses internal ingress, IAM invocation, one concurrent request, and a service account without project roles. Grant the upload worker `roles/run.invoker` on that service.

The worker uses the private VPC subnet and the Cloud SQL Auth Proxy with IAM database authentication. Its IAM database login needs CONNECT on the development database and the table permissions in `grants.sql`. Substitute the validated, quoted role name as the database owner. Give its service account Cloud SQL connection and login on the development instance, read access to the dedicated quarantine bucket, and create and read access to the separate original bucket.

The process checks its effective database, buckets and scanner against the same settings used to deploy the job. It waits for authenticated scanner readiness before starting a file scan. On replay it reads the pinned original and reinspects it. The original promotion time, scanner identity and generation remain immutable. The worker refuses historical manifests from an unrecognized scanner. A new rejection clears earlier clean evidence. The parser counts stored at promotion come from the same inspection as its scanner identity.

The dispatcher supplies `FILE_UPLOAD_ID`, `FILE_OWNER_UID` and `FILE_OBJECT_ID` as execution overrides from a trusted server record. Job invocation with overrides is a privileged operation. Founder curriculum admission and publication use their own rights decisions.

## Scanning and document limits

FreshClam verifies signature updates. The inspector reports the loaded database version before and after each scan. It refuses a result when the database changes mid-request or is more than 48 hours old. A dedicated child process counts PDF text output and ZIP expansion, including nested PDF and ZIP files. Its Linux network filter, CPU and memory limits apply to the decoder. Temporary PDF input lives in an anonymous memory file. The upload service rechecks the returned byte digest, type, size and stored per-upload limits before committing.

[ClamAV daemon protocol](https://docs.clamav.net/manual/Usage/ClamdProtocol.html) Â· [Cloud Run private networking](https://docs.cloud.google.com/run/docs/securing/private-networking) Â· [Cloud SQL IAM authentication](https://docs.cloud.google.com/sql/docs/postgres/iam-logins)
