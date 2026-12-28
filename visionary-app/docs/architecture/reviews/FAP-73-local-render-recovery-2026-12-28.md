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
