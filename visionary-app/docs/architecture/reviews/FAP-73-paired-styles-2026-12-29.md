# FAP-73 opening state and paired stylesheet processing

29 December 2026 · Codex · codex/codex-fap-73-cold-workspace
based on 7f87714288e3ba424a2553d2477987b05463afb1.
Exact-source review and integrated CI receipts belong in Jira.

## Scope

Improve initial paired development navigation. The wait for a cold renderer
module ends at 40 ms to leave room for first paint within the 300 ms target.
The renderer's authorization, account reads and page rendering are never
raced. The seven core routes use fixed titles and a static skeleton outside
the React root. Remove the temporary landmark when main reveals the page.
No cookie, query or learner value appears in the opening state.

Warm only the public index stylesheet on one role. Run Tailwind in a worker
and share matching in-flight work between roles. Keep the last verified
stylesheet tree under ignored dependencies, including source locations for
imported fonts and dependency messages for Vite. Check input bytes on reuse
and after a miss. Unknown dependency scopes bypass storage. Changes to the
PostCSS plugin configuration return control to Vite. Keep the product build,
performance budgets, application routes and prefetch policies unchanged.
No changes to data, API, releases, production services or credentials.

## Verification

- Node 24 with the repository listener guard, 104 focused checks passed
  covering worktree rendering, lifecycle, budgets, workspace loading and
  graph isolation. Targeted ESLint passed. The CSS fixtures exercise
  concurrent requests, same-timestamp edits, additions, deletions, config
  changes, a broken transform, damaged storage and imported font locations.
- In-process Vite, no listeners, identical source and a fresh process per
  sample. The full transformed CSS module matched the default processor
  byte for byte on both miss and hit. Miss took 7,045 ms and hit 1,056 ms.
  A sequential walk of 380 client and 284 server modules took 12,075 ms
  and 5,334 ms respectively. Initial compilation still costs CPU.
- Edge, reduced motion, intercepted browser requests to the actual paired
  middleware with a deliberately stalled import, no private data. Tested
  Home, Learn, Ask, Practice, Build, Progress and Career for Student and
  Teacher at 390 and 1440 px. First paint met 300 ms on 2/28 with the
  previous wait and 28/28 after adjustment (100–252 ms). Verified the
  heading, visible status, no horizontal overflow or animation and removal
  of the transient landmark on reveal. This measures opening feedback,
  not account readiness, hosted latency or a production CWV result.

## Integration and rollback

After separate review, fast-forward dev only if its base still matches.
Check CI, the paired launcher, both role ports and real navigation. Revert
this change and restart the pair to restore the original processor and
loading path. The generated local cache is unused after rollback.
