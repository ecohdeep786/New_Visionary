# FAP-73 development launcher follow-up

29 December 2026 · Codex · codex/codex-fap-73-cold-workspace
on 8d7ae126f2efd7ef5f8842008cdbbbc7440ac89a. See Jira for exact-source
independent review and integrated CI receipts.

The paired root dev command used a second npm invocation just to execute
frontend/scripts/worktree-dev.mjs. Keep the Git fetch and ancestry check
first. Enter the frontend directory and import that same module directly.
Preserve the explicit argument path and all other npm lifecycle commands.
Startup now distinguishes a required Google Cloud login, a timeout, and
unclassified service failures without including CLI diagnostics.

## Verification and limits

- Both new regressions failed on the previous implementation. The guarded
  production-baseline, worktree-cloud and worktree-cpu suites then passed
  24 checks on Node 24 on Windows. ESLint and git diff --check passed.
- A disposable local Git remote exercised both versions of scripts/frontend.mjs
  with the same npm executable and a marker in place of the paired server.
  Three alternating samples took 3958, 3808 and 2453 ms for direct startup,
  and 11636, 5945 and 4650 ms with nested npm. These numbers include Git,
  exclude Vite and cloud access, and vary with host load.
- A newer remote main blocks startup with drafts preserved. An unreachable
  remote also blocks startup. Explicit flags still route through npm. Builds
  stay independent of the fetch. The paired launcher's failure exit code
  survives the direct import.
- Both local cloud credential checks reported reauthentication required.
  Live timing needs a renewed development login. No credentials, cloud
  configuration, API contract, storage, production build, or authorizations
  changed. No local substitute for hosted acceptance was enabled.

Revert this commit and restart normally to restore the nested launcher.
The paired watcher limits and prior performance budgets remain independent.
