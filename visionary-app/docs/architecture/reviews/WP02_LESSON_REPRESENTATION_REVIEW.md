# WP-02 lesson representation review

This checkpoint covers saved cube and fractions examples in signed-in Student Learn. It extends the existing Firestore lesson position with the representation and its disclosure state.

| Review field | Value |
| --- | --- |
| Scope | WP-02 authored representations and cross-device readback |
| Worker branch | `codex/visionary-product-continuity` |
| Implementer | Codex |
| Separate reviewer | Codex assessment review agent |
| Slice base | `0c36966818fc00ae99d68b8d319356a9b93fe9cb` |
| Approved implementation | `1f81ec9a8e60f3778ba9202ee52487ce2a2d3b49` |
| Browser verification commit | `abc614e6a13c29b9449fdb3e7c34c560707f3c83` with a test-only port option |
| Verified `origin/dev` | `7deb9b8e695474c163ca9f8b1563e3f5f5b75743` |
| Environments | Local compiled backend and frontend, PostgreSQL, Firebase Auth and Firestore emulators, two browser profiles |
| Integration and hosted acceptance | Pending |

The personal owner starts an allowlisted example with server-owned source pins. The checkpoint preserves the model or text mode, cube rotation and side length, fractions number-line point, and whether the panel is open. These settings share the position revision. The teaching revision and assessment remain independent.

| Check | Verified result |
| --- | --- |
| Authored source and authority | Source pins supplied by a client were rejected by the scoped starter. A legacy session with matching client-supplied labels lacked the server-owned example marker. Missing CSRF returned 403. Wrong workspace and revoked membership returned 404. |
| Example start retry | The original request committed before the browser lost its response. Retrying opened that same session. A changed example under the same command ID returned 409. |
| Representation resume | A separate profile and a reload restored a five-unit cube at 135 degrees with its panel open. A saved closed panel reopened in the chosen text mode. The fractions example restored point six of eight. |
| Compatibility and limits | A legacy checkpoint retained the current view. Invalid rotation and points beyond the authored scale were rejected. The first save retained the displayed defaults. |
| Terminal state | A lesson closed by the other profile cleared the stale save retry. The separate review also verified that newer position, teaching state, and access denials take precedence over an older readback. |
| Automated checks | `npm run check` passed with 975 frontend tests. The contract and authority suites passed 116 tests. The separate review passed 128 focused tests and approved the implementation above. |

The two-profile run used `node frontend/scripts/qa-cross-device-continuity.mjs`. The SHA-256 of the local browser receipt is `d116e8ae6e26959d41d6b828db6b2e02e08fb79355dada22e41b971b3f2e2212`.

Legacy learning data import, exact position within a practice round, connected teaching providers, official curriculum representations, and hosted acceptance remain open. [Review template](../delivery/TASK_REVIEW_TEMPLATE.md)
