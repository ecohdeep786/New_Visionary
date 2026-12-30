# FAP-73 paired development CPU review

29 December 2026 · Codex implementation · codex/codex-fap-73-cold-workspace
on verified dev 307aa1136993fbb0129580d864b97e2c493dcb21. Independent
review of the exact candidate and integration receipts are recorded in Jira.

## Scope

Student and Teacher run two isolated Vite module graphs in a single process.
In paired development only, let browser requests drive transformation. Disable
the recursive speculative transformation of imported client files and of the
module links in an HTML response. Both role servers still use separate caches.
Retain polling for Windows rename-on-save, at 900 ms for text and 1500 ms
for binary files. Exclude generated evidence, builds, dist and tests at the
frontend root. This allows a delay of about one polling interval after an edit.

The launcher and rendering helper own this configuration. No changes to
production bundling, rendered content, protected routes, cloud checks, account
reads, APIs, persistent storage, jobs, identity, or deployment. No data migrations.
Do not promote the entire story on the strength of this development check.

## Evidence

- Windows, Node 24. An idle sample on the parent consumed 1.66 CPU seconds in
  14 seconds. The main checkout contained 1,171 files under frontend/artifacts.
- An isolated Vite middleware experiment with listeners, watching and discovery
  disabled requested privateProjects.js, slideImport.js and FilePdf.jsx in order,
  then waited for transform work to settle. In alternating runs, the candidate
  transformed 3 source modules and the parent setting transformed 23. Process
  CPU including startup was 813 vs 4375 ms, then 109 vs 3297 ms. These
  measurements cover a limited request sequence. A browser may subsequently
  request the dependencies. End-to-end measurements belong in the Jira record.
- A disposable watcher fixture observed the source edit under src/components/build
  and returned the updated transform. The simultaneous artifact edit was ignored.
  No extra listener was opened.
- frontend/tests/worktree-cpu.test.mjs failed before the implementation and now
  checks both resolved Vite configurations and rejection of unrelated ports.
  97 focused tests passed with the repository listener guard, including role
  separation, denial, renderer failure, cold shell and production budget tests.
  ESLint and git diff --check passed. Full builds and cross-platform checks run
  on the integrated dev workflow.

## Recovery

Revert the single change and restart the paired launcher if signed-in journeys,
on-demand imports, CSS or hot reload regress. Preserve existing configuration
and the previous entry budgets. No database recovery or hosting change is needed.
