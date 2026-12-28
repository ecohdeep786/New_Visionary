# WP-02 authored Practice continuity review

Signed-in Student Practice can start an authored fractions or cube exercise and return to the newest unfinished exercise in the current personal workspace. The existing Firestore checkpoint owns the unsubmitted selection, server feedback, question number, and completion.

| Review field | Value |
| --- | --- |
| Scope | WP-02 authored Practice round, queue lookup and exact resume |
| Worker branch | `codex/visionary-product-continuity` |
| Implementer | Codex |
| Separate reviewer | Codex assessment review agent |
| Slice base | `a2e69b0f75b1a6fe25ad309f0d1c896124a836da` |
| Approved implementation | `60685b0a927eed17048f6ee17d6cd1928d344c42` |
| Browser verification commit | `ff7fc08c8a8f27ccd5ca2701e81c59fd963548e3` with test-only readback assertions |
| Verified `origin/dev` | `7deb9b8e695474c163ca9f8b1563e3f5f5b75743` |
| Integration and hosted product acceptance | Pending |

Practice commands are scoped to the current account and personal workspace. A checkpoint revision and immutable command receipt govern draft saves, submissions, and advancement. The teaching revision and official assessment state stay independent. The queue queries the newest unfinished example and opens Practice directly, including when the learner last saved a different view.

| Check | Verified result |
| --- | --- |
| Exact-source review | Approved after checking draft privacy, legacy replay, queue eligibility, terminal states, and scroll ownership. All 128 focused tests passed. |
| Product checks | Compiled NestJS and Vite passed. `npm run check` passed, including 975 frontend tests. |
| Two browser profiles | A second profile recovered the draft after a different view and an unrelated lesson were saved. Practice opened without the other view’s scroll offset. A lost grading response replayed the original commit. Both profiles read the result, next round and completion. |
| App browser | A synthetic learner graded the first cube question, advanced, saved the second answer as a draft, returned to the queue, and resumed with the same answer selected. |
| Staging Firestore | Named database `default` in `visionary-product-dev-174851` has the `learningSessions` composite index on workspace, status, active practice and update time. The index is ready and the matching synthetic read-only query returned HTTP 200. |

The browser run used `node frontend/scripts/qa-cross-device-continuity.mjs` with local PostgreSQL and Firebase emulators. The local browser receipt has SHA-256 `caa604a7381a455bbe8c732c143a2dbc9f31967dd873a86c658acf1a44339f27`.

The authored sets cover fractions and cube volume in English, Hindi, and Bengali. Official curriculum practice, model-generated hints, legacy learning import, and the hosted product release remain open. [Review template](../delivery/TASK_REVIEW_TEMPLATE.md)
