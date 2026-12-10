# Visionary implementation and acceptance plan

The work order is the Desktop file `Visionary_Codex_Final_Prompt.md`. This checkout starts at `origin/dev` commit `7f2a6555d6a673a8227eb7d04853e105b87b00c9`. The work order's baseline is 38 commits behind it. The parallel `codex/kan-217-learning-progress` checkout owns the Progress screen and curriculum saved-place enhancements. Integrate its reviewed contract when it reaches dev.

## Starting point

Firebase already verifies the account, issues the session and enforces onboarding. Workspace membership, released curriculum, curriculum place, learning sessions, and private project revisions have owning server services. The Student home already queries a server-selected next action. Several other role rooms display availability states. The initial response from the product HTTP server was a static application shell. An unfinished project edit could disappear when its editor closed.

The baseline browser-authority scan found 55 direct storage references across 21 files and 63 legacy-service imports across 46 files. Those counts include unrouted source. Trace each import from the production route before classifying its influence on a real user. The isolated cross-device fixture cannot establish readiness of the real cloud services.

## Implementation sequence

| Package | Work in the existing product | Acceptance evidence |
| --- | --- | --- |
| 01 • Continuity | Render the public and protected routes on the server. Verify the session cookie before loading account data. Load workspace, curriculum place and next action through the existing owning APIs. Extend activity commands and readback for exact drafts, selection, panel, anchor and position. | Check the initial response with JavaScript disabled. On two independent sessions for one account, edit, close, reopen, retry the same command and resolve a stale edit. Check isolation with another account. |
| 02 • Learn and Practice | Open released subjects, topics and sources from the database. Scope sessions to the selected release, identity and workspace. Bind the text steps, accessible 3D representation, selected answer, due practice and history to a committed learning revision. Dispose scene and audio resources when leaving. | Restore the same topic, step, camera, answer and source after reload, rotation and device change. Failed reads must offer retry and retain the last confirmed record. Coordinate saved-place changes with KAN-217. |
| 03 • Ask | Persist private threads, messages, composer drafts, attachment references and run state. Connect the versioned tutor, practice, voice and studio interfaces. Start voice only with consent, permission and a connected runtime. | Resume a draft and cancel a pending turn. With the proprietary runtime disconnected, verify the capability response and service message, with no generated answer or transcript. |
| 04 • Build | Extend private projects with revision-bound draft files, an editor selection and a file tree. Connect isolated run jobs, logs, preview and cancellation. Bind human approval for a release to the exact reviewed project digest. | Resume uncommitted files on a second device. Verify a stale revision, interrupted upload, cancelled run and restored logs. Confirm a modified revision invalidates previous release approval. |
| 05 • Classroom | Connect teacher class membership, assignment draft and publication, versioned learner submissions and teacher return, feedback and final grade. | A teacher publishes an assignment, a learner submits the exact draft and an authorized reviewer returns it. Verify the timestamp, revision and actor at each transition. |
| 06 • Guardian | Verify the guardian relationship, consent scope and revocation. Publish scoped report snapshots and resumable questions. | A linked guardian can read shared fields. A second guardian with different permissions sees only their grants. Revocation takes effect on the next authorized read. |
| 07 • Professional | Persist goals, milestones, linked evidence, self-review drafts and time-limited revocable portfolio shares. | Resume a self-review, publish selected evidence, inspect the recipient view and revoke the share. |
| 08 • Organization | Use membership-scoped people and cohorts, curriculum assignments, measured analytics snapshots, audit cursors and seat requests. | Change a cohort assignment and verify visibility as an administrator and a member. Reopen the same audit position and verify request receipts. |
| 09 • Notifications and support | Persist per-account read state, inbox filters, support cases, message drafts, attachments and replies. | Restore filters and an unfinished reply on another device. Repeated read or submit commands must produce a single committed change. |
| 10 • Settings and privacy | Bind profile sections, last authorized workspace, language, theme, accessibility and digest preferences to the account. Connect privacy requests to their existing consent and audit owners. | Reopen in a clean browser, revoke access during a session, check export ownership and verify explicit confirmation for deletion. |
| 11 • Legacy transfer | Add typed importers alongside each domain. Inventory known keys, verify ownership, show a per-record preview and require consent. Deduplicate by digest, verify the committed receipt, then remove only confirmed records. Quarantine ambiguous records without sharing their contents. | Interrupt and repeat a transfer. Test two identities on a shared browser, malformed rows and a failed readback. The source survives until confirmed. |
| 12 • Release acceptance | Exercise the compiled client, renderer and Nest API together against the authorized cloud realm. Check Cloud SQL, Firestore, object storage, secret references, durable workers, readiness and redacted telemetry. Supply a commit and evidence for each acceptance row before handoff to dev. | Execute AC-01–30 and E2E-01–08. Check 320, 390, 768, 1024 and 1440 px, 200% zoom, keyboard, reduced motion and English, Hindi and Bengali. Include offline, account change, retry, browser restart and cross-device results. |

## Browser preview and release

Run this checkout's HTTP and API processes for browser inspection. The browser holds transient input while the server owns the committed state. A successful readback is required before displaying a saved confirmation. The preview must expose a missing cloud dependency as an unavailable state. The owner promotes the reviewed work through dev and main and the existing pipeline deploys production.

## Internal product checkpoint, 8 December 2026

| Area | Implemented in this worktree | Evidence and remaining work |
| --- | --- | --- |
| Signed-in entry | Nest renders the shared route tree. The authenticated request loads membership and the current user's Home, curriculum, practice, library or private project through the owning controllers. | The release image booted as a non-root user, returned the login HTML and redirected a signed-out request for Learn. The compiled Nest renderer returned a confirmed private draft and the selected workspace before JavaScript ran. |
| Workspaces | Selecting a workspace commits an account-scoped command in PostgreSQL. Each fresh session loads the last selection after checking membership. An already open tab can keep its own authorized workspace. | Two signed-in browser profiles verified the switcher, reload, an independent open tab, duplicate commands, conflict and revocation. After losing access to a shared workspace, the account reopened its personal workspace. Staging write and readback evidence follows below. |
| Build | Server drafts, saved source versions, isolated runs and private releases use the owning project in PostgreSQL. | Independent browser sessions restored the editor, run and pending deployment review. Private publication and rollback passed with disposable data. Hosted worker and publication acceptance remain open. |
| Learn and Practice | Lesson position, unsubmitted answers, model controls and practice selections save to the account through the server. An explicit assessment command advances the teaching revision. | Separate profiles restored an unsubmitted answer and the exact cube size and rotation. Practice displayed 21 records across two pages. |
| Staging and release | Versions 25 and 27 and their scoped role grants were applied to the private staging database. The worktree preview supports Google sign-in over HTTPS and production packaging includes the renderer with the public client. | Existing staging jobs verified the workspace store on separate executions. The preview host has no direct network path to the private database. A signed-in browser journey through the worktree API to that database, the remaining packages and independent release review are open. |

The earlier root check passed with 978 frontend tests at the initial continuity checkpoint. The two-profile browser journey recorded 20 steps at application commit `2f20b759a6ef8388e22e5129842abc3db0660dc5`, including offline recovery, stale edits and access revocation. The receipt and 11 screenshots are under `artifacts/qa/internal-continuity/2f20b759a6ef8388e22e5129842abc3db0660dc5/` in this checkout. The browser evidence uses disposable PostgreSQL and Firebase emulators. Two repository-wide checks for browser storage and legacy imports still fail on the baseline migration inventory.

The initial navigation and font audits passed. The initial design audit passed 68 connected-route samples, including keyboard focus, phone layouts and 200% text. It exercised English navigation.

### Staging database acceptance, 8 December 2026

These executions used the existing data job in `visionary-product-dev-174851`, region `asia-south1`, on `visionary_data_staging_app.product`.

| Execution | Verified outcome |
| --- | --- |
| `visionary-data-staging-rzhwr` and `visionary-data-staging-kt7gn` | Prisma recorded migration 25. A separate job checked the three continuity tables and the narrow project-role grants. The ordinary workspace role cannot read draft records. Project-role draft write/readback was exercised against disposable PostgreSQL. The same round trip with the staging project role remains open. |
| `visionary-data-staging-r8wjd` | Prisma recorded migration 27 for `account_preferences`. The workspace runtime role has the columns it needs for select, insert and update. Its existing membership tables retain read-only grants. |
| `visionary-data-staging-4fvhz` and `visionary-data-staging-d6wvm` | The production workspace store, running as `visionary_staging_runtime`, wrote revision 1 for a disposable identity. A second execution restored it, replayed the original command and rejected a stale command. A different account had its own empty preference. Revoking membership hid the preference and blocked replay. Cleanup confirmed removal of the test records. |
| `visionary-data-staging-pczdq` | The worktree's readiness probe verified the required workspace preference columns and grants using the actual runtime role in a read-only transaction. A separate PostgreSQL regression withdrew one required column grant and confirmed that readiness then failed. |

The raw Prisma migration digests are `472b95038711eeaea84c691e58160571172f53face08490f9f4dd12f69b7dbc4` (25) and `f2d41be4584028dc759216ff9bc493ea7029246413ceee66d01458e846851d9a` (27). Both workspace executions used the same compiled store, SHA-256 `41a8c4ba26379e569e1b872d27065302a576d9305c9b89060bfe45c5b27b55f9`.

### Review candidate

Implementation `4fb1927513406dc1d95090072d4f22f5f8a3ead7` is on `codex/visionary-live-product`. The new account endpoints are `GET /api/account/preferences` and `PATCH /api/account/preferences`. In the initial HTML for `/dashboard/workspaces`, the signed-in user sees the authorized workspace rows and their current selection. Returning to a shared workspace skips personal lesson reads. `/dashboard/home` presents a retry when recent activity could only be partially read.

The compiled browser journey passed 24 checks in two independent profiles with disposable PostgreSQL, Firebase Authentication and Firestore emulators. It recorded 12 screenshots. Navigation passed 11 samples and checked English, Hindi and Bengali account language. The design audit passed 68 samples. The worktree copy of the browser receipt, screenshots, audit results and staging receipt is at `artifacts/qa/internal-continuity/4fb1927513406dc1d95090072d4f22f5f8a3ead7/`.

| Check | Result |
| --- | --- |
| Root `npm run check` | The check caught an outdated source digest after the readiness change. The handoff includes the regenerated operation inventory. The check covers frontend lint, typecheck, 980 frontend tests, the Vite client build and the SSR build. |
| Nest build, lint and production dependency checks | Passed. The compiled backend passed 250 tests. Four additional continuity protocol tests passed with disposable PostgreSQL, including simultaneous commands and access withdrawal. |
| Production Docker image | The exact candidate served login HTML, redirected protected navigation, enforced API authorization and ran as a non-root user. The migration image passed apply, verify and replay with its two isolated test databases. |
| Browser storage and legacy imports | Both repository guards still fail. Their inventory includes 55 storage references in 21 files and 63 imports in 46 files. Scoped migration and consented readback remain work in the blueprint. |

### Blueprint acceptance still open

| Rows | Evidence available and release work remaining |
| --- | --- |
| AC-01–04, 19–24, 28 | The browser and database suites covered lesson and project drafts, stale revisions, response loss, membership withdrawal, scoped object reads, selected text and lesson view. Home checks covered ongoing lessons, unfinished work in an authorized workspace, due practice and published reading. Hosted two-device verification, cross-role priorities and the remaining selection and offline cases are open. |
| AC-05–14 | Ask threads and runs, Build sandbox execution, classroom, guardian, professional, organization, inbox and support workflows still require their owning services and complete browser journeys. |
| AC-15–18 | Staging verified last-workspace restoration and revocation. Remaining account preferences and the consented, replay-safe legacy transfer are open. The blueprint puts the migration engine and learning importer in Phase 2, with each later surface responsible for its own importer. |
| AC-25–27, 29–30 | The compiled checks covered five lesson viewport widths, contrast, tap targets, reduced motion and 200% text. Device performance budgets, all controls, privacy export and full operational evidence remain open. |
| E2E-01–08 and cloud release | The test journey covered parts of the student, settings and resilience flows. All eight whole-product release journeys still need acceptance. The existing staging jobs recorded the Prisma migrations. The private staging browser path, durable workers, dependent schema and service readiness, independent code review and production promotion remain open. |

### Published curriculum, continuity and release verification

| Worktree revision or staging job | Verified result |
| --- | --- |
| `18dd9e33`, `1e937eac`, `57f51951` | The learner can return to an unfinished activity in an authorized workspace. Published reading uses versioned commands. Two browser profiles exercised response loss, replay and a stale update. The later browser receipt contains 27 checks and 16 screenshots. |
| `d327e7ee` | Student Home renders the published subjects for the current learner, with book and chapter counts and links to the selected subject. The compiled two-profile journey passed 28 checks, including subject navigation and recovery after a failed read. The evidence directory includes 17 screenshots, 68 design samples and 11 navigation samples. |
| `visionary-data-staging-5nszn` | A read from the existing staging job found four releases, eight subjects, 11 books, 97 chapters and 428 topics. A learner's Home narrows those records to the release matching their profile. |
| `visionary-data-staging-s4bng` | The compiled readiness probe confirmed the required staging curriculum and project privileges from the runtime role. The project-role write and readback still need a hosted test. |
| `b2214d2a` | On a cold container with cloud credentials unavailable, the deployment probe returned HTTP 503 and the same process still served liveness. The exact non-root release image served SSR login, redirected signed-out Learn requests and kept the server bundle private. The compiled backend passed 251 tests and four PostgreSQL contract tests. |

The worktree holds the browser evidence under `artifacts/qa/internal-continuity/d327e7eecb6b808eeb21af9212fcb1f43922bd04/` and the container receipt under `artifacts/qa/product-image/b2214d2a8a9d83111a064a5f7509edea164cf5e6/`. The two-profile fixture used real application services with disposable accounts and databases. The staging counts and grants came from the named cloud jobs.

At application revision `1777a6796941301a4d9ee3f60d98122b38d2c14c`, Home returned the learner's published reading place in the initial HTML alongside their recent lessons. The new history endpoint orders results by the server's update time and session ID and rechecks personal workspace ownership. Two browser profiles verified 20 items on the first history page and six on the second. The complete journey passed 29 checks with 17 screenshots. The reviewed source inventory, 982 frontend tests, 251 compiled backend tests and four PostgreSQL contract tests passed. The browser and container receipts are under `artifacts/qa/internal-continuity/1777a6796941301a4d9ee3f60d98122b38d2c14c/` and `artifacts/qa/product-image/1777a6796941301a4d9ee3f60d98122b38d2c14c/`.

The existing staging job `visionary-curriculum-probe-lvdsq` attempted the learning queries against the operational readiness collection in Firestore database `default`. Its build service account received permission denied on each read. This execution establishes a limit of that job identity. Verification of those indexes under the product runtime identity remains open.

At `4b634965401dbe8c445efeeecd586ea7fa5b628c`, the account's current reading place retains three earlier distinct references. Home resolves their titles from the learner's current published release and shows the four most recent readings and lessons combined. A repeated command returns its original receipt. An inactive node or an earlier release drops out of the list. Existing reading places keep their original timestamps. In a fresh authenticated browser, both “Discovery of Cell” and “Cell” appeared in the server-rendered Home response. Desktop and phone screenshots are in `artifacts/qa/internal-continuity/4b634965401dbe8c445efeeecd586ea7fa5b628c/`. The 29-step two-profile journey, 983 frontend tests, 251 production-suite backend tests, four PostgreSQL continuity tests and the exact container smoke check passed. The focused curriculum and readiness suites passed 27 tests.

Existing staging execution `visionary-data-staging-nvn2q` ran the four parameterized SQL reads generated by this revision as `visionary_staging_runtime` in a read-only transaction. It returned “Discovery of Cell” and “Cell” in that order. The fixture release ID ends in `-r2`. Staging publishes `cbse-class9-2026-27-en`. The check first resolved the current staging release and used its own chapter and topic IDs. The staging job ships an older generated Prisma client, so it executed the application's prepared SQL with its raw query method. The separate hosted Firestore and authenticated browser checks remain open.

### Device lesson transfer

Settings renders an account-scoped transfer entry in a personal learner workspace. Review reads the older device copy only after the user opens it. Only compatible unsubmitted drafts whose source workspace matches the verified account are eligible. Submitted work, unresolved ownership, references to other objects and other record types stay on the device. The preserved lesson includes its title, stage, practice round, saved choice, available explanation and model settings. It opens in Learn and supports saving a new ungraded choice.

Migration 28 adds the transfer, batch and item records in PostgreSQL. The manifest fixes the reviewed count and digest for each batch. A replay uses the same Firestore lesson ID. PostgreSQL stores a batch receipt after Firestore write and readback. Completion checks all items and returns a receipt the browser verifies before removing the matching source records. When source bytes change after review, cleanup leaves them in place. Removing membership blocks new transfers, replays and private draft reads.

The exact browser journey at `c3be186dc914b9bcbb31b96a404df3ad3dc7204e` moved six drafts in two batches and kept a submitted record and another learner's record on the same device. It recovered a lost response after the first batch write, rejected changed and foreign requests, resumed after reload, then saved an edited selection across browser profiles. Both changed surfaces passed overflow and 44 px target checks at 320, 390, 768, 1024 and 1440 px. The signed-in worktree preview uses an isolated test account. Browser evidence is under `artifacts/qa/device-learning-transfer/c3be186dc914b9bcbb31b96a404df3ad3dc7204e/`.

Root checks passed with 985 frontend tests. The backend at `86608c46cd1e6ccd96925ce9f870cb07d226b03c` passed 251 production-suite tests and four PostgreSQL continuity checks. The data job image passed apply, verify and replay against isolated PostgreSQL. The product image at `c3be186dc914b9bcbb31b96a404df3ad3dc7204e` passed its container checks and recorded a receipt under `artifacts/qa/product-image/c3be186dc914b9bcbb31b96a404df3ad3dc7204e/`.

Existing staging execution `visionary-data-staging-78xlr` used the workspace role and confirmed that the three new transfer tables are absent. The check was read-only. Migration 28 and the reviewed runtime grants are required for the hosted transfer before release. Hosted two-device acceptance, the importer for submitted learning and project drafts, the other blueprint importers and the repository-wide browser-storage cutover remain open.

### Guide conversation and draft continuity

Ask renders private conversation history and the selected draft in the authenticated document. Migration 29 stores conversations, composer text and selection, archive state, turns, runs and run events in PostgreSQL. The workspace runtime can save drafts and archive conversations. It can read the turn and run records. Each request checks the signed-in account, current workspace membership and conversation ownership. A lesson attachment resolves against the owning service and pins the source revision. A draft command checks the expected revision and commits a receipt alongside the change. The browser confirms the result from a fresh read. Student Home can reopen the latest in-progress Guide draft.

Application revision `559a25c15b28c7145d600f8ea0478a81450e4a98` passed the browser journey with two independently signed-in sessions on disposable PostgreSQL and Firebase emulators. The checks covered rendered HTML, the exact draft and lesson, Home resume, stale edits, a lost response followed by idempotent replay, offline read-only state, private history within a shared workspace, membership revocation and archive. The interface passed layout checks at 320, 390, 768, 1024 and 1440 px. The running app preview reopened the sample Guide draft from Home. Evidence is under `artifacts/qa/guide-continuity/559a25c15b28c7145d600f8ea0478a81450e4a98/`.

The root build and 985 frontend tests passed. The compiled backend passed 251 production-suite tests and four continuity contracts. The product image passed its non-root API and SSR checks. The migration image applied, verified and replayed the migration registry over isolated PostgreSQL.

Hosted Ask acceptance requires migration 29, the scoped grants in `infrastructure/gcp/guide/grants.sql`, and two authenticated sessions against the approved cloud environment. The intelligence capability endpoint currently reports `awaiting_model_runtime`. Connected model dispatch, run recovery after a worker restart, consented voice and live reply verification remain open.

### Build source drafts and project versions

Build supports a private source file tree alongside the project brief, milestones and uploaded attachments. Migration 30 stores text files, the selected path, cursor range and scroll position in a source draft. It supports up to 64 text files of 8 KiB each. The draft command checks the current workspace membership, project ownership, project head and draft revision. A replay returns the original command receipt. Home can reopen a project with source edits before the learner uses the separate brief editor.

Saving a project version checks the confirmed draft revision and manifest digest, then attaches an immutable source snapshot in the same transaction as the new version. The draft can be compared with its saved base. When the project head advances, the learner can keep the draft changes on the new base or load the saved files. Restoring a previous project version restores its exact source snapshot. A version saved by an older document editor inherits its source from the authoritative revision history.

At application revision `bb7e5eab79faa1222f864ad0a53ea4af6a91372f`, two independently signed-in browser sessions restored the same private file tree, selected file and cursor range. The browser journey verified the server-rendered editor, Home resume, stale edits, a lost response and replay, rebase, exact version restore, old document-writer compatibility and revoked workspace access. The editor passed layout checks at 320, 390, 768, 1024 and 1440 px. The signed-in app browser reopened `Cell observation notebook` from Home with both sample source files.

The root build and 985 frontend tests passed. The compiled backend passed 251 production-suite checks, four continuity contracts and 26 private-project contracts. The product image passed its non-root API and SSR checks. The data job image passed apply, verify and replay using isolated PostgreSQL. The browser and container receipts are under `artifacts/qa/build-source-continuity/bb7e5eab79faa1222f864ad0a53ea4af6a91372f/`.

Hosted source editor verification requires migration 30 and its scoped project-role grants in `infrastructure/gcp/project-source-editor/grants.sql`.

### Build runs and cross-device readback

Application revision `0629ef56f87f039d85754d5a83703c3111d3bbed` adds migration 31, the authenticated Build run APIs and an isolated worker image. Each run keeps the committed project revision and source digest. The SQL queue limits concurrent work and stores ordered status and console events. Cancellation clears the lease so the worker cannot commit a late result. A separate worker role has narrow write access to the queue, events and heartbeat.

The first runtime profile executes root JavaScript and relative project modules with bounded CPU time, memory and output. It also generates an isolated static preview from saved HTML and CSS. The signed-in Build workspace uses server rendering to restore the same run and its paged logs. The app browser is open on revision 1 of the disposable Cell observation notebook.

Two independently authenticated browser sessions verified the exact saved revision after the first browser closed. The 390 px session restored the HTML and local CSS, replayed all 25 events across a 16-event page boundary, and recovered a rejected cursor. Duplicate start returned the original run. The current workspace and expected-account checks rejected other scopes. An active revision 2 run was cancelled, and a late attempt could not publish logs or a preview.

Frontend lint, both type checks, 985 frontend tests, 251 compiled backend tests, four continuity contracts, 25 scope and authority checks, and four sandbox contracts passed. The exact-source product image passed its non-root SSR and API smoke checks. The worker image ran a real JavaScript module as a non-root process with networking disabled. The migration image applied, verified and replayed the registry from its compiled entrypoint over isolated PostgreSQL. The receipts are under `artifacts/qa/build-run-continuity/0629ef56f87f039d85754d5a83703c3111d3bbed/`.

The browser worktree uses a disposable PostgreSQL database and Firebase emulators. Hosted acceptance requires migration 31, its scoped project and worker grants, and a verified worker heartbeat before enabling `DATA_BUILD_RUNS_ENABLED`. The release requirements are in [the worker runbook](../../../infrastructure/gcp/build-worker/README.md).

### Private Build deployment and rollback

Application revision `c5e1f0845378d3e4b9d9e95ac5614b5bb1554043` adds migration 32 and the authenticated release viewer. A publisher reviews the exact saved revision, source digest and preview digest, then explicitly confirms the deployment. The server verifies those pins, the current workspace authority, the project head and the previously active deployment. The append-only deployment records serve a stable active URL and separate immutable URLs for numbered deployments.

On the disposable worktree, an independent mobile sign-in resumed the pending review and confirmed revision 1. Readback verified the stored artifact, replay returned the same deployment and mismatched confirmation was rejected. Saving revision 2 invalidated an earlier review. After publishing revision 2, an explicit rollback created deployment 3 from the original bytes, invalidated a competing review and preserved the pinned revision 2 URL. Wrong workspace, expected-account mismatch and signed-out reads were denied. The app browser is open on the private release of the Cell observation notebook.

Frontend lint, both type checks, 985 frontend tests, 251 compiled backend tests, four continuity contracts and 34 route and authority checks passed. The exact product image passed non-root SSR and API smoke checks. The compiled data job applied, verified and replayed the migration registry over isolated PostgreSQL. Receipts are under `artifacts/qa/build-deployment-continuity/c5e1f0845378d3e4b9d9e95ac5614b5bb1554043/`.

This release profile publishes static HTML and CSS through the authenticated product service. Hosted verification needs migration 32 and the scoped grants in [the deployment runbook](../../../infrastructure/gcp/build-deployments/README.md), plus the approved Build run prerequisites. Interactive full-stack previews, separate application hosting and Copilot remain open.

### Classroom assignments and review

Application revision `1e0bb9dd5c3421d143b30dc3beea2c7c24476f8b` adds migration 33 and connects Classes, Prepare and assignment deep links to the authenticated PostgreSQL service. Teachers can create classes, manage enrolled learners, draft assignments, publish an immutable version and open submitted work in Gradebook. Learners can join with a code, edit a saved response, resume its step and submit a version for review. A teacher's feedback draft remains private until the teacher returns the work or releases a grade. Assignment publication and submission require confirmation.

The browser journey verified AC-07 and AC-08 against disposable test infrastructure. A second learner sign-in restored the exact response and step using SSR. A second teacher sign-in restored the private review. The teacher returned revision 1, the learner reopened the revision step with released feedback, and the teacher released 8 of 10 points on revision 2. Gradebook showed the released score and the learner could open both submissions. The exercise also verified command replay, a stale write, wrong workspace and account, and enrollment revocation.

Frontend lint and type checks, 985 frontend tests, 34 route and authority checks, 251 compiled backend tests and four continuity contracts passed. The product image passed its non-root API and SSR checks. The migration job image applied, verified and replayed the canonical registry against isolated PostgreSQL. The browser, image and route verification receipts are under `artifacts/qa/classroom-continuity/1e0bb9dd5c3421d143b30dc3beea2c7c24476f8b/`. The app browser is open on the graded learner example.

Hosted classroom verification still needs the classroom migrations and scoped grants in [the classroom runbook](../../../infrastructure/gcp/classroom/README.md). The preview uses disposable PostgreSQL and Firebase emulators.

### Classroom resume and assignments on Home

Application revision `a503099aab14dde9538460341bdba51d508a0204` reads saved responses, teacher preparation and teacher review drafts from the existing Classroom tables. Home compares each authorized edit with saved Learn, Ask and Build work and gives unfinished work in the current workspace first priority. The page includes newly published assignments for enrolled learners and current review counts and a bounded pending review queue for teachers. The response contains titles, exact destinations, timestamps and saved steps. The draft editor reads the private content after navigation.

Separate browser sign-ins reopened the learner response and the teacher review from server-rendered Home. A returned assignment reopened at Revise with released feedback. Revoking enrollment removed the affected assignment from Home and blocked the class route. The visible preview is on the Continue card for Compare two microscope samples.

Frontend lint, type checks, 987 frontend tests, 34 route and authority checks, 251 compiled backend tests and five continuity contracts passed. The exact product image passed the non-root API and SSR smoke checks. Browser and image receipts are under `artifacts/qa/classroom-home/a503099aab14dde9538460341bdba51d508a0204/`. The Home change uses migration 33 without a new schema change. Hosted classroom acceptance remains pending.

### Private study and saved Gradebook filters

Application revision `2267e95ffb5da7dca1c663bf4dd6ec9c71e4b8f6` adds migration 34. Teachers can publish rehearsal questions with an immutable assignment version. Private study stores the learner's question draft, rehearsal position, selected answer and attempts in PostgreSQL. The server scores the confirmed choice against the published question. Teachers save class-specific assignment and status filters in Gradebook.

The browser test reopened the learner's question and selected answer from SSR Home in a separate sign-in, scored and replayed an attempt, and kept private study out of teacher reads. Publishing a new assignment version left the original rehearsal intact. Adopting the newer version preserved the earlier study in read-only form. A separate teacher sign-in restored the saved filters, rejected a stale filter write and found the released grade under Graded. Enrollment revocation closed the study and removed its Home entry.

Frontend lint, type checks, 987 frontend tests, 34 route and authority checks, 251 compiled backend tests and five continuity contracts passed. The exact product image passed smoke checks, and the exact migration image applied, verified and replayed migration 34 over isolated PostgreSQL. Browser and image receipts are under `artifacts/qa/classroom-study/2267e95ffb5da7dca1c663bf4dd6ec9c71e4b8f6/`. The app browser shows the saved second question in the new assignment version.

Hosted verification of the classroom migrations and grants remains pending. Curriculum attachments, class-connected Ask responses, the Learners and Cohorts surfaces, and transfer of earlier browser-only classwork records remain open in WP-05.

### Published curriculum in Classroom

Application revision `5b59ac636d8d4a4a50c1262969159d6c147dfd2a` adds migration 35, the teacher's published curriculum catalogue and the enrolled learner's Class Library. The teacher can search the current PostgreSQL catalogue, preview the official source, and attach a topic to a saved draft. Publishing stores the release ID, topic ID and source digest with the assignment version. The Class Library and private study restore the learner's pinned version. The catalogue provides reviewed topic metadata and official source links. Access to licensed passage text follows the separate learning library policy.

Separate authenticated browser sessions verified publication, learner visibility, rejection of a stale source digest, cross-device readback and adoption of a new assignment version. The learner's previous response and study survived the change. Revocation closed the Class Library to the removed learner. An actual source version change inside a rolled-back disposable PostgreSQL transaction hid the expired link, preserved the existing response and returned HTTP 409 for new learner starts and teacher publications. The migration contract wrote 600-character topic IDs to both draft and version records and rejected 601 characters.

The populated Class Library is open in the in-app browser. Browser receipts, screenshots, the source-change check and exact-source container checks are under `artifacts/qa/classroom-curriculum/5b59ac636d8d4a4a50c1262969159d6c147dfd2a/`. The preview uses disposable PostgreSQL and Firebase emulators. Applying migrations 33 through 35 and their reviewed grants in shared staging, and verifying the signed-in flow against Cloud SQL, remain release gates. Class-connected Ask, Learners, Cohorts and transfer of earlier classwork data remain open.

Frontend lint, both type checks, 987 frontend tests, 251 compiled backend contract tests and five continuity contracts passed. The product container passed the non-root SSR and API smoke checks. The data job container applied, verified and replayed the canonical migration registry using an isolated PostgreSQL socket.

### Teacher review queue and Learners

Application revision `b883e78890d2ace0bf88594ab40739c9b745b49d` connects the SSR Review queue and Learners directory to the Classroom database. Teachers can switch classes and open the active roster from the server count. Learners lists active class enrollments and opens a review queue filtered to the selected enrollment. The queue orders pending submissions by their recorded submission time and opens the response alongside the private teacher feedback draft. Home resumes that same review workspace.

Independent teacher and learner sign-ins verified the submitted response, private feedback draft, learner revision and final Gradebook score. The teacher's draft restored through Home. Revoking enrollment closed the learner-specific queue and removed the learner from the directory. A disposable PostgreSQL transaction verified alphabetical directory pagination and microsecond ordering across a 20-item queue boundary. A returned submission remained a valid page boundary, and a revoked enrollment invalidated its cursor. The 390 px browser verification confirmed the labeled filter and feedback controls accept focus with the content within the viewport.

The app browser is open to the saved teacher review. The exact product image passed the non-root SSR and API checks. Frontend lint, both type checks, 987 frontend tests, 34 route and authority checks, 251 compiled backend contract tests and five continuity contracts passed. Receipts are under `artifacts/qa/classroom-teaching/b883e78890d2ace0bf88594ab40739c9b745b49d/`.

The worktree preview uses disposable PostgreSQL and Firebase emulators. The read-only check of the existing staging job stopped at Google Cloud reauthentication. Hosted Classroom verification remains pending with migrations 33 through 35 and their scoped grants. Criterion-based rubrics, assignment due dates, class-connected Ask, earlier classwork data transfer and organization cohorts remain open in the blueprint.

### Classroom deadlines and scoring rubrics

Application revision `263a36fdf5875ec21a6f19b5538f98162cff6a72` adds migration 36. A teacher can draft a calendar due date and weighted criteria, then publish an immutable assignment version. Learners see the pinned date, rubric and classwork status. Home puts an unstarted assignment due within seven days ahead of the next curriculum suggestion after checking saved work and due practice. A teacher can save a partial rubric and return the response with feedback. Grade release requires every criterion and calculates the total from the pinned rubric on the server.

The browser journey verified draft restoration across sign-ins, rejection of a partial grade and an over-limit score, and the released 8 of 10 in Gradebook and learner history. Publishing a changed date and rubric preserved the original assignment version until explicit adoption. A newly enrolled learner saw an approaching deadline before newer undated work, then resumed the saved response ahead of the assignment queue. The app browser shows both a saved teacher rubric and a learner's released breakdown.

Frontend lint, both type checks, 988 frontend tests, 92 surface, authority and request-limit checks, 251 compiled backend contract tests and eight continuity and transport checks passed. The exact product and migration images passed their isolated checks. Receipts and screenshots are under `artifacts/qa/classroom-assessment/263a36fdf5875ec21a6f19b5538f98162cff6a72/`. Hosted verification requires the Classroom migrations through 36, the scoped grants and access to the existing staging jobs. Class-connected Ask, earlier classwork transfer and organization cohorts remain open.

### Private Ask from Classroom

Application revision `be5158bf8fe460edddf22b622cd4cd0681ece49c` connects Private study to Guide. Opening Ask resumes the learner’s active conversation for the exact submission and published assignment version. The first open can copy the confirmed private study question into the composer. Later edits use Guide’s own server-side draft revisions. The assignment context shows the published version and its verified curriculum, with a link to the same private study. Adopting a new version preserves the older conversation as read-only.

The browser journey verified the saved question after a fresh sign-in and in the initial server-rendered HTML. It also verified stable command replay, separate conversations for earlier and current versions, denied teacher access, and removal of the conversation from Guide and Home after enrollment revocation. Receipts and screenshots are under `artifacts/qa/classroom-guide/be5158bf8fe460edddf22b622cd4cd0681ece49c/`.

Frontend lint, both type checks, 988 frontend tests, 89 route, authority and request tests, and 251 compiled backend contract tests passed. The exact product image passed its non-root and SSR smoke checks. The migration image applied and replayed the registry through migration 37 against isolated PostgreSQL. The disposable workspace runtime verified both sets of grants and the unique index for an active assignment conversation.

The app browser displays the saved Classroom question using disposable PostgreSQL and Firebase data. The read-only check of the existing staging jobs requires Google Cloud reauthentication. Hosted verification remains pending for Classroom migrations through 37 and their scoped grants. Guide replies require the approved model runtime. Earlier classwork transfer and organization cohorts remain open.

### Career goals, evidence and portfolio

Application revision `c849d7779671f535e3b00eaaa1a4b3eb975bcf7f` connects Career and professional Growth to migration 38. Adult professionals can save goals and skill tracks, link specific Build revisions or owned lessons as evidence, and write private self-reviews. The server records the current goal step and its drafts. Home can resume the goal in the current workspace.

An explicit share binds a frozen project description and source files to one saved Build revision and the verified recipient account. The browser journey verified the recipient and denial views in the initial HTML. Saving a newer revision preserved the earlier shared artifact. Revoking the link prevented future reads. In the disposable company fixture, the workspace leave command ended company access while preserving the personal goal.

Independent desktop and mobile sign-ins verified evidence, self-review and Home continuity. Frontend lint, type checks, 988 frontend tests, 98 route and authority checks and the production contract suites passed. The exact product and migration containers passed their isolated checks. The workspace role passed the Career grants check. Browser receipts and screenshots are under `artifacts/qa/career-workspace/c849d7779671f535e3b00eaaa1a4b3eb975bcf7f/`.

Career is open in the app browser using disposable PostgreSQL and Firebase data. Hosted verification of migration 38 and the Career grants requires reauthentication for the existing staging jobs. Career mentoring remains pending the connected Guide runtime.

### Classroom notifications and Support

Application revision `7f7143ff738d088134f6ec2b2c0e8d7123e304be` adds migration 39. Submitting, returning and grading classwork record notifications in the same transaction as the Classroom change. The recipient's inbox and header count use current Classroom access. Read markers, filters, pages and scroll position are saved for the account. Notifications open the relevant submission or revision step.

Support opens a private case and restores its confirmed reply and caret. Creating a case saves the selected case in the same transaction. Sending checks the draft revision, adds one ordered message and clears the confirmed reply. The case includes a server-generated request reference and an authorized workspace reference.

Independent signed-in desktop and mobile browser sessions verified server-rendered delivery, read state, filter restoration, owner access, stale draft rejection, ordered reply replay and case closure. Frontend lint, both type checks, 988 frontend tests, 84 request and authority tests and 35 API contract tests passed. The clean source layout and import audit passed. The exact application image passed its non-root smoke test, and the migration image applied, verified and replayed through version 39 against isolated PostgreSQL. Receipts are under `artifacts/qa/account-updates/7f7143ff738d088134f6ec2b2c0e8d7123e304be/`.

The app browser displays the learner's saved reply and the teacher's submission notifications using disposable PostgreSQL and Firebase identities. Existing staging-job verification requires Google Cloud reauthentication. Migration 39 and its scoped grants are pending hosted verification. Staff case routing and outbound delivery remain open.

### Settings and Personalization continuity

Application revision `367dd839b8784ba3b67899479d222f393fc13313` adds migration 40. Settings and Personalization read the account's locale, theme, accent, text size, and motion preference during server rendering. They submit revision-checked changes and restore the selected section. The same account record saves Profile and plan sections and the last authorized Build activity. A returning session restores its last authorized workspace and falls back to Personal when access is revoked.

Each workspace membership owns its display density, digest schedule and staged draft. The browser restores a staged draft without applying it. Applying checks the current revision and clears the draft in the same transaction. A membership change invalidates the old workspace settings.

Separate desktop and mobile sign-ins verified first-paint locale and appearance, reduced motion, Settings and Profile section restoration, workspace and draft restoration, stale revision rejection, replay, account isolation, revoked membership and the Build activity pointer. The exact application passed `npm run check` in a clean source checkout. The product image passed the non-root smoke test, and the compiled migration image applied, verified and replayed through version 40 over isolated PostgreSQL. Receipts are under `artifacts/qa/workspace-settings/367dd839b8784ba3b67899479d222f393fc13313/`.

The browser preview uses disposable identities and databases. The plan section value was verified through the account API. Testing the provider-connected billing page requires Razorpay test configuration. Hosted verification of migration 40 and its scoped grants requires Google Cloud reauthentication for the existing staging jobs. Digest delivery and the Privacy export and deletion workflows remain open.

### Privacy request status and saved-lesson export

Application revision `b279b892aabd27eba455f26b5c46631c55210e45` renders account Privacy request status in the initial authenticated HTML. A single Firestore transaction creates the owner request and its audit event. Concurrent commands converge on one export. The worker fences expired attempts, pins a create-only private GCS generation and verifies the attachment digest. Downloads recheck the active account, personal workspace and expiry before issuing the attachment. The export covers up to 500 personal sessions and transferred lessons within an 8 MiB archive. The download window lasts 24 hours.

The deletion card requires recent sign-in and the explicit `DELETE` confirmation. The owner can reopen the request on another device while its state is **Awaiting review**. The production release still needs a review owner and owning-domain erasure decisions under the approved preservation policy.

The desktop and 390 px browser journey covered a newly saved lesson, request replay, SSR status restoration from a second sign-in, the owner download, outsider denial and deletion-request restoration. The Firestore emulator exercised a worker restart and confirmed that an expired lease could no longer finish the job. The GCS adapter tests exercised the generation precondition, replay recovery, tamper rejection and expiry. The exact revision passed `npm run check` and the non-root product image smoke test.

Browser receipts are under `artifacts/qa/privacy-requests/b279b892aabd27eba455f26b5c46631c55210e45/`. The image receipt is under `artifacts/qa/product-image/b279b892aabd27eba455f26b5c46631c55210e45/`. The in-app watch preview uses disposable accounts and a test object-storage adapter. Sharing consents retain their separate live realm requirement. The existing staging jobs require Google Cloud reauthentication before the private bucket and worker can be verified. Release settings are in [the Privacy runbook](../../../infrastructure/gcp/privacy/README.md).

### Organization People and Audit

Application revision `cb56c5ca710f71e54235bf53131b04d7a5b9e8c7` connects People and Audit to the current approved organization workspace. The signed-in organization owner or administrator sees member display names, roles and join dates. Audit reads recorded workspace and membership events and restores the period, source, pinned page and opened event under the person's current membership and institution approval. A cursor expires after seven days. The same filters can reopen from the newest page.

Independent desktop and phone sign-ins restored the same saved event and page after another event was recorded. The browser checks covered role filtering, command replay, changed replay rejection, denied ordinary members, a copied cursor from a different administrator, an unapproved workspace and an approval withdrawal. The disposable workspace runtime passed the grant check after its direct audit update and deletion permissions were removed. The dedicated fixture keeps the role's audit read and position-write paths available.

The source checks, production backend verification, non-root product smoke test, and migration image application, verification and replay through version 41 passed. The browser rehearsal and screenshots are under `artifacts/qa/organization-audit/cb56c5ca710f71e54235bf53131b04d7a5b9e8c7/`. The signed-in organization audit preview used disposable PostgreSQL and Firebase data. The existing staging jobs require Google Cloud reauthentication before hosted migration 41 and the scoped grants can be verified. Organization cohorts, curriculum, analytics, notifications and seat requests remain open.

### Organization Seats & billing

Application revision `9ea591ef29d995cd03f0f8c78e08d9e2a6307590` adds migration 42 and the approved organization owner's server-rendered seat request workflow. PostgreSQL saves draft fields against the current membership and institution approval. Review uses the confirmed draft revision. Submission clears the saved draft and records a pending request. Withdrawal moves the request into history. Submission and withdrawal each commit their command receipt and an organization audit event in the same transaction. Billing entitlements remain under their existing account authority.

A second independent sign-in restored both draft fields in the initial mobile HTML. Browser checks confirmed version conflicts, review and withdrawal, replay, one pending request after concurrent submissions, and denied member and administrator access to billing. The administrator could still read the redacted billing audit. The workspace runtime role passed its exact grant check against the disposable database.

The clean source passed `npm run check` and the production backend test suite. The non-root application image passed its boundary smoke checks. The compiled data job applied, verified and replayed the registry through migration 42 on isolated PostgreSQL. Receipts and screenshots are under `artifacts/qa/organization-seats/9ea591ef29d995cd03f0f8c78e08d9e2a6307590/`.

The app browser is open to a saved 24-seat draft for a disposable organization. Hosted verification of migration 42 and its grants is pending Google Cloud reauthentication for the existing staging jobs. [The release runbook](../../../infrastructure/gcp/organization-seats/README.md) records the enablement requirements. Staff fulfillment, earlier device-only billing record transfer and the remaining organization workflows are still open.

### Organization Cohorts

Application revision `be898327edd1bdf637fe1ec2e089f5d0dcd3f4fb` adds migration 43 and server-rendered Cohorts for approved organization owners and administrators. PostgreSQL persists the cohort and current workspace roster links. The account can reopen its draft, selected cohort, search filter and list page from another session. A saved edit stays available if the cohort has changed and asks the administrator to review the newer revision. Cohort and roster changes commit with an idempotent command receipt and a redacted audit event.

Separate browser sign-ins exercised draft restoration in the initial mobile document, creation, roster changes, edit conflicts, archive and restore, and an older list page. The API refused copied cohort and member references from a different workspace, ordinary members and unapproved organizations. The restricted PostgreSQL workspace role passed its grant checks. The in-app browser shows the saved December workshop cohort and its disposable roster.

Release revision `d2596b7ee7e062dbb76c166758316448177dcb43` refreshes the generated route inventory for that same application code. The clean frontend checks, production backend checks, non-root product image smoke and migration image checks passed. The compiled data job applied, verified and replayed the registry through migration 43 on isolated PostgreSQL. The browser receipt, build receipt and screenshots are under `artifacts/qa/organization-cohorts/be898327edd1bdf637fe1ec2e089f5d0dcd3f4fb/`.

Hosted verification of migration 43 and its grants is pending Google Cloud reauthentication for the existing staging jobs. See [the Cohorts release runbook](../../../infrastructure/gcp/organization-cohorts/README.md). Published curriculum assignments, organization analytics and notifications remain open.

### Organization Curriculum assignments

Application revision `2df2c7971e7ab22cdb372c0af2a4887ea380e312` connects the signed-in Curriculum page to the same PostgreSQL publication catalogue used by Classroom. An approved owner or administrator can browse a published release, choose a topic and cohort, resume a saved draft on another device and confirm the assignment. Confirmation pins the cohort revision and the published release and source digest. Withdrawal retains the record and appends its audit event. The saved catalogue selection, status filter and open assignment restore in server-rendered HTML.

Separate desktop and mobile sign-ins verified the draft and assignment, stale cohort and source refusal, replay, duplicate prevention, withdrawal history, redacted audit events and cross-workspace access refusal. Changing a source version inside a rolled-back PostgreSQL transaction preserved the draft and historical assignment, withheld the obsolete source link and prevented a new confirmation. The signed-in app browser displays the published CBSE Class 10 topic Distance Formula assigned to the disposable December workshop cohort.

Release revision `54b4e430e6e2067aa42e1f286e2fb76c5cefe8c9` corrects migration 44 so assignment history can retain the verified reference independently of catalogue provisioning and withdrawal. The browser-tested frontend and API source match that revision. The clean source checks and production backend suite passed. The non-root product image passed its boundary checks. The compiled migration job applied, verified and replayed the registry through migration 44 on isolated PostgreSQL. The browser receipt, source-change proof, image checks and screenshots are under `artifacts/qa/organization-curriculum/2df2c7971e7ab22cdb372c0af2a4887ea380e312/`.

[The release runbook](../../../infrastructure/gcp/organization-curriculum/README.md) records the role grants and enablement dependencies. Hosted staging verification requires Google Cloud reauthentication for the existing jobs. Organization analytics and notification workflows remain open.

### Organization Analytics and Insights

Application revision `8fd3c08c7bc64ca4bb2edec8e1a01f3a878194d3` adds migration 45 and the server-rendered Analytics and Insights rooms. An approved owner or administrator can capture a 7, 30 or 90 day period for a cohort and activity source. PostgreSQL records the exact UTC interval, aggregate counts, source revision, selected snapshot and page position. Insights uses the same saved report. The report covers cohort and published curriculum activity and withholds exact membership counts below five.

Separate sign-ins restored the same snapshot and older activity page in the initial HTML. Withdrawing a curriculum assignment changed a subsequent capture while the earlier report kept its original counts and source revision. Browser checks confirmed command replay, append-only audit entries, and rejection of ordinary members, unapproved workspaces and copied cross-workspace references. The Analytics page fit 320, 390, 568, 768, 844, 1024 and 1440 CSS-pixel viewports with a long cohort name.

The clean source checks and production backend suite passed. The non-root product image passed its boundary checks. The compiled data job applied, verified and replayed the registry through migration 45 on isolated PostgreSQL. Browser and image receipts are under `artifacts/qa/organization-analytics/8fd3c08c7bc64ca4bb2edec8e1a01f3a878194d3/`.

The app browser shows the saved December workshop report using disposable PostgreSQL and Firebase data. Hosted verification of migration 45 and its scoped grants requires Google Cloud reauthentication for the existing staging jobs. Organization notifications and audited report export remain open. See [the Analytics release runbook](../../../infrastructure/gcp/organization-analytics/README.md).

### Organization updates and inbox continuity

Application revision `34ab2861b8fcb56a1fbaacc934cdb81ce29662e5` adds migration 46 and the server-rendered Organization Updates room. The inbox reads committed membership, cohort, curriculum, analytics and seat-request activity through a PostgreSQL view that uses the caller’s grants. Current membership, institution approval and section policy govern the unread count and every event read. Billing notifications require the owner role. Each membership and approval has its own read receipts, filter, page, open notification and scroll position.

The browser rehearsal generated a curriculum assignment as the owner, showed the update and bell count to the administrator, and followed the notification to its exact assignment. Independent desktop and mobile sign-ins restored the older unread page, selected item, read timestamp and scroll. The bulk command kept a later update unread. The API rejected forged workspace references and stale commands. A separate billing check opened the same seat-request event as the owner and received a denial as the administrator.

The clean source checks, 988 frontend tests, non-root application image checks and restricted runtime grant checks passed. The compiled data job applied, verified and replayed the registry through migration 46 on isolated PostgreSQL. Verification revision `817343d5f31dbd876c83f7cc4363235e2763827e` changes only the invitation test’s expected migration list. The production-locked backend checks passed with one existing skip. Receipts and screenshots are under `artifacts/qa/organization-notifications/34ab2861b8fcb56a1fbaacc934cdb81ce29662e5/`.

The app browser shows the saved Distance Formula notification using disposable PostgreSQL and Firebase data. Hosted verification of migration 46 and its scoped grants requires Google Cloud reauthentication for the existing staging jobs. Audited organization report export remains open. See [the Organization Updates release runbook](../../../infrastructure/gcp/organization-notifications/README.md).

### Audited organization report exports

Application revision `46217c1b0b05cce93c464b05d650693330edd881` adds migration 47 and a report export action for the saved Analytics or Insights snapshot. PostgreSQL pins the job to its membership, approval, snapshot and source revision. The scheduled private export worker prepares a JSON attachment of up to 64 KiB with the disclosed counts and daily activity. The product gateway verifies the stored generation and digest, rechecks the current session and approved workspace, and audits the download authorization within its 24-hour window.

Independent desktop and mobile sign-ins restored the same queued job in the initial HTML. Repeated requests converged on one job. The mobile browser downloaded the exact pinned report and the audit contained one record each for request, readiness and download authorization. Revoking the fixture’s approval during the object read withheld the attachment. The expired download was refused, and a recovered worker lease fenced the earlier attempt.

The clean source checks, production-locked backend suite, restricted application and worker SQL grants, and compiled migration image through version 47 passed. Application revision `aaddc5e8e4401e9323cc54105bf3e2936b7c3e99` adds mobile wrapping for long cohort names. The final application image passed its non-root smoke checks, and browser geometry checks covered the previously clipped title from 320 through 1440 CSS pixels and at double the base text size. Receipts and screenshots are under `artifacts/qa/organization-report-exports/aaddc5e8e4401e9323cc54105bf3e2936b7c3e99/`.

The signed-in preview shows the December workshop report ready to download. The preview uses a disposable PostgreSQL copy, Firebase emulators and a simulated private object endpoint. Hosted verification of the worker, migration and storage grants requires Google Cloud reauthentication for the existing staging jobs. See [the report export release runbook](../../../infrastructure/gcp/organization-report-exports/README.md).

### Guardian sharing and report continuity

Application revision `e0d1b67dd1527ffdff9651a92a2c81ca91c2d23f` connects Children, Connections, Reports, Family updates and the parent Home resume action to server authority. Migration 48 records private sharing requests, independent reviewer attestations, learner consent, fixed snapshots, saved questions, reading positions and notification read receipts. The learner selects the period and expiration. Capture reads only aggregate lesson, passed-check and released-review totals. The report question interface offers preset questions that return a total from the chosen snapshot.

Independent desktop and mobile sessions exercised the link request, review, consent, second-period capture, frozen totals, exact period and section restoration, question draft and saved answer, and notification read state. A separate sign-in restored a measured reading scroll position. The API refused an unrelated guardian, an attempted self-review, and both devices' later report and question reads after revocation. A new consent created a new connection and the old question stayed closed.

The production backend suite passed 272 of 273 tests with one existing skip at revision `f18b9d32cf723985b93bf48c081af8e2877f40b8`. The backend and migration sources match the final application revision. The clean repository checks, final non-root application image and final migration job image passed. The isolated staging-shaped database supported apply, verify and replay. The production-shaped database accepted the pinned receipt and applied migration 48. Visual checks covered seven viewport widths, four views at 200% text, and keyboard navigation. Receipts and screenshots are under `artifacts/qa/guardian-reports/e0d1b67dd1527ffdff9651a92a2c81ca91c2d23f/`.

The signed-in in-app preview shows Jamie's shared report and saved answer using disposable PostgreSQL and Firebase data. Hosted verification of the shared staging database and Firestore indexes requires Google Cloud reauthentication for the existing staging jobs. The [guardian release runbook](../../../infrastructure/gcp/guardian-reports/README.md) records the activation steps.

### Device Build draft transfer

Application revision `836cdad70f0c8ffb53287959e84c12e2c84b499f` adds a Build draft importer to the server-rendered Settings transfer workflow. Migration 49 extends the existing transfer ledger so older lesson manifests remain readable. The importer checks the current owner and personal workspace, restores the recorded base as version 1 when available, and keeps the unfinished document as the working draft. The Build project, activity, checkpoint and command receipt commit together under the dedicated project role. The migration ledger confirms the project and lesson through their owning systems before the browser removes confirmed device copies. Unsupported details and unresolved ownership records stay on the device.

Independent desktop and phone sessions exercised review without upload, a mixed lesson and Build transfer, a lost response after the first Build write, changed and foreign requests, replay, verified cleanup, and exact document restoration in the initial HTML. A mobile edit appeared on desktop while version 1 kept its original text. The Transfer receipt and Build editor passed 22 layout checks covering 320 through 1440 CSS pixels and 200% text.

The clean source passed lint, both type checks, 990 frontend tests, the client and SSR builds, and the API and authority checks. Verification revision `b6fe8cc1d2b3f43ac2457ce820eb043b2cb63935` refreshes the source fingerprint without changing the running application. All 27 private-project contracts passed, including an import and replay using the release SQL grants. Missing personal workspace access prevented readback. The production-locked backend suite passed 274 of 275 tests with one existing skip. The application image passed non-root startup, API, realm and shutdown checks. The compiled migration image applied, verified and replayed on isolated staging PostgreSQL, then applied and verified against production-shaped PostgreSQL using a pinned rehearsal receipt. Receipts and screenshots are under `artifacts/qa/device-build-transfer/836cdad70f0c8ffb53287959e84c12e2c84b499f/`.

The in-app preview displays the restored Rainwater monitor draft using disposable PostgreSQL and Firebase data. Hosted verification of migration 49 and the project grants requires Google Cloud reauthentication for the existing staging jobs. Guide conversation transfer, other legacy record types and private Build data in the account export remain open. [Device transfer release instructions](../../../infrastructure/gcp/local-migration/README.md).

### Device Ask conversation transfer

Application revision `e3e6a6d7df1c15f1b002edcbdb68548ad2aa51e1` extends Settings device transfer to owned personal Ask conversations. Migration 50 stores the title, verified device reference and ordered historical messages alongside the existing Guide conversation and draft. The workspace role can insert imported turns using scoped columns. Live Guide turns, runs and events stay read-only to that role. The conversation, draft, turns, ledger entries and audit commit together. Settings retains a link to the exact conversation after a single-copy completion. Earlier context details stay downloadable from the device archive.

Independent desktop and phone browser sign-ins verified a read-only review, recovery after a lost response, same-reference replay, account isolation, an earlier history page, and the saved mobile draft on desktop. Initial HTML contained the conversation heading, turns and working question. A second rehearsal verified one receipt for a lesson draft, a Build draft and an Ask conversation, with selective cleanup in all three source stores. Review and Ask fit 28 viewport and text-size cases from 320 through 1440 CSS pixels and at 200% text.

The restricted SQL test forced an insert failure and observed rollback of both the copy and receipt. It then verified replay under the release grants, denied a foreign read, and confirmed that the workspace role cannot insert a live Guide turn. The clean source check passed 991 frontend tests and both compiled web builds. Provenance revision `821cf10a1cfebbc2149cd4ebf4ab8d2bec423a1f` records the pinned schema change. The production-locked backend passed 275 of 276 tests with one existing skip. The application image passed its boundary checks. The compiled migration job passed apply, verify and replay on isolated staging PostgreSQL and pinned-receipt apply and verify against production-shaped PostgreSQL.

The in-app preview shows Soil moisture observations and its updated question, using disposable PostgreSQL and Firebase data. Hosted migration and cross-device acceptance still require Google Cloud reauthentication for the existing staging jobs. Live Guide replies still require the approved model runtime. Receipts and screenshots are under `artifacts/qa/device-ask-transfer/e3e6a6d7df1c15f1b002edcbdb68548ad2aa51e1/`. [Device transfer release instructions](../../../infrastructure/gcp/local-migration/README.md).

### Personal Build and Ask in the Privacy export

Application revision `535293cf808e32376a6e6846a38e70f18a990a1e` adds the saved-work export to the server-rendered Privacy page. The account can download personal Learn sessions, Build documents and versions, source drafts and Ask questions and conversation history. The worker reads the current personal workspace with scoped SQL grants and prepares one private, generation-pinned archive for the request. The queue preserves the older lesson format and isolates the new jobs from older workers. The archive includes attachment names. The project download flow serves original files.

A second browser sign-in received the ready status in its initial HTML and downloaded the verified lesson transfer, saved Build version, working draft and Ask question. The attachment was withheld from an unrelated account, an anonymous browser and a session whose personal workspace changed during the object read. The older lesson download kept its format. The page fit 14 viewport and text-size cases.

The clean application source passed 991 frontend tests, 277 production backend tests with the Firestore emulator enabled, and the non-root application image smoke test. Grant revision `4fb4a036a510333569f8f862cc6db09200f01925` adds the workspace and membership columns used for ownership checks. The restricted SQL contract exercised the exact grants, account and workspace boundaries, and volume limits. Browser, image and SQL receipts are under `artifacts/qa/privacy-saved-work/535293cf808e32376a6e6846a38e70f18a990a1e/`.

The signed-in browser preview shows the ready export using disposable PostgreSQL, Firebase and private object-storage test data. Hosted worker and bucket verification requires Google Cloud reauthentication for the existing staging jobs. Account deletion requests remain awaiting review under the existing intake workflow. [Privacy export release instructions](../../../infrastructure/gcp/privacy/README.md).

### Private Classroom editor continuity

Application revision `83e39fc66b5fcb683c8ecefd223a97e78cdf2893` adds migration 51. PostgreSQL saves the selected text, selection direction, editor scroll and position relative to the page with each learner response, private study question and teacher review draft. The position follows the existing draft revision and access checks. A fresh sign-in receives the saved draft in the initial HTML. The browser restores its position without opening the keyboard. A clean open editor fetches the latest revision on focus or reconnect. Older commands preserve the position when they save the same text and clear it when they replace the text.

Separate teacher and learner browser sessions restored all three positions. The existing Classroom journey passed publication, the learner's response and returned revision, private rehearsal, teacher review, grade release and enrollment revocation. Position checks covered replay, stale and malformed writes, reload, narrower screens and 200% text. A clean review in an already-open browser restored the newer selection on focus. The supplementary review checks recorded zero uncaught browser errors.

The clean source checks passed 991 frontend tests and the two compiled web builds. The production backend suite passed 277 tests with the optional Firestore lease check enabled. The application image passed its non-root smoke test. The migration image applied, verified and replayed the registry through 51 on isolated PostgreSQL, and applied from the pinned rehearsal receipt against a production-shaped fixture. The browser runtime verified the exact restricted role grants. Receipts are under `artifacts/qa/classroom-positions/83e39fc66b5fcb683c8ecefd223a97e78cdf2893/`.

The in-app browser shows the private teacher review for Explain your microscope evidence using disposable accounts and PostgreSQL. Hosted verification of migration 51 and its grants still requires Google Cloud reauthentication for the existing staging jobs. [Classroom release instructions](../../../infrastructure/gcp/classroom/README.md).

### Ask history and reading continuity

Application revision `0eb9b73536fc5d9a49c7f0c556c5e614d6d9e400` adds migration 52. PostgreSQL saves the account's conversation search, topic, archive filter, history page and selected conversation for each workspace. It also saves the earlier message page and position within a message. Ask renders the saved conversation and history in the initial authenticated document. A direct conversation link can open a different thread. The search text stays in the account record and the URL carries the filter and cursor identifiers.

Draft and title edits use revision checks, command receipts and readback. A draft conflict keeps the edit in the editor while it retrieves the latest server revision. The database checks scoped grants, command replay and account ownership. A revoked Classroom membership prevents access through a previously saved conversation reference.

Two new sign-ins on the running preview reopened Canopy journal at the same older message. The compiled preview passed 14 checks across seven widths and at 200% text. The release source passed 991 frontend tests and both compiled web builds. The matching backend passed 278 tests with the Firestore emulator enabled. The non-root product image passed its boundary checks. The migration image applied, verified and replayed the registry through 52 on isolated PostgreSQL, then applied the migration to a production-shaped fixture using the pinned rehearsal receipt.

Browser verification revision `4592888355ddafde03013d0c175f0104c2d0ff11` updates the test for the same application code. The full regression passed draft selection and Home restoration, the delayed conflict read, lost-response replay, offline recovery, archive, membership revocation and workspace isolation. It verified the saved history page, message anchor and title on a second sign-in, plus an empty search on a new account.

The in-app preview uses disposable PostgreSQL and Firebase data. Hosted verification of migration 52 and its grants requires Google Cloud reauthentication for the existing staging jobs. Live replies and voice require the approved model runtime. Receipts and screenshots are under `artifacts/qa/guide-history/0eb9b73536fc5d9a49c7f0c556c5e614d6d9e400/`. [Ask release instructions](../../../infrastructure/gcp/guide/README.md).

### Private new-case Support drafts

Application revision `7341632b4849bf2930475e7f21eb02359a384b4d` adds migration 53. Support saves the category, subject, message, selected text and editor scroll per account and workspace. When the account returns to Support, the draft fields are in the initial authenticated document. An explicit case link opens that case. Intake requests verify current access to the attached workspace. Creating the case commits its first message, selected case and cleared draft revision together.

Separate desktop and phone sign-ins restored the same unsent draft and selection. A retry after a lost creation response returned the same case. The browser regression also passed the linked Classroom notification, reply restoration and replay, and case closure. The database contract verified the restricted grants, simultaneous creation attempts, stale edits, cross-account reads and access revocation. The input remained readable offline and the form disabled edits and case creation. The preview passed 14 checks across seven widths and at 200% text, with zero uncaught page errors.

Verification revision `aeb5d03d891d1a61eb7cb32ff26a91f6320a05da` updates the authority test without changing the application. The source checks passed 991 frontend tests and both compiled web builds. The production-locked backend suite passed 278 checks, and the optional Firestore lease check passed separately on the same backend code. The non-root product image passed its smoke test. The migration image applied, verified and replayed through version 53 on isolated PostgreSQL, then applied using the pinned rehearsal receipt against a production-shaped fixture.

The in-app preview is open to the unsent Cell Science sample using disposable PostgreSQL and Firebase data. Hosted verification of migration 53 and the scoped grants requires Google Cloud reauthentication for the existing staging jobs. Staff routing and outbound delivery still require an operator integration. Receipts and screenshots are under `artifacts/qa/support-intake/7341632b4849bf2930475e7f21eb02359a384b4d/`. [Support release instructions](../../../infrastructure/gcp/account-updates/README.md).

### Family and Organization Home

Application revision `a8f2029930dfa82cc7878f2c615e208995f3da0d` extends the authenticated next-action API and shared Continue card to Family and Organization. Family Home resolves the saved child, report period, section and question independently of the children list page. It checks current consent before returning the recommendation. With active sharing and no eligible saved position, Home offers the latest available snapshot. Organization Home selects the latest private cohort, curriculum assignment or seat-request draft in the current approved workspace. It considers another currently approved workspace when the active workspace has no draft. Unread alerts reflect current visibility. Seat review status is available to the current owner.

Migration 54 adds save times to the existing report and editor records. Pre-existing positions and drafts can open without a save time until the next confirmed write. Separate desktop and phone browser sessions restored report and editor state. The checks covered consent withdrawal, current workspace priority, administrator and member boundaries, exact editor focus, and the pending seat request. Family and Organization Home passed checks from 320 to 1440 CSS pixels and at 200 percent text.

The clean source passed 993 frontend tests and both web builds. The production-locked backend passed 280 checks with the Firestore emulator enabled. The non-root product image passed its smoke test. The compiled migration image applied, verified and replayed through version 54 on isolated PostgreSQL, and verified a production-shaped rehearsal using a pinned receipt. The retained-row test also confirmed that the current job requires independent review for migration 54 on populated targets. The test exercised the exact DDL and scoped runtime writes separately in its disposable schema. Receipts and screenshots are under `artifacts/qa/role-home/a8f2029930dfa82cc7878f2c615e208995f3da0d/`. [Migration 54 workspace grants](../../../infrastructure/gcp/role-home/grants.sql).

The signed-in in-app preview shows the saved curriculum assignment and pending seat review from disposable PostgreSQL and Firebase data. Hosted verification remains open. The existing staging jobs require Google Cloud reauthentication, and populated targets require independent migration review before activation.

### Published topic study and Guide

Application revision `e204cea959c52f1279bae78536b844af06b508ae` connects the signed-in Learn route to the current published topic in PostgreSQL. The API resolves the source, its edition and the account's curriculum access before opening an account-owned Firestore session. Concurrent opens for the same account, workspace and edition return the same session. The saved learning step appears in the initial page and on Home. Guide conversations attach the verified title, session and edition from the same read.

The compiled browser regression covered simultaneous opens, a lost response and retry, cross-account access, source changes, and a new sign-in resuming Review from Home. It covered widths from 320 to 1440 CSS pixels and 200 percent text. When the fixture made a retired source the most recent entry, the initial Home document linked to the next available lesson. The history still included the earlier record and its page showed the edition notice. A separate second sign-in reopened a Guide conversation with the same edition and returned to the saved lesson step. The backend regression preserved the older checkpoint, kept a catalogue connection failure distinct from a retired source and rejected client-supplied assessment results for the published session.

The release source passed 993 frontend tests, both web builds, 281 backend checks and the non-root container smoke test. The signed-in Home preview and browser checks use disposable PostgreSQL and Firebase data. Live teaching requires the connected runtime and reviewed learning content. Hosted acceptance through the existing staging jobs requires Google Cloud reauthentication. Receipts and screenshots are under `artifacts/qa/published-study/e204cea959c52f1279bae78536b844af06b508ae/`.

### Lesson-linked Build projects

Application revision `dd9d222089151c8b9d2e930e6c8bd35c4b81d9e5` adds migration 55. From the Build step of a published lesson, a learner can open a server-rendered private project form with the verified topic. Project creation saves the lesson session and source digest in PostgreSQL. The project shows the saved topic link in its initial HTML, and the owner's account export includes the reference under the privacy worker's scoped read grant.

The browser replayed a lost creation response without creating another project. A separate sign-in reopened the same working document from Home and used the topic link to resume the lesson's Build step. The browser also checked owner and workspace scope, a changed edition, an injected title, five widths from 320 to 1440 CSS pixels and 200 percent text. The in-app browser shows the saved sample project with disposable PostgreSQL and Firebase data.

The release passed 993 frontend tests, both web builds, 281 backend checks and the non-root product image smoke test. The canonical migration image applied, verified and replayed through migration 55 on isolated PostgreSQL and completed the pinned-receipt production rehearsal. The 40 database contracts at `d39a571fe062a9be1b9f265d1deb203d69e6c844` passed. The populated-database contract confirmed the review gate and verified that the additive DDL preserves an existing project's saved revision and digest. The staging jobs require Google Cloud reauthentication and the populated target requires separate review. Receipts and screenshots are under `artifacts/qa/lesson-linked-build/dd9d222089151c8b9d2e930e6c8bd35c4b81d9e5/`. [Release grant and migration instructions](../../../infrastructure/gcp/README.md).


### Saved Build run and log position

Application revision `57f6b082c9f3baba16c0c9ed27186553e3747377` stores the selected Build run, pinned project revision, log event and offset in the existing PostgreSQL activity checkpoint. It verifies the event against the owned run before saving. Home links to the selected run, and Build includes the saved log page in the initial authenticated document. Opening another run for release review preserves the saved position. No schema change is required.

A fresh phone sign-in reopened the earlier of two real worker runs from Home at event 19. The browser verified command replay, denied foreign run and event references, restored the log offset after hydration, and released the newer revision after explicit review. A different account could not read the release. The browser checked five widths from 320 to 1440 CSS pixels and 200 percent text. The in-app browser also restored event 19 at the verified offset.

The clean source passed 993 frontend tests and both compiled web builds. The non-root product image passed its checks. The matching backend at `49e3ef0ffcf193c2de05b33aed20d9ec872bdfc8` passed 281 checks and eight continuity database contracts. Receipts and the mobile screenshot are under `artifacts/qa/build-run-position/57f6b082c9f3baba16c0c9ed27186553e3747377/`. This rehearsal used disposable PostgreSQL and Firebase data and the isolated Build worker. Hosted acceptance still requires Google Cloud reauthentication for the existing staging jobs.


### JavaScript-generated Build previews

Application and worker revision `f1388fd50937f6b441190598a794b09cb794afb7` lets saved JavaScript generate a static preview from the pinned project's modules and data. `renderPreview(html)` sends the last generated HTML through the existing preview policy and size limits when the guest finishes successfully. The authenticated run, log and reviewed release use the same saved output. Existing HTML projects and console-only JavaScript retain their run paths. This change uses the existing database schema.

A Build run imported an observation data module and a stylesheet from the saved revision. A second sign-in read the generated report in the initial HTML and verified its active private release after confirming the exact artifact. A different account could not retrieve the output. The browser checked 320, 390, 768, 1024 and 1440 CSS pixels and 200 percent text. The in-app preview shows the generated report. The rehearsal uses disposable PostgreSQL and Firebase data.

The clean source passed 993 frontend tests and both compiled web builds. Six worker tests checked generated and static output, bounded execution, and error handling. The non-root application image passed its checks, and the worker image verified generation with the network disabled. Receipts and the mobile screenshot are under `artifacts/qa/build-generated-preview/f1388fd50937f6b441190598a794b09cb794afb7/`. The existing staging jobs require Google Cloud reauthentication. The hosted Build job needs the matching reviewed worker image before generated previews are exposed. [Build worker release instructions](../../../infrastructure/gcp/build-worker/README.md).


### Home continuation across workspaces

Application revision `b389891ca292073d9005c8df7c044929acbd32b4` gives work in the active workspace priority. When that workspace has no unfinished work, Home compares the learner's saved personal lesson and authorized Ask, Career, Build and Classroom work. It checks current access to the selected workspace. Continue confirms the workspace switch before opening the saved route and step. Home limits its response to the resume details. The existing database schema supports these reads.

Independent browser sign-ins verified the initial Home document, the switch from a shared workspace to the Discovery of Cell Check step and the same saved Ask draft after a second switch. The current workspace's draft won even after a newer draft was saved elsewhere. An unrelated account could not retrieve the draft. Removing the member removed the Home recommendation and denied the earlier route. Scoped PostgreSQL checks covered Career priority, personal fallback and company membership withdrawal. The signed-in app browser shows the lesson continuation in the shared workspace.

The clean source passed 994 frontend tests and both compiled web builds. The non-root product image and ten continuity and Guide database contracts passed. The production-locked backend passed 281 checks, including the Firestore lease case. Six PostgreSQL fixture tests reached the migration deadline when run together. Those tests passed sequentially with the same deadline. The browser checked 320 through 1440 CSS pixels and 200 percent text. Receipts and the mobile screenshot are under `artifacts/qa/workspace-home/b389891ca292073d9005c8df7c044929acbd32b4/`.

The preview uses disposable PostgreSQL and Firebase data. The source-wide storage audit reported the same legacy storage and import findings on the prior and current source revisions. The approved staging jobs require Google Cloud reauthentication.

### Production browser storage and device transfer

Application revision `18470f9ad8a3776cf89d511ea5cc6b498b00c327` moves 94 browser-backed prototype modules outside the production source tree. The build keeps the device transfer reader in the authenticated Settings and Personalization chunk. The root check rejects product imports from the archived fixtures and restricts legacy writes to cleanup after a confirmed server receipt.

Settings checks the current account before reading device records. The exact copies in the confirmed receipt are eligible for removal after readback. When a browser denies removal or a local copy changes during transfer, the tab quarantines that record type for the signed-in account and role. The marker contains no draft data and survives reload in the same tab.

The compiled browser test forced cleanup to fail after transferring a lesson. The original bytes survived, and review made zero reads of the quarantined key after reload. An independent sign-in received the saved lesson in the server-rendered page. It transferred a different draft and removed only its reviewed copy. A different account could not read the transferred sessions. The browser checked 320 through 1440 CSS pixels and 200 percent text. The signed-in preview is open on the confirmed receipt with disposable PostgreSQL and Firebase data.

The source check passed 995 frontend tests and both web builds. The non-root product image and compiled storage audit passed for the application revision. The API and schema match the Home continuation revision above. Receipts and the mobile screenshot are under `artifacts/qa/storage-boundary/18470f9ad8a3776cf89d511ea5cc6b498b00c327/`. The existing staging jobs require Google Cloud reauthentication for hosted acceptance.

### Support thread reading position

Application revision `ce4c2d1f18e04327debb5aa6a643408661d56d53` saves the message and the reader's position within it in the existing PostgreSQL account position. The API verifies the case owner and the referenced messages. Returning to Support loads the saved page in the authenticated document. When new replies push that message out of the latest page, the app reopens the earlier page. The Latest messages action opens the current replies. Older saved pixel positions and command receipts still work with this revision.

A fresh phone sign-in reopened message five at the same relative reading position after eight new replies. The browser checked the initial HTML, latest messages, stale commands, replay and foreign account denial. Five viewport widths through 1440 CSS pixels fit at standard and 200 percent text. The in-app preview shows the restored thread with disposable PostgreSQL and Firebase data.

The clean source passed 997 frontend tests and both web builds. The production dependency suite passed 281 checks, including the restricted PostgreSQL Support contract and the Firestore worker lease case. The non-root product image passed its checks. This change uses the existing Support database schema and grants. Receipts and the mobile screenshot are under `artifacts/qa/support-reading/ce4c2d1f18e04327debb5aa6a643408661d56d53/`. The existing staging jobs still require Google Cloud reauthentication for hosted acceptance.

### Ask replies and cross-device run recovery

Backend revision `c9e0a5a248840e4fe148ff3a566dddf61fe58fd1` adds migration 56 and the versioned Ask adapter. Sending a confirmed question records the pinned draft and lesson context as one PostgreSQL run. The Cloud Run worker checks current access, uses an expiring lease and validates the provider version, reply cards and cited sources. Completion saves both turns and clears the matching draft in the same transaction. A failed or cancelled run preserves the draft. A confirmed retry can reuse the same run ID.

Application revision `6b6cb800dc04ee4541162778d689c2cc607aed88` brings the active thread above the history list on phones. The compiled browser rehearsal closed the first profile after submitting a question. A fresh sign-in received the pending run in its initial document. Once the isolated contract adapter returned, the same session read the stored cards and citation. The PostgreSQL contract verified account isolation, cancellation, same-ID retry, replay and rejection of a late worker after reassignment.

The clean application source passed 997 frontend tests and both compiled web builds. The matching production dependency suite passed 282 checks when run sequentially. The first local suite encountered the migration transaction deadline while building the browser and containers. The serial run kept the original deadline. The non-root application image passed its checks. The migration image applied, verified and replayed through version 56 on disposable PostgreSQL and passed the pinned receipt rehearsal for a production-shaped database.

The signed-in app browser shows the saved Discovery of Cell question. The preview uses disposable PostgreSQL and Firebase data with the model disconnected. It passed widths from 320 through 1440 CSS pixels and 200 percent text. The connected rehearsal used a private test adapter. Live replies require the approved model service, worker and grants. Google Cloud reauthentication is required for verification through the existing staging jobs. Receipts and screenshots are under `artifacts/qa/ask-model-runs/6b6cb800dc04ee4541162778d689c2cc607aed88/`. [Guide release instructions](../../../infrastructure/gcp/guide/README.md).

### Published Learn checks and Practice

Application revision `c9d1b12e785edc2930f703df1c71e45981963ded` connects the WP-02 Learn, Check and Practice stages to reviewed content in a published curriculum release. PostgreSQL stores the explanation and exercise bank with the topic, release digest and official source checksum. The authenticated resume API selects the current question and scores answers against the pinned key. Firestore stores the active stage, selections, outcomes and command receipts. The API verifies both the teaching revision and saved position before grading a check. The Practice queue shows the subject, topic and next round, and removes a finished set.

Migration 57 creates `published_topic_studies`. Readiness verifies read-only access for the workspace runtime through the curriculum grants. The staging curriculum job accepts `publish` after the schema is ready. Its publisher uses the reviewed bundle at `CURRICULUM_REVIEWED_BUNDLE_PATH` with its exact file SHA-256 in `CURRICULUM_REVIEWED_BUNDLE_SHA256`. Each new edition can include a version 1 `study` on a topic. It contains the review reference, source section, explanation paragraphs, a private random answer-key salt, up to three checks and up to eight practice questions. The publication transaction rejects a rewrite of an existing edition. [Curriculum runtime grants](../../../infrastructure/gcp/project-api/curriculum-grants.sql).

The compiled rehearsal on `bce7320d7a4e875c33dbf96c8418cb52d1cec67b` used three independent sign-ins against disposable PostgreSQL and Firebase. The phone received a checked answer in the initial authenticated document after the desktop closed. A new desktop sign-in received the saved practice selection, submitted it, and finished the queue item. A newer edition returned an explicit source conflict for the earlier session. The refreshed app browser verified the saved check and enabled submission on `c9d1b12e785edc2930f703df1c71e45981963ded`.

The application source passed 997 frontend tests, both web builds and the non-root product image check. The backend passed 283 checks with locked production dependencies, 23 curriculum contracts and eight migration target contracts. The migration image applied, verified and replayed version 57 with a pinned receipt on isolated PostgreSQL. The publisher accepted the exact protected file digest and rejected a mismatch in a dry run. Receipts and screenshots are under `artifacts/qa/published-study-practice/c9d1b12e785edc2930f703df1c71e45981963ded/`.

The checked-in curriculum releases contain outlines. Live exercises require a reviewed release with a question bank. Hosted verification through the existing staging jobs requires Google Cloud reauthentication. The master blueprint still requires the live teaching, voice and adaptive practice runtimes.

### Tutor scenes and paused lesson doubts

Application revision `698a1251c240ab97d83943ae84340f1feccb4c88` implements the WP-02 tutor and typed doubt flow in the internal Learn route. Firestore retains the current text step, scene, camera, selected part and doubt with the authenticated owner's lesson. The server holds the lesson and its assessment while a doubt is open. On return it restores the saved position. A typed draft can be saved with the model disconnected, and the draft and queued reply appear in the authenticated resume document.

The tutor worker checks the owner's curriculum access and the published edition before calling the private model and again before recording its reply. It authenticates the call, checks the versioned reply and scene, and completes the request only while it holds the current lease. The product reports the runtime ready after the worker verifies the model. The change uses the existing schema and adds a Firestore dispatch index. The isolated PostgreSQL check verified the scoped read grants, foreign account denial and rejection of write privileges. [Tutor worker and release instructions](../../../infrastructure/gcp/learning/README.md).

The compiled rehearsal at `f0456935b30980dffc5ce87ece63ba20e968dae5` used disposable PostgreSQL and Firebase with a private contract adapter. A new sign-in received the pending doubt in its initial document after the writer's browser closed. The worker completed the reply, and Return to lesson recovered the same step, camera and inspected part. The same journey resumed the saved Check and Practice work and verified the curriculum edition conflict. The app browser was refreshed at `698a1251c240ab97d83943ae84340f1feccb4c88` and showed the saved 3D step with Ask a doubt above the scene.

The clean source passed 997 frontend tests, both web builds, 284 backend checks with production dependencies and the non-root product image smoke test. The browser receipts and screenshots are under `artifacts/qa/lesson-tutor/698a1251c240ab97d83943ae84340f1feccb4c88/`.

Hosted verification through the existing staging jobs requires Google Cloud reauthentication. Live tutor answers require the approved model and a qualified worker. Duplex voice and adaptive practice remain open under §6.13.

### Adaptive practice and due reviews

Application revision `571319ce129da4620da91815706666b94c7fd1dd` connects the WP-02 and §6.13 practice flow to the current published question bank. The model can select an unused reviewed question or an approved hint approach. Firestore stores the choice, revealed hint steps, answer draft and server-scored result under the learner's approved source. A saved hint ladder can continue during a model outage. The review and next-question commands use the existing resume revision and idempotency receipt.

Practice and Progress render the current subject tracks and private recent results in the authenticated document. After a finished set, missed questions make the review due immediately. An entirely correct set is due seven days after the last assessed answer. Starting a review archives the preceding set and opens the new round in the same lesson. The deterministic review order starts with the missed questions. Home links a due review to the Practice step, even when the saved lesson was last open in another step.

The compiled browser rehearsal at `83d1a19d475693a331b3306ab6fc519c97fb7a2f` used disposable PostgreSQL and Firebase with a private contract adapter. Independent sign-ins restored the selected question, answer draft and first hint in the initial document. The learner opened the next stored hint during an outage. The rehearsal covered a malformed model reply, idempotent replay, a stale revision, foreign account and topic denial, source replacement, due review and retained evidence. The in-app preview shows the reopened review and its earlier results.

Source revision `f9b47b921b1db4a7d7010e5dc6345bd0de11374b` passed 997 frontend tests, both compiled web builds and 286 backend checks with locked production dependencies, including the worker lease test run with the isolated Firestore emulator. The release revision passed 20 focused backend checks, including the Home link, the updated authority inventory and the non-root product image smoke test. Receipts and screenshots are under `artifacts/qa/adaptive-practice/f9b47b921b1db4a7d7010e5dc6345bd0de11374b/`.

The feature uses the existing migration 57 and scoped curriculum grants. Live selection requires the approved model runtime. Guided hints also require reviewed ladders in the published bank. Verification through the existing staging jobs requires Google Cloud reauthentication. Full-duplex voice remains open under §6.13. [Learning release instructions](../../../infrastructure/gcp/learning/README.md).

### Live voice in Learn and Ask

Application revision `ebf959abd413446b9a400816af12fd2ff2c0b849` implements the authenticated duplex voice path in WP-02, WP-03 and §6.13. Firestore stores the workspace voice preference, foreground consent, current spoken question and playback segment. A one-use ticket binds the stream to the authenticated device. The server rechecks workspace, source and device authority while connected. Finalized speech goes to the existing Guide or Tutor worker. Spoken replies enter the owning transcript, while the separate text composer and lesson camera retain their saved positions. PCM audio only travels through the open stream.

The compiled browser rehearsal used disposable PostgreSQL, Firebase emulators and a bounded private adapter contract. Pressing Pause during startup sent no microphone packets. A fresh sign-in at a phone viewport restored the spoken doubt and original camera. A lost acknowledgement replayed the same Ask run, and incoming speech interrupted playback. An independent desktop sign-in restored one question, one reply and the separate typed draft in the server-rendered page. The worktree’s in-app Ask preview shows that saved exchange.

Source verification revision `96a0539e022e01cf5349c4ca64c20ad21fa19925` regenerates the surface inventory with matching application code. The source check passed 997 frontend tests and both web builds. All 288 production dependency checks passed, including the Firestore contract for single-use tickets, device succession and export scope. The non-root product image passed its release checks. Receipts and screenshots are under `artifacts/qa/live-voice/ebf959abd413446b9a400816af12fd2ff2c0b849/`.

The main release workflow uses a 300-second request limit only when configured with a qualified voice model origin. Real model qualification and cloud readback require the existing staging jobs, which currently require Google Cloud reauthentication. The consented clip upload and retry after terminal failure have separate verification records below. [Live voice release instructions](../../../infrastructure/gcp/learning/README.md#live-voice-in-learn-and-ask).

### Build Copilot plan and file review

Application revision `6da710e08292d9076f11c6744615df94ec154c32` connects the WP-04 Copilot rail to private Build projects. Cloud SQL owns the saved prompt, run, model progress, and immutable completed proposal. The private worker sends the owner’s saved source manifest to the versioned Build model after Generate. The initial authenticated document restores the prompt, plan and file comparison. Explicit Apply checks the proposal digest, current project head, source manifest and draft revision. The reviewed files and the Apply receipt commit in one transaction.

Browser rehearsal revision `0201d37face78289bf7e7ffae345317a4292b251` scopes the test to the opened diff and retains the same application code. The rehearsal used disposable PostgreSQL, Firebase emulators and a Build adapter contract. A second sign-in restored the prompt before the model connected, then read the architecture plan before the file events arrived. A different account was denied, a newer draft blocked the older proposal, and explicit Apply committed two files once. Another sign-in restored the applied draft. Cancelling a separate run fenced its late model output and removed the queued source snapshot. The signed-in worktree preview shows the restored plan and file comparison.

The exact application source passed 997 frontend tests, both web builds and 290 backend checks with locked production dependencies. The non-root product image passed its release checks. The compiled migration image applied, verified and replayed through migration 58 on disposable PostgreSQL and verified the production-shaped rehearsal with a pinned receipt. A populated fixture kept its existing project and source draft when rehearsing the exact DDL. Receipts and screenshots are under `artifacts/qa/build-copilot/6da710e08292d9076f11c6744615df94ec154c32/`.

Hosted activation needs migration 58, the scoped project and worker grants, and the qualified private Build model and worker. The existing staging jobs require Google Cloud reauthentication. The separate interactive full-stack preview and hosting path remains open. [Build Copilot release instructions](../../../infrastructure/gcp/build-copilot/README.md).

### Interactive Build apps and private releases

Application revision `59aa25d4816205825a0c9e34cc10ace02fab0fd9` covers the interactive Build path in WP-04 and §6.5. A saved app manifest opts a pinned source revision into the isolated JavaScript interpreter. The authenticated server renders the frame from the saved run or reviewed release. PostgreSQL owns the rendered state and action receipt. The sandbox isolates execution from the network and product credentials. A user's preview run and each reviewed release have their own state.

The compiled browser rehearsal used disposable PostgreSQL, Firebase emulators and the real sandbox processes. Desktop and phone sign-ins opened the same saved app. An older app revision prompted a reload, and replay after an unconfirmed response returned one committed revision. A separate account was denied. Explicit publication read back the exact source and artifact digests. The release reopened its saved action state independently of the run preview. The in-app preview accepted another action and displayed the saved result. This evidence covers the Build segment of E2E-01 and the app-action portion of E2E-07.

Revision `5011f654035c897460fc352f44376a093b903b9d` permits the scoped workspace frame path under the production document policy through sign-in navigation. The production HTTP and session audit tests verify this path and reject a broader frame source. The isolated data-job image applied, verified and replayed migration 59 in staging-shaped and production-shaped fixtures. A populated schema rehearsal retained the existing draft and worker heartbeat. Browser evidence and worker receipts are under `artifacts/qa/interactive-build-apps/5011f654035c897460fc352f44376a093b903b9d/`.

Release candidate `08fc3fba0e210220ce8fc2c7e256061eef679c9a` passed 997 frontend tests, both web builds and 290 backend checks with production dependencies. Its non-root product image passed the HTTP, authentication and graceful shutdown checks. The Build worker and action service ran the isolated app profile in the non-root worker image with container networking disabled. The final browser rehearsal at test revision `858f2b03ab4d06406b112d494be5f4e964e64f96` repeated the signed-in journey with the scoped frame policy and checked keyboard submission.

Hosted verification through the existing staging jobs requires Google Cloud reauthentication. Activation requires migration 59, the scoped project grants, the matching scheduled worker and qualification of the private Cloud Run action service. [Interactive Build release instructions](../../../infrastructure/gcp/build-worker/README.md#interactive-javascript-apps).

### Consented Ask voice clips

Application revision `7469fa693232d685478f100b877ada67f7e5ec1d` implements the recording upload in §6.4 and the review flow in WP-03. Ask can record up to 15 seconds in the foreground. An explicit upload queues the clip under the authenticated conversation and pinned source. The existing Guide worker leases the job, binds the private transcription request and clears the temporary audio on resolution. The server-rendered conversation restores the queued clip or reviewable transcript. **Add to draft** appends the accepted text with an expected revision and a command receipt.

Browser rehearsal `a1b83d6599727e4cc178686700bbead13c82ac89` used the browser audio pipeline, disposable PostgreSQL and Firebase, and a private adapter contract. A separate sign-in restored a queued recording after the first browser closed. The same upload replayed, modified bytes were rejected, and a foreign account was denied. A newer typed draft survived the stale review. Applying the transcript appended it once, and another sign-in restored the resulting text. Discard fenced a late result and expiry cleared queued audio during an adapter outage. The signed-in in-app preview shows the saved draft and a separate transcript awaiting review.

The 997 frontend tests, both TypeScript checks, four focused backend checks and both compiled web builds passed. Product image `65830a9d5b18ae11c04399181f173a532334d57d` passed non-root HTTP, authority and shutdown checks. Migration 60 passed the isolated data-image apply, verify and replay checks. Its populated rehearsal preserved a saved Guide draft and revision. The test renderer emitted a layout-effect warning in the existing sign-in page. Evidence and screenshots are under `artifacts/qa/guide-voice-clips/7469fa693232d685478f100b877ada67f7e5ec1d/`.

Hosted verification through the existing staging jobs requires Google Cloud reauthentication. Activation requires migration 60, the scoped grants and a qualified voice-clip adapter on the existing Guide worker. [Ask voice clip release instructions](../../../infrastructure/gcp/guide/README.md#voice-clips).

### Retry for failed spoken questions

Application revision `fcca6854c4972e0897611dae04c3078462067be4` preserves the spoken question's run ID when Retry follows a terminal failure in Learn or Ask. Firestore saves the retry command before dispatch. The existing Tutor and Guide command receipts let the same retry resume after a disconnect or a lost acknowledgement. The workers keep their existing ownership, source, adapter and lease checks. Ask preserves the separate typed draft, and Learn preserves the paused explanation and camera. The change uses the existing schema.

Browser rehearsal `928bea9c8dd645ee87de7b369f6d3b6e06c16af7` forced terminal responses from the private test adapter. A separate sign-in rendered each saved question in its initial document. Both retries reused the original model request. In Ask, a lost acknowledgement during the retry still produced one stored question and one answer. In Learn, Return to lesson reopened the original 3D scene and camera. The in-app Ask preview shows the saved exchange and the typed draft.

The non-root product image for the application revision passed the HTTP, authentication, access-boundary and graceful-shutdown checks. All 290 backend checks with production dependencies passed, including device handoff, personal export scope and the PostgreSQL Ask regression under its runtime and worker roles. The browser and backend receipts are under `artifacts/qa/live-voice/fcca6854c4972e0897611dae04c3078462067be4/`. The staging job lookup requires Google Cloud reauthentication before hosted voice acceptance can run.

### Structured Guide explanations

Application revision `ccce723cfddfa6a4b077d7097494184519c2213b` implements the worked equations, code and inline 3D explanation in WP-03 and §10.3. The Ask worker validates each optional attachment and stores it with the immutable answer. The server-rendered thread includes the confirmed answer and source references. The revision-checked Guide view remembers the open model, camera and selected part in the existing workspace record. Each model view write checks the model and selected part against the owning turn.

The compiled browser rehearsal reopened a stored reply and restored the same camera and selected cell boundary in the initial document of a fresh sign-in. It checked escaped code, revoked access, a foreign account, an invalid model part, and layout from 320 to 1440 CSS pixels. The signed-in app browser is open on that example. The rehearsal used disposable PostgreSQL and Firebase with a private test adapter. Evidence is under `artifacts/qa/guide-explanations/ccce723cfddfa6a4b077d7097494184519c2213b/`.

The 997 frontend tests, both TypeScript checks, lint, the two scoped PostgreSQL Guide contracts and the non-root product image smoke checks passed. The existing staging jobs require Google Cloud reauthentication. Hosted model qualification includes the optional card attachments. [Guide release instructions](../../../infrastructure/gcp/guide/README.md#sending-questions-to-a-connected-ask-model).

### Redacted request references in recovery and Support

Revision `048477964d13ec54afbcb1af532905ace1b54227` connects the recovery panels and Support case details to server-generated request references under WP-09 and §11.2. The initial authenticated document and a hydrated retry retain the reference that identifies the failed read. Logs contain the reference, fixed route classification, timing and status. The case stores the reference of its first committed creation request with the validated workspace. The existing command receipt preserves the case reference on replay.

The signed-in browser rehearsal withdrew a read grant from the disposable Support role. The initial document and a hydrated retry showed references that matched their redacted events. Restoring the grant recovered the draft. Losing the case creation response and replaying the same command produced one message and preserved its original reference. A fresh sign-in rendered the case and reference. The in-app browser shows the saved test case.

All 998 frontend tests, the three focused HTTP and PostgreSQL checks, both TypeScript checks, lint and the non-root product image smoke test passed. The container check matched the response reference to its JSON log entry. Browser evidence is under `artifacts/qa/support-reference/048477964d13ec54afbcb1af532905ace1b54227/`. The existing staging jobs still require Google Cloud reauthentication before hosted acceptance. [Support release instructions](../../../infrastructure/gcp/account-updates/README.md).

### Transfer earlier Classroom response drafts

Application revision `78fa30986983ca96f86869471b1004346200ef7a` implements the Classroom draft importer from §3.1 and WP-11. Settings reconciles the learner's reviewed draft against the published assignment and active enrollment. The batch saves the exact answer and step with its transfer mapping and audit event in one transaction. The client verifies the private Classroom draft and transfer receipt before clearing the reviewed copy. Unmatched drafts, structured responses and drafts with newer account work remain available for backup.

Browser rehearsal `a4f528c03d54d39e7894adc691fd79c7522a3b73` proved rollback after a denied database write, same-ID replay after a dropped response, reuse of an empty account draft and preservation of newer account work. A fresh sign-in rendered the exact response at Review and displayed the transfer receipt in the initial Settings document. The fixture also verified the retained backup and denied access to the private draft for the teacher and a separate learner. The in-app preview is open on the restored assignment. Evidence is under `artifacts/qa/classwork-draft-transfer/78fa30986983ca96f86869471b1004346200ef7a/`.

All 998 frontend tests, 95 source and authority checks, 35 API contract checks and 19 focused PostgreSQL and migration tests passed. The application image passed the non-root product smoke checks. The data-job image applied, verified and replayed migration 61 against disposable PostgreSQL using the existing Classroom and transfer grants. The aggregate check stopped at the worktree's pre-existing root dependency directory. The tracked source passed the layout check in isolation, and the relevant lint, typing, import, contract, audit and container checks ran separately. Google Cloud still requires reauthentication to verify the existing staging jobs.

### Student-first category verification

Finish and verify Student, including the learner's classwork and guardian-sharing handoffs. Then complete Teacher, Parent, Professional and Organization in that order. The connected role previews are open on independent ports in the app browser and use shared, disposable PostgreSQL and Firebase data. Student and Teacher opened the same published assignment. Parent opened the learner's report after test consent. Professional opened Career and Organization opened People under the approved test workspace. Each tab connected to live refresh, and the backend watch restarted the API after compilation. The preview links and tab evidence are under `artifacts/qa/worktree-role-previews/`.

Student acceptance includes authorized curriculum coverage for each released scope and guardian-first onboarding. The tracked published curriculum currently contains CBSE and CISCE releases for classes 9 and 10. At that checkpoint the account endpoint denied under-18 activation. The later verification entry records the connected workflow. Student still needs release evidence for curriculum coverage and hosted acceptance.

### Restore the learner's reading position

Application revision `5f7e853d6959634271ccddf377db759e36839349` saves the open lesson panel and the reading position relative to the source or section in the learner's existing checkpoint. A fresh sign-in received the open Source panel in the initial server-rendered document and restored the same reading position at a different viewport size. The browser rehearsal also passed the saved answer, 3D camera and hotspot, due queue, and edition conflict checks. The evidence is under `artifacts/qa/student-reading/5f7e853d6959634271ccddf377db759e36839349/`.

All 998 frontend tests, lint, type checks, scope and authority checks passed. The image built for the same revision passed product smoke checks for request telemetry, startup rejection of invalid configuration, and graceful shutdown. Hosted staging verification is pending.

### Resume account setup and open the workspace

Application revision `d709566c0b686b8385afdbc463d6d3cc4cf44d95` saves the learner's setup step and answers in the authenticated Firestore account. The initial setup document restores the saved learning focus, language and course. Saves check the current revision and read the result back. Completion requires the reviewed revision, confirms the personal workspace through the existing SQL provisioner, and opens server-rendered Home.

The compiled browser rehearsal used independent sign-ins and disposable Firebase and PostgreSQL data. It restored the unfinished step on a phone, surfaced a concurrent edit, recovered a dropped write acknowledgement with one revision, and retained the review step during a provisioning failure. A successful retry opened the single owned workspace, and a fresh sign-in went directly to Home. The in-app browser is open on the saved Student setup and confirmed live refresh. Evidence is under `artifacts/qa/student-onboarding/d709566c0b686b8385afdbc463d6d3cc4cf44d95/`.

The under-18 setup step saves the role and age range and gates workspace provisioning. That revision requires the connected age assurance, relationship review and guardian confirmation recorded below. The staging job lookup requires Google Cloud reauthentication. All 998 frontend tests, 39 Firebase account tests, 95 source and authority checks, lint, type checks and the non-root product image smoke checks passed.

### Verify, withdraw and renew Student admission

Application revision `3f9932d730405f5615842f6d450fb2ee7c28f8fa` connects Student setup to reviewed age assurance and guardian consent. The learner receives a private verification reference before workspace provisioning. An independently verified adult requests the connection. The relationship reviewer records the completed check and the guardian confirms consent. The learner then resumes the saved setup. Guardian report sharing keeps its own consent requirements.

The compiled product rehearsal used independent sign-ins and disposable Firebase and PostgreSQL data. The initial guardian document listed the saved connection. A fresh learner sign-in reopened the approved setup, provisioned one workspace and reached the Classroom API. Withdrawal blocked the existing session's workspace reads and redirected the next authenticated document to verification. A fresh review and new consent restored the same workspace. The app browser is open on a saved Student verification request.

The exact application image passed its startup, request authority and shutdown checks. All 998 frontend tests, 40 Firebase account tests, 20 SQL admission tests and 95 authority and contract tests passed. Evidence is under `artifacts/qa/student-admission/3f9932d730405f5615842f6d450fb2ee7c28f8fa/`. Hosted acceptance requires the approved reviewer roster, effective grants and existing staging verification. [Release instructions](../../../infrastructure/gcp/student-admission/README.md).

### Restore earlier private Classroom study

Application revision `97fe5b60173c760a48eb89da07f0c3578aabc922` imports the learner's earlier question, rehearsal position, choices and recorded results into the personal workspace. Settings clears each reviewed copy after the owning read and the completed receipt. Classroom renders the archive from the account. The archive retains the earlier edition fingerprint and title.

Browser revision `d67a9a88cdb333a57405ac8776763dd889598ec1` used disposable PostgreSQL and Firebase emulators. It recovered from a lost batch acknowledgement, blocked cleanup when readback failed, and rendered the saved question and answers on a fresh sign-in. The teacher and another learner received a denial. The fixture retained unmatched earlier work for download. The application image passed its non-root smoke check. The migration image applied, verified and replayed migration 62 on disposable PostgreSQL. Evidence is under `artifacts/qa/earlier-classroom-study/d67a9a88cdb333a57405ac8776763dd889598ec1/`.

### Resume study directly from a published topic

Application revision `5c492811f27e5aa251ad3e717ed1a9cf27420f88` reads the verified learner's existing topic session and position before rendering the topic page. The link opens the saved lesson at its current step. The card shows when a practice set finished or a review is due. A failed read shows a retry, and a newly published edition has its own study state.

The compiled rehearsal saved a private Check answer, closed the first session and rendered the same step and link during a fresh phone sign-in. Following the link restored the answer without a session creation request. The same learner completed the reviewed practice set. A different account received its own empty result, and the server rejected an attempt to read the first workspace. The refreshed in-app Student preview shows Discovery of Cell saved at Review.

All 998 frontend tests, 20 learning backend checks, 97 source and authority checks, both TypeScript checks, lint and the non-root product image smoke test passed. The browser receipt and phone capture are under `artifacts/qa/student-topic-position/5c492811f27e5aa251ad3e717ed1a9cf27420f88/`. The test used disposable PostgreSQL and Firebase emulators. The existing staging data job lookup still requires Google Cloud reauthentication. Approved published lesson coverage and the hosted Student journey remain open.

### Show saved lessons in the syllabus

Application revision `cdf16101b37f68c2fcb517e7171d696aa2090f4b` loads the current chapter’s saved steps and practice states from the verified account. It binds the read to the current curriculum edition and returns a bounded page of topics. The chapter outline remains available if the progress read needs a retry.

The browser check rendered the first page with a Review badge, reached later topics through pagination, and returned to the saved answer. It also verified completion of a reviewed practice set, a different account’s own result, the edition boundary, and progress-read recovery. The exact product image passed the non-root startup, API, and shutdown checks. The browser receipt is under `artifacts/qa/student-chapter-progress/cdf16101b37f68c2fcb517e7171d696aa2090f4b/`.

### Connect classroom reviews, guardian reports and cohort curriculum

Teacher Insights reads current class, learner, assignment and review counts from the teacher’s workspace. A learner’s submission enters the review queue. Releasing the grade removes it from that queue and opens the grade and feedback to the learner. A separate consented guardian snapshot includes the released review count.

Student, Teacher and Professional members can open topics assigned to their cohort. Each read verifies current membership, institution approval, registered assignment and the pinned published source. When the learner’s personal curriculum has the same current edition, the topic can open in their own Learn workspace. Professional Learn also reads its own personal curriculum selection and saves preparation requests through the existing catalogue service.

The compiled five-role rehearsal at `75ac690c6832c30b257a0ecc2a662a8e9f7a1d2e` verified initial SSR, the released review, consent revocation, the returning member’s workspace, and the assigned topic’s handoff into Learn. Roster removal, assignment withdrawal and approval revocation denied the next relevant read. The evidence is under `artifacts/qa/role-handoffs/75ac690c6832c30b257a0ecc2a662a8e9f7a1d2e/`. All 998 frontend tests, lint, backend TypeScript and 30 focused contract and authority tests passed. The product image of application revision `b659de29f7dc576d6ebd875e4e7a0641ebd0e8bc` passed its non-root SSR and API smoke check.

Migration 63 replaces the PostgreSQL topic-reference check that rejected valid topic identifiers. The existing data-job image applied, verified and replayed the migration on disposable PostgreSQL. The in-app previews use disposable test accounts. Hosted verification requires Google Cloud reauthentication for the existing staging job. Published content coverage and hosted production acceptance remain open. [Organization curriculum release instructions](../../../infrastructure/gcp/organization-curriculum/README.md).

### Revoke organization workspace access

Application revision `355b83663f424303550be6f3f47179cdbd7a0609` lets the approved organization owner remove a reviewed membership from People. The transaction clears that account’s saved workspace selection when it points to the removed workspace. It records one receipt, audit event and outbox event. The People inbox displays the change. An older pending invitation cannot restore access, and a new invitation can grant access again.

The compiled five-role browser rehearsal verified the server-rendered removal control, cancellation, confirmation and recovery after a dropped response. The former member’s existing session lost access to the assigned cohort topic and reopened the personal Learn workspace with its preparation request intact. Teacher review, learner feedback and consented Parent reporting passed in the same rehearsal.

All 998 frontend tests, 45 PostgreSQL and migration tests, lint, both frontend type checks, backend compilation, and 20 authority checks passed. The exact product and migration images passed their checks. Migration 64 was rehearsed with retained data and applied to the disposable browser preview. Hosted staging verification still requires Google Cloud reauthentication. Evidence is under `artifacts/qa/organization-membership/355b83663f424303550be6f3f47179cdbd7a0609/`.

### Upgrade schemas with retained account data

Migration image revision `8d355c3fff7038845e9e06b4ff000fbf3b4f083e` applied the exact canonical registry through version 64 to two disposable PostgreSQL databases. The production-mode fixture started from migrations 1 through 9, the registry on `origin/main` at `95221cb2a`. The staging-mode fixture started at migration 30 with saved workspace selection and Guide and Build drafts.

The compiled command preserved the existing account rows, workspace grants, invitations, command receipts, audit events and outbox events. The staging rehearsal also preserved the draft contents, revisions and editor positions. The test verified replay, production admission using the pinned staging receipt, and preservation after a denied rollback. The reviewed schema checksums admit these forward changes on populated databases. The hosted migration still needs release approval and current Google Cloud access. Evidence is under `artifacts/qa/retained-release-upgrade/8d355c3fff7038845e9e06b4ff000fbf3b4f083e/`.

### Connect workspace invitation and membership entry

The approved organization owner or administrator can create and withdraw invitations in People. The pending list is server-rendered and limited to the current institution approval. The administrator sees the code after the service confirms the pending record. The matching verified adult account accepts in Workspaces. The existing privacy policy and recorded acknowledgement still apply. The connected workflow uses the bound workspace SQL runtime and checks current adult assurance in the membership transaction.

The compiled five-role rehearsal at `95b627c5b5bff98972a366445a87d7b7dea0337b` confirmed review, issue, interrupted readback, reopening the pending list on another sign-in, wrong-recipient denial, acceptance replay and a single membership with one audit event. It also confirmed that a newly issued code let the Professional rejoin after owner removal. The Professional then left from Workspaces and kept the personal Learn request. The in-app People preview also confirmed creation and withdrawal of a disposable invitation. Evidence is under `artifacts/qa/workspace-invitations/95b627c5b5bff98972a366445a87d7b7dea0337b/`.

Application revision `8339a44d8ba3a268b4c9c67e90ddfbe01e10ba88` passed the non-root product image smoke check, lint, type checks and all 998 frontend tests. The scoped SQL run passed 14 checks, including withdrawal, reissue and current adult assurance. The browser and SQL evidence uses disposable data. Hosted acceptance requires the reviewed institution, published policy and recorded acknowledgements in the authorized environment. The existing staging job lookup still requires Google Cloud reauthentication. [Invitation setup and grants](../../../infrastructure/gcp/organization/README.md).

### Upgrade from the hosted Prisma history

Two read-only executions on 10 December 2026 inspected the existing staging Cloud SQL schema. The canonical job ledger ends at migration 21. Prisma records 37 finished migrations, including the approved continuity and workspace-selection migrations 25 and 27. All 37 recorded checksums match this worktree. The workspace runtime passed its column-grant check for account preferences. The release has 39 pending Prisma migrations, beginning with curriculum provenance, library reading positions, device transfer, Guide continuity and source drafts. [Schema inventory](https://console.cloud.google.com/run/jobs/executions/details/asia-south1/visionary-data-staging-kjj9s?project=911732943361), [Prisma receipt comparison source](https://console.cloud.google.com/run/jobs/executions/details/asia-south1/visionary-data-staging-jzmvt?project=911732943361).

The curriculum job's explicit `migrate` command verifies the staging Cloud SQL socket and migration identity, checks the existing Prisma ledger against the packaged SQL, applies pending Prisma migrations and checks the complete ledger. Curriculum publication remains a separate command. This staging path uses the existing Prisma history and retains the historical canonical receipts.

The non-root job image upgraded a disposable PostgreSQL database with the observed staging Prisma history from 37 to 76 applied migrations. A second invocation found zero pending migrations. The database checks preserved prior receipts, a curriculum source, membership, workspace selection and a saved lesson answer. The domain check now runs the populated rehearsal alongside the canonical migration tests. The existing hosted job still needs the reviewed image, shared staging migration approval and the scoped feature grants before real role workflows can be accepted against that database.

### Private mentoring from a saved career goal

Application revision `998ea38a7f8d3095a669a17fd07a5422260c6617` connects a confirmed Career goal to a private Guide conversation under WP-07. Text and voice use the same workspace-owned thread and keep the saved question and conversation when the account returns. Changing the goal direction opens a new thread and leaves the earlier conversation available to read. The model receives the goal direction and the question. Evidence, reviews and portfolio files stay private.

The compiled five-role browser rehearsal at `f64a0773641951dfcde4b24054f8561766d33601` opened the thread from Career and found the same unsent question in the initial HTML of a fresh sign-in. It denied another professional's read and verified the return link to the saved goal. The app browser remains open on that question in the isolated worktree preview. The browser receipt is under `artifacts/qa/career-mentoring/f64a0773641951dfcde4b24054f8561766d33601/`.

The focused PostgreSQL tests exercised text, voice, stale in-flight replies and workspace isolation with disposable data. All 998 frontend tests, the source and request contracts, type checks and the exact non-root product image smoke test passed. The migration image advanced populated version 9 and 30 fixtures through version 65, verified replay and retained the rows after a denied rollback. Hosted acceptance still requires approval to advance the existing staging schema, migration 65 and the scoped Guide worker grants, and qualification of the connected Ask and speech providers. [Career mentoring release instructions](../../../infrastructure/gcp/guide/README.md#career-mentoring).

### Complete invitation requirements from Workspaces

Application revision `fe6090442f48f006c24bcac1fa8430af3816c954` lets the signed-in account request independent adult verification and review the active, approved Firestore policy. The initial document shows the account's current step. Acknowledgement checks the reviewed policy version, digest, revision and account session. Its expiry follows the verified age proof. The service confirms the stored acknowledgement before the form opens for the verified recipient.

The compiled five-role rehearsal at `719dd2ecb4a2ae7aef40ae33f1556b461c21d4e1` verified the issued reference in the initial HTML, denial before review and acknowledgement, rejection of a foreign account and stale policy, and one revision after a dropped write response. A fresh sign-in opened the invitation form. The verified recipient joined, lost access after removal, rejoined with a new invitation and left voluntarily. The personal Learn request remained available. Evidence is under `artifacts/qa/organization-invitation-review/719dd2ecb4a2ae7aef40ae33f1556b461c21d4e1/`.

All 998 frontend tests, 136 source and request checks, 53 Firestore policy checks, 40 Firebase account checks, and 20 PostgreSQL admission checks passed. The exact application image passed the non-root startup, API, and shutdown checks. The in-app Organization tab shows a sample policy revision in the disposable preview. Hosted acceptance uses the approved policy, reviewer roster, and existing staging environment. [Invitation release instructions](../../../infrastructure/gcp/organization/README.md#workspace-invitations).

### Resume an earlier teacher review

Application revision `78fece2db060b42dcc83479470060458fe301688` transfers earlier feedback and compatible whole points into the teacher's private draft for the exact assignment version and submitted attempt. The owning classroom and the learner's active enrollment are checked in the save transaction. A newer review, unmatched attempt or earlier qualitative rubric remains available in the device backup. The existing Classroom review editor opens from the server-rendered receipt. The teacher must explicitly return or release the work.

The compiled SSR rehearsal recovered a lost batch response without a second write. A failed readback retained the earlier copy. A fresh teacher sign-in restored the exact feedback and points from PostgreSQL. Another teacher and the learner were denied the private draft. Returning the assignment shared the feedback and preserved the learner's original submission. The browser receipt and mobile capture are under `artifacts/qa/teacher-review-transfer/78fece2db060b42dcc83479470060458fe301688/`. The preview uses disposable PostgreSQL and Firebase data.

Frontend lint, both type checks, all 998 frontend tests, 95 authority and request checks and nine focused backend tests passed. The exact non-root product image passed its startup, runtime and shutdown checks. The migration image upgraded retained version 30 and version 9 fixtures through migration 66, replayed the verified registry and preserved records after a denied rollback. Hosted acceptance still requires the approved migration image and the existing staging jobs to apply and verify the shared schema. [Teacher transfer release instructions](../../../infrastructure/gcp/local-migration/README.md).

### Restore earlier Organization seat requests

Application revision `8e16492ea524de44ae613c57195bd3f8d4e04f56` lets a verified owner move compatible requests from the earlier browser into the history of one approved organization. Each record retains its original quantity, purpose, dates and earlier pending, acknowledged or cancelled status. The owner can copy an earlier pending request into an empty draft and submit it separately for review. The transfer adds immutable history and billing audit events without initiating a request or changing payment or active seats.

The compiled five-role rehearsal used disposable PostgreSQL and Firebase data. It restored the transfer receipt and request history in a fresh sign-in's initial HTML, rejected a foreign account and a changed replay, and kept original copies during a failed readback. A separate confirmed submission reused the saved 24-seat draft. Unmatched or incompatible copies stayed on the device. The browser receipt and screenshot are under `artifacts/qa/organization-seat-transfer/8e16492ea524de44ae613c57195bd3f8d4e04f56/`.

Frontend lint, both type checks, all 998 frontend tests, 95 authority and request checks, 10 focused backend tests and Prisma validation passed. The non-root product image passed its startup, API and shutdown checks. The migration image applied and replayed migration 67 on populated release fixtures and preserved existing data after a denied rollback. Migration 67 is installed in the disposable Organization preview. Hosted acceptance requires shared staging approval for the schema and scoped grants. [Organization seat request release instructions](../../../infrastructure/gcp/organization-seats/README.md).

### Prepare a private lesson before choosing a class

Application revision `44a3cc82ee356192ac02cafe9a14a70dcaea993f` gives teachers a server-owned lesson draft in Prepare. PostgreSQL saves the title, instructions, selection, editor position, and optional published curriculum reference on a revision. Home can reopen that exact draft from the teacher’s recent saved activity. The teacher can copy a confirmed revision into an owned class and publish the assignment through Classroom. The enrolled learner sees the published version.

The compiled rehearsal at `be9b5eca74504276ea3ade7cda2769ca33f005bc` used disposable PostgreSQL and Firebase data. It restored the exact lesson and selection after a fresh phone-sized sign-in, denied other accounts, rejected a stale copy and recovered a dropped copy response with one assignment. Later edits to the private lesson left the copied assignment intact through publication. The separate Classroom transfer rehearsal verified the documented runtime grants and passed the learner and teacher migration checks. Evidence is under `artifacts/qa/teacher-preparation/be9b5eca74504276ea3ade7cda2769ca33f005bc/`.

All 998 frontend tests, lint, both type checks, 95 authority and request checks, 10 focused backend tests, Prisma validation and the repository layout and import checks passed. The non-root production image passed its startup, API and shutdown checks. The migration image applied and replayed migration 68 on populated fixtures and preserved records after a denied rollback. The Teacher preview shows a saved sample on the disposable schema. Hosted acceptance requires shared staging approval for migration 68 and its column grants. [Classroom release instructions](../../../infrastructure/gcp/classroom/README.md).

### Restore earlier teacher lesson drafts

Application revision `ff0e0e8d749859785f168bb1bf4b0d4276b523fc` adds the WP-11 transfer from the earlier resource editor into the teacher’s personal Prepare workspace. The review requires matching local account and workspace records. Edits to earlier saved lessons must match their saved base. Transfer creates a private server draft and confirms the exact title and instructions through the Prepare API. A completed receipt opens the saved draft from Settings. Earlier check questions, linked objectives, shared provenance and stale copies remain in the downloadable backup.

The compiled browser rehearsal used disposable PostgreSQL and Firebase. It verified that review made no server write, a failed readback and a lost commit response preserved the source, a changed replay conflicted, and retry produced one copy and one applied audit event. A fresh sign-in received the exact instructions in the server-rendered editor. A different teacher and learner could not open the private lesson. Publishing an assignment from the saved copy exposed the released instructions to the enrolled learner. The receipt and screen capture are in `artifacts/qa/lesson-preparation-transfer/ff0e0e8d749859785f168bb1bf4b0d4276b523fc/`.

Application revision `1555337c2f0ca7825cc095b63454572a16b5c683` adds private preparation to personal saved-work exports. The scoped worker test verified the recovered title, instructions, selection and timestamps. It excluded other owners and shared workspaces, detected a missing read grant and denied writes. Earlier ready archives remain available through their recorded expiry. [Privacy export worker grants](../../../infrastructure/gcp/privacy/saved-work-grants.sql).

The workspace release check passed all 998 frontend tests, lint, type checks, the client and SSR builds, and the layout, import, surface and request-contract checks. The non-root product image passed startup, API and shutdown checks. The migration-job image upgraded populated test databases from versions 30 and 9 through migration 69, verified replay and preserved existing records after a denied rollback. The five in-app role previews are running against disposable data. The current five-role rehearsal passed 15 assertions for Teacher preparation and review, Student feedback and curriculum, consented Parent reporting, Professional mentoring and membership, and Organization invitation, removal and topic sharing. Its receipt is under `artifacts/qa/role-handoffs/cf40ee253519dc748717c82f22d6225724015e97/`.

The backend release check at `51f92bcb0fc7e5f733b83d5a80162d2fc237cdc5` passed 299 tests with two conditional skips. The invitation checks exercised the actual outbox insert and verified rollback at expiry and commit order across workspaces. The Family Home check preserved the earlier report position through the reviewed migration and denied a changed migration. The Cloud Run release contracts passed 103 Node checks and 38 Python checks with one conditional skip. The logs are in `artifacts/qa/lesson-preparation-transfer/51f92bcb0fc7e5f733b83d5a80162d2fc237cdc5/`.

Hosted acceptance requires the reviewed staging migration and the scoped Classroom, transfer and export-worker grants. [Transfer release instructions](../../../infrastructure/gcp/local-migration/README.md).

### Private Teacher Growth

Application revision `7188c9fac5fb9d81452d1343de2ee66cbf56578d` connects Teacher Growth to the authenticated account's personal workspace. Migration 70 preserves earlier professional goals and distinguishes teaching goals from Career records. Teachers can reopen the saved goal and step, link exact Build revisions to evidence, keep a private self-review, and open a private Guide conversation. Sharing checks the verified recipient and the selected revision. The account export includes personal goals, evidence, self-reviews and portfolio share dates and revisions. The export worker reads only the columns needed for the owner's portfolio share history. [Career release instructions](../../../infrastructure/gcp/career/README.md) [Privacy release instructions](../../../infrastructure/gcp/privacy/README.md).

The compiled five-role rehearsal at `4357a4539da31391cde3fe73122ef8552e120b9f` passed 16 recorded assertions. It verified the saved evidence and reflection in the initial HTML of a fresh sign-in, the matching Home link, another account's denial and the personal-workspace boundary. The recipient read the pinned Build revision after the teacher saved a newer version. Revocation removed the recipient's access on the next API and server-rendered read. The same rehearsal checked Classroom, consented Parent reporting, Professional mentoring and Organization membership, curriculum delivery and revocation. The receipt and preview capture are under `artifacts/qa/teacher-growth/4357a4539da31391cde3fe73122ef8552e120b9f/`. The in-app Teacher tab shows a saved example in the disposable worktree preview.

The exact non-root application image passed startup, API, request telemetry and shutdown checks. The migration job image upgraded populated version 30 and version 9 fixtures through migration 70, verified replay, and preserved prior records after a denied rollback. The backend release run passed 300 tests with two conditional skips. It verified teaching and professional text and voice mentoring against the PostgreSQL queue, rejected a reply after its goal direction changed, and checked the personal export under its read-only role. The workspace check passed its 998 frontend tests, lint, type checks, client and SSR builds, and source authority checks. The release logs are under `artifacts/qa/teacher-growth/7188c9fac5fb9d81452d1343de2ee66cbf56578d/`.

Hosted staging still needs the reviewed schema update and the scoped workspace, Ask worker and privacy export grants. The existing staging job history confirms the last inspected Prisma ledger contained 37 migrations. The non-root curriculum migration image packages 82 Prisma migrations. A disposable database initialized from the 37 recorded entries upgraded through all 82, retained curriculum and account data and returned an unchanged ledger on replay. Confirm the current ledger before applying the pending set with the existing staging migration job. [Observed staging execution](https://console.cloud.google.com/run/jobs/executions/details/asia-south1/visionary-data-staging-jzmvt?project=911732943361).

### Parent report conversations and drafts

Application revision `263ccd3f30440da71c89ac398885758504943e0f` saves a separate reading position, unsent question and selected answer for each shared report. Migration 71 copies the earlier saved view into its report. Home opens the last selected report while its consent remains active. Each conversation uses the three totals from its fixed snapshot. Earlier answers can be opened from a bounded history or their saved link.

The new send command checks the last confirmed draft revision before adding an answer and clearing that report’s draft in one transaction. The readback confirms the question against its exact report. The SQL tests verified the retained reading position, isolation between reports, idempotent send, rejection of stale commands, narrow table grants, and ordered history across pages. Revocation closed both the report and answers.

The compiled five-role rehearsal at `ef49489d1fb1ef2e55fb118a19bfa06aac574ef1` passed 17 recorded assertions. A fresh sign-in rendered the first period’s two answers and unsent question while the second period kept a different draft. The same verified relationship controlled both periods. The learner ended sharing, and the two Parent sessions subsequently received the closed state and could no longer read the saved answer. The receipt and mobile report capture are under `artifacts/qa/guardian-conversations/ef49489d1fb1ef2e55fb118a19bfa06aac574ef1/`. The in-app Parent tab shows two sample periods. Home reopens the conversation and saved draft.

The workspace check passed all 998 frontend tests, lint, type checks, and the client and SSR builds. The exact application image passed startup, API and shutdown checks. The migration image upgraded populated disposable databases through migration 71 and retained previous records on replay and a denied rollback. Evidence is under `artifacts/qa/guardian-conversations/263ccd3f30440da71c89ac398885758504943e0f/`. The backend release check at `003851667bbbbfca715f315465956f6d5a924fcc` passed 300 tests with two conditional skips. The migration-heavy PostgreSQL fixtures run serially on Windows and use the existing transaction limits.

Hosted acceptance requires the staging schema update through migration 71 and the report-view SQL grants. [Parent report release instructions](../../../infrastructure/gcp/guardian-reports/README.md).

### Professional skill tracks and Organization Content

Application revision `07b02126c9e6128f64f2cab3b4f7fc53c3b55e6f` gives verified professionals categories, subcategories and skill tracks from the current published curriculum for their account. The goal saves the confirmed source and edition. Career can open that chapter in personal Learn while keeping a company goal in its company workspace. An earlier goal keeps its saved reference when the curriculum changes. A new attachment requires the current approved edition.

Organization Content now uses the approved workspace catalogue. The source filter, page and selected topic use the server-owned curriculum position. Opening a source in Curriculum carries the exact version into the existing assignment workflow. Confirmation still checks and pins both the reviewed source and the cohort revision.

The compiled five-role rehearsal passed 21 assertions using disposable PostgreSQL and Firebase data. New coverage includes restoring a Professional track and an Organization source in the first HTML of a fresh sign-in, the company-to-personal Learn switch, and assignment delivery to the enrolled Student, Teacher and Professional. The full repository check passed all 998 frontend tests, lint, type checks, client and SSR builds, and request and authority inventories. The non-root application image passed its startup, API, request and shutdown checks. Receipts are in `artifacts/qa/career-organization/07b02126c9e6128f64f2cab3b4f7fc53c3b55e6f/`.

The worktree previews show an example professional track and a published school source with its Curriculum handoff. These two changes use existing tables and runtime grants. The cumulative release still needs authorization for the pending shared staging schema and grants before hosted role verification.

### Organization release journey and Audit recovery

Application revision `468a40a727883d10105c6fc0bd4b70b65e50c133` confirms the saved Audit revision and position before showing the save message. After an interrupted response it retries the original command. When another session saves a newer view before readback, Audit reports the conflict and offers to load the current saved view. Analytics confirms the saved snapshot, revision and requested view before showing its save message. It keeps the confirmed snapshot in the active query while opening the snapshot URL.

The compiled five-role rehearsal passed 24 checks under disposable PostgreSQL and Firebase. The Organization flow opened People, created a cohort, assigned a reviewed source, captured Analytics, saved an older filtered Audit page and opened an event. A fresh sign-in restored the same page and event in its first HTML after the assignment withdrawal was appended. The earlier Analytics snapshot retained its source revision and counts. The returning owner submitted one seat request. Replaying the command returned the same request and audit entry. Billing plan, entitlements and invoices stayed the same. The restricted Organization grants and seven focused contract tests passed. The root check passed all 998 frontend tests and both builds. The non-root application image passed its API and shutdown checks. Receipts and the 390 px Audit capture are in `artifacts/qa/organization-release/468a40a727883d10105c6fc0bd4b70b65e50c133/`.

Existing staging execution `visionary-curriculum-staging-2sj4f` successfully ran its read-only inspection against Cloud SQL. The staging schema has 37 finished Prisma migrations and four current published curriculum releases. Career goals, Organization Audit positions, Analytics snapshots and seat requests are absent. The current published catalogue has zero Professional releases. Hosted acceptance still requires the approved schema, scoped grants and reviewed Professional curriculum. [Staging inspection](https://console.cloud.google.com/run/jobs/executions/details/asia-south1/visionary-curriculum-staging-2sj4f?project=911732943361).

### Notifications, Support and Settings across sign-ins

Application revision `7629fb7230e6989a77a3ecdee8a541a0e43e824e` verified E2E-06 with the compiled client, server renderer and Nest API against disposable PostgreSQL and Firebase. A learner submission created a notification in two independent Teacher sign-ins. Opening it from a different workspace selected the notification's workspace and exact assignment submission. Both sign-ins then showed the updated unread count.

The existing Help and support page restores an unsent reply in the initial HTML. When the reply committed and its response dropped, the composer kept access to the original command even after server polling showed the sent reply. Retrying recovered the same sequence and preserved a newer draft saved from the other sign-in. Language, theme, reduced motion and the authorized default workspace likewise restored in the first HTML of another sign-in. Settings and the reply composer wait for client restoration before accepting input.

The workspace check passed 998 frontend tests, lint, type checks, and the client and SSR builds. The exact non-root image passed API and authority smoke checks, request telemetry and graceful drain. The receipt, screen capture and logs are in `artifacts/qa/account-continuity/7629fb7230e6989a77a3ecdee8a541a0e43e824e/`. The worktree preview shows a disposable Teacher Support case. Hosted E2E-06 remains open pending the shared staging release dependencies.

### Build draft recovery after a network interruption

Application revision `4111f1777095bfa05759f7b748837ee54196f636` keeps the in-memory source edit readable when the connection drops. The editor checks the current saved draft before enabling writes again. A newer revision keeps the unsaved edit visible and requires a choice. An attempt with an interrupted response retains its command ID for explicit retry.

The compiled rehearsal at `4aa14764a9a97f170ca7168185b7ed6de20f8886` ran against disposable PostgreSQL and Firebase. A second session saved a newer version of the same file while the editor was offline. The editor held the input read-only during the new read, preserved the text, and issued zero writes before Load latest. A separate stale save returned a conflict and kept the draft while preserving the other session's file. A dropped response replayed the same command once. Signing out and using another account in the same browser denied the earlier project. The old source never appeared in the initial HTML or observed editor.

All 998 frontend tests and the application builds passed. The exact non-root image of the browser test revision passed request telemetry and graceful shutdown. The proof and conflict capture are in `artifacts/qa/build-reconnect/4aa14764a9a97f170ca7168185b7ed6de20f8886/`. The Student preview reopens a saved source file in its disposable preview database.

The existing staging jobs are reachable with the current Google Cloud session. The staging curriculum job still uses its previously pinned image. The latest inspected schema records 37 of the current 83 Prisma migrations. Hosted role acceptance needs the reviewed schema upgrade, scoped grants, approved runtime bindings, and published Professional curriculum. [Staging job](https://console.cloud.google.com/run/jobs/details/asia-south1/visionary-curriculum-staging?project=911732943361).

### Daily plan deferrals

Application revision `87d672521b105facd54ba0d2bc4d853e20d8d02f` saves personal learning reminders in PostgreSQL under the signed-in account and workspace. Student and Professional Home derive reminders from available classwork and due practice. A deferral filters its reminder for the current UTC day. Saved activities and classroom assignments retain their own authoritative state and routes.

The compiled browser rehearsal confirmed the change in the first HTML of a fresh Student sign-in. The same command recovered after the write response dropped, a changed replay conflicted, and a foreign account was denied. The saved draft of a deferred assignment still became the primary continuation. In Settings, the earlier-copy transfer used a consented manifest, checked the exact saved rows, retained the original bytes through a readback failure, and removed only the two confirmed records after replay. A previous day's copied deferral left today's reminder visible. Receipts and the 390 px capture are under `artifacts/qa/plan-deferrals/87d672521b105facd54ba0d2bc4d853e20d8d02f/`.

The workspace check passed 998 frontend tests, both type checks, lint and the client and SSR builds. The exact non-root application image passed its API, telemetry and graceful shutdown checks. The migration image at `a7d2ce294522266dc06557a13e6e5ea3438a994d` upgraded populated fixtures from versions 30 and 9 through version 72 and retained the previous records on replay and denied rollback. The separate Prisma rehearsal upgraded the observed 37-entry staging history through all 84 files and preserved the account, curriculum source, membership, workspace selection and saved answer.

The backend release check in a dedicated disposable database passed 300 tests with 2 conditional skips at revision 654f042ce79bed52cd59df06a7e5a1616a0f55ca. The log includes the older practice fallback and the scoped invitation and privacy fixtures.

The in-app preview connects the Teacher's sample assignment to its reminder on Student Home. Hosted enablement requires the shared staging schema and the scoped SQL grants before setting `DATA_PLAN_DEFERRALS_ENABLED`. The existing staging jobs remain the cloud verification path. [Workspace runtime grants](../../../infrastructure/gcp/plan-deferrals/grants.sql).

### Signed-in Home performance

Application revision `4c6c6bad162bd67afb0aff96a2d3018bea6e7713` follows the master file’s section 10.11 and AC-26. The production server serves precompressed, immutable JavaScript and CSS with separate cache validators for each encoding. The dashboard requests its styles early and uses small Google Sans subsets for Latin text. The original font covers other scripts. The test compared the outlines and advances for all 565 subset glyphs at each weight and verified that Devanagari still loads the full font.

Student Home’s curriculum outline and reading history had been reserving the same Firestore quota concurrently. A slow trace spent 3.10 seconds inside one reservation. The controller now queues each account’s quota reservations within the same process. The reads can still run in parallel after authorization. Tests confirmed another account stays independent and a failed reservation requires the next read to obtain its own quota.

Three cold, signed-in visits per role used the compiled production renderer with disposable PostgreSQL and Firebase. The phone profile used a 412 px viewport, 4× CPU throttling, 1.6 Mbps downstream and 150 ms simulated network latency.

| Role | Baseline median LCP | Candidate median LCP | Longest candidate LCP | Candidate median menu interaction |
| --- | ---: | ---: | ---: | ---: |
| Student | 8,548 ms | 1,580 ms | 1,612 ms | 256 ms |
| Teacher | 5,964 ms | 1,532 ms | 1,568 ms | 248 ms |
| Parent | 5,816 ms | 1,364 ms | 1,368 ms | 232 ms |
| Professional | 5,880 ms | 1,416 ms | 1,456 ms | 256 ms |
| Organization | 5,852 ms | 1,336 ms | 1,496 ms | 224 ms |

All 15 candidate visits met the 2,500 ms LCP target. Maximum CLS was 0.0001. The largest JavaScript chunk was 128,914 bytes gzip. Each Home transferred 564,316 bytes of JavaScript and 54,068 bytes of CSS, down from 2,330,663 and 307,569 bytes respectively. Mobile navigation returned keyboard focus to the trigger after Escape. Its measured interaction latency remains above the 200 ms target.

With 24 local samples per endpoint or role, activity read p95 was 102 ms, checkpoint p95 was 76 ms, and Home next-action p95 ranged from 74 to 163 ms. Regional API latency, field INP, and stability during save-status changes still require release evidence. [Lab and field measurement guidance](https://web.dev/articles/lab-and-field-differences).

The repository check passed 998 frontend tests, lint, both type checks, and both builds. The 27 focused backend tests and exact non-root container smoke passed, including immutable asset negotiation, API and session policy, telemetry, and graceful drain. Raw measurements are in `artifacts/qa/authenticated-performance/4c6c6bad162bd67afb0aff96a2d3018bea6e7713/`. The image receipt is under `artifacts/qa/product-image/` for the same revision.

All five worktree preview listeners were reachable. The live preview now prebundles React Query with React, and the browser confirmed that the Student workspace hydrates and responds to navigation. The Teacher’s published assignment and the Student’s matching reminder remain visible in their signed-in previews.

### Phone workspace navigation

Application revision `0e7b07165f959ae6ca8076dba9dfb8a6f2061e6e` opens the phone menu through the browser’s modal dialog and keeps the existing role destinations. The compiled browser check covered keyboard interaction inside the modal, Escape and backdrop dismissal, focus restoration, and opening Learn from the menu with focus landing on the destination. [Browser modal behavior](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/showModal).

The exact revision repeated three signed-in cold visits per role using the same phone profile. All 15 loads met the 2,500 ms LCP budget. The largest CLS was 0.0001.

| Role | Median LCP | Longest LCP | Median menu interaction | Longest menu interaction |
| --- | ---: | ---: | ---: | ---: |
| Student | 1,688 ms | 2,268 ms | 200 ms | 288 ms |
| Teacher | 1,524 ms | 1,540 ms | 168 ms | 192 ms |
| Parent | 1,408 ms | 1,496 ms | 152 ms | 176 ms |
| Professional | 1,528 ms | 1,568 ms | 152 ms | 152 ms |
| Organization | 1,416 ms | 1,496 ms | 160 ms | 168 ms |

Each role met the median menu target in the lab. One Student interaction took 288 ms. Activity read p95 was 192 ms, checkpoint p95 was 205 ms, and Home next-action p95 ranged from 112 to 354 ms. Field INP and regional p95 still require hosted evidence.

The repository check passed 998 frontend tests plus lint, both type checks, and both builds. The exact non-root image passed its runtime, asset-encoding, and shutdown checks. Browser evidence is in `artifacts/qa/authenticated-performance/0e7b07165f959ae6ca8076dba9dfb8a6f2061e6e/`, and the image receipt is in `artifacts/qa/product-image/0e7b07165f959ae6ca8076dba9dfb8a6f2061e6e/`. Both existing staging jobs were reachable and reported successful latest executions.

### Stable layout during a lesson save

At 320 px and 390 px, the Student lesson action row previously grew from 48 px to 83 px when the saved confirmation appeared. Application revision `9123f805cb96fa950826ac7401669c7c20caaa0c` reserves space for the localized save labels and confirmation or retry message. The visible controls and live status keep their positions through the operation.

The compiled browser check measured the action container and button before saving, with the request held, after confirmation, and after an interrupted request and retry. All measurements stayed constant at both widths. The same account read revision 2 back through the API in both cases. The in-app preview reopens the Student’s saved Discovery of Cell lesson.

The repository check passed 998 frontend tests, lint, both type checks, and both builds. The exact non-root release image passed its smoke checks. The measurements are in `artifacts/qa/lesson-save-layout/9123f805cb96fa950826ac7401669c7c20caaa0c/`, with the image receipt under `artifacts/qa/product-image/` for that revision. Staging migration and grant approval, hosted role verification, and reviewed Professional curriculum remain release gates.

### Preserve an unsaved answer when a lesson advances

Application revision `7fb71ae81776ddc6bcce7633c753e9f167c64f9b` keeps the earlier question and unsaved choice visible when the account receives a newer assessment. The learner can copy the draft and explicitly load the saved lesson. Navigation still warns about losing the unsaved answer.

The compiled browser check at `f3bf8989c43da79c2a45e0577b16aadb0060562d` used a 390 px reader and a desktop assessor signed in to the same disposable account. The reader saw the server-confirmed answer at revision 3, picked a different answer, and received the assessment at revision 4 before autosave. The draft stayed visible until the reader chose to reload. The API still returned revision 4 and the same assessment afterward. The earlier application failed at the draft recovery step.

The repository check and the exact non-root image smoke test passed. The redacted request reference, revision receipt and screenshots are in `artifacts/qa/lesson-answer-conflict/f3bf8989c43da79c2a45e0577b16aadb0060562d/`. The image receipt is in `artifacts/qa/product-image/f3bf8989c43da79c2a45e0577b16aadb0060562d/`. The Student app preview reopened the saved lesson on port 54763.

### Request references for continuity outcomes

Application revision `4cd86fc9635992c713b5f9ab98ac909d71859453` links activity reads, lesson resume, checkpoint commits, command conflicts and replays, and device transfer outcomes to the existing HTTP request reference. The structured records contain the event, route template, request reference, status and latency. A replay has its own outcome, including when it confirms an already completed transfer.

The compiled browser rehearsal used disposable PostgreSQL and Firebase. It matched 11 outcome records to the response request references, including an interrupted transfer batch that committed, a premature completion rejected with 409, a replay of the committed transfer, an unauthorized lesson read, a lesson draft checkpoint and an authorized Build activity read. The rehearsal checked every emitted field against the fixed schema. The production image passed its non-root smoke test. Evidence is in `artifacts/qa/continuity-request-events/4cd86fc9635992c713b5f9ab98ac909d71859453/` and `artifacts/qa/product-image/4cd86fc9635992c713b5f9ab98ac909d71859453/`. Hosted log delivery and the offline cache portion of AC-30 still need evidence.

### Read-only lesson during a connection loss

Application revision `937a1bab4b7e996fff5c3479a6a8e5f4bc7de2f3` pauses lesson edits, submission and autosave when the browser disconnects. It keeps the on-screen position and draft visible for the current session. Reconnection triggers an authorized read of the saved lesson and keeps the editing controls disabled until the response succeeds.

In the compiled browser rehearsal, a 390 px phone lost its connection after restoring a confirmed Check answer. The radio stayed checked and the save and submit controls were unavailable. The test held the reconnect response, verified the controls stayed disabled, then released the server response at revision 3. Editing resumed after the read. The earlier build left Save available offline.

All 998 frontend tests, lint, both type checks and both builds passed. The exact non-root image passed its smoke checks. Evidence for the compiled browser and its request reference is in `artifacts/qa/lesson-reconnect/937a1bab4b7e996fff5c3479a6a8e5f4bc7de2f3/`. The image receipt is in `artifacts/qa/product-image/937a1bab4b7e996fff5c3479a6a8e5f4bc7de2f3/`. The Student in-app preview reopened the saved Review step after the update.

### Classroom drafts and the return to a personal workspace

Application revision `6cf99767894520f6e6537f9d4289d1cc14b91d41` keeps the authorized classroom open during a temporary read failure. Learner responses and teacher reviews stay visible and read-only until the owning API returns a fresh view. If an assessment advances while a private draft is open, the earlier text stays available to copy before opening the current work.

Application revision `587b080926444ba4944db8021c476433e0c319b2` keeps Workspaces open while an account returns to its personal workspace. The same authorized membership read confirms the departure and chooses the remaining workspace. Workspace-owned routes continue to use the selected workspace identity.

The compiled five-role rehearsal passed 25 recorded checks with disposable PostgreSQL and Firebase. Both editors retained an unsaved change through a connection loss and failed reconnect read. A successful retry confirmed the learner draft at revision 3 and the teacher draft at revision 2. Another sign-in released the grade. The learner received the confirmed feedback and the teacher could copy the earlier draft before opening the released review. The guardian received the released-review count through the consented snapshot. The Professional left the active organization, saw the departure confirmation with the personal workspace selected and kept the personal Learn catalogue.

All 998 frontend tests, lint, both type checks, the client and SSR builds, and the non-root image smoke checks passed. Request references and screens are in `artifacts/qa/classroom-workspace-recovery/587b080926444ba4944db8021c476433e0c319b2/`. The image receipt is in `artifacts/qa/product-image/587b080926444ba4944db8021c476433e0c319b2/`. The Student and Teacher app previews opened the same published assignment on ports 54763 and 54764.

### Parent report drafts after reconnect and revocation

Application revision `567795c63dd9b233df16dbf69f1d14b28d4b77d7` keeps the authorized Parent report and unsent question visible during a network interruption. A fresh read confirms access before editing resumes. When the learner ends sharing, the report closes and the earlier cached periods for that relationship are removed.

The compiled five-role rehearsal passed 26 checks using disposable PostgreSQL and Firebase. The Parent question stayed in memory through a failed reconnect read. The same choice saved once after an authorized retry, advancing the report position from revision 8 to 9. Both Parent sign-ins lost the report after the learner revoked consent. Browser Back kept the earlier snapshot hidden while its new read was held. A separate Student lesson rehearsal checked the shared reconnect logic, answer restoration and practice continuation.

All 999 frontend tests, lint, both type checks and both builds passed. The exact non-root image passed its runtime and shutdown checks. The browser receipt, request reference and screen captures are in `artifacts/qa/guardian-reconnect/567795c63dd9b233df16dbf69f1d14b28d4b77d7/`. The image receipt is in `artifacts/qa/product-image/567795c63dd9b233df16dbf69f1d14b28d4b77d7/`. The Parent app preview shows a shared report in the disposable preview realm. Hosted verification still requires the shared staging schema and runtime grants.

### Career and Organization reconnect recovery

Application revision `fb2b527cdfb79340a13c359b214c8bed4db68cab` pauses changes to Career, Teacher Growth and Organization Analytics until the current account and workspace have a fresh server read. Career keeps the editor attached to its open goal. Analytics keeps the selected filters in the open form and waits for authorization before capturing a snapshot or starting a report export.

The compiled five-role rehearsal passed 28 checks using disposable PostgreSQL and Firebase. A Professional reflection stayed with its original goal during a connection loss, a failed read, and another sign-in creating a newer goal. The retry advanced the reflection from revision 1 to 2, and an independent sign-in read it in the initial HTML. Organization Analytics retained its selected cohort and activity source while the authorized read was held. The capture saved one snapshot at revision 1, using those exact filters. The same run verified the Parent report retry and revocation through browser history, Classroom handoffs and Organization membership and Audit.

All 999 frontend tests, lint, both type checks, both builds and the exact non-root image passed. The browser receipt and screenshots are in `artifacts/qa/career-organization-reconnect/fb2b527cdfb79340a13c359b214c8bed4db68cab/`. The image receipt is in `artifacts/qa/product-image/fb2b527cdfb79340a13c359b214c8bed4db68cab/`. The Career reflection and Organization Analytics are open in the in-app preview. Hosted acceptance still requires the shared staging schema and scoped runtime grants, reviewed Professional curriculum, and the role checks in the existing Google Cloud staging workflow.

### Five-role release activation and hosted dependency evidence

Application revision `74931dda46479438a2edd0a76db20558e23322a5` wires the five signed-in roles and their shared workflows into the trusted main release command. The command requires versioned workspace and project database credentials, verifies the candidate's feature settings and checks readiness before moving traffic. The production readiness probe checks current published Professional curriculum, scoped project file access, the Build worker's recent profiles and the authenticated interactive runtime. The canonical domain repeats the readiness check after promotion.

Existing Cloud Run Job execution `visionary-data-staging-2j6xl` ran the release catalogue query in a read-only Cloud SQL transaction as `visionary_staging_runtime`. It found a usable published school catalogue. The Professional predicate returned false and published-study privilege confirmation was absent. Staging has 37 of 84 migrations, three of the five required composite learning indexes and a successful automated backup with point-in-time recovery enabled. The missing staging indexes cover guardian counts ordered by creation time. Production had zero of the five tracked learning indexes and its service template lacked both product database secrets. [Staging execution](https://console.cloud.google.com/run/jobs/executions/details/asia-south1/visionary-data-staging-2j6xl?project=911732943361).

The exact non-root image passed its smoke checks. The repository check passed all 999 frontend tests and both builds. All 106 infrastructure tests and seven backend readiness tests passed, including disposable PostgreSQL cases for published catalogue visibility, scoped study access and current worker profiles. Evidence is in `artifacts/qa/production-role-release/74931dda46479438a2edd0a76db20558e23322a5/` and `artifacts/qa/product-image/74931dda46479438a2edd0a76db20558e23322a5/`. The in-app Student preview reopened Discovery of Cell at its saved Review step. Hosted role acceptance requires the shared staging migrations and scoped grants, the remaining indexes, reviewed published content and the approved production runtime bindings. [Main release procedure](../../../infrastructure/gcp/README.md#releasing-the-five-signed-in-roles).

### Scoped runtime roles and account consent

Application revision `391e3cff479d8c20b2cbd26d32bfac177a2327d8` checks consent read and revocation privileges during production readiness. The workspace role can revoke an account grant, close its matching shares and write the audit and outbox records in one transaction. The consent API rehearsal verified rollback when the outbox write was denied, one receipt on replay and the saved revocation after a fresh sign-in.

Existing Cloud Run Job execution `visionary-data-staging-fgfkn` read the two staging runtime roles' catalogue permissions in a read-only Cloud SQL transaction. It recorded 39 table and sequence grant groups and 26 column grant groups. The rehearsal restored those grants in disposable PostgreSQL, applied the release templates and used separate workspace and project roles. Thirty SQL readiness checks and 28 compiled browser checks passed. The browser covered learner work and teacher review, consented Parent reports, Professional work and Organization assignment, analytics and membership. [Staging grant snapshot](https://console.cloud.google.com/run/jobs/executions/details/asia-south1/visionary-data-staging-fgfkn?project=911732943361).

One run alongside the image build omitted the former member's personal catalogue from the first Learn document after removal. The organization's data stayed closed. The serial rerun restored the personal catalogue and passed all 28 checks. The rehearsal now records the request reference and server read outcomes if that omission recurs.

All 999 frontend tests, 30 workspace and readiness tests, both frontend builds and the non-root product image smoke passed. The five in-app previews reopened their saved pages. Receipts and screenshots are in `artifacts/qa/scoped-runtime-grants/391e3cff479d8c20b2cbd26d32bfac177a2327d8/`. Hosted acceptance still requires the remaining staging migrations, scoped grants and Firestore indexes, the reviewed Professional catalogue and the production runtime bindings.

### Personal Learn after organization access ends

Application revision `670bd91adccee05a18564be8881e2677ce5ff938` gives the initial workspace and personal curriculum reads one bounded retry after a transient service error. Each retry checks the signed-in account and workspace through the same controllers. A sustained failure shows the existing recovery state with its request reference.

The focused browser rehearsal used the recorded staging grants, disposable PostgreSQL and Firebase emulators. An organization owner removed a Professional from its roster through the application API. The Professional's other sign-in immediately lost access to the organization and returned to its personal workspace. One-time failures in membership, preferences, catalogue and reading-position reads all recovered within the first response. The server-rendered page included the Software Engineering catalogue and the saved Service Reliability chapter at revision 1. Eight concurrent documents also showed that chapter. The denial and rate-limit cases stopped after one read. The persistent catalogue outage stopped after the single retry. The controlled failures reproduced the earlier symptom. The earlier run's cause remains unattributed.

The three production HTTP tests, 92 authority and request-limit checks and exact non-root image smoke passed. The Service Reliability chapter is open in the Professional preview. Browser receipts are in `artifacts/qa/ssr-workspace-handoff/670bd91adccee05a18564be8881e2677ce5ff938/`. The image receipt is in `artifacts/qa/product-image/670bd91adccee05a18564be8881e2677ce5ff938/`.

### Export worker readiness and independent queues

Application revision `e97c3038f2f4cf852e1652cb3bb718d5f161d412` checks the dedicated worker's scoped SQL grants before polling each enabled export queue. Both queues have independent progress within one shared budget of eight attempts. After a successful polling cycle the worker records a timestamp in the configured Firestore database. Production readiness expects a poll less than three minutes old from every enabled queue. Revision `573eb89f84aba370a36e19e348c962988ab1b6f9` verifies the workload identity before the readiness probe opens Firestore.

The compiled browser rehearsal used separate workspace and worker SQL identities, disposable PostgreSQL, Firebase emulators and a private object-storage fixture. An Organization report finished while the account export was held at the artifact write. Independent sign-ins reopened both queued requests and later downloaded the ready archives. The account archive contained its saved lesson. The report matched its saved snapshot and source revision. Requests from the opposite accounts returned 404.

Eighteen worker, storage, Firestore and PostgreSQL checks passed. The workload identity case and 92 authority and request-limit checks also passed. The exact non-root product image passed its smoke checks and contains the scheduled worker entry point. Receipts are in `artifacts/qa/export-worker-health/573eb89f84aba370a36e19e348c962988ab1b6f9/` and `artifacts/qa/product-image/573eb89f84aba370a36e19e348c962988ab1b6f9/`. The Organization app preview is open on its saved Analytics snapshot.

The Cloud Run Jobs inventories showed four utility jobs in staging and an empty production jobs list. Both environments still need the scheduled export worker and hosted verification with their private storage and SQL bindings. [Staging jobs](https://console.cloud.google.com/run/jobs?project=visionary-product-dev-174851) [Production jobs](https://console.cloud.google.com/run/jobs?project=visionary-research)

### Firestore index verification for Learn and Parent reports

The release runbook now compares all five versioned learning-session composite indexes with the selected project's named `default` database. Its read-only check prints explicit creation commands for missing definitions and distinguishes indexes that are building or need repair. The deployment candidate continues to verify the actual Learn reads and Parent aggregates under the application identity.

On 10 December 2026, the authenticated Cloud Console showed three ready indexes in staging. Both Parent report indexes ordered by `createdAt` were absent. The production index table was empty. The active worktree CLI identity could not list either inventory. The separate console receipt records the observed fields and states. [Staging indexes](https://console.cloud.google.com/firestore/databases/default/indexes/manual?project=visionary-product-dev-174851) · [Production indexes](https://console.cloud.google.com/firestore/databases/default/indexes/manual?project=visionary-research).

All 111 infrastructure checks and the authority audit passed. The Parent preview still showed the saved period, learning section and prepared report question using disposable app data. Evidence is in `artifacts/qa/firestore-index-preflight/2026-12-10/`. The two staging indexes and all five production indexes still require provisioning before hosted role acceptance. [Release index check](../../../infrastructure/gcp/README.md#learning-and-parent-report-indexes).

### Private Profile draft and confirmed name change

Application revision `5ddf71d78e5b6f7ce6aee5418f7b06f68fffd1f3` saves an unfinished display-name edit in the signed-in account's Firestore record. The first authenticated Profile document contains the saved draft. The approved name changes only when the user applies the reviewed draft. One transaction checks the draft and name revisions, applies the name and clears the draft. Already-open pages can submit the earlier profile command during rollout.

The compiled browser rehearsal used disposable PostgreSQL and Firebase emulators. A fresh Teacher sign-in restored the staged text in its first document. The learner's Profile did not contain the draft. After the backend applied the draft and the response was interrupted, the same command returned one approved name revision and one cleared draft. The connected Teacher preview reloaded onto its confirmed draft. The 73 account and Profile checks also verified old-session denial, stale base revisions and replay with a changed payload. Ninety-two authority and request-limit checks passed. The repository check passed lint, type checks, all 999 frontend tests and both builds. The exact non-root image passed the compiled product smoke test. [Browser and test receipts](../../../artifacts/qa/profile-name-draft/5ddf71d78e5b6f7ce6aee5418f7b06f68fffd1f3/) · [Container receipt](../../../artifacts/qa/product-image/5ddf71d78e5b6f7ce6aee5418f7b06f68fffd1f3/smoke.json).

### Restore earlier learning-stage records

Application revision `7fafebe3dadb0f3ce04fd07d3b0bfeef3945e55c` brings the earlier stage editor draft and personal transition history into the signed-in Student and Professional Profile. Migration 73 stores the original transfers and the editable draft separately. The runtime checks the account, personal workspace and draft revision. Earlier personal stage history retains its dates and evidence status. Entries attributed to an earlier classroom promotion stay available in the device backup for separate verification.

The compiled browser rehearsal used separate PostgreSQL runtime grants and disposable Firebase identities. A failed server readback kept both source copies. Retry confirmed the same two records and removed only those reviewed copies. A fresh sign-in received the draft and history in the first Profile document. A later edit reached revision 2 and left the current class and transfer receipt intact. The student and teacher from the other accounts received 404 for the original workspace. The populated Student preview shows the reloaded draft and current class.

The 98 authority, request-limit, SSR and browser-storage boundary checks passed. The repository check passed lint, type checks, all 999 frontend tests and both builds. The exact non-root image passed its smoke checks. The hosted stage path still needs migration 73 and its workspace-role grants. [Browser and contract evidence](../../../artifacts/qa/learning-stage-transfer/7fafebe3dadb0f3ce04fd07d3b0bfeef3945e55c/) · [Container receipt](../../../artifacts/qa/product-image/7fafebe3dadb0f3ce04fd07d3b0bfeef3945e55c/smoke.json) · [Stage release instructions](../../../infrastructure/gcp/local-migration/README.md#release-setup).

### Personal continuity in the signed-in archive

Application revision `d33b1847e69d39deb33104ea77a2a4396c7faf05` includes personal plan deferrals, earlier classroom study, the preserved learning-stage draft and latest edits, earlier stage history, and the private display-name draft in a newly generated saved-work archive. The worker checks the active personal workspace and reads the exact columns in its dedicated grants. Earlier stage history retains its unverified status.

A returning sign-in saw the ready archive in the initial Privacy document and downloaded the expected records. The other account received 404. A previously written version 2 archive kept its pinned generation and digest through worker recovery. The rehearsal used disposable PostgreSQL and Firebase emulators and a private storage test adapter. The Student app preview shows a demo archive with the saved learning-stage draft.

The scoped PostgreSQL contract, 98 source and request checks, all 999 frontend tests, and the exact non-root application smoke passed. Hosted acceptance requires shared staging migration 73, the scoped workspace and worker grants, and a scheduled export worker on the approved cloud bindings. [Browser receipt](../../../artifacts/qa/account-continuity-export/d33b1847e69d39deb33104ea77a2a4396c7faf05/browser.json) · [Application image receipt](../../../artifacts/qa/product-image/d33b1847e69d39deb33104ea77a2a4396c7faf05/smoke.json) · [Account export release instructions](../../../infrastructure/gcp/privacy/README.md#release-configuration).

Migration job revision `9741482f0bc39e1b260aeb7567bd1e296da91a98` packages the exact reviewed migration 73 and admits that checksum on retained databases. Its compiled upgrade created the learning-stage tables and preserved records, drafts and receipts on staging-shaped and production-shaped PostgreSQL fixtures. It verified repeat application and preserved the applied state after a denied rollback. The application release checks use the complete Prisma history and run the existing Professional publication readiness fixture through the real curriculum importer. [Migration image receipt](../../../artifacts/qa/account-continuity-export/d33b1847e69d39deb33104ea77a2a4396c7faf05/data-job.json).

### Earlier Guide history

Application revision `924eb88031af1b52ecc60386180de2d11c718dc3` restores reviewed learning evidence, activity and Guide memory into the signed-in owner's personal workspace. The server checks restoration permission through batch and readback confirmation. Personalization renders confirmed records and the saved setting in the initial document. Historical results retain their original status. Confirmed records join the private account export.

The compiled browser rehearsal verified that an interrupted readback and a second sign-in stopping restoration both kept the original copy. An authorized retry confirmed one copy of each eligible record. Another account received 404. A returning sign-in received the earlier records in its first HTML, and clearing restored memory preserved evidence and activity and fenced the cleared copy. The signed-in Student preview shows sample records from the disposable PostgreSQL fixture. [Browser receipt](../../../artifacts/qa/earlier-guide-history/924eb88031af1b52ecc60386180de2d11c718dc3/receipt.json).

The repository check passed lint, both type checks, 999 frontend tests and both builds. The scoped PostgreSQL account export check passed, including exclusion of unconfirmed records and cleared memory. The exact non-root application image passed. The migration image upgraded populated staging-shaped and production-shaped fixtures through migration 74 and verified replay. Existing hosted staging still requires migration 74, its scoped workspace and export-worker grants, and the hosted readback. [Application smoke receipt](../../../artifacts/qa/product-image/924eb88031af1b52ecc60386180de2d11c718dc3/smoke.json) · [Migration image receipt](../../../artifacts/qa/earlier-guide-history/924eb88031af1b52ecc60386180de2d11c718dc3/data-job.json) · [Release setup](../../../infrastructure/gcp/local-migration/README.md#release-setup).

### Earlier Classroom learning evidence

Application revision `5da0460a4d6c1b7eef8a50ee3d0a8fa6603d348f` restores earlier learner evidence when its classroom ID matches the current enrollment. The Classroom service's scope checks run when preparing the review, writing the batch and confirming it. The learner's private history stores the historical result and the original classroom reference. A returning sign-in receives the authorized class link in the initial Personalization document. Classroom results with unmatched IDs stay in the earlier backup.

The compiled browser rehearsal used disposable PostgreSQL and Firebase emulators. It covered interrupted readback, restored consent, command replay, revocation during confirmation and an authorized retry. After a completed transfer, roster revocation removed the link from a fresh read and preserved the learner's private result. The in-app Student preview opens a saved example with a working Mathematics workshop link. [Browser receipt](../../../artifacts/qa/earlier-classroom-evidence/5da0460a4d6c1b7eef8a50ee3d0a8fa6603d348f/receipt.json).

The repository check passed all 999 frontend tests, lint, both type checks and both bundles. The exact non-root release image at `173b1196c0cef346e2bd75e7056b7c753f3a8b71` passed application, API and startup checks. That revision adds only the refreshed source inventory to the browser-tested application revision. The shared staging rehearsal still depends on the approved migration and runtime-grant rollout. [Image receipt](../../../artifacts/qa/product-image/173b1196c0cef346e2bd75e7056b7c753f3a8b71/smoke.json).

### Earlier Classroom promotions in Profile

Application revision `10a99266c4c241841fd5a1b96fb32e56b0758b5a` lets a learner restore a historical promotion when the earlier class, teacher account and workspace type match their current Classroom enrollment. The transfer verifies that match during review, batch write and commit. Unmatched records remain in the device backup. Profile and the account export include confirmed transitions as private, unverified history. The current learning profile keeps its existing class level.

Migration 75 adds immutable confirmation rows and backfills them from existing completed receipts with the same owner, workspace, applied batch and original stage reference. The workspace role can insert confirmations. The export worker checks confirmation and omits the earlier teacher's account reference from the archive. [Stage transfer and grant setup](../../../infrastructure/gcp/local-migration/README.md#release-setup).

The compiled browser rehearsal used disposable PostgreSQL and Firebase emulators. A replay after interrupted readback recovered the same batch. Revoking enrollment before commit kept the original backup. A fresh sign-in received the remaining verified link and the unverified historical result in the first Profile document. A later revocation removed the link and retained the result. The in-app Student preview shows the earlier Mathematics workshop promotion. [Browser receipt](../../../artifacts/qa/earlier-classroom-promotion/10a99266c4c241841fd5a1b96fb32e56b0758b5a/proof.json).

The repository check passed lint, type checks, 999 frontend tests and both builds. The scoped PostgreSQL checks verified the backfill from migration 74 and the private archive projection. The compiled migration image at `55dbad0f8c28fc3680227f01e1fd0c4e2faf6c96` verified apply and replay on populated database fixtures. The non-root application image for that revision passed the API, startup and graceful shutdown checks. Hosted verification still requires the pending staging migrations and scoped grants. [Check results](../../../artifacts/qa/earlier-classroom-promotion/10a99266c4c241841fd5a1b96fb32e56b0758b5a/checks.txt) · [Migration image log](../../../artifacts/qa/earlier-classroom-promotion/10a99266c4c241841fd5a1b96fb32e56b0758b5a/migration-image.log) · [Application image receipt](../../../artifacts/qa/product-image/55dbad0f8c28fc3680227f01e1fd0c4e2faf6c96/smoke.json).

### Earlier curriculum outlines in Learn

Application revision `3ca69da4ff1115a52b0b84c818a8edb319709130` restores an earlier outline when the account owns the saved workspace and the record preserves verifiable authorship. Settings previews eligible outlines and keeps ambiguous records in the backup. Learn renders the original chapter, topic and concept labels and the saved concept reference as a private outline. The owner can edit the labels after the page becomes interactive. A connection loss pauses changes while keeping the open edit visible, and a successful server read restores editing.

The compiled browser rehearsal used disposable PostgreSQL and Firebase emulators. Interrupted transfer confirmation kept the earlier backup. Replaying the batch confirmed one outline at revision 1, and another account received 404. A fresh sign-in saw the exact saved outline in the initial HTML. An offline edit stayed visible through a failed reconnect read and saved at revision 2 after a successful retry. A stale command and a changed replay both returned 409. The Student app preview reopened the sample with its edited title. [Browser receipt](../../../artifacts/qa/earlier-curriculum-drafts/3ca69da4ff1115a52b0b84c818a8edb319709130/proof.json).

Migration 76 adds the private outline records and extends the transfer ledger. The scoped PostgreSQL export test read only confirmed personal outlines, including the original and updated names. The migration image at `795506569269bac6b15d7dbc93c04eb76e1a0cbd` verified apply and replay on populated staging-shaped and production-shaped databases. The later application revision retained the same migration, backend and infrastructure code. Shared staging verification still requires the pending migration and scoped grants. [Export check](../../../artifacts/qa/earlier-curriculum-drafts/795506569269bac6b15d7dbc93c04eb76e1a0cbd/scoped-export.log) · [Migration image log](../../../artifacts/qa/earlier-curriculum-drafts/795506569269bac6b15d7dbc93c04eb76e1a0cbd/migration-image.log) · [Release setup](../../../infrastructure/gcp/local-migration/README.md#release-setup).

The repository check passed lint, both type checks, 1,000 frontend tests and both bundles. The exact non-root application image passed the API and static checks. It rejected all nine invalid startup configurations and drained an active response during shutdown. [Repository check](../../../artifacts/qa/earlier-curriculum-drafts/3ca69da4ff1115a52b0b84c818a8edb319709130/check.log) · [Application image receipt](../../../artifacts/qa/product-image/3ca69da4ff1115a52b0b84c818a8edb319709130/smoke.json).
