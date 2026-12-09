# Device draft transfer

Settings opens the transfer review for signed-in learners and professionals in their personal workspace. Before any upload, review shows the supported drafts and records that require separate attention. A Build draft can restore its working document alongside version 1 from the recorded saved base. When the device has no recorded base, Build opens the working document without a saved version.

The transfer retains earlier device-only project details, unsupported fields and unresolved ownership records. An interrupted upload keeps the device copies available. Retry checks the same command and deterministic project reference. Cleanup follows verified reads from the owning stores and the account's completion receipt.

## Release setup

1. Use the existing [migration job](../data-job/README.md) to apply and verify the canonical registry through migration 49. Migration 28 creates the transfer tables. Migration 49 enables the Build draft item type.
2. Apply [the transfer ledger grants](grants.sql) to the confirmed workspace runtime role. Apply the [base Build grants](../project-api/grants.sql) and the [continuity grants](../project-api/continuity-grants.sql) to the dedicated project runtime role. The continuity grants include the personal workspace column used to confirm ownership.
3. Verify the candidate with `DATA_LOCAL_MIGRATION_ENABLED`, `DATA_BUILD_PROJECTS_ENABLED` and `DATA_CONTINUITY_ENABLED` set to `true`. Readiness checks the typed migration ledger and both runtime bindings.
4. Use the existing staging verification jobs and a disposable account to exercise a reviewed lesson and Build draft. Verify that a response interrupted after a copy can be retried, that a changed payload conflicts, and that the same private project opens on a second sign-in. Check the working document and version history before verifying the receipt and cleanup.

The production migration job requires a pinned and verified staging receipt. Follow the existing migration and application promotion procedures for the reviewed source.
