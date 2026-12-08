# Private Build publication

An authenticated publisher reviews the saved Build revision, its source digest and the digest of its rendered artifact. A separate confirmation creates the release in PostgreSQL. The product reads back the release by ID and verifies the artifact before showing its verified URL.

The active URL resolves to the latest deployment. Each numbered URL resolves to the immutable artifact recorded for that deployment. Restoring an earlier deployment requires a fresh review and creates a new numbered deployment. A changed project head, an expired review or a changed active deployment requires another review.

The existing authenticated product service serves the release through a server-rendered viewer and a sandboxed iframe. Its first publication profile serves static HTML and local CSS prepared by the Build worker. Every URL requires current workspace membership and private project ownership.

## Release requirements

- Apply migration 32 after the source and run migrations. Apply the column-limited grants in [grants.sql](./grants.sql) to the reviewed project API role. The runtime needs read and append permissions on the new tables.
- Retain the [Build worker configuration](../build-worker/README.md) for fresh artifacts. Use `DATA_BUILD_DEPLOYMENTS_ENABLED=true` after verifying the schema, project grants and Build run profile. Historical releases can be read during a worker outage.
- Verify a second signed-in device can resume a review and open the confirmed release. Check an unconfirmed command, a stale review, replay, private workspace isolation, rollback and the immutable historical URL before enabling the feature in the hosted product.

The disposable browser check is in [qa-build-deployments.mjs](../../../frontend/scripts/qa-build-deployments.mjs). It takes an evidence directory, the loopback preview origin in `VISIONARY_DEPLOYMENT_QA_ORIGIN` and credentials for a seeded `example.test` account through `VISIONARY_DISPOSABLE_QA_EMAIL` and `VISIONARY_DISPOSABLE_QA_PASSWORD`. Set `VISIONARY_DEPLOYMENT_QA_COMMIT` to require the exact renderer revision in its HTTP response.
