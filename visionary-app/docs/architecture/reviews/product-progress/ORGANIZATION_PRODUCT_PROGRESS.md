# Organization product progress

10 December 2026 · [Role index and release handoff](../VISIONARY_PRODUCT_HANDOFF.md#role-progress-files) · [Organization Home](http://127.0.0.1:54767/dashboard/home) · [People preview](http://127.0.0.1:54767/dashboard/people)

The Organization workspace gives authorized staff control over institutional membership, cohorts, curriculum, analytics, audit and seat requests. Its pages read the active institution and the current member’s scope. A compiled rehearsal connected Organization, Teacher, Student and Professional accounts using disposable data.

## Internal screens

| Screen | What organization staff do | Implemented in the worktree | Pending |
| --- | --- | --- | --- |
| **Home** · `/dashboard/home` | See the active institution, pending work and its next action. | The server supplies scope-checked counts and destinations. The next action can open People, curriculum, an audit event or a seat request under current authority. | Verify hosted counts, links and role changes. Review the first viewport and active institution label. |
| **People and Invitations** · `/dashboard/people` | Review the roster, invite eligible members, track pending invitations and remove access. | Issue and withdrawal are server-confirmed. Acceptance checks the invited identity and creates one membership. Removing access closes subsequent organization reads and records the audit event. | Close the earlier `OrganizationInvite` mapping and backup disposition. Rehearse hosted issue, recipient acceptance, expiry, withdrawal and membership removal. |
| **Workspaces and Connections** · `/dashboard/workspaces`, `/dashboard/connections` | Confirm the current institution and complete approved workspace access actions. | Workspace selection and access follow verified membership and institution policy. A removed member can return to available personal work. | Verify hosted approval, delegated roles and different institutions. Review pending approval and closed access states. |
| **Cohorts** · `/dashboard/cohorts` | Create and manage groups, assign learners or staff to them and inspect their content. | Groups, membership and the scoped roster use the server. A member opens the authorized cohort and its assigned content. | Rehearse hosted membership changes, accessibility and pagination. Check people who belong to multiple cohorts. |
| **Curriculum and Content library** · `/dashboard/curriculum`, `/dashboard/library` | Select reviewed material and assign its exact edition to a cohort. | Content follows the published catalogue. An assignment pins a source and cohort. Authorized teacher and learner routes can open it. Withdrawal changes access and appends an audit event. | Verify approved catalogues and source privileges. Test assign, replace and withdraw across Organization, Teacher and Student. Review source and version labels. |
| **Analytics and Insights** · `/dashboard/analytics` | Filter by period, cohort and source, then capture, reopen or export a snapshot. | Server aggregates are tied to the saved filters and source revision. A fresh sign-in reopened the same snapshot. An export job reads the selected saved snapshot under scoped worker authority. | Verify hosted query grants, the scheduled export worker and private storage readback. Test missing and small aggregates and visual review at phone width. |
| **Audit** · `/dashboard/audit` | Inspect events, filter the audit list and return to a saved cursor and selected event. | Historical events are append-only. Filters, cursor and event reopen in the first authenticated document. A delayed older response cannot overwrite a newer saved position. | Verify hosted event delivery, cursor pagination and scoped access after membership changes. Review long action labels and the phone timeline. |
| **Seats and Subscription** · `/dashboard/subscription?section=seats` | Review seat history and submit a request for review. | The server confirms one request and audit receipt across retries. Earlier eligible requests reopen as history. A pending historical copy can start a separate reviewed request. Entitlement changes follow the approved billing workflow. | Verify hosted request and review authority. Check pending, approved and provisioned states with the applicable billing path and role. |
| **Notifications and Support** · `/dashboard/notifications`, `/dashboard/support` | Open institutional updates or resume an eligible Support case. | Inbox state and authorized destinations persist. Support drafts, replies and redacted request context stay scoped to the account. | Verify the hosted outbox, two-account read-state sync and case readback. Review unavailable or resolved destinations. |
| **Settings and Privacy** · account tools | Manage preferences, review data controls and transfer eligible earlier seat records. | Preferences, active workspace and privacy request state are server-owned. Seat transfer verifies ownership and receipt. Institution reports and personal archives have separate permission scopes. | Verify scoped export and privacy workers. Close remaining historical records and finish account settings review. |

## Connections to other roles

| Connection | Required for | What should happen |
| --- | --- | --- |
| [Teacher](TEACHER_PRODUCT_PROGRESS.md) | A teacher needs institution classes or assigned sources. | A verified member needs the permitted teaching scope. Private preparation becomes class work through the teacher’s explicit publication flow. |
| [Student](STUDENT_PRODUCT_PROGRESS.md) | A learner needs cohort content or a class assignment. | Cohort membership supplies the permitted curriculum. Enrollment and teacher publication open Classroom work. |
| [Professional](PROFESSIONAL_PRODUCT_PROGRESS.md) | A professional needs the company workspace. | The verified invitee accepts and receives the permitted company role. The professional’s personal work remains in their personal workspace. |
| [Parent / Guardian](PARENT_PRODUCT_PROGRESS.md) | A guardian seeks a child’s report. | That request follows designated relationship review and learner consent. The guardian reads the approved snapshot through Reports. |

## Sign-off checklist

- Pass **E2E-05** on hosted staging. Accept an invitation, create a cohort, assign curriculum, verify Teacher and Student reads, capture Analytics, reopen an Audit cursor and submit a seat request.
- Qualify institution approval, role grants, export worker health and private download. Verify cross-account denial.
- Close the historical invitation case under **E2E-08**. Match records to verified organization membership and preserve unresolved copies for review. Historical copies carry no authority to grant access.
- Complete the master file’s Organization design review in §10.3B. Prioritize People and Cohorts tables, period-pinned reports, Audit and the request statuses.

[People and Audit evidence](../VISIONARY_LIVE_PRODUCT_PLAN.md#organization-people-and-audit) · [Workspace invitations](../VISIONARY_LIVE_PRODUCT_PLAN.md#connect-workspace-invitation-and-membership-entry) · [Organization release journey](../VISIONARY_LIVE_PRODUCT_PLAN.md#organization-release-journey-and-audit-recovery) · [Export worker checks](../VISIONARY_LIVE_PRODUCT_PLAN.md#export-worker-readiness-and-independent-queues)
