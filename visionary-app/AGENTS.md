# AGENTS.md

## Product context

Start with `README.md`, `docs/architecture/README.md` and `docs/architecture/PRODUCT_DOMAINS.md`. Keep changes focused on the user's request and preserve existing frontend journeys and role/source/privacy behavior.

## Component ownership

- `frontend/src/`, `frontend/public/`, `frontend/tests/`: application source, assets and regressions.
- `frontend/`: frontend package/lock, Vite/TypeScript/Tailwind/ESLint configs and browser-review scripts.
- `backend/upstream/backend/`: pinned NestJS/Prisma implementation.
- `ml/upstream/`: pinned Go/Python RAG implementation.
- `reverse-engineering/`: local engineering analysis; upstream guidelines apply inside that toolkit.
- `research/`: Visionary study scripts, reports, templates and evidence indexes; keep product architecture in `docs/architecture/` and raw captures in `artifacts/research/`.
- `integration/`: cross-component contracts and source provenance.
- `infrastructure/`: local service provisioning and future reviewed deployments.
- `docs/visionary/`: product contract and append-only STATUS/DECISIONS/QA logs.
- `scripts/`: dependency-free product commands and source-maintenance tools.

Older frontend `src/`, `public/` and `tests/` paths are now relative to `frontend/`. D-056 authorizes backend/ML work; D-057 records this relocation. Do not open or modify `docs/Frontend(Head Of Product Agent)/` for internal-product work.

## Working rules

For all local Visionary work, use only `http://student.localhost:5197` for Student
and `http://teacher.localhost:5198` for Teacher. Reuse the running pair and keep
the strict ports in `frontend/scripts/worktree-dev.mjs`. Build without starting
a separate preview. Check scripts and helpers for automatic startup before use.
Do not open another port, even temporarily for tests. Use in-process checks
where possible. If a port is occupied by another process or a required check
needs an extra listener, report the blocker and leave existing services intact.

When finalizing agent-completed Jira Testing work, locate and resume that task's
existing implementation branch and checkout. Do not create a replacement task
lane merely to continue its review; attach the original branch only if its
checkout is absent. Process one task at a time: inspect the implementation,
validate it, fix defects on that branch, retest, obtain the separate exact-source
review, merge into dev, verify integration, safely retire the completed checkout,
and record the actual Jira result before proceeding to the next task. Testing
status is a submitted candidate, never proof of correctness or acceptance.

Follow `docs/architecture/BRANCH_WORKFLOW.md` for agent delivery. `dev` owns integration; `main` owns production release history. Each worker uses its own branch and checkout, with one identified Jira task at a time and agreed file/contract ownership. Do not merge over unrelated uncommitted work, force-push shared branches, or mark user-facing launch features complete from local tests alone. Review and relevant integration checks precede merging into `dev`; release acceptance precedes promotion to `main`.

Before selecting the next task, check live Jira and `docs/architecture/tracking/task-executions.json` when present. Dated requirement/calendar manifests retain their checkpoint scope and are not a substitute for current accepted execution receipts. Enabler completion never closes linked hosted, provider, content, privacy or feature acceptance gates.

D-095: start documentation at `docs/README.md`; new internal design handoffs belong in `docs/visionary/design/` and architecture reviews in `docs/architecture/reviews/`. Use `docs/architecture/delivery/TASK_REVIEW_TEMPLATE.md`. An implementer cannot approve their own work: a separate reviewer must record the exact reviewed commit and decision, with relevant verification/integration evidence. Keep pending review in Jira Testing; unresolved review findings return to In Progress. Only verified, accepted scope moves to Done. Each worker waits for acceptance before its next implementation task; dependent tasks also wait for all prerequisites. Never invent reviewer approval or treat this policy as installed server-side Jira/GitHub enforcement.

Founder instruction D-098: each new Jira task uses a fresh `<agent>-kan-<number>-<purpose>` worktree from the latest verified `origin/dev`, with its own pushed branch. Do not reuse permanent agent lanes. Push coherent checkpoints and verify remote refs; offline commits stay local until a push succeeds. After exact-SHA QA approval, checked/published dev integration and actual Jira Done, preserve required local configuration/evidence and remove the completed task worktree from the primary checkout. Keep credentials and protected user records out of GitHub. Extra existing checkouts are retired under this cleanup request; preserved unreviewed archive snapshots are not accepted product changes.

Root `npm run dev`, `build`, `lint`, `typecheck` and `npm test` delegate to the frontend package. `npm run check` performs layout/import and frontend checks sequentially. Run relevant backend/ML/REA checks for changes to those components.

Keep component locks and environments independent. Credentials stay in ignored configuration. Preserve upstream provenance and record intentional upstream patches. Align domain names and contracts with the frontend task map while retaining server authority and ML boundaries. Preserve unrelated work.

Windows moves must verify absolute source/destination boundaries and retain bytes. The completed `scripts/migrations/2026-10-13-repository-layout.ps1` is a one-time migration, not a repair command. `product:verify-layout -- --preserved-source` checks that relocation snapshot; normal layout checks allow later intentional source changes.
