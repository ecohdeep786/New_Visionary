# Classroom assignment and review

The signed-in product uses PostgreSQL for class enrollment, assignment and response drafts, published assignments, submission history, and feedback. A teacher creates a class and shares its join code. Enrolled learners use their own workspace to open published work and save a response. The teacher sees a submitted revision and can draft feedback privately before returning the work or releasing the grade.

The same assignment and submission links reopen from server records on a second signed-in device. The learner's step comes from the saved draft. Returning a submission opens the revision step with the released feedback and preserves the original answer.

Home uses the same scoped records to offer Continue classwork, Continue preparation and Continue review. The continuity API returns the saved step and destination. The editor reads the draft after navigation. Published work appears on the learner's Home while enrollment permits it, and the teacher sees pending reviews and counts in the current workspace.

## Release checks

- Apply migration 33 through the existing data job. Apply [the scoped grants](./grants.sql) to the reviewed workspace API role for the selected environment.
- Set `DATA_CLASSROOM_ENABLED=true` for the authenticated product service after verifying the selected database target and grants. The production readiness check verifies the runtime role can append the required records and update only mutable columns.
- Verify the teacher and learner journey in the target environment. Check that private drafts stay with their authors, stale writes are rejected, and revoked enrollments lose access to class records.

## Disposable browser verification

[qa-classroom-classwork.mjs](../../../frontend/scripts/qa-classroom-classwork.mjs) takes an evidence directory and runs against the loopback SSR preview at `http://127.0.0.1:5197` using PostgreSQL and Firebase emulators. Supply `VISIONARY_CLASSROOM_QA_TEACHER_EMAIL`, `VISIONARY_CLASSROOM_QA_TEACHER_PASSWORD`, `VISIONARY_CLASSROOM_QA_LEARNER_EMAIL` and `VISIONARY_CLASSROOM_QA_LEARNER_PASSWORD` for verified disposable `example.test` accounts. The learner needs a completed adult student profile. The script can finish the teacher fixture's profile through the onboarding API. Set `VISIONARY_CLASSROOM_QA_COMMIT` to require the exact application revision on the server-rendered pages.
