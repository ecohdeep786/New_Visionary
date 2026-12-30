# KAN-69 • Progress history

28 December 2026 · [Jira](https://visionary-team.atlassian.net/browse/KAN-69) · Worker `codex/codex-kan-69-progress-history` · Dev baseline `03b85b6cb53313fe3e4a1af1e92fad0b364b1c14`

## Scope and evidence

The Progress summary can show a confirmed practice item while both recent reading and the first lesson page are empty. The history panel used that subset to claim there was no saved learning. Its title now describes only chapters and lesson sessions in English, Hindi and Bengali. Existing retry, navigation, paging and account boundaries are unchanged.

The server-rendered regression uses the real summary and history components and a seeded query cache. The original failed when a practice count of one appeared alongside the global empty claim. The new assertions also exercise an unavailable practice service and an empty queue. Locale checks detect a fallback to English in Hindi or Bengali.

On Windows with Node 24 and the repository listener guard, `node --test --test-concurrency=2 tests/reading-place-recovery.test.mjs tests/workspace-journeys.test.mjs tests/connected-learning.test.mjs tests/kan217-student-journey.test.mjs` in `frontend` passed all 37 tests on 28 December. This check used local fixtures. No hosted learner data was changed.

## Review and recovery

The UI reads existing results only. No changes to API contracts, access controls, writes, migrations, scoring, jobs or model behavior. Reverting this change restores the previous wording. Verify the two empty sources alongside a practice record and alongside a failed practice read. Confirm that failed history requests still have a recovery action.

Independent review and dev integration are pending at handoff. KAN-69 also requires evidence for server projections and second-device recovery. This wording correction alone cannot establish those outcomes.
