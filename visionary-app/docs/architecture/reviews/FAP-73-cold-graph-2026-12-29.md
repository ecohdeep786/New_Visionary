# FAP-73 cold workspace follow-up

29 December 2026 · Codex · codex/codex-fap-73-cold-workspace
on 7fc205db078f690720999861fa410f448c5c677e.
See Jira for the exact SHA, independent decision and integrated checks.

## Reproduction and scope

Under full machine load during local compiler and lint runs, Vite logged
a 60 second entry-server module timeout. A 40 ms limit on waiting for the
import did not stop the import itself. On a separate restart without
those jobs the pair was ready after 9.22 seconds with all 154 expected
responses, page p95 of 86 ms and a 913 ms maximum.

When the local Vite server graph is cold, return the existing anonymous
client entry for the exact paired workspace paths without starting a second
graph. No account data is included. As before, client and API authorization
are required. Retain Vite loading for a warm graph or a recorded error.
Other paths retain their redirect, renderer and error handling. Prepare
only the role's anonymous root-relative HTML at listen time. Never cache
rendered output or a request. Edits and failures invalidate the template.
There is no change to compiled previews, production or data stores.

## Verification

- New guarded checks reproduce unnecessary module loading and template
  preparation. Verify invalidation, independent renders, a warm redirect,
  access errors, and scope on both roles. The worktree cloud suite passed
  22/22 on Node 24.
- With real Vite in middleware mode, no listeners, the entry for a cold
  request took 5 ms after 682 ms of shared HTML preparation. A separate
  unprepared request took 695 ms. Root and Ask HTML were byte-identical.
  The cold request started zero SSR modules. Explicitly loading the renderer
  took 3,119 ms and 3,953 ms CPU across 284 modules. Once loaded, the warm
  path invoked a test renderer and honored its redirect.
- In Edge with static source HTML and intercepted requests, 28/28 reduced
  motion opening checks passed at 390 and 1440 px across both roles.
  First contentful paint was 52–156 ms with a median of 76 ms. This isolates
  the opening state and does not measure live account availability.
- Review and integrate only against the parent above. Restart the paired
  development process after integration. Revert this commit and restart
  to restore the prior bounded import. A fully saturated host can still
  delay any process.
