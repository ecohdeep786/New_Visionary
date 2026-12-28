# KAN-60 catalog review

KAN-60 defines how a publisher registers a curriculum, book, chapter, topic or concept and how a reader checks the source chain. The source registry and publisher own separate decisions.

## Publisher contract

- A new node requires a publisher key and an explicit authored language. A versioned UTF-8 JSON tuple binds the node kind, parent, provider, edition and publisher key. Text identifiers are NFC-normalized and case-sensitive. A corrected title or source version keeps the issued public ID. A different edition receives a different ID. KAN-144 owns reviewed mappings from source nodes to canonical concepts and their language views.
- New registrations start private and pending. The creation receipt holds the original title, version, provenance, grade, category, language and license. A retry compares the original request and returns the current record. A change to the original request requires a separate publisher command.
- Historical title-keyed rows retain their IDs. An exact unkeyed retry requires the original receipt. Rows without receipts remain readable by ID. An atomic edition/parent-scoped key lookup returns the original ID after a publisher-reviewed migration. If any historical row in that scope still lacks a mapping, creation of an unmatched key waits for reconciliation. This also covers translated and corrected titles.
- All metadata and lifecycle writes require the caller's snapshot of the public ID, revision, source version and digest. A stale command returns a revision conflict for a new read and decision. The storage write also compares the owner and revision at commit. Updating reviewed metadata requires a fresh review. Advancing the source version clears the previous version's evidence. Publication requires release. Withdrawal at any level makes the entire subtree unavailable.
- Retrieval checks the complete typed, same-owner lineage back to its curriculum. Every row needs a public release, a publisher key, a license, an authored language and a dated source binding. Each binding includes the exact registered original's ID, SHA-256, official URL and verification date.
- The injected rights-owner read must verify each binding against the corresponding current signed KAN-208 retrieval approval. A receipt older than one calendar year, an unavailable authority, a revoked grant or an intervening catalog change denies retrieval. The catalog performs a final revision check for the whole lineage.
- Publisher inventory methods return private metadata for the publisher. A serving API must also enforce caller and workspace access and verify the current publication pointer.

## Verification and delivery scope

The content contract suite covers publisher-key identity and Unicode, legacy IDs, title corrections, original registration retries, missing ancestors, review and withdrawal, delayed review decisions, legacy key adoption, revision conflicts, source freshness and current rights. Its in-memory store and rights reader use fixture records. They are test dependencies.

The separate Learning library candidate contains the SQL publisher and signed-in reader. Its adapter must atomically resolve publisher keys including migrated historical IDs, implement revision-checked writes and read the lineage consistently. Its reader must enforce current source-owner permissions and publication state before activation. The private development inbox currently awaits a supplied, authorized edition.

Review the pushed candidate by exact commit under D-095. The independent November 4 review and later requests for changes concerned earlier revisions. Current review decisions, continuous integration runs and accepted scope are recorded on KAN-60 and its pull request.
