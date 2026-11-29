# KAN-61 / CONTENT-02 — reviewer-corrector pass (2026-11-10)

Reviewer-prep for `codex/principal-kan-61-ingestion-jobs` before D-095 review; Testing, reviewer pending, NOT merged into dev. Commits: include correction `154a9944`, stack integration `42195008` (merge of dev `2e0b1fbb`; package.json scripts unioned — dev's privacycore:check + this branch's ingestion:check both live; tsconfig include unioned; data-04 rolling-clock fix present at HEAD, blob-verified against the canonical fix).

## Correction

**The delivery could not run its own gate**: `tsconfig.data.json`'s include never listed the ingestion sources, so `node --test backend/tests/contracts/ingestion/ingestion.test.mjs` failed with "Cannot find module ./dist/src/ingestion/ingestion.service.js" — the compiled orchestrator simply did not exist. `src/ingestion/*.ts` added to the include (same runbook-defect class as KAN-52's missing `tests/__init__.py`). After the fix the suite runs green without any product change.

## Review finding (verified, no defect)

The stage machine reviewed clean: the scan gate admits only FILE-01/02-verified, scanned-clean, manifest-verified generations under byte bounds; the parser refuses invalid UTF-8 loudly and bounds sections; the chunker never spans page/section boundaries, hard-splits oversize paragraphs at word boundaries, and enforces the chunk ceiling; the embedding stage dimension-checks every vector against the adapter descriptor; evaluation is deterministic over offset integrity, duplicate ratio and embedding consistency; chunk ids are content-derived (idempotent replays).

## Gate evidence on the merged tree (this host)

| Gate | Command | Result |
| --- | --- | --- |
| Ingestion suite (CONTENT-02's own acceptance) | `node --test backend/tests/contracts/ingestion/ingestion.test.mjs` (after the include fix + `npx tsc -p tsconfig.data.json`, exit 0) | **14/14 pass** |
| Registered ingestion gate | `npm run ingestion:check` | **exit 0** |
| Data contracts | `npm run data:check` (disposable loopback PostgreSQL 16 on 127.0.0.1:5433 + Java 21 under `nv-tools/`) | **exit 0** |
| Product check gate | `npm run check` | **exit 0 — 844 test lines green, frontend build ok** |

## Notes for the reviewer

- The embedding adapter is injected; no provider is contacted anywhere in the slice — model qualification stays CONTENT/AI-lane work as recorded.
- Hosted ingestion at scale stays founder-gated as originally recorded; this slice's acceptance is the executed bounded-stage suite over the real composition.

## Current candidate after catalog integration

The November 10 result above applies to the earlier implementation. The current domain requires the file owner's immutable generation and digest, the signed v2 curriculum manifest and current permission for reference and embedding. It rechecks those decisions during execution and before releasing the publisher's result. A missing owner binding keeps the original unavailable.

A publisher retry uses the original job. The store commits each accepted artifact and stage receipt against its active attempt. A fresh worker reads the admitted generation or resumes from the accepted parse, chunk or embedding output. Evaluation commits the result and terminal state together. Cancellation and failure clear intermediate data. Stored offsets address normalized UTF-16 text and each span belongs to one page and heading. Vector receipts cover actual values and carry the admitted model and dimension.

The domain suite uses test originals, an injected authority, a deterministic embedding adapter and an in-memory store. The private development inbox is empty. Hosted ingestion requires the authenticated file and rights owner, a durable stage store and dispatcher, a qualified model, and the approved edition. Publication and learner access have separate acceptance criteria.
