# Development with local PostgreSQL

The Windows development portals share a single PostgreSQL 16 database on this machine. The student website in production uses its own deployment. Keep the two environments separate.

## Start and check

From `visionary-app` run `npm run dev` with the existing Google Cloud CLI session and PostgreSQL service running. Open [Student](http://student.localhost:5197/dashboard/home) or [Teacher](http://teacher.localhost:5198/dashboard/home). Allow the first compile to finish. Both require internet access. Use `node --test backend/scripts/verify-paired-database.cjs` after compilation to check database selection.

The ignored file `frontend/.visionary-postgres.local` contains only `local-postgres`. A checkout without the marker uses the original cloud configuration and requires a ready staging service. Keep this file in the active checkout while Cloud SQL is stopped. An invalid marker or missing database fails closed. Never add credentials to a frontend environment file.

- The development API runs behind the two existing loopback portals over an authenticated Windows named pipe. It loads the actual product module and checks workspace and project grants before accepting requests. The product schema is `product` on `127.0.0.1:5433/visionary_data_staging_app`.
- Firebase sessions, Firestore accounts, billing, Kimi, project file storage and scanning use the development cloud project. The existing daily and minute allowances still apply. Keep developer Google Cloud credentials current. The model key stays in Secret Manager.
- Project inspection leases come from PostgreSQL. With a lease, the backend invokes the private on-demand Mumbai job `visionary-dev-paired-inspection` through the Cloud Run Jobs API. The job uses the development upload worker image and identity, internal scanner, existing VPC and existing private buckets. It has one task, zero retries, no SQL sidecar and no schedule. It runs the fixed `infrastructure/gcp/upload-worker/paired-inspection.cjs` source with Node. Execution inputs are a random reference, generation and type. A verified result must match the bytes. Normal completion removes the temporary generation-pinned objects. After an interrupted scan, review the `paired-scan-v1/` prefixes separately from originals. Pausing the portals leaves the SQL queue for the next start.
- Workspace raw file uploads have their own disabled staging feature gate. Keep local disk storage off. Project uploads use the separate project pipeline. Teacher class controls require a reviewed, unexpired teacher approval. No role is self-approved by this setup.
- Existing browser drafts, Ask history, unsaved Build work and the development reply counter keep their existing storage behavior. Save Build results to Projects to include them in SQL checkpoints.

## Back up this computer

Run `node backend/scripts/checkpoint-paired-postgres.cjs` after important work and before switching databases. It uses the separate local operator account, verifies the table inventory and download gate, and reads the entire compressed archive before publishing it. Backups and the ACL-protected configuration live under `%LOCALAPPDATA%\Visionary\PostgresDevelopment`. Never commit or share this directory. Only the operator command reads `provision.json`. The API reads `runtime.json` with scoped role URLs and a rate-limit key. A backup on the same drive cannot protect against drive failure.

The cutover began with an isolated private development SQL export. A second export matched all 190 tables before staging was stopped. The local copy uses the existing migration history plus pending Prisma migrations through 111. Preserve the project schema, mapped upload-worker grants, classroom approval column restrictions, and the dedicated non-login owner and execute grant from `infrastructure/gcp/project-api/saved-download-once.sql`. SQL exports may omit this function. Never import cloud administrative grants into the local server.

## Return the same data to development Cloud SQL

1. Freeze development writes, let inspections settle, stop both portals and take a new verified checkpoint. Record the current schema versions, row counts and key project revisions. Keep the older managed pre-cutover backup for rollback.
2. After funding approval, start only the existing Mumbai development instance. Back it up again and compare it with the original cutover snapshot. Investigate any divergence before importing. Keep the cloud worker schedule paused.
3. Rehearse a restore to an isolated database on that instance. Use a compatible PostgreSQL client, omit local ownership and ACLs, and apply reviewed cloud roles, grants, function owner and runtime identities. Reconcile the Prisma history, cloud IAM upload worker, Firebase ownership records, and private object generations. Never restore a local owner password or a local service identity into the cloud.
4. Validate the restored data, align the private staging revision with the migrated schema, and switch the original development database binding during the write freeze. Confirm cloud readiness, authenticated read/write, history, file inspection and a real model turn. Only then remove the local marker and restart the portals. Resume cloud recovery only after jobs use the reconciled database. Keep the local archive until verification is complete.
5. If verification fails, stop cloud writes and reconcile any accepted changes before switching back. Never allow two writable copies. No automatic replication or production deployment is configured.
