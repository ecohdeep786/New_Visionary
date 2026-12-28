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

## Opening bundle follow-up, 29 December 2026

Codex resumed this checkout at dev `e5b5c5e4b53e5b2ae8a88d9c7162f34627eff250`.
The original import pulled the full activity dictionary into the static
entry. A shared file also joined that lazy bundle. The follow-up keeps the
three opening translations local, compares them against the settled title
and guards against eager dictionary imports. No routing or API change.

Windows, Node 24, Vite 6.4.3. The client builds used
`node node_modules/vite/bin/vite.js build`. The entry figures sum the
unique JavaScript files statically imported from the Vite index entry.

| Build | Initial JS files | Initial bytes | Gzip bytes | All JS bytes including lazy routes |
| --- | ---: | ---: | ---: | ---: |
| Before KAN-217, d60548ec6 | 4 | 704370 | 212911 | 8361898 |
| First fix, 265d9128a | 5 | 710593 | 215191 | 8365322 |
| Follow-up | 4 | 704512 | 212955 | 8362618 |

At 00:04 IST the production client build passed. The new regression check
failed before the change. All 109 tests across the same eleven suites then
passed, with zero skips. Targeted lint, diff checks and surface generation
passed. The separate `node scripts/qa-perf.mjs` check exits 1 on all three
builds with 278 findings each. Its November 8 baseline covers 151 chunks
and 3094656 bytes. The client now emits 258 chunks. Keep the existing
thresholds and FAP-73 open for broader performance work. This follow-up
removes one eager request and 6081 initial bytes from the first fix.

Separate exact-commit approval and integrated checks belong on KAN-217.
Reverting only this follow-up brings back the extra request.
