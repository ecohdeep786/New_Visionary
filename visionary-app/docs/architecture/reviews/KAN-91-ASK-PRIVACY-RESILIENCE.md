# AI-09 · Ask privacy and resilience review

On 29 December 2026 Codex continued [KAN-91](https://visionary-team.atlassian.net/browse/KAN-91)
from dev `d4530868215442328e6f06d2254692d427b55781` on
`codex/principal-kan-91-redaction-resilience`. The candidate is the commit
containing this review. The Jira record carries the review decision, exact SHA,
integrated checks and status. [KAN-138](https://visionary-team.atlassian.net/browse/KAN-138)
is accepted for the disabled quality boundary.

## What changed

The production Ask parser and model origin parser now convert invalid URLs
to fixed errors. A native URL exception retained the rejected input on
the error object. The adapter test reproduced this before the fix.

In the offline ML resilience contract, a synthetic private string survived
through a log event, a field name and a supplied length. The redactor now
emits fixed labels and lengths measured only from recognized string fields.
It omits IDs and unknown keys. The service makes no retry inside a request.

Previously, one learner could consume four out of four slots or reserve
another slot after revocation. The offline store now owns the time and budget.
It checks a current user, workspace and egress grant in the same operation
as both counters. The per-learner limit spans workspaces on the same egress.
The reference store is process-local. It grants no live provider capacity.

## Evidence

Windows and Node 24 with listeners disabled, 13:17 UTC. The production and
offline TypeScript builds passed. The 23 focused tests included 8 resilience
tests, 3 production adapter tests and 12 conversation and retrieval checks.
All 604 offline tests passed without skips. The focused cases overlap the
offline suite. No network request or real learner data was used.

* Sixteen concurrent calls could not exhaust a shared window for peers.
  Exact withdrawal, cross-workspace denial, stale clocks and invalid budgets
  were exercised.
* The production adapter kept instructions in the input as text and rejected
  forged roles, injected tool fields, foreign citations, changed versions and
  run IDs. An in-process transport exercised 429, 503, 502 and 403 responses.
  No provider body escaped or request repeated.
* Conversation authorization denied foreign memory. A withdrawn pointer
  stopped pending delivery in the retrieval gate. Native PostgreSQL CI must
  also verify that a changed source pin between claim and commit cancels
  the worker result while retaining the draft and prior turns.

## Scope and remaining gates

This submission covers the pre-connection checks and parser correction.
No provider, model, classroom quota, log sink or new permission is enabled.
The test changes the conversation's source pin. It does not simulate a live
source registry withdrawing rights outside the database. No schema or data
migration is needed. Keep external connections disabled during recovery.
Restore the fixed-error behavior before re-enabling any affected integration.

[Provider evaluation](https://visionary-team.atlassian.net/browse/KAN-83),
[provider terms](https://visionary-team.atlassian.net/browse/KAN-84),
[service identity](https://visionary-team.atlassian.net/browse/KAN-85),
[source filtering](https://visionary-team.atlassian.net/browse/KAN-64),
[connected outage testing](https://visionary-team.atlassian.net/browse/KAN-120)
and [foundation acceptance](https://visionary-team.atlassian.net/browse/KAN-169)
remain open. They retain live log sampling, actual model behavior, source
and policy withdrawal across services, and multi-replica fairness before release.
