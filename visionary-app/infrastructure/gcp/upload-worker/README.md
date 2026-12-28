# Private upload inspection

The worker claims a verified project upload in PostgreSQL. The database supplies the owner, workspace and destination object. It reads the existing quarantine parts, checks the current workspace membership, and sends the verified bytes to the private inspector. A clean result lets the manifest service preserve the reviewed generation. The database records the scanner version and signature revision. A temporary outage leaves the command retryable.

## Development deployment

Build the worker from the product root with `upload-worker/Dockerfile` under `infrastructure/gcp`. Build the inspector using its own directory as the context. Both development plans take a digest-pinned Artifact Registry image. The worker plan also checks the inspector's assigned Cloud Run origin. The inspector uses internal ingress, IAM invocation, one concurrent request, and a service account without project roles. Grant the upload worker `roles/run.invoker` on that service.

The worker uses the private VPC subnet and the Cloud SQL Auth Proxy with IAM database authentication. Its IAM database login needs CONNECT on the development database and the table permissions in `grants.sql`. Substitute the validated, quoted role name as the database owner. Give its service account Cloud SQL connection and login on the development instance, read access to the dedicated quarantine bucket, and create and read access to the separate original bucket.

The process checks its effective database, buckets and scanner against the same settings used to deploy the job. It waits for authenticated scanner readiness before starting a file scan. On replay it reads the pinned original and reinspects it. The original promotion time, scanner identity and generation remain immutable. The worker refuses historical manifests from an unrecognized scanner. A new rejection clears earlier clean evidence. The parser counts stored at promotion come from the same inspection as its scanner identity.

Apply migration 20 before deploying the worker and enabling project uploads. Apply the project intent and transfer grants to the project API role and the worker grants to its dedicated database role. The API identity needs object create and get on the quarantine prefix. It needs no access to private originals.

A verified transfer commits a durable inspection request and wakes the worker with an empty Cloud Run v2 run request. The fallback in `dev-schedule.mjs` invokes the same job every five minutes. Grant the API identity and the dedicated OAuth scheduler identity `roles/run.invoker` on that job. Each execution claims up to three files. A seven-minute lease fences a delayed worker, and retry delays are bounded. A sixth failed or abandoned claim makes the file unavailable. Readiness requires a clean result and a matching promoted original. The next sweep reconciles an abandoned lease with an already committed outcome. Original collection checks the project's upload binding before claiming a generation. The collection role needs SELECT on the upload_id column of project_file_uploads. Deleting the project releases its binding.

The trusted operator path accepts the existing three execution overrides `FILE_UPLOAD_ID`, `FILE_OWNER_UID` and `FILE_OBJECT_ID`. The application and scheduler use the ordinary invoker permission. For rollback, disable the project upload feature before rolling back its API revision. Retain the database and private objects so transfers can resume. Pause the recovery schedule if rolling back the worker.

[Running a Cloud Run job on a schedule](https://docs.cloud.google.com/run/docs/execute/jobs-on-schedule)

## Scanning and document limits

FreshClam verifies signature updates. The inspector reports the loaded database version before and after each scan. It refuses a result when the database changes mid-request or is more than 48 hours old. A dedicated child process counts PDF text output and ZIP expansion, including nested PDF and ZIP files. Its Linux network filter, CPU and memory limits apply to the decoder. Temporary PDF input lives in an anonymous memory file. The upload service rechecks the returned byte digest, type, size and stored per-upload limits before committing.

[ClamAV daemon protocol](https://docs.clamav.net/manual/Usage/ClamdProtocol.html) Â· [Cloud Run private networking](https://docs.cloud.google.com/run/docs/securing/private-networking) Â· [Cloud SQL IAM authentication](https://docs.cloud.google.com/sql/docs/postgres/iam-logins)
