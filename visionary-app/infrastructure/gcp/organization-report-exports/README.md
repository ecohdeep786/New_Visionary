# Organization report exports

Apply migration 47 and the reviewed workspace and export-worker grants. The application can create jobs and read status. The worker can advance leased jobs and record the private object generation. Grant the existing worker role the base workspace, membership, approval and tombstone reads required by the organization access check. See [the scoped SQL grants](grants.sql).

Use the existing scheduled privacy export worker with `DATA_ORGANIZATION_EXPORT_WORKER_ENABLED=true` and the organization analytics and export feature flags. It alternates enabled account and organization queues and processes at most eight jobs per invocation. Set `DATA_ORGANIZATION_EXPORTS_ENABLED=true` on the application after the worker and storage readiness checks pass. The existing worker command and environment requirements are in [the privacy release runbook](../privacy/README.md).

Use the private `DATA_PRIVACY_EXPORT_BUCKET` binding with uniform access and public access prevention. Give the application identity read access to the `organization-exports/v1/` prefix. Give the scheduled worker create-only and read access to that prefix. Use the same short retention policy as the account export prefix. The API presents a generation-pinned attachment for 24 hours and checks the current approved membership before access. Each attachment is limited to 64 KiB and contains the saved snapshot’s disclosed aggregates, daily activity, UTC period and source revision.

Use the existing staging job for queue, lease and private object verification. Confirm that the application identity can enqueue and download, the worker identity can claim and settle, and another workspace or membership cannot use a copied job reference.
