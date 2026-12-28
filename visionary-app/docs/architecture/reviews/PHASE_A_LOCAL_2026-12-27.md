# Phase A · Local File and Classroom verification

27 December 2026 · Evidence recorded at 02:45 UTC · **Candidate only. Live acceptance is open.**

[Approved design](../../visionary/design/2026-12-27-phase-a-file-and-classroom-design.md) · [Implementation steps](../../visionary/design/2026-12-27-phase-a-implementation.md)

| Scope | Record |
| --- | --- |
| Source | Founder-approved local Phase A. Related work includes KAN-94 and KAN-95 in Testing and KAN-118 for broader acceptance. No Jira change. |
| Implementer | Codex, working locally on `codex/phase-a-file-classroom` |
| Starting point | Verified `origin/dev` at `dda51dfc5303470feef2c68ec5ba344057d004d6`. Approved design at `48ec8d03e`. |
| Code under test | `7c85d97a4be52f111b12326e75d5d7ca638c4aeb` |
| Running product | Student on `student.localhost:5197` and Teacher on `teacher.localhost:5198`. Existing checkout at `7997702b1`. Both returned HTTP 200 and ready on the original process. No switch, restart or new sign-in. |
| Limits | No deployment, integration, new database, record change, backup capture, live submission, published class or grade. No schema, environment, authentication or learning-model change. |

## Results

| Check | Evidence | Result |
| --- | --- | --- |
| File routing and readiness | Temporary installations with unpinned, mismatched or missing configuration, moved storage, replaced marker, incomplete builds, concurrent retries, changing identity checks, production preview routing and a stopped database. | 17 passed. No new listener needed. |
| Backup and materials | Synthetic version 1 archives with original bytes, changed bytes, missing partial upload, incomplete capture, invalid marker, extra file and wrong receipt. Existing upload and reviewed-copy checks included. | 29 passed. No database restore exercised. |
| Learner and privacy | Returned and graded work, including zero points, historical versions, no exercise, single and multiple exercises, exact return path and retained private notes. The compiled study service denied a teacher, a peer, a different workspace and a removed learner with simulated database responses. | 37 passed. Database grants and remote authorization remain open. |
| Teacher | Current queue, no pending work, one eligible class, multiple classrooms, pagination, no classes, unavailable responses and revoked access. | 14 passed. Includes shared feedback cases. |
| Wider regression | 53 test files with Node TCP and UDP listeners blocked. Four tests initially attempted Vite WebSocket startup. The guard stopped them. Disabling the unused WebSocket in three test fixtures resolved all four. | **314 passed, zero failed or skipped**. Includes the focused groups above. |
| Editing | A mounted React session with a synthetic draft verified focus, revision, return to review and switching between the question and exercise. Another delivered a grade during typing and verified the same field retained focus and the pending note was saved. | Passed in a temporary jsdom harness. No real profile or server writes. |
| Layout | Edge rendered the built styles and actual components with synthetic inputs in memory. Returned, graded, comparison, rehearsal and two teacher states × English, Hindi and Bengali × light and dark × 320, 375, 390, 768, 1024 and 1440 CSS pixels. | 216 checks passed for horizontal overflow, control clipping and controls outside the viewport. The full signed-in shell, assistive technology, zoom and design scores remain unverified. |
| Build | Node 24.24.0 on Windows. Locked dependencies, Prisma generation, backend TypeScript compilation, client and SSR Vite builds, both frontend type checks, scoped ESLint, layout, import provenance and Git whitespace checks. | Passed. Existing warnings concern a static and dynamic StudentPage import and Node detecting the module type of a Classroom model. |
| Installed File store | `node backend/scripts/computer-file-status.mjs` returned exit 1 from the candidate. | **Blocked** by frontend and backend path mismatch, a missing checkout pin and an unavailable database. The object marker passed the local format check only. |

## Repeating the isolated checks

Use the approved Windows checkout and Node 24 from `visionary-app/` with locked frontend and backend dependencies, the generated Prisma client and a compiled backend. No portal or database startup is part of these commands.

```powershell
$files = Get-ChildItem -LiteralPath frontend/tests -Name |
  Where-Object { $_ -match '^(classroom|classwork|assignment-|file-|teacher-|teaching-|worktree-|gradebook).*test.mjs$' } |
  ForEach-Object { Join-Path frontend/tests $_ }
$files += @(
  'backend/tests/local-files/computer-file-status.test.mjs',
  'backend/tests/local-files/computer-file-snapshot.test.mjs',
  'backend/tests/contracts/classroom/private-study-offline.test.mjs'
)
node --import ./scripts/test-without-listeners.mjs --test --test-concurrency=2 --test-reporter=spec $files
node scripts/verify-layout.mjs
node scripts/verify-imports.mjs
```

These commands returned zero. The import check covered 3,842 baseline files and 86 recorded patches. The listener guard applies to Node processes that preload it. Inspect any added tests and child processes before running the selection again. The full product suite includes incompatible standalone servers and was not run.

## Review and release boundary

The independent Phase A reviewer requested changes on `8aab8a061d71a0651f8fd47a03b0387a0d45e090`. The reviewer found a hosted fallback in previews, a cached service that could outlive the object directory, a partial backend build reaching identity lookup and a remounted private editor during a grade refresh. The implementer reproduced those failures and corrected them in `fae9891db` and `8184a9761`. Commit `7c85d97a4` keeps the affected rendering tests off additional ports. The final revision has no independent acceptance yet.

The original installation remains unchanged. The documented restore rehearsal needs extra listeners. No matching full restore evidence was established. Keep the maintenance window closed until a compatible restore path is verified and dedicated test accounts are isolated. The next live work is the single two-restart exercise from the design, including the matched backup, controlled binding change, dedicated class, two attempts, one grade, private follow-up, quota and restart checks. If any prerequisite fails, retain the prior configuration and preserve the source store. Never start an alternate product server or a database to make these checks pass.

Integration, hosted acceptance, B and C remain pending.
