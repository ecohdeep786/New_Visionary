# FAP-73 • Local workspace recovery

28 December 2026 · [Jira](https://visionary-team.atlassian.net/browse/FAP-73) · `codex/codex-fap-73-cold-workspace` · Dev baseline `32848219d39bc38d8cabb7a97eafda27ca11aca8`

## Failure and scope

A signed-in direct visit to Student Progress on port 5197 surfaced the renderer abort when the server exceeded its deadline. A later request rendered the summary and saved learning. The local middleware already handled this condition on Home, Ask and Build. Extend its list to the four other exact core paths in FAP-73, covering Learn, Practice, Progress and Career.

Only the paired local Vite hosts are eligible. The existing fallback returns the transformed client entry with no server session and private, no-store caching. The client must check authentication. Requests carrying an error status, unknown routes, nested resource paths, preview builds and production remain outside this change. No provider, API, persistence, migration, retry deadline or prefetch changes.

## Verification and handoff

The new in-process test failed on the original code by forwarding the React abort. After the change the 14 middleware and reading tests passed. On Node 24 with the repository listener guard, `node --test --test-concurrency=2 tests/fap73-workspace-opening-shell.test.mjs tests/worktree-*.test.mjs` passed 39 checks on Windows on 28 December. Cases include both ports, query strings, React deadlines, Vite fetch timeouts, unrelated errors, denied requests and nested paths.

Pending independent exact-commit review and integration at handoff. Revert this commit to restore the previous allowlist. This recovery does not speed up the cold module graph or prove the full FAP-73 mobile, desktop or motion requirements. An observed cold public registration abort is separate and outside this change.

## Follow-up on the active layout

The first middleware change was independently approved by phase_review at `1fac96e9c362e05779b3730c31f9797d5398565f` and integrated unchanged. All 39 focused checks passed again on dev. During a subsequent phone-width check, the active Teacher layout showed a generic opening status with no h1 before Progress loaded. The existing tests for opening titles largely exercised legacy pages.

The follow-up reuses the shared WorkspaceOpening component for initial loading, pending navigation and Suspense on Home, Learn, Ask, Practice, Build, Progress and Career. Only known paths map to localized titles. Nested paths and other tools retain a generic fallback. No user content, query string or dynamic resource identifier appears in the title.

The new regression failed before implementation and the combined worktree, FAP-73, production graph, KAN-210 and workspace app tests passed 84 of 84 with the listener guard. Review the updated commit independently before integration. Revert the follow-up alone to restore the old generic status without changing middleware. Browser timing and full device acceptance remain separate.

## Cold start on the paired development servers

Independent reviewer phase_review approved the connected layout change at `545f08d11882c2a2e81f59db2cd45f27e2d0d2fb`. The integrated result passed 84 checks and the full GitHub checks. A browser check saw destination headings during Student Progress and Teacher Build navigation.

The prior cold audit saw both anonymous Home requests exceed 90 seconds and 16 public page requests return 500 before the warm pass. The paired development middleware was loading the server module before it knew whether a session was available. The new paired-only paths handle anonymous redirects and known guest pages without waiting for that module. For an eligible workspace, a slow module import can release the normal client entry after 250 ms. The limit applies only before rendering starts. A late import cannot start an account read, and an active render still owns its authorization outcome. The client entry contains a temporary loading status outside the React root. No compiled preview or production change is intended.

Before the change the guest regression called its unavailable renderer and the simulated stalled import did not return. The combined 87 guarded tests passed on Node 24 after implementation, including signed-in redirects, both role hosts, private caching, exact paths, unrelated failures and the existing Learn recovery checks. Changed-file ESLint and whitespace checks passed. Independent review and cold restart verification are required on this candidate. Revert this change alone to restore the previous startup behavior. No migration, persisted account change or deployment is involved.

## Follow-up on local startup and guest templates

Phase_review approved `ebbbcf9297e537bc6a4125905b32012b78c397ba` for the paired middleware. On dev both listeners appeared after 75.6 seconds including staging checks. All 148 signed-out page requests and six module requests succeeded on the first pass and on repeat. Student and Teacher Home redirected in 476 ms and 474 ms respectively. The first password recovery HTML responses still took 19.14 seconds on both hosts.

This follow-up starts the two Vite servers concurrently after staging verification. A partial failure waits for both attempts and closes both servers. Each dev server reuses only its own anonymous root entry, discarding it on edits to the index or boot module and after transformation failures. The request URL and rendered server response are never stored. The root entry uses absolute paths. Signed-in server rendering and production do not use this cache.

On Node 24 the concurrent start and template reuse checks failed before implementation. The full focused group passed 89 checks with the repository listener guard, including edit invalidation, fallback after failure and request isolation. Changed-file lint passed. Independent review and a new cold launch are pending for this change. A revert returns the pair to sequential startup and per-request transformations.
