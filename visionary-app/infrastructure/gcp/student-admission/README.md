# Guardian-first student activation

The Student submits an under-18 setup request and receives a private verification reference. An independent reviewer records verified age ranges for the learner and the prospective guardian. The verified adult enters the learner's reference and requests the connection. An independent reviewer records completed relationship review. The guardian confirms consent, and the learner returns to the same setup. Workspace requests recheck current eligibility. When consent ends, the workspace and its stored work stay associated with the account so a renewed review and consent can restore access.

The verification page is `/onboarding/verification`. Reviewers receive references through the approved verification process. The app stores opaque proof references and dates. Guardian report access follows the separate fixed-snapshot sharing workflow.

## Release acceptance

1. Verify migration 6 through the existing data job and review the effective [workspace runtime grants](grants.sql). The service uses the selected Cloud SQL realm and the matching Firestore account database.
2. Configure `DATA_ADMISSION_REVIEWER_UIDS` with approved, independently verified staff account UIDs. Set `DATA_ADMISSION_ENABLED=true` after the review process is operational. Readiness checks the role grants and the indexed Firestore verification-reference lookup.
3. Use disposable learner, guardian and reviewer identities to verify age review, relationship review, consent and activation across independent sign-ins. Check that opening a case and entering proof require the corresponding authority and that the learner receives one workspace.
4. Withdraw consent or expire a proof and confirm that an existing learner session loses workspace access. Renew the relationship and reconfirm consent, then verify that the learner opens the same workspace and saved activity. Verify that report sharing retains its own consent and revocation checks.
