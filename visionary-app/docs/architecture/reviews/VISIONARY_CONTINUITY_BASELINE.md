# Visionary continuity baseline

7 December 2026. Phase 0 of the Visionary Apple-Ready Master Blueprint.

## Source and scope

The worktree starts at local `dev` commit `97051bf7909a5cfb6858e874d7b56dc2e3cca611`, the commit named in the blueprint. It contains fetched `origin/dev` at `7deb9b8e695474c163ca9f8b1563e3f5f5b75743` and five local integration and replay commits. The review and production status of those five commits is separate from their presence on local `dev`.

| Area | Finding at the baseline |
| --- | --- |
| Account and curriculum | The product Nest module registers Firebase session, account, onboarding, privacy and billing controllers. Personal curriculum, published library, durable teaching receipts and knowledge projections have separate server boundaries. Hosted verification is still required. |
| Workspace and Home | Connected workspace context checks server membership. Workspace selection is currently in memory. Student Home reads both curriculum progress and teaching sessions. It has no shared continuity-query contract for all five roles. |
| Learning and practice | Teaching outcomes have a Firestore receipt. The lesson player still calls `learningPipelineService` for local answer drafts, representation and practice position. Cross-device exact resume cannot be inferred from receipt replay. |
| Guide, Build and other roles | Guide advertises unavailable controls. Build has private project revisions and upload services. Conversation/draft/run continuity, the isolated Build runner, and durable classroom, guardian, career and organization journeys still need implementation or verified integration. |
| Browser state and migration | The local migration preview explicitly reports `transferPerformed: false`. Legacy learning, draft and other domain stores still read and write browser data. No receipt makes a legacy key eligible for removal at this baseline. |
| Public to account handoff | The production build opens Home, Student and registration in the app browser. The Student page's principal and closing actions both resolve to plain `/register`. Registration receives no persona hint, and onboarding begins with an unselected role. The copy on some persona cards also describes capabilities ahead of the current release. |
| Release | The checkout has no configured hosted acceptance target or verified Google Cloud release identity. A local PostgreSQL install and Firebase emulator tooling can validate an isolated test realm. That evidence cannot qualify Cloud SQL, hosted Firestore, GCS, Secret Manager, a real model, or a production deployment. |

## Baseline checks

- Passed product layout and pinned-source integrity, the public motion and tap laws, frontend lint, both TypeScript checks, all 973 frontend tests, Prisma client generation and compiled frontend/backend builds.
- The frontend build reports that StudentPage is both statically and dynamically imported, so its route prefetch cannot split that module.
- The backend lint script could not find an installed ESLint executable in the backend package. The aggregate check also surfaced missing lockfile-installed contract and infrastructure dependencies in the fresh checkout. The contract dependency gap was resolved and the runtime dependency install is part of baseline setup.
- App browser evidence used the production frontend bundle at loopback with a signed-out visitor. The hosted journeys and the 30 acceptance rows remain open.

## First implementation checkpoint

The candidate carries a validated role suggestion through the persona links, registration, sign-in, email actions and the role-confirmation screen. The suggestion remains editable. Student landing copy identifies the live curriculum and saved history and labels the language examples and live-voice availability.

WP-01 begins with the private-project activity API. Migration `20261207000025_continuity_kernel` creates `activities`, `activity_checkpoints` and `activity_drafts`. The existing command receipt table gains nullable object and expected-revision fields. The initial command expects revision zero and commits its first checkpoint at revision one. This preserves the existing positive-revision SQL constraint.

The API registers eight endpoints under `/api/workspaces/:workspaceId/activities`:

- `GET /` and `POST /` list and ensure owner-visible activities.
- `GET /:activityId` reads the committed position and scoped project summary.
- `POST /:activityId/checkpoints`, `/complete` and `/abandon` advance a checked activity revision.
- `POST /:activityId/drafts` and `GET /:activityId/drafts/:draftId` save and read the private draft. Draft source revisions are checked against the private project. Draft bytes stay out of command receipts.

The API uses the existing session, CSRF, membership and deletion checks. Server-derived routes use the current Build route's `artifact` parameter. Explicit runtime admission uses `DATA_CONTINUITY_ENABLED` and the existing workspace database binding. The hosted rollout still needs reviewed runtime grants for the new tables and selected private project metadata. The browser test fixture applies grants only inside its disposable schema.

## Acceptance evidence and remaining work

- A PostgreSQL upgrade applied over an existing legacy command receipt and retained it. Two independent connections verified single-commit replay, invalid changed-payload reuse, stale-revision recovery data, private draft readback, wrong-workspace and wrong-owner denial, and denial after membership revocation.
- Two Edge profiles on the compiled frontend signed in with one synthetic Firebase account. The Student CTA led through sign-in to the suggested role and completed onboarding into a server-owned workspace. After profile A closed, profile B reloaded and read the same saved checkpoint from PostgreSQL. Replay returned the original receipt, a stale command returned 409, completion advanced the revision, and membership revocation returned 404. This is API-level continuity evidence. The editor and Home still need to consume the checkpoint.
- The standalone storage guard reports existing writes and direct imports. No legacy keys have been migrated or removed. AC-18 remains open.
- The activity API exercises server portions of AC-03, AC-20 and AC-22. Conflict UI, the revoked-workspace fallback and the full release matrix remain open. The SQL next-action query, Firestore learning-resume bridge and routed frontend continuity are outstanding in WP-01. Later work packages are pending.
- Hosted checks stopped at Google Cloud reauthentication for the configured development project. Hosted identity, runtime privileges, datastore and provider gates, the full eight journeys, and independent review have no acceptance receipt.

## Signed-in lesson position checkpoint

The Student Learn route now reads the owner-scoped lesson by ID, independently of the history page. The existing Home link and an explicit Ask lesson attachment reopen the same lesson record. The learner can choose a view and use **Save my place**. The screen waits for a separate read to confirm the saved view and position, and offers reload or keep-view recovery after a stale save.

- `GET /api/account/learning/sessions/:sessionId/resume?workspaceId=…` reads the lesson and current position from Firestore. Current personal workspace membership is checked around the read.
- `POST /api/account/learning/sessions/:sessionId/resume/checkpoints` checks CSRF, account, workspace, pinned source and criteria, and both revisions. Firestore writes the position and the immutable command receipt together. A replay returns its original revision, and a changed command or stale revision returns 409.
- The Learn view restores the confirmed section and a bounded position. Its checkpoint stays separate from teaching, grading and approved source data. The routed UI identifies the content and model capabilities still in development.
- Two local browser profiles verified saving, 409 conflict recovery, keeping the selected view, and restoring that view after closing and reloading. The API refuses the saved lesson after the test membership is revoked. Hosted acceptance and migration of browser-owned learning data remain open.
