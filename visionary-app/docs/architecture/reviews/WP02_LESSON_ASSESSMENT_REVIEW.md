# WP-02 lesson assessment review

The signed-in Learn assessment slice covers answer submission, confirmation, and cross-device readback. WP-02 remains in progress.

| Review field | Value |
| --- | --- |
| Source | WP-02 in the supplied Visionary blueprint |
| Implementer | Codex |
| Separate reviewer | Codex assessment review agent |
| Worker branch | `codex/visionary-product-continuity` |
| Assessment slice base | `f995262109f6930cc4b795518be6a864b4696291` |
| Approved implementation | `b24a4ef990b0f3771d9eda48191b0dffdab48866` |
| `origin/dev` at verification | `7deb9b8e695474c163ca9f8b1563e3f5f5b75743` |
| Review decision | Approved for this implementation on 2026-12-08 |
| Verification | Passed locally on the approved implementation with compiled NestJS and Vite, PostgreSQL, and Firebase Auth and Firestore emulators |
| Integration and hosted acceptance | Pending |

Learn uses the personal workspace membership gate to submit a check to the existing Firestore assessment transaction. The server returns an immutable receipt for identical retries. The resume read verifies the current teaching revision and reads the matching assessment with the lesson state. The client displays the server verdict, preserves a newer position or closed state, and honors a later access denial. Jobs, model runtime, and database migrations are outside this submission path.

| Check | Verified result |
| --- | --- |
| Two isolated browser profiles | Profile B restored profile A’s saved answer. Both showed the server verdict after submission. Reload preserved the result. |
| Response lost after commit | The same command replayed at the original revision. Changing the answer under that command ID returned 409. The answer key was absent from the resume response. |
| Closed lesson | A closure before readback took precedence over a replayed receipt. A delayed active result could not reopen a lesson already confirmed closed by a reconnect read. |
| Access | Missing CSRF returned 403. The wrong workspace and revoked membership returned 404 on the new scoped route. An old authorized response could not restore the lesson after the newer denial. |
| Separate review | The reviewer exercised cancellation, newer teaching and position revisions, access denial, transient-error recovery, and receipt mismatch using the exact submitted handler with TanStack Query. All 67 focused tests passed. |
| Product and contract checks | `npm run check` passed, including 975 frontend tests. The authority, request limits, and versioned contract suites passed all 116 tests. `git diff --check` passed. |

The exact-commit browser run used `node frontend/scripts/qa-cross-device-continuity.mjs`. The local `receipt.json` SHA-256 is `d0a754455a8244110cd8615e849d428425194d36a93249df0e4957901fd80764`.

The older assessment route retains its UID-only ownership boundary. The learning importer, representation and practice-position restoration, live teaching providers, and hosted acceptance remain open under WP-02. Integration and a Jira status transition require acceptance of the corresponding task scope under the repository workflow. [Review template](../delivery/TASK_REVIEW_TEMPLATE.md)
