# KAN-217 · Ask availability and the student journey

Codex implementation, 28 December 2026, Windows and Node 24. The branch
`codex/codex-kan-217-ask-continuity` starts at dev `d60548ec6cead9b9a6695e00a435b22c648b0306`.
The candidate is the single child of that base containing this handoff.
The exact SHA, independent decision and integration results belong in Jira.

## Connected UI change

Signed-in Student on port 5197 showed “Ask” during navigation to “Question drafts”.
A private draft was possible while replies were disabled, but the landing page
did not explain whether live voice was available. The opening heading now reuses
the activity label and is checked against the settled heading in English, Hindi
and Bengali. GuideConversations derives a single notice from the existing
validated history response. GuideLanding shows that notice only when a new
draft can start. With both services unavailable, users can still save privately.
Text-only sessions retain their voice hint. Clip controls keep their separate
microphone status. The notice container is omitted if there is nothing to say.

The read path, authenticated guide API, workspace query key, draft command,
acknowledgement and read-back, history permissions and retry semantics stay
unchanged. No database migration, model, provider, cache policy, consent or
device permission change. No preview data enters the app. The product surface
index reflects line numbers, source hashes and the existing activity label import.

## Verification and recovery

Before implementation, the opening title and two existing save scenarios with
the new assertions failed. At 23:32 IST the guarded frontend run exited 0 with
108 passes and zero skips. Run in frontend with the repository no-listener
preload, `node --test --test-concurrency=2` and the following test files.

```text
tests/guide-first-save.test.mjs
tests/guide-cancel-readback.test.mjs
tests/guide-clip-source.test.mjs
tests/fap73-workspace-opening-shell.test.mjs
tests/kan217-student-journey.test.mjs
tests/home-activity.test.mjs
tests/workspace-journeys.test.mjs
tests/ai-transparency.test.mjs
tests/production-graph.test.mjs
tests/live-voice-recovery.test.mjs
tests/kan210-workspace-quality-floor.test.mjs
```

The React harness exercised the four reply and voice combinations plus blocked
context in each locale. The retry cases cover an unconfirmed draft and a
subsequent deletion. ESLint on all six changed JS, JSX and test files and
`git diff --check` passed. `node scripts/surface-audit.mjs --write` exited 0,
with 84 routes, 424 endpoints and unchanged control totals.

Independent review and integrated browser verification are pending at handoff.
The signed-in checks use existing accounts without writing learner data. They
do not prove live inference, voice capture, source rights, multi-device flows
or every responsive layout. Keep KAN-217 and FAP-73 in Testing pending their
remaining acceptance evidence. Revert the candidate commit as a unit to
restore prior UI copy and generated index, then rerun the suite and audit.
