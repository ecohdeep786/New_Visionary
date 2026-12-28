# Phase A File and Classroom implementation plan

> **For agentic workers** Use Superpowers executing-plans or subagent-driven-development to implement each task. Steps use checkboxes.

**Goal** Protect the existing File installation and make the next action match the learner’s released work and the teacher’s actual queue.

**Architecture** Keep the existing paired Vite launcher, private development API, local File adapter and server-owned Classroom decisions. Refuse a storage switch before reading an identity or handling a file. Keep the existing learner editor and private study route. Render the decision from the latest authenticated read.

**Tech stack** Node 24, PostgreSQL 16, React, React Router, Vite in middleware mode, Node test runner.

**Spec** [Approved File and Classroom design](2026-12-27-phase-a-file-and-classroom-design.md), A0–A6. All paths start in `visionary-app/`.

## Global constraints

- One running product on `student.localhost:5197` and `teacher.localhost:5198` only. No auxiliary port, setup server, test listener, parallel preview, database startup or fallback.
- Keep existing accounts read-only. Preserve user sessions, uncommitted work, storage choice, original bytes, schema and privacy. Use synthetic in-process tests. Only dedicated identities and one new class may make test writes in the approved window.
- No maintenance until the matched snapshot and restore prerequisites in A1 are feasible. Keep the two planned restarts together. Do not change the live binding, marker, server, class or account while blocked.
- A includes one assignment and one private follow-up. No generated tasks, practice telemetry for teachers, second assignment, hosted deployment, unrelated redesign or Jira transition.

## Review focus

1. A stale unpinned checkout must not forward a local write to hosted File.
2. An unavailable database must stay stopped even when two tabs retry together.
3. A plausible archive with altered bytes or a missing upload must fail verification.
4. A returned draft already on the review step must keep its text when revising. An older study response must never move feedback to another attempt.
5. A zero count, an unavailable count and a later page of classes need different actions. Never invent a release from a class total.

---

## Task 1 · File routing and recovery readiness (A0–A1)

**Files** `frontend/scripts/worktree-file-service.mjs`, `frontend/tests/worktree-file-service.test.mjs`, `backend/scripts/computer-file-database.mjs`, `backend/scripts/computer-file-status.mjs`, `backend/tests/local-files/computer-file-status.test.mjs`, `backend/scripts/LOCAL_FILES.md`.

**Interfaces** Keep `mountComputerFiles(...)` and `openComputerFiles(frontend, options)`. Use `fileInstallation(frontend, directory)` for resolving a selected installation without starting it. Provide `inspectComputerFiles(product, directory)` for a read-only list of local issues, with no paths, account details or credentials in output. Keep initialization separate from opening.

- [ ] Add temporary-directory tests. A missing runtime and marker may use the existing hosted route. A mismatched frontend, bad or missing pin, incomplete build or replaced path must return 503 before identity lookup. A valid, unchanged installation may provide an opener. Recheck the binding when a cached service is used.
- [ ] Test a stopped database, stale roots and missing dependencies with local files. Assert that normal opens perform no startup. Run `node --test frontend/tests/worktree-file-service.test.mjs backend/tests/local-files/computer-file-status.test.mjs` and confirm the new cases fail.
- [ ] Guard selection and the existing process check. Reject invalid or changed configuration. Keep the existing loopback identity checks and fail closed. Document the read-only inspection command.
- [ ] Rerun the two suites. Expect zero failures. Run the status command against the installation and expect specific blockers while offline. Commit the routing and inspection work.

## Task 2 · Recovery proof and materials (A1–A3)

**Files** `backend/scripts/computer-file-backup.mjs`, `backend/tests/local-files/computer-file-snapshot.test.mjs`, `frontend/tests/assignment-files.test.mjs`, `frontend/tests/file-transfers.test.mjs`. Inspect `frontend/src/services/assignmentMaterials.js` and the transfer helpers before any repair.

**Interfaces** Preserve `verifyFileSnapshot(path, digest)` and the version 1 archive format. Verify without connecting to a database. Preserve reviewed text copies and resumable upload identity.

- [ ] Create a synthetic archive with marker, dump, object and incomplete upload. Require valid bytes to pass, changed or missing files and incomplete archives to fail. Verify offline with `node --test backend/tests/local-files/computer-file-snapshot.test.mjs`. Fix only demonstrated gaps, then rerun it.
- [ ] From `frontend/` run `node --test tests/file-storage-scope.test.mjs tests/file-transfers.test.mjs tests/file-picker-sources.test.mjs tests/assignment-files.test.mjs`. Check interrupted transfer, duplicate completion, changed source and reviewed copy boundaries. Add a failing regression before repairing a gap. Commit proof and any repairs.
- [ ] Review evidence for a matching database restore. File inspection, a checksum and a simulated upload cannot replace a real restore drill. Record missing evidence and keep the installation intact. Leave the actual worksheet, publishing, quota and recovery exercise for task 5.

## Task 3 · Revision and private study (A4–A5)

**Files** `frontend/src/components/dashboard/ClassroomWorkPanels.jsx`, `frontend/src/components/dashboard/ClassroomStudyPanel.jsx`, `frontend/src/lib/classroomCopy.js`, `frontend/tests/classroom-feedback-journey.test.mjs`. Check `frontend/src/services/classroomAssessment.js` and `frontend/src/services/classroomClient.js` for version matching. Keep the existing request and draft contracts.

**Interfaces** Use `currentSubmissionReview(submission, history)` and `feedbackStudy(work, study)`. Unknown study availability uses **Review my work**. The existing private navigation intent can open rehearsal only after a match.

- [ ] Render returned, graded, stale, private and no-question states. Assert **Revise answer** reaches the correct editor, history stays visible, and no graded view promises a question before the study read. Require an open comparison without disabled modes when empty. Verify **Only you**, **Check answer**, saved text, translated labels, attempts and checked explanations.
- [ ] From `frontend/` run `node --test tests/classroom-feedback-journey.test.mjs tests/classroom-feedback.test.mjs` and check the new assertions fail.
- [ ] Reuse the mounted editor and version checks. Keep private study secondary on returns. Keep the question draft, simplify a lone exercise and preserve exact return navigation. Use English, Hindi and Bengali.
- [ ] Rerun both suites plus `tests/classwork-submit-boundary.test.mjs`, `tests/classwork-review-commit.test.mjs` and `tests/classwork-practice-boundary.test.mjs`. Require no regressions and commit.

## Task 4 · Teacher decisions (A5)

**Files** `frontend/src/components/dashboard/TeacherInsights.jsx`, `frontend/tests/teacher-insights-journey.test.mjs`, `frontend/src/lib/classroomCopy.js`. Keep `frontend/src/lib/teacherReview.js` as the authority for possible destinations.

**Interfaces** Use the existing validated insights response, including `totals.pendingReviews`, the current page and each class’s `classId`. A link to a gradebook makes no claim that a grade was released.

- [ ] Render pending, idle, empty, paginated, stale and denied results in process. Count the status and primary actions. Require a single queue decision, no empty queue shortcut, correct class context and no action inferred from failed reads.
- [ ] Run `node --test tests/teacher-insights-journey.test.mjs` from `frontend/` and verify the failures. Remove duplicate prompts, reuse existing destinations and never select an arbitrary class when several are eligible.
- [ ] Rerun with `tests/teaching-overview.test.mjs` and `tests/classroom-feedback.test.mjs`. Expect zero failures. Commit.

## Task 5 · Verification and controlled handoff (A0–A6)

**Files** [Design acceptance table](2026-12-27-phase-a-file-and-classroom-design.md), [review template](../../architecture/delivery/TASK_REVIEW_TEMPLATE.md). Record results separately from acceptance.

- [ ] Check the scoped diff, compatible lint, builds and test groups. Verify the exact revision independently. Keep diagnostics and synthetic results separate from browser evidence.
- [ ] Before touching the running pair, establish a verified recovery path with no additional listener, setup-free credentials for both test accounts, saved work and separation of all current sessions. If blocked, report the dependency and leave the pair running.
- [ ] When ready, perform the A1 capture and binding checks with writers stopped. Restart the pair once. Verify File in each profile. Run the A2–A5 physics example with one class, two submitted attempts, one release and private practice. Restart the pair again and recheck both roles, usage, history and absence of private signals.
- [ ] Evaluate each affected screen against the approved accessibility, locale, layout and quality rubric. Mark missing checks as not exercised. Never publish, merge or close hosted acceptance from local proof.
