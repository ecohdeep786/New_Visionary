# WP-02 published source reading position

A signed-in learner can save their position in a reviewed passage and reopen it from Continue reading. The position uses the approved source edition, passage and text line, plus progress within that block. It restores at different screen widths and belongs to the current account, workspace and interface language.

| Review field | Value |
| --- | --- |
| Scope | Visionary blueprint WP-02 and Appendix A, published source reading continuity |
| Branch and baseline | `codex/visionary-product-continuity` at `bd47efd8015c09e8d5f430abf7856cba8b4f5167` |
| Implementer | Codex |
| Independent reviewer | Codex assessment review agent |
| Approved implementation | `19e8d6d11678cd7059d62707dc77b6e22093fabd` |
| Verified `origin/dev` | `7deb9b8e695474c163ca9f8b1563e3f5f5b75743` |
| Integration and hosted acceptance | Pending |

Every read and save checks current workspace membership and the exact publication, edition, and passage. PostgreSQL stores the position and immutable command fingerprint in dedicated tables. Revision checks keep stale commands from replacing a newer position. A withdrawn passage suppresses the saved title and position, including during replay. The workspace runtime receives only the column grants in [reading-position-grants.sql](../../../infrastructure/gcp/reading-position-grants.sql).

| Check | Verified result |
| --- | --- |
| Independent review | Approved after checking account denial during delayed readback, offline refresh, scoped SQL grants, and passage anchors. The reviewer confirmed the migration checksum and verified that denied grants roll back the migration and receipt. |
| Product checks | `npm run check` passed, including 975 frontend tests. The exact schema follow-up passed import verification and a physical comparison against a fresh replay of the migration history. |
| PostgreSQL | All 528 backend domain checks passed, including the published library and populated migration tests. The migration rejected inherited runtime privileges, preserved earlier command and migration receipts, and applied version 26 once. The serial Windows run reused the generated Prisma client held open by the preview. The Linux migration image ran Prisma generation from source. |
| Two browser profiles | `node frontend/scripts/topic-reading-review.mjs` restored the same content position from a 390 px profile in a 920 px profile. It also verified keyboard recovery, transient read errors, withdrawal, delayed readback after an account denial, and offline recovery. |
| App browser | A synthetic learner signed in against the Firebase emulator and local NestJS and PostgreSQL, opened the second approved Bangla passage, saved it, returned to the library, and reopened that passage under Continue reading. |
| Infrastructure checks | All 102 local GCP contract tests passed. The Python suite passed with one skip. The exact-source Linux migration image compiled and passed staging apply, verification and replay, plus production-mode apply and verification gated by the staging receipt. It used disposable PostgreSQL over a local Unix socket. |

The curriculum staging project is `visionary-product-dev-174851`, with the `curriculum-r2` tag and its own Cloud SQL instance. Production serves from `visionary-research`. The workspace runtime grant, migration and feature flag still need hosted acceptance on the appropriate target. Release acceptance also covers the remaining WP-02 migration and live curriculum teaching flows. [Review template](../delivery/TASK_REVIEW_TEMPLATE.md)
