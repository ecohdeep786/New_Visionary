# Privacy requests

The Privacy page renders the signed-in account's latest export and deletion request in the initial document. Firestore holds the request, command receipt, lease and audit events. Workspace ownership comes from Cloud SQL. The export contains personal learning sessions, their saved positions and validated lessons transferred from a device. It supports up to 500 lessons and an 8 MiB attachment. A request that exceeds either limit reports a failed export.

## Release configuration

- Configure `DATA_PRIVACY_EXPORTS_ENABLED=true` and `DATA_PRIVACY_EXPORT_BUCKET=<workspace project>-privacy-exports` after the target environment has its private export bucket and scheduled worker. Apply uniform access and public access prevention. The product identity needs `storage.objects.get` on the `account-exports/v1/` prefix. The worker needs `storage.objects.get` and `storage.objects.create` on the same prefix. Both use workload identity.
- Use the same reviewed product image for the private worker. Run `node dist/src/privacycore/main-privacy-worker.js` from the image's backend directory, with the target environment's Firebase and Cloud SQL bindings. Set a one-minute schedule, one task per invocation and at least a five-minute task timeout. Each job claims bounded work. Overlapping invocations use the same Firestore lease and a create-only GCS object key.
- Keep the Firestore client rules closed to direct access. The queue uses the default ascending index on `visionary_privacy_jobs.dueAt`. Account status and command receipts use direct document reads.
- The API checks the current session and personal workspace before delivering an attachment. It audits authorization against the pinned storage generation and digest. The download window lasts 24 hours from preparation. Configure any eventual removal of generated archives under the approved retention workflow.
- Enable `DATA_PRIVACY_DELETION_REQUESTS_ENABLED=true` after assigning the review queue. Requests use authenticated self-service confirmation and a recent sign-in. They keep the account active and report **Awaiting review**. The separate owning-domain erasure and retention decisions still govern what is removed and when.

## Verification

Use the existing staging jobs for hosted readback once the approved project credentials and environment bindings are available. Verify a disposable account through two independent signed-in browser contexts. Confirm that a second account cannot open the export status or download. Check the ready receipt, object generation and authorization audit. Check deployment health and worker execution under the scheduled identity before enabling the export flag.

[The browser regression script](../../../frontend/scripts/qa-privacy-requests.mjs) exercises the same API and server-rendered page against the disposable preview. Use verified `@example.test` learner and outsider accounts. The artifact storage adapter in that fixture simulates generation-pinned writes and reads. The GCS adapter contract separately verifies create-only writes, replay, integrity, and expiry.
