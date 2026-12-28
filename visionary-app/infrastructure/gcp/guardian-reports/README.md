# Guardian report release

The workflow uses verified product accounts in their own personal workspaces. Learners issue a private reference. The guardian uses the reference to request sharing, a designated reviewer records the relationship proof, and the learner consents to a named recipient and dated purpose. This flow uses the current account admission system.

## Authorized staging verification

1. Apply migrations 48, 54 and 71 with the existing data job. Use the separate migration identity.
2. Apply the scoped grants for [guardian reports](grants.sql), [Home continuity](../role-home/grants.sql), and [saved report views](view-grants.sql) to the existing application workspace role. Review the effective grants before activating the feature.
3. Run the [Firestore index check](../README.md#learning-and-parent-report-indexes) for staging. Provision any missing learning-session indexes and verify that both `createdAt` indexes are ready before capturing reports.
4. Configure `DATA_GUARDIAN_REVIEWER_UIDS` with the exact authenticated UIDs of approved reviewers. Use comma-separated UIDs. Reviewers open a supplied request reference in Connections and enter the reference of a completed verification. The workflow stores the proof reference without collecting evidence documents.
5. Enable `DATA_GUARDIAN_ENABLED=true` on the authorized runtime after the schema, grants, and indexes are available. The normal readiness endpoint verifies scoped SQL access and runs the Firestore aggregate probes.
6. Use disposable accounts to exercise request, review, consent, capture, separate positions and question drafts for two periods, follow-up history, notification read state, and revocation across two signed-in sessions. Check that a different signed-in account cannot read the report or thread.

A consented snapshot contains the learner-approved display name and three totals. It counts active lessons opened within the dates, the subset with a passed check at capture, and released classroom reviews within the dates. Each report has its own conversation. Every saved answer reads one total from the pinned snapshot. Migration 71 copies the last saved view into its corresponding report and keeps its existing question reference. The account owner controls the shared period and expiration. Removing a reviewer from the configured roster closes reads under that review until valid authority is present. Ending consent closes the specific connection permanently.
