# Parent and Guardian product progress

10 December 2026 · [Role index and release handoff](../VISIONARY_PRODUCT_HANDOFF.md#role-progress-files) · [Parent Home](http://127.0.0.1:54765/dashboard/home) · [Reports preview](http://127.0.0.1:54765/dashboard/reports)

The Parent workspace helps a guardian understand and act on a consented progress report. Its primary jobs are finding the correct learner and period, understanding the snapshot and asking appropriate follow-up questions. The guardian and learner sign in separately. The compiled worktree verified consent, report restoration and withdrawal with disposable accounts.

## Internal screens

| Screen | What the guardian does | Implemented in the worktree | Pending |
| --- | --- | --- | --- |
| **Home** · `/dashboard/home` | See the currently shared child and reopen the relevant report. | Signed-in Home reads the current sharing scope. Continue can open the saved child, period and section. A closed share drops out on the next server read. | Verify hosted Home with multiple relationships and one withdrawal. Review the first-use path to request sharing. |
| **Children** · `/dashboard/child` | Find the learner whose report is shared and open the summary. | The connected view keeps the learner selector within the signed-in guardian’s verified scope and reads its snapshot from the server. | Verify active and closed relationships, selection and switching in staging. Review names, dates and the small-screen selector. |
| **Connections** · `/dashboard/connections` | Enter the learner’s private reference and see what approval is still needed. | A request enters designated relationship review. The learner selects report dates and gives consent after verification. The interface distinguishes pending review, ready for consent, active and closed. Withdrawal is recorded by the server. | Rehearse hosted learner, reviewer and guardian handoffs. Test expired references and the wrong recipient. Review the request, consent and withdrawal confirmations. |
| **Reports** · `/dashboard/reports?child=…&period=…&section=…` | Choose a period and read the learning, practice and released-review totals. | Reports use fixed snapshots and current authorization. The selected child, period and section reopen on a fresh sign-in. Each new period gets its own snapshot. The browser verified retry, return and withdrawal. | Provision and verify the Parent composite indexes in Firestore. Test aggregation and readback under the hosted role. Refine dates, limited evidence, empty activity and the **No longer shared** screen. |
| **Ask about the report** · Reports question panel | Save a question, ask about the current report, reopen an answer and return to the same section. | Each report has its own unsent question and history. The service supplies the allowed aggregate totals from the fixed snapshot. Withdrawal closes access to the report conversation. | Qualify the hosted guidance path. Verify scope with an allowed question and a request outside the report. Review the question panel and its available states. |
| **Notifications** · `/dashboard/notifications` | Open a sharing update or an associated source. | Inbox state is account-scoped. A deep link checks relationship authority when opening the destination. | Verify hosted notification delivery and read-state sync. Test an old alert after the invitation expires or sharing ends. |
| **Profile, Settings and Workspaces** · `/dashboard/profile`, `/dashboard/settings`, `/dashboard/workspaces` | Set language and appearance and confirm which workspace is active. | Profile, preferences and the last authorized workspace persist. A fresh sign-in uses those confirmed choices. | Verify over two hosted sign-ins. Review navigation back to the saved family report, translations and focus. |
| **Privacy and Support** · `/dashboard/privacy`, `/dashboard/support` | Review consent and policy, request an account archive or deletion and get eligible help. | The first Privacy document can render approved policy and scoped consents. Account jobs own request status. Support keeps a private intake or reply draft under its account. | Verify the approved realm, scheduled export worker and private download. Review request confirmations and explanations for unavailable reports. |

## Connections to other roles

| Connection | Required for | What the guardian sees |
| --- | --- | --- |
| [Student](STUDENT_PRODUCT_PROGRESS.md) | A valid sharing request, relationship review and learner consent. | A pending state while review or consent is outstanding. An active report once dates are shared. **No longer shared** after withdrawal. |
| [Teacher](TEACHER_PRODUCT_PROGRESS.md) | Released classroom reviews can contribute to the approved report totals. | Permitted counts in the period. Private answers, drafts, grades and private messages are excluded from the report. |
| [Organization](ORGANIZATION_PRODUCT_PROGRESS.md) | Institutional activity can contribute to the learner’s eligible experience. | The guardian opens their own consented snapshot. An institution invitation supplies no guardian report authority. |

A request waiting for review or consent needs the person named in the workflow. A reconnect notice concerns the network or the report service.

## Sign-off checklist

- Pass **E2E-03** in hosted staging. Request sharing, review the relationship, choose a period, resume the exact section and ask a snapshot-grounded question.
- Withdraw the report and verify the direct URL, old notifications, browser Back and the saved question all enforce closure.
- Verify account preference and inbox sync under **E2E-06**, plus the scoped Privacy download.
- Finish the master file’s Parent design review in §10.3B. Prioritize understandable periods, snapshot labels, consent and withdrawal, and the report question panel.

[Guardian sharing evidence](../VISIONARY_LIVE_PRODUCT_PLAN.md#guardian-sharing-and-report-continuity) · [Report conversations and drafts](../VISIONARY_LIVE_PRODUCT_PLAN.md#parent-report-conversations-and-drafts) · [Firestore index checks](../VISIONARY_LIVE_PRODUCT_PLAN.md#firestore-index-verification-for-learn-and-parent-reports)
