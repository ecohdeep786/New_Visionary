# KAN-138 · AI-12 quality collection boundary

Codex submits the disabled safety enabler for separate review on 29 December 2026.
The base is dev `e5a0c03c11eee015b224ecca0b25315839367c6b`. The candidate is the
commit containing this note on `codex/principal-kan-138-scoped-collection`.
The [Jira record](https://visionary-team.atlassian.net/browse/KAN-138) holds
the exact candidate, reviewer decision, integrated checks and final transition.

## What can be accepted

The imported Go gateway has a global export path. It remains disconnected.
The TypeScript replacement in `backend/upstream/backend/src/qualityscope`
is an offline contract. It has no route, queue, learner control or production
storage adapter. The product image probe in
`infrastructure/gcp/check-product-api-image.mjs` requires the module to be
absent and the legacy and API routes to return 404. No data migration,
expiration, record deletion, cache or training job is introduced.

* Only a trusted server may supply the operator. The service cannot provision
  purposes or reviews. The in-memory fixture is the only writer of grants.
* The grant binds one operator, owner, workspace, purpose, approval, consent,
  rights and a single destination for held-out evaluation. An active purpose
  needs explicit filters. Inference, optional feedback, support and training
  cannot supply evaluation authority.
* Each row requires a current human decision for the same entry, concept,
  version, locale, grant and verdict. Only identifiers, provenance, the verdict
  and a collection timestamp pass through. Free-form notes are dropped. Extra
  fields, private payloads and generated verdicts fail closed.
* The store rechecks the grant and decisions at commit. Repeated writes return
  the original timestamp. A different entry under the same key fails.
  Collection and export record only the action, operator, purpose, approval,
  count and time. Refusals use fixed error codes. There is no logging of rows.
  Revoking a grant blocks future access and preserves existing records.

## Verification and remaining integration gates

On Windows with Node 24 and the listener guard on 29 December at 12:09 UTC,
the offline TypeScript build and the 20 quality contract tests passed.
The write receipt test reproduced a private-field leak before the fix.
`node scripts/offline-contracts.mjs` passed all 600 tests with zero skips.
`node scripts/verify-layout.mjs`, `node scripts/verify-imports.mjs`,
`node --check infrastructure/gcp/check-product-api-image.mjs` and
`git diff --check` all exited zero. The image itself needs the isolated CI job.

Acceptance of this boundary grants no permission to enable collection.
[AI-09](https://visionary-team.atlassian.net/browse/KAN-91) retains operational
privacy and logging verification. [KAN-110](https://visionary-team.atlassian.net/browse/KAN-110)
retains the consent decision and [KAN-187](https://visionary-team.atlassian.net/browse/KAN-187)
retains training safeguards. Before activation, verify real authority sources,
durable transactions and audit, permission withdrawal under contention,
and isolated end-to-end denial with the owning services. The API, UI,
storage and devices should see no new collection behavior in this change.
If verification fails, keep both paths disconnected and correct the contract
on this branch. No restoration of imported exports is part of recovery.
