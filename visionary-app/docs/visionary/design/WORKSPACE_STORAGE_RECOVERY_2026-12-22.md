# Workspace Files recovery and hosted acceptance

22 December 2026 · Development worktree · Private File storage enabled on this computer

## Recovery on the main development ports

Student 5197 and Teacher 5198 can now create folders, upload, reload, preview, protect versions and check storage through the signed-in development sites. Both sites label the local storage scope. See the [live results and limits](VISIONARY_FILE_2026-12-22.md) and [development setup](../../../backend/scripts/LOCAL_FILES.md). The underlying hosted outage and isolated release requirements below remain open.

## Earlier hosted behavior

The signed-in development workspaces exposed through Student 5197 and Teacher 5198 returned a Files-specific 404. The inspected staging service revision was missing the Workspace Files settings. The two expected private bucket names also returned 404 to the read-only checks. The existing project-upload buckets belong to a separate pipeline.

The browser can still open saved app work on Files home, Recent and My files. Only a 404 with code `files_unavailable` triggers this path. It reads up to 120 visible items from each of Documents, Sheets, Slides, Notes, Forms, Canvas and Projects. My files and attachment pickers exclude items shared from another workspace. An account or access failure discards results. Permission checks remain server-side. Missing storage cannot be inferred from a timeout, an invalid link or an inaccessible item.

An editable copy from TXT or Markdown opens in Documents. A CSV opens in Sheets with formula-like values kept as text. Each import requires a name and confirmation, and respects both the 20 KiB input limit and the server's 24 KiB encoded request ceiling. Only converted app data is sent. The import leaves the original on the device. An uncertain save directs the user to check the library first. Folder, raw upload, file preview and permission changes require the Files service.

Teachers can attach a reviewed text copy from their own stored TXT, Markdown or CSV materials up to 12,000 bytes in a storage-enabled workspace. Published copies have their own access controls. The original never becomes available to students through this flow. Direct device import is available when Files is disconnected.

## Binding for a future authorized staging change

No credentials, bucket, service, invocation policy, role, tag or deployment was changed. A hosted run is still required. Keep storage disabled until the following prerequisites have been validated.

| Setting | Required value or condition |
| --- | --- |
| `DATA_WORKSPACE_FILES_ENABLED` | `true` only for a reviewed activation |
| `DATA_WORKSPACE_FILES_STORAGE_MODE` | `gcs` |
| `DATA_WORKSPACE_FILES_QUARANTINE_BUCKET` | The isolated staging project ID followed by `-workspace-quarantine` |
| `DATA_WORKSPACE_FILES_ORIGINALS_BUCKET` | The same project ID followed by `-workspace-originals` |
| `DATA_WORKSPACE_FILES_SCANNER_ORIGIN` | One exact development inspection origin in [the adapter](../../../backend/upstream/backend/src/workspace-files/workspace-files.gcs.ts) |
| Runtime | Production-mode process on the existing, verified **staging** Cloud SQL identity. No emulator, local disk fallback or production project is accepted. |

Check that the current API image includes the new adapter and the workspace tables, routes, quotas and grants. Configuration validation is separate from an actual service health probe. Verify private access and deny public access. Limit the API identity to create, read and generation-specific cleanup of quarantine parts, create and read of private originals, and invocation of the private scanner. No client bucket listing, public download URLs or service keys belong in the frontend. Keep inventory and retirement permissions separate from normal API work.

## Data path and retention

1. A signed-in workspace writer requests a bounded upload. The service checks type, declared size up to 25 MiB, parent or target, and the current 500 MiB logical quota.
2. Each 512 KiB part is create-only. A matching retry checks the exact prior generation. Offset advancement runs under the upload lock. Credential acquisition, write and precondition readback share a 6.5 second budget.
3. Finalization reads the pinned chunks, verifies length and SHA-256, checks byte signatures, and requests a clean inspection receipt. Invalid, stale or oversized results fail closed. Hosted formats depend on scanner support. In particular, the current inspector excludes WebP. Office archives use ZIP inspection.
4. The original is immutable. A second transaction rechecks workspace, target, cancellation and quota before committing the visible item and revision. The private key contains a generation and scanner identity. Downloads require fresh authority and a matching verified generation.
5. Quarantine cleanup runs after commit or cancellation. Configure and test a lifecycle rule to clean abandoned quarantine parts beyond the one-hour session and a suitable safety margin. Never apply this rule to originals. Track storage bytes, versions, soft delete, retention and cost separately from logical quota.

A failed transaction after inspection can leave an original with no visible file. A deleted file can have active copies, historical revisions or other references. Never retire objects on a failed request or from a single workspace's listing.

The [read-only inventory query](../../../scripts/workspace-originals-review.sql) takes one bounded JSON array as a bound parameter with bucket, name, generation, size and timeCreated. Use the current authoritative database with visibility across all workspaces. It separates active uploads, current items (including trash), historical revisions, objects under 24 hours old and unrecognized inventory. The 24-hour window is a conservative diagnostic filter only. A review result is only a candidate. Require a fresh generation match, a second reference check, retention and legal-hold clearance and separate maintenance authorization. There is no automated deletion worker in this change. Scheduled reconciliation, failed-transaction rehearsal and retirement remain hosted release gates.

## Verification and rollback

Use two dedicated test accounts. Verify real upload and interrupted resume, fresh download, stale offsets, duplicate completion, denied reads, comments, version restore, link expiry and revocation, copy survival and isolation between accounts. Confirm that a scanner failure publishes nothing and that rejected or abandoned uploads are reconciled. Measure cold credential latency, scanner availability, SQL lock contention and memory under concurrent 25 MiB uploads. Test the scanner's definitions, archive limits and staging IAM using approved fixtures.

If hosted acceptance fails, stop routing the new Files capability through its enable flag using the authorized release process. Preserve SQL references, command receipts, originals and inspection evidence. Confirm saved native app work is still accessible and other account services remain healthy.

[Verification report](../../../artifacts/research/storage-recovery-20261222/index.html) · [SQL tests](../../../backend/tests/contracts/workspace-files/files.test.mjs) · [Storage adapter tests](../../../backend/tests/contracts/workspace-files/storage.test.mjs)
