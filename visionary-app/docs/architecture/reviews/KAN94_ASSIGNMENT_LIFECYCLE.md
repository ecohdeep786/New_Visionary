# KAN-94 · Assignment controls

This change applies to a released assignment in the connected Classroom. It requires a reviewed backend rollout. The current service may omit `lifecycle`. Its existing assignment pages remain readable, with no new teacher controls. No action uses the class archive command.

| Current state | Teacher action | Result | Learner access |
| --- | --- | --- | --- |
| Open | Close | Closed | Read existing work. No new answers, revisions or draft edits. |
| Open or closed | Archive | Archived | Only current recipients with a submitted revision can see the assignment and previously released feedback. |
| Archived | Restore | Closed | Eligible learners regain read access. Submission stays closed. |
| Closed | Reopen | Open | Existing permission and submission rules apply again. |

The server checks the teacher, workspace, active class, published version, release time and lifecycle revision. Each action has a command ID. A retry with the same content can recover the receipt. A changed command, outdated revision or stale version cannot change the assignment. The client checks the returned state and rereads the assignment. An overdue date does not close work automatically. Drafts and scheduled assignments have no manual controls.

Teachers keep access to review, grades, feedback and draft editing. Publishing a replacement version requires open submissions. Learners can continue private study on work they can still see. Closing an assignment leaves their saved draft intact. Only the learner can see an unsubmitted draft. Home and upcoming work omit closed and archived responses.

## Release review

1. Obtain approval before any deployment, migration, permission change or hosted test write. Keep the current service and traffic unchanged during source review.
2. Check the target migration history and owners before using the reviewed data job. Migration 107 depends on 106. It adds two columns to `assignments` with existing behavior as the default. No submission, review or deadline is rewritten. Never assume earlier migrations are approved for a particular database.
3. Check the Classroom role's column permissions and the Guide worker's minimum read columns. The worker must not acquire access to private answers or review drafts. A grant change does not enable AI. Require the existing readiness checks for the specific environment.
4. Verify that every service capable of accepting responses for this database enforces the new rules before allowing the first close or archive. An older writer can otherwise accept responses on closed work. A no-traffic revision alone cannot isolate shared database state.
5. Exercise the SQL contract suite in an approved disposable environment. It cannot run against product records. On Student 5197 and Teacher 5198, use a dedicated teacher and two eligible test learners with a fresh class. Keep existing accounts read-only. Include unsubmitted, submitted and returned work, two teacher tabs, lost responses, stale revisions, revocation, and a scheduled assignment. Confirm no due-date shift and no teacher access to a private draft.
6. Verify keyboard operation and the English, Hindi and Bengali action labels. Check that Restore says the assignment stays closed. Refresh both roles and verify server state after every action, including after reconnection.

## Recovery

If a failure occurs, stop further lifecycle actions and keep the latest verified enforcement in place. Preserve both columns and all command receipts. Before reverting any reader or writer that lacks enforcement, block affected writes and visibility paths or obtain an explicit teacher decision on each affected assignment. A rollback must never reopen work, expose an archived draft, delete a grade or recreate a submission. Recheck current state and released feedback before resuming access.
