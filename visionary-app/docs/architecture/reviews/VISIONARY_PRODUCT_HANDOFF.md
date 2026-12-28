# Visionary product handoff

10 December 2026

This handoff follows `Visionary_Codex_Final_Prompt.md`, with the five internal roles in the order you requested. The work is in `codex/visionary-live-product`, based on `dev`. The product deploys through the existing `dev` to `main` release path. Promotion is yours to initiate.

The five role journeys are implemented and exercised in the compiled worktree. This is a branch for integration and acceptance. Hosted operation still depends on the Google Cloud checks below, and the master file requires evidence for the remaining legacy records. Design is the next dedicated build phase once those functional release gates are resolved.

## How account continuity works

The signed-in server document reads work under the account, workspace and object permissions. Cloud SQL owns workspace records, commands, preferences and the domains that need transactional writes. Firestore owns learning session resume and other domain state supplied by its production adapters. Private source and export files use the scoped Cloud Storage path. A fresh sign-in to the same account can render the saved route, step and revision before the browser application loads.

Saves carry a command ID and expected revision where the operation edits an existing record. The editor confirms the save against a server read. Conflicting edits preserve the user's input for review. The browser can keep an open draft in memory while disconnected. Settings reads earlier browser data for a one-time transfer, verifies ownership and the server receipt, and clears matching reviewed copies. Account state stays with the account.

## Role progress files

Each file lists the internal screens, their purpose, the worktree evidence, required role connections and the remaining checks. The published baseline is commit `a392b9967`. The Student and Teacher files also identify the earlier Classroom submission work still in implementation. Hosted verification and the master file’s design review have their own open items.

| Role | Progress file |
| --- | --- |
| Student | [Student product progress](product-progress/STUDENT_PRODUCT_PROGRESS.md) |
| Teacher | [Teacher product progress](product-progress/TEACHER_PRODUCT_PROGRESS.md) |
| Parent / Guardian | [Parent and Guardian product progress](product-progress/PARENT_PRODUCT_PROGRESS.md) |
| Professional | [Professional product progress](product-progress/PROFESSIONAL_PRODUCT_PROGRESS.md) |
| Organization | [Organization product progress](product-progress/ORGANIZATION_PRODUCT_PROGRESS.md) |

## Five role journeys

| Role | Implemented journey and handoffs | In-app worktree preview |
| --- | --- | --- |
| **Student** | Account setup resumes in the correct workspace. Home and the syllabus reopen published curriculum, exact Learn and Practice steps, saved answers, 3D positions and earlier lesson history. A learner can pause for a private text or voice question and return to the same step. The learner can move from a lesson into Build and reopen the saved project, run and preview. Classroom restores written answers and their editor position, accepts a submission through the existing published assignment, and shows released teacher feedback on revision. Verified sharing supplies the Parent report. | [Student](http://127.0.0.1:54763/dashboard/home) |
| **Teacher** | A teacher can prepare a private lesson, add written questions, open a class, enroll a learner, and publish the exact reviewed assignment version. Draft feedback stays private until release. Review can return a submission, read its later revisions and finalize the grade. Gradebook filters and review work resume across sign-ins. Teacher Growth stores private goals, reflections and earlier goal drafts. | [Teacher Growth](http://127.0.0.1:54764/dashboard/growth?direction=aec37cff-ada0-4410-828b-f2557d23c877) |
| **Parent / Guardian** | A verified link and current consent authorize access to a report snapshot. The Parent returns to the saved child, report period and section. A private report question uses the fixed snapshot. Consent withdrawal closes the report and its connected conversation on the next read. | [Parent reports](http://127.0.0.1:54765/dashboard/reports) |
| **Professional** | Career saves a goal, a published skill track when selected, pinned Build or owned learning evidence, a private self-review and private mentoring. Portfolio sharing confirms the selected Build revision and verified recipient. Revocation closes the recipient link. Joining or leaving a company preserves personal work in the personal workspace. Earlier owned goals and edits can be restored as private Career drafts. | [Career](http://127.0.0.1:54766/dashboard/career?direction=804e18cd-1608-4d9f-8ddb-b16e5947e186) |
| **Organization** | Authorized staff manage People, memberships and invitations, create cohorts and assign reviewed curriculum. Staff reopen period-pinned Analytics snapshots, audit filters and a saved cursor. Seat requests have their own review workflow. Removing membership closes the shared workspace and returns the former member to available personal work. Organization report exports use the selected saved snapshot. | [Organization People](http://127.0.0.1:54767/dashboard/people) |

The previews use disposable accounts, PostgreSQL and Firebase emulators. They are available in this worktree's browser session for review. Reopening with the same test account in a clean session verifies that the server supplies the saved work.

## Shared product functions

- Notifications save inbox state and open the related workspace object. Supported accounts can resume private Support intake and cases. The Student learning journey stays in the learning and Classroom surfaces.
- Settings saves locale, appearance, reduced motion and workspace selection. Profile restores applicable drafts. Privacy loads the approved policy and consent history in the first signed-in document and records export and deletion request status on the server.
- Build keeps multi-file drafts, saved versions, run state, logs, preview and reviewed private release history. The Copilot review uses the separate intelligence contract and requires explicit Apply. Provider-backed execution and readback must pass on the connected cloud runtime.
- Confirmed transfers cover earlier learning and practice, Build, Ask, Classroom drafts and study, Teacher reviews and preparation, Professional and Teacher Growth goals, Organization seat requests, plan deferrals, Profile stage records, Guide history and eligible authored curriculum outlines. Original and current goal text are held separately. The account owner adds any missing category or skill before creating the goal. Unsupported or unclear records remain available for review.

## Verification recorded

| Blueprint journey | Worktree evidence | Remaining acceptance |
| --- | --- | --- |
| E2E-01 Student daily loop | Published Learn, Practice, Ask, 3D resume, Build draft, run and private release were exercised in compiled browser and exact image rehearsals. | Run the complete entry-to-release journey with the hosted catalogue, voice and Build services. |
| E2E-02 Teacher and Student | The compiled five-role rehearsal verified a published assignment and grade release. Focused runs verified written response resume, return, revision history and draft isolation. | Repeat with the hosted schema and scoped workspace role. |
| E2E-03 Parent consent | Compiled browser runs verified a consented snapshot and the loss of access after withdrawal. Focused runs covered a saved report section and question. | Provision and verify the required Firestore indexes and run the hosted consent and report path. |
| E2E-04 Professional | Browser runs verified personal and company isolation, revision-pinned portfolio behavior and career draft recovery. | Publish the approved Professional catalogue and verify the connected evidence, mentoring and sharing path. |
| E2E-05 Organization | The five-role run verified invitation, membership, curriculum assignment, analytics, audit and seat requests. Export isolation passed in the worker rehearsal. | Verify the hosted permissions, source catalogue, worker and storage readback. |
| E2E-06 Notifications, Support and Settings | Worktree rehearsals verified inbox state, Support draft and case, preferences and workspace restoration. | Run the cross-user hosted event and account settings journey. |
| E2E-07 Recovery | Scoped cases verified a dropped response, safe retry, revision conflict, blocked writes after access loss and independent sign-ins. | Run the hosted interruption matrix, then complete browser, orientation and accessibility coverage. |
| E2E-08 One-time transfer | Compiled runs verified interrupted batches, exact readback and cleanup after acknowledgement. The latest run passed for both Teacher Growth and Professional Career, including private source retention and explicit goal creation. | Close the historical submitted-work and Organization invitation cases, evidence the disposition of remaining generic records, and rerun the consolidated hosted transfer matrix. |

The integrated five-role rehearsal at `5b21e989657dc91f5ba12b1b9128804483f07fc7` passed 29 checks against disposable data and separate workspace and project identities. The repository check passed lint, both TypeScript checks, 1,000 frontend tests and the client and server builds. The non-root product image at `99f15bb28de25cc7d741613b94145b2513a7ab54` passed its HTTP and startup checks, rejected nine invalid configurations and finished an active response before shutdown. The populated Prisma rehearsal passed four cases, including an upgrade through the observed hosted history and a migration 78 replay preserving Teacher preparation. The separate migration image at `ebd557cb9be92991a1847766918a51ceeb53eae8` upgraded populated staging-shaped and production-shaped fixtures through migration 78 and verified replay and denied rollback. A restricted worker verified export of confirmed personal goal drafts.

The [implementation and evidence log](VISIONARY_LIVE_PRODUCT_PLAN.md) records individual revisions and worktree evidence locations. The [worktree release runbook](../../../infrastructure/gcp/README.md#releasing-the-five-signed-in-roles) describes the trusted release procedure.

## Functional release work still open

1. **Apply and verify the shared staging schema.** Compare the current Cloud SQL Prisma ledger to the reviewed release, then apply the pending migrations with the existing approved job. The last reviewed hosted baseline had 37 completed Prisma migrations. The latest staging execution inspected grants in read-only mode. Apply the scoped workspace, project and worker grants and verify them under their own runtime identities. Migration 78 adds the earlier private Career and Teacher Growth draft records. [Staging job history](https://console.cloud.google.com/run/jobs/details/asia-south1/visionary-data-staging/executions?project=visionary-product-dev-174851)
2. **Complete cloud data and runtime readiness.** Check and provision the missing Learn and Parent report indexes in Firestore. Publish the reviewed Professional curriculum and confirm application access. Verify the Cloud Run service identities, Secret Manager references, Cloud SQL access, private GCS permissions, worker scheduling and the Build and Guide service bindings. The intelligence team can connect its deferred providers through the existing contracts. Confirm the unavailable state when a provider is disconnected.
3. **Close the remaining legacy dispositions.** Match earlier submitted Classroom work to the original assignment and authorized learner before any hosted restoration. Require the approved organization and verified membership before handling an earlier invitation. Record whether each remaining generic or shared copy can be migrated, exported or quarantined. Run the receipt and cleanup checks with disposable staging accounts.
4. **Qualify the release.** Use the existing staging jobs and compiled production build to run all eight journeys and attach the outstanding `AC-01` through `AC-30` evidence. Verify authorization, real persistence, index-backed reads, worker restart, artifact readback and readiness. The reviewed release can then follow the user-controlled merge to `dev` and then `main`.

## Design work deferred to WP-12

Audit the entry journey, sign-in, onboarding and signed-in shell using §10 of the master file. Refine Student Learn and the 3D and voice stage, Teacher preparation and review, Parent reports, Professional Career and Build Studio, and Organization operations. Apply the same typography, spacing, neutral surfaces and control system across the shared Settings, Privacy and account pages. Keep saved work and the current action visible at each handoff.

Review each section from top to bottom. Check the primary action and layout at 320, 390, 768, 1024 and 1440 CSS pixels, portrait and landscape, in light and dark mode. Cover supported language scripts, keyboard and screen-reader use, 200% zoom, motion preferences, touch targets and the loading, empty, error, offline and conflict states. Record the visual and performance evidence required by §10 and §11 before final sign-off.
