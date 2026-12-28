# FAP-73 · Initial load and verified development startup

29 December 2026, Windows, Node 24.24.0 and Vite 6.4.3. Codex resumed
`codex/codex-fap-73-cold-workspace` at dev `f508506d9abd91ce4d8ec844d3b2dc0bdb8bde35`.
The exact candidate, independent decision and integrated evidence are recorded
separately in Jira. Scope covers development startup and client bundling.

## Build and route measurements

The 8 November ledger described 151 emitted files and 3,094,656 total bytes.
It predates the present workspace and failed with 278 findings on the current
258-file product. Restoring that old checkout would discard product work.
The independent aggregate ceiling in this change is the measured size of the
current dev before optimization. The per-file inventory uses the existing
explicit recording command and retains the original 2% tolerance. Both
recording and verification enforce fixed initial and total limits.

| Static JS closure | Before files | After files | Before bytes | After bytes |
| --- | ---: | ---: | ---: | ---: |
| Index | 4 | 2 | 704512 | 605779 |
| Index + ConnectedWorkspaces | 31 | 29 | 1510375 | 1449767 |
| Index + AccountGuide | 64 | 62 | 3011632 | 2912300 |
| Index + AccountLearning | 75 | 73 | 2609610 | 2510348 |
| Index + AccountBuildRelease | 15 | 13 | 850853 | 751942 |
| Index + WorkspaceDocuments | 34 | 34 | 2317232 | 2317024 |
| Entire client including workers and lazy routes | 258 | 258 | 8362618 | 8355660 |

Count each emitted JavaScript file once by traversing Vite manifest static
imports. The index measured 212345 and 180473 bytes respectively with level
9 gzip. Initial limits are 620000 bytes and 185000 gzip bytes. The full limit
is 8362618 bytes. Deferred features retain their own budgets. A trial using
automatic icon splitting cut the index further but raised the Documents
closure to 96 files. Keep icons grouped and let the router and Radix follow
their importers. Preserve the four eagerly rendered public pages.

## Startup

The earlier end-to-end observation was 62.4 seconds. An isolated trace on
this machine showed two independent cloud CLI operations in sequence.
Run the Firebase settings and fixed development API readiness checks
concurrently. Load the web settings as soon as the app list is available.
Neither portal listens until both checks succeed. Google sign-in still
requires provider and domain confirmation. No cache of user data, credential
logging, alternate ports or changed release settings. Log elapsed development
check and server times separately. In middleware-only profiling the old run
took 9.2 seconds and the candidate took 6.4 seconds including imports and
configuration. These warm observations exclude the Git check and socket
startup. Full launch timing is a separate integration check.

## Verification and handoff

- The initial test run failed one concurrency case and two budget cases.
  Repeated the worktree suites plus performance-budget, fap73-workspace-opening-shell,
  production-graph, kan210-workspace-quality-floor and workspace-apps tests via
  `node --test --test-concurrency=2` with the repository no-listener preload.
  At 00:33 IST all 94 passed. ESLint on the changed frontend scripts, config
  and tests and `git diff --check` passed.
- Ran `vite build` twice for the selected configuration. Recorded the first
  inventory via `node scripts/qa-perf.mjs --record-baseline --note "FAP-73 / current production routes after entry optimization"`.
  The second build passed `node scripts/qa-perf.mjs`. The product check now
  verifies that budget after its normal build.
- `vite build --ssr src/entry-server.jsx --outDir build/server` passed.
  Both `node scripts/production-graph.mjs --bundles-only` and the full graph
  check passed. An isolated Edge test used generated SSR HTML, built assets
  and an anonymous 401 response without starting a listener. Nine public
  pages hydrated without browser errors or missing JS/CSS. Protected Home
  returned 302. The existing PDF library emitted its Node build advisory.
- Roll back by reverting this commit as a unit and restarting the development
  pair. No schema, cloud deployment, source or policy changes. Retain the
  wider FAP-73 acceptance gate for measured signed-in transitions on cold
  devices. The implementer cannot approve their own change.
