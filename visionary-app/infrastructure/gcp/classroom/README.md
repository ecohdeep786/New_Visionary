# Classroom assignment and review

The signed-in product uses PostgreSQL for class enrollment, assignment and response drafts, published assignments, submission history, and feedback. A teacher creates a class and shares its join code. Enrolled learners use their own workspace to open published work and save a response. The teacher sees a submitted revision and can draft feedback privately before returning the work or releasing the grade.

Prepare lets a teacher create a private lesson before choosing a class. The server saves its text, official curriculum reference and editor position with a revision. The teacher may copy a confirmed revision into an assignment draft for an owned class. The assignment uses the normal review and publish actions.

Written questions save with the preparation and publish with the exact assignment version. Each learner's answers are private drafts until submission. Adopting a newer version carries forward answers to unchanged questions and keeps previous responses available privately. Teachers see the answers in the submitted revision and can return work for revision while retaining every earlier submission.

The same assignment and submission links reopen from server records on a second signed-in device. The learner's step comes from the saved draft. Returning a submission opens the revision step with the released feedback and preserves the original answer.

The response, private study question and teacher feedback editors save the text selection, editor scroll and position relative to the page with the corresponding draft revision. A written response also saves which published question holds that position. Returning a submission keeps that question available in Revise. Adopting a new assignment edition carries the position forward when the question carries forward. A fresh sign-in renders the saved text in its initial document and restores the field position without opening the keyboard. Positions use browser text offsets. A smaller viewport clamps the scroll to the available content. Older plain-text draft commands preserve the position when their text matches and clear it when they replace the text.

Home uses the same scoped records to offer Continue classwork, Continue preparation and Continue review. The continuity API returns the saved step and destination. The editor reads the draft after navigation. Published work appears on the learner's Home while enrollment permits it, and the teacher sees pending reviews and counts in the current workspace.

Rehearsal questions authored by the teacher publish with the assignment version. Study keeps the learner's question, selected answer, position and recorded attempts private. The server scores the saved choice from the pinned version. When the learner adopts a newer assignment version, the earlier study remains available in read-only form. Home can resume private study at its saved position.

Gradebook saves the teacher's status and assignment filters for the current class. An explicit filter in a link changes the displayed view until the teacher applies the selection. Saving filters uses a revision check, and the next sign-in restores the confirmed selection.

Teachers can browse current published curriculum in the workspace Library and attach a topic to an assignment draft. Publishing preserves the exact release, topic and source digest. The Class Library, classwork and private study resolve that reference from the curriculum database. Existing learner work keeps its original attachment until the learner explicitly adopts a newer assignment version. If a source changes or is withdrawn, the original response and study remain available and the source link is hidden.

The Review queue uses submitted revisions to order work and indicates whether the teacher has saved a review draft. Home resumes that draft beside the submitted response. The Learners directory searches active enrollments in the teacher's current workspace and links to the owned class and the learner's pending reviews. Revocation removes the corresponding entries from both views.

An assignment's optional calendar due date and scoring criteria publish with its assignment version. Home prioritizes an unstarted assignment due within seven days after saved work and due practice. The review editor stores individual scores privately. Grade release validates all criteria against the submitted version, calculates the total and publishes the score breakdown with the feedback.

## Release checks

- Apply migrations 33 through 37, 51, 68 and 77 through the existing data job. Migration 51 adds nullable positions to response, study and review drafts. Migration 68 adds private teaching drafts. Migration 77 adds written questions and version-scoped learner drafts. Apply [the scoped grants](./grants.sql) to the reviewed workspace API role and the [saved-work grants](../privacy/saved-work-grants.sql) to the account export worker.
- For a Classroom runtime from before migration 77, revoke the `checks` column update grants on `assignments` and `resource_drafts` and the role's grants on `classwork_response_drafts` before running the earlier permission checks. A rollback to before migration 51 also requires revoking the three `editor_position` column update grants. Both rollbacks retain saved database records.
- The workspace database also needs the published curriculum master installed by Prisma migrations 23 and 24. Its workspace API role needs read access to the catalogue tables. Catalogue publication uses its own identity.
- Set `DATA_CLASSROOM_ENABLED=true` for the authenticated product service after verifying the selected database target and grants. The production readiness check verifies the runtime role can append the required records and update only mutable columns.
- Verify the teacher and learner journey in the target environment. Use two independent sessions to check the saved editor selection and scroll. Check older draft command replay, rehearsal scoring, saved Gradebook filters, the published curriculum attachment and deadline, rubric score release, stale writes, and access after enrollment revocation.

## Disposable browser verification

[qa-role-handoffs.mjs](../../../frontend/scripts/qa-role-handoffs.mjs) covers standalone preparation, a fresh teacher sign-in, authorized copying into a class and delivery of the published version to an enrolled learner.

[qa-classroom-classwork.mjs](../../../frontend/scripts/qa-classroom-classwork.mjs) takes an evidence directory and runs against the loopback SSR preview at `http://127.0.0.1:5197` using PostgreSQL and Firebase emulators. Set `VISIONARY_CLASSROOM_QA_ORIGIN=http://localhost:5220` for the worktree preview. Seed the reviewed English CBSE Class 9 release with the Cell chapter. Supply `VISIONARY_CLASSROOM_QA_TEACHER_EMAIL`, `VISIONARY_CLASSROOM_QA_TEACHER_PASSWORD`, `VISIONARY_CLASSROOM_QA_LEARNER_EMAIL` and `VISIONARY_CLASSROOM_QA_LEARNER_PASSWORD` for verified disposable `example.test` accounts. The script can complete both adult fixture profiles through the onboarding API. Set `VISIONARY_CLASSROOM_QA_COMMIT` to require the exact application revision on the server-rendered pages.
