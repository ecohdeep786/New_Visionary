# KAN-62 curriculum publication review

A publisher creates a draft for a catalog node and evaluated ingestion job, submits it to an assigned reviewer, and releases the approved edition. The source owner resolves the original generation, manifest, evaluation and current permissions for retrieval and redistribution. A learner read also requires current workspace access and a released, permitted catalog lineage. The integration fixtures use disposable content.

## Edition replacement and recovery

The publication record revision changes on every command. A separate revision selects the active publication for each node. The store commits the record, node selection, displaced record, audit events and actor-scoped command receipt in one transaction. A retry with the same command ID and payload returns the original receipt. A stale record or node revision requires a refetch.

A published catalog revision stays available while the publisher stages a new version. The learner continues to resolve the selected original until the release transaction selects its successor, subject to current rights for every node in the original lineage. Catalog withdrawal, narrower visibility or a license change revokes retained versions. Withdrawing the publication clears the selection and advances its revision. Restoration requires fresh review.

## SQL and hosted verification

PR 92 owns the durable adapter and signed-in Learning library. Its transaction must implement `PublicationStore.commit` with record and node revision checks, unique active editions, ordered events and idempotency receipts. Its catalog must retain approved released revisions when staging a version and revoke them atomically on access changes. Historical rows without verified edition evidence require review before serving. Reuse the publication service's evidence and pointer contract when wiring the reader.

Run `npm run publication:check` for the catalog, ingestion and publication integration fixtures, and `npm run data:check` for the data-domain CI gate. Hosted acceptance additionally requires isolated SQL, live service identities, reader permissions and an edition with explicit original and distribution approval.
