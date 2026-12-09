# Device record transfer

Settings opens a transfer review for signed-in learners and professionals in their personal workspace. It lists the supported items and ownership blockers before approval. A Build draft restores its working document alongside the saved base when one was recorded. An Ask conversation restores its title, timestamps, message text and unsent question. When a conversation has no creation date, Ask uses the first recorded message date when it precedes the last saved date, or the last saved date itself.

Ask can transfer up to 200 turns and 192 KiB of serialized conversation data in a batch. Earlier links and other legacy details are preserved in the device archive and available for download from the transfer review. Unresolved records stay on the device. Retry checks the original manifest and the same object reference. Cleanup follows verified reads from the owning records and the account's completion receipt.

## Release setup

1. Apply and verify the canonical registry through migration 50 with the existing migration job. Migration 28 creates the transfer tables. Migration 49 enables Build draft items. Migration 50 adds titles and the immutable Ask device history. [Migration job](../data-job/README.md)
2. Apply the transfer ledger grants to the workspace runtime role. Apply the Build and continuity grants to the dedicated project runtime role. The project reader needs the `isPersonal` column to confirm ownership. [Transfer ledger grants](grants.sql) [Build grants](../project-api/grants.sql) [Continuity grants](../project-api/continuity-grants.sql)
3. Apply Guide and Ask transfer grants to the confirmed workspace runtime role for a release with Guide enabled. The scoped insert covers the imported message table and leaves live Guide turns, runs and events read-only to this role. [Guide grants](../guide/grants.sql) [Ask transfer grants](../guide/device-transfer-grants.sql)
4. Verify the candidate with `DATA_LOCAL_MIGRATION_ENABLED`, `DATA_BUILD_PROJECTS_ENABLED`, `DATA_CONTINUITY_ENABLED` and `DATA_GUIDE_ENABLED` enabled. Readiness checks the typed ledger, owner scope and the role grants for the enabled paths.
5. Use the existing staging verification jobs and a disposable account to transfer a reviewed lesson, Build draft and Ask conversation. Interrupt a response after the write, retry, and check that a changed payload conflicts. Open the restored documents in a second sign-in and compare the working question, earlier messages and Build history. Verify the receipt before clearing the confirmed device copies.

The production migration job requires a pinned and verified staging receipt. Follow the existing migration and application promotion procedures for the reviewed source.
