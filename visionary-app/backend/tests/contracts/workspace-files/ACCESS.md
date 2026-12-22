# Visionary File access and recovery

These checks use throwaway, loopback-only PostgreSQL schemas, verified synthetic identity fixtures and a private temporary object directory. The scanner adapter suite simulates the wire boundary. It does not exercise any cloud account.

From `visionary-app`, set `DATA_TEST_DATABASE_URL` to a local disposable database whose name starts with `visionary_data_test_`. Use the test role described in the [backend guide](../../../README.md).

```sh
npm run build --prefix backend/upstream/backend
node --test backend/tests/contracts/workspace-files/*.test.mjs backend/tests/contracts/workspace-apps/apps.test.mjs
```

## Authority

- The current authenticated workspace determines membership. Other organizations and removed members cannot read the workspace through a personal route. Personal recipients need a live direct or redeemed link grant on the item or one of its parents. An attachment or shortcut never grants access. Known minors require a direct permission and active classroom relationship in addition to the normal admission check.
- The strongest active grant wins. Review the permission source when a lower direct role has no effect. Revoke an inherited permission at its source. Removing a link removes only that link's grants. A previously downloaded or deliberately duplicated copy survives loss of access.
- Viewers can open the current item, read feedback and keep a private star. Commenters can add feedback. Editors can edit, replace and restore versions. Private parent names, earlier bytes, prior titles, pending requests and recipient addresses are withheld from viewers and commenters. Managers in personal workspaces control sharing.
- Same-role request retries preserve one pending entry. A changed request produces a different identifier so a stale approval cannot authorize an upgrade. Request responses intentionally reveal no file metadata.
- Each replacement upload checks the target revision and owner quota at commit. A conflict requires reopening the current version. Replaying a completed command rechecks live access. An independent trash operation on a child is preserved when its parent is restored or deleted.
- The manager can still revoke a suspended grant. It has `active: false` and does not contribute to effective permission. If no other live grant exists, `effectiveCapability` is null.
- A manager can set a direct permission to expire within 365 days. The API accepts an absolute UTC instant with milliseconds. A reviewed list uses one instant for everyone, and each grant can then be changed independently. Role-only changes preserve its deadline. Use the current grant ID, role and deadline to change or remove a deadline. A stale request fails if the grant was replaced, revoked or edited.
- A commenter or editor can attach a point to an image or a rendered PDF page. The service locks the item, checks the immutable current revision, and stores a versioned point in the existing comment block reference. Coordinates range from 0 to 1, measured from the top left. Images have no page. PDF page numbers range from 1 to 10,000. The browser checks the real page count with the local PDF renderer and hides unavailable marks. The server does not parse untrusted PDF contents to count pages.
- Replacing or restoring the file creates a new revision. Earlier conversations remain readable to authorized users with an earlier-version label. Their marks do not appear on the new bytes. A stale location draft must be moved or explicitly removed before posting. Replies use the original discussion point.
- Expiration is checked against the database clock on every access check. Expired direct grants remain visible to the manager for renewal or removal. Access through a separate live folder, link or direct grant continues at its strongest remaining role. A recipient's access details show the source and deadline of the selected grant.
- Supported text uploads index at most the first 64 KiB of current UTF-8 contents in the private database. The extract never appears in a list result. Replacement and restore update it transactionally. Existing items created before migration are searchable by name and description until reindexed through a new version. No bulk read of existing private records is performed.
- Per-user opens are independent of modification time. Recent uses modified time for items that have not yet been opened. The local audio/video checks validate container headers and download integrity. Real codec playback and hosted media inspection require separate validation. The hosted scanner's existing allowlist still excludes these formats.

## Reviewing retained versions

Only a signed-in file owner in the owning workspace can protect, release or permanently delete a revision. Editors retain their existing download and restore rights. An owner can protect a current version before uploading its replacement. Protection adds no duplicate object. Unprotected versions have no automatic expiry in this implementation. Moving the file or its parent to Trash is reversible. Permanent removal of the affected branch fails until the owner restores the item and explicitly releases protection.

Review uses the immutable revision ID, current head, protection generation and expected quota savings. The owner lock serializes changes with upload, restore, comment and trash operations. A superseded revision remains ineligible while protected, needed by a pinned comment (including a resolved discussion), referenced by the search index or targeted by an active upload. Deletion also checks the integrity of the current original. Numbering remains stable across gaps. The transaction captures the removed key in the existing cleanup queue. A shared key stays available until all references are gone.

The durable, append-only `files.item.version.protection` outcomes in `command_results` hold the ordered protection transitions for each immutable revision. They must remain available for the file's lifetime. Preserve those outcomes in any future receipt retention or migration work. Readers reject broken sequences. Upgrade all File writers together before enabling protection because older writers cannot enforce the parent trash check. Deleting superseded revisions requires `DELETE` on `workspace_item_revisions`. The service checks that grant before offering deletion.

## Storage accounting and cleanup

`view=storage` includes original files in every folder of the active workspace, with incoming shares excluded. The default order is descending by `retainedBytes`. Downloads use `sizeBytes`. Each logical copy counts toward its own workspace's quota. Within one file, each distinct storage key counts once. Restoring a previous original does not add bytes.

| Usage field | Included bytes |
| --- | --- |
| `currentBytes` | Current content outside Trash |
| `historyBytes` | Other retained originals of files outside Trash |
| `trashBytes` | All retained originals of files in Trash |
| `usedBytes` | Sum of the preceding three amounts |

The 500 MiB ceiling covers those retained file bytes. It excludes SQL metadata, searchable text, temporary upload parts, retired provider versions and backups. The storage report is a logical quota report. Provider billing requires a separate inventory.

Migration 100 records cleanup work independently of files, users and uploads. The same SQL transaction that permanently deletes an item captures all original keys in its branch. The upload path records a pending key before external writes. Terminal rejection and cancellation release the parts. An ambiguous failure leaves the upload retryable until expiry. Before reusing a storage directory, ensure it belongs exclusively to the authoritative database and schema.

File operations perform bounded recovery. A new upload expires up to 16 old sessions. Uploads and permanent deletions process up to eight local candidates or one hosted quarantine candidate at a time. Recovery skips locked candidates and backs off on a storage error. A failed cleanup never reverses a committed user action. An idle environment may have outstanding work until the next write. No scheduled worker was installed.

The local collector takes a transaction lock for the digest and checks every workspace, Trash, old revisions and pending uploads before removing an unreferenced original. Never remove a local file based only on a missing item in the UI. Review persistent failures without logging private filenames, digests or upload identifiers.

```sql
SELECT backend, action, count(*) AS candidates,
       count(*) FILTER (WHERE available_at <= clock_timestamp()) AS due,
       max(attempts) AS longest_retry_count
FROM workspace_file_cleanup
GROUP BY backend, action;
```

### Hosted retirement

The API can discard quarantine parts at their pinned generation. It never receives original deletion privileges. Hosted originals remain in the private queue pending separately authorized maintenance. Use the [inventory review](../../../../scripts/workspace-originals-review.sql) and the [hosted acceptance guide](../../../../docs/visionary/design/WORKSPACE_STORAGE_RECOVERY_2026-12-22.md) to reconcile older or unmatched inventory.

The internal `retireReviewedWorkspaceOriginal` helper has no API route, credentials or scheduler. Use it only in a separately approved maintenance process with a dedicated, restricted SQL role, complete reference visibility, a hard deadline, a reviewed generation and a live retention, authorization and legal-hold check. Use a read-committed transaction against the approved isolated staging database. Keep a separate audit of successful retirements and blocked reviews. The helper refuses the normal runtime and migration roles. It checks all references before and after private provider metadata and policy validation. It accepts only a matching bucket and original and a candidate older than 24 hours. An unknown generation, hold or mismatched receipt requires review. A lost acknowledgement may leave a candidate pending after the provider removed bytes. Reconcile the exact original and retirement marker before closing that receipt. Storage versioning, retention and soft-delete settings still govern recovery and physical billing.

The SQL suite verifies that the real local database is refused by hosted retirement. For its positive retirement test it simulates the approved database binding and provider transport, while executing the actual queue, reference checks and original storage adapter. Actual IAM, lifecycle rules, holds, credentials and the hosted database were not exercised.

## Migration and rollback

Before an approved rollout, back up the database, preserve the original object store and run the migration on a disposable copy. Apply `20261222000099_workspace_file_access` using the same migration path as the other workspace migrations. The live API must have permission to read and write the three added tables, to update item descriptions, to insert and read replacement upload revisions, and to read classroom enrollment and admission status. Verify the runtime identity and the deny cases before enabling File. A pre-migration in-flight replacement without a target revision fails safely and must be restarted.

Apply `20261222000100_workspace_file_cleanup` after 99 and before enabling writers. Verify the runtime's queue read, insert, update and delete rights and its visibility across file references. Check for existing workspaces above quota after historical bytes are counted. Preserve all prior versions. An owner can free space by permanently deleting unneeded files.

Apply `20261222000101_workspace_file_visibility` next. Confirm that the runtime can read, insert and delete per-person dismissal records and that opening the item makes it visible again for that person only.

Apply `20261222000102_workspace_file_share_expiry` before enabling named expiration. This adds a nullable deadline to direct grants. Existing grants retain their prior duration. Confirm that every reader and writer, including Classroom and native editors, uses the deadline-aware access checks before offering timed grants. An older reader can ignore the deadline, so keep sharing disabled during a mixed-version rollout or rollback.

The earlier implementation could have overwritten an explicit permission during link redemption. Existing records do not reliably identify the prior intended role. Do not infer a safe downgrade or grant from them. Before enabling an existing deployment, review overlapping direct and link grants with the workspace owner. Confirm or revoke any ambiguous grant. Only authorized recipients may access the review.

For rollback disable File writes first and retain the additive data while investigating. Rolling back to the old API with live sharing would restore its unsafe permission behavior. Keep sharing disabled until a compatible revision has been reviewed. If an authorized schema reversal is required, snapshot the new data, stop all readers and writers and run a separate reviewed reversal transaction. Rehearse it on a disposable database first.

```sql
BEGIN;
-- Only after archiving the queue and reconciling every outstanding receipt.
DROP TABLE workspace_file_dismissals;
DROP TABLE workspace_file_cleanup;
DROP INDEX workspace_file_uploads_digest;
DROP INDEX workspace_items_storage_key;
DROP INDEX workspace_item_revisions_storage_key;
ALTER TABLE workspace_item_shares DROP CONSTRAINT workspace_item_shares_link_id_fkey;
ALTER TABLE workspace_item_shares ADD CONSTRAINT workspace_item_shares_link_id_fkey
  FOREIGN KEY (link_id) REFERENCES workspace_item_links(id) ON DELETE SET NULL ON UPDATE NO ACTION;
DROP TABLE workspace_file_requests;
DROP TABLE workspace_file_opens;
DROP TABLE workspace_file_search;
ALTER TABLE workspace_items DROP COLUMN description;
ALTER TABLE workspace_file_uploads DROP COLUMN target_revision;
COMMIT;
```

This reversal removes new metadata and pending requests. Preserve that snapshot and reconcile migration history using the same approved tooling. Do not delete original objects, membership or grant records as part of this reversal.
