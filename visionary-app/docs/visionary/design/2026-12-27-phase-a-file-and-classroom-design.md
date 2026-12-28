# Phase A · From a teacher’s file to a student’s revision

**Product design and delivery plan · 27 December 2026 · For review before implementation**

**The goal.** A teacher can put a worksheet in front of the right class. A student can come back tomorrow, finish an answer, receive feedback and improve it. Both people can tell which version the teacher marked, and neither has to wonder whether their work survived.

**Decision on scope.** Finish the local experience on [Student 5197](http://student.localhost:5197/dashboard/home) and [Teacher 5198](http://teacher.localhost:5198/dashboard/home) first. A later milestone covers hosted testing on separate devices. The product sequence stays **A · reliability and classwork → B · learning intelligence → C · the wider workspace**. A successful local run supports a development decision only.

## Standing rule for all local work

Use the same two portals for A, B, C and future work. **Student always uses `student.localhost:5197`. Teacher always uses `teacher.localhost:5198`.** The [role mapping](../../../frontend/scripts/worktree-rendering.mjs) and [paired launcher](../../../frontend/scripts/worktree-dev.mjs) already enforce these ports on launch. Reuse the running product. If either address is unavailable or occupied by another process, stop and report it. Never switch roles, take over an unrelated process or move to another port.

Build assets without serving a second copy. Use these same two addresses for every interactive preview, browser check and demonstration. For isolated checks use in-process tests and temporary files that open no network listener. Do not start another server, emulator, database listener, callback or temporary test port. Check for automatic startup in helpers. Keep the existing remote development service and authenticated routing unchanged. Record incompatible checks as **not exercised**.

## Decisions for Phase A

**Dedicated test accounts and a new class.** Use a dedicated adult test teacher and test student in separate browser profiles. Keep the current accounts read-only and preserve their sessions and open drafts. The [File identity service](../../../backend/scripts/local-files.identity.mjs) can create or refresh local records even on a read. Keep existing sessions out of File and prevent background requests from those sessions during the test. If that cannot be guaranteed or either test login is unavailable, stop before switching. Never substitute existing accounts.

**Private follow-up.** A includes one published assignment, an initial submission, one requested revision, a resubmission and a single released grade. Only the two submissions enter the teacher’s review. The follow-up remains in the learner’s private study for that assignment. A second assignment is deferred to B.

**One maintenance session.** The two planned restarts cover both portals together. The test class runs between them. No time has been scheduled and neither restart has happened. The session begins only after design approval, isolated verification and a check that work is saved.

| When | Action | Condition for continuing |
| --- | --- | --- |
| Before the window | Prepare the reviewed build, dedicated test logins, synthetic worksheet and rollback materials. Rehearse the failure cases in A1–A5 in process. Review A6 before running any checks. | Verify account separation, backend compatibility, free space and a tested recovery route. Keep both portals running. Do not begin maintenance while recovery is blocked. |
| Start of the window | Confirm drafts are saved, transfers finished and commands settled. Pause both writers, check for other active clients and capture the matched backup. | Verify the archive before changing any binding. If the check fails, retain the old configuration and restore normal service. |
| Restart 1 | Reconnect the verified store, start both portals together and verify each test identity, storage location, usage and class access. | Proceed only when both accounts see their own authorized workspace. |
| Between restarts | Create one restricted class, enroll only the test student and run the File, submission, revision, grading and private follow-up checks. | Record the expected state for each role without storing answer text. Confirm all writes have settled. |
| Restart 2 | Restart the same pair on the same build. Reopen the class and File in fresh test sessions. | Verify the file and quota, both submissions, feedback, one grade, learner-only practice and unchanged teacher results. No duplicate record or additional release. |
| Close the window | Check normal portal availability, restore ordinary access and record the outcomes. | Preserve the existing accounts and their unchanged class records. If recovery fails, stop the exercise, restore the last safe setup and document incomplete checks. Do not schedule another session automatically. |

**How to read this plan.** A0–A1 protect the installation. A2–A3 prove that materials reach the right class. A4–A5 cover revision and follow-up. A6 records the evidence. All boxes describe future work.

## What we know today

| Observed on the current build | Consequence for A |
| --- | --- |
| Both roles opened signed-in Home. Both readiness endpoints returned success. File still reported unavailable after retry and Home could not show storage usage. | Test the exact operation in each role. A green server check cannot stand in for opening a file. |
| The computer’s saved frontend points at an older checkout. Its configured product folder lacks the File service and backup script. The running checkout has no local storage marker or compiled File backend. | Repair the connection to the existing store only after proving it can be recovered. There is no evidence yet about the integrity of the contents. |
| Both role ports were listening under one process. No listener was present at the existing File database address when checked. The File helper can start that database automatically. | **File recovery is blocked.** Keep the helper off. Check existing recovery evidence and a connection path that opens no extra port before the session. Portal availability alone does not establish File readiness. |
| The reviewed assignment opened the correct teacher feedback and submission. It had no rehearsal questions. “Practice this feedback” opened a private question field with rehearsal disabled. The general Practice queue had no work due. | Make the action match the available task. Keep class feedback attached to its exact submission. A learner should never need to search another chapter to act on it. |
| The teacher could see a released result in Gradebook. Insights repeated the empty review count. | Show the next decision once. Preserve the direct route from a result to the submitted work. A grade alone says nothing about later independent understanding. |

The local build at `7997702b1` and the accepted development merge `dda51dfc5` had identical Git trees when checked. [The previous review](../../architecture/reviews/PRODUCT_JOURNEY_REPAIRS_2026-12-27.md) documents the existing protections. I ran the two focused test groups in A6 on the unchanged local build with Node 26.14.0. All 42 File and routing checks and all 34 Classroom and feedback checks passed, with no skips. These tests exercise isolated cases. They cannot prove the computer store opens or that a new grading exchange works.

## Approaches

The chosen priority is to finish the File and Classroom journey before expanding learning intelligence or the app family. I recommend **repairing the existing connection with a reusable safety check**.

| Approach | Benefit | Cost or risk |
| --- | --- | --- |
| Edit the two paths once | Shortest apparent fix | Leaves the next checkout vulnerable to the same failure. A path change alone proves neither compatibility nor recoverability. |
| Reconnect the verified store and check each service at startup | Protects existing work, preserves local use and makes a future mismatch diagnosable | Requires a recovery rehearsal and one controlled maintenance session. This is the proposed route. |
| Move to hosted storage first | Could support access across computers | Requires separate storage, scanning, access and deployment decisions. Defer to hosted acceptance. |

Keep Visionary’s current account model, app destinations, Google Sans typography, live lessons and **Learn → Ask → Practice → Build** journey. No new home dashboard, account migration, automatic storage switch, AI model, curriculum rewrite, real-user outreach, payment change or production release belongs in A.

## The product test

Use a purpose-made, non-identifying physics example. A teacher attaches a worksheet asking how two equal charges affect the field at the midpoint. The first response omits the directions. The teacher requests a revision. The student corrects the explanation and resubmits. The teacher reviews the new response and releases a grade. The student can still find the earlier response and its feedback.

The test teacher includes a private rehearsal question in the original assignment using the [existing question editor](../../../frontend/src/components/dashboard/ClassroomPracticeEditor.jsx). After grading, the student can try “If one charge changes sign, do the two fields cancel or reinforce each other?” The student sees an explanation after checking the answer. The teacher knows the question they authored, but cannot see whether the student opened it, the answer, the result or any private notes. A assesses privacy and continuity. Measuring later independent understanding belongs to B.

### What each person sees

These are proposed labels and priorities. Keep existing wording where it already does the job.

| Moment | What earns the first line | Main action | What must survive leaving and returning |
| --- | --- | --- | --- |
| Teacher prepares | Lesson title, class and “Only you” while in draft | **Preview assignment** | Source, intended class, materials, rubric and saved position |
| Teacher publishes | Who receives it, when and what they can open | **Publish** or **Schedule** | Exact published version, confirmation and delivery time |
| Student opens work | Assignment title, class, due state and one instruction | **Start** or **Continue** | Same response and step, including the last confirmed edit |
| Student finishes | Answer, material references and who will see the response | **Submit work** | One confirmed submission with a time and attempt number |
| Teacher reviews | Current attempt and criteria, with private draft feedback alongside | **Return for revision** or **Release grade**, chosen deliberately | Saved review stays private until the teacher confirms the exact consequence |
| Student receives a return | Teacher’s request above the answer that needs changing | **Revise answer** | Earlier attempt remains readable. Opening the feedback changes no grade. |
| Student receives a grade | Released feedback and the matching response | **Practice this feedback** when available, otherwise **Compare my answer** | Back returns to that assignment and attempt. Private work stays private. |
| Teacher checks results | Current class, review count and actual submissions | **Review submissions** when pending, otherwise **Open gradebook** for a class with results | Class, filters and return position. Missing grades stay distinct from zero. |

**Example at phone width** · A returned assignment, before editing

> **Electric fields at the midpoint**
>
> Physics · Returned for revision
>
> **Teacher feedback**
>
> Show the direction of each field before adding them.
>
> **[ Revise answer ]**
>
> View previous submission

The action opens the saved response in context. A disclosure holds older work. On a wide screen the teacher can compare the response and rubric side by side. On a phone they follow the same reading order in a single column. A small screen never loses the student’s answer behind the keyboard.

## Delivery sequence

Each step has a decision to make, a specific test and a way to stop safely. Use one owned change at a time. Preserve working behavior when the test already passes. Any new defect gets a failing regression check before a repair.

### A0 · Protect the baseline

- [ ] Confirm the two role addresses, launcher ownership and status of existing dependencies passively. Check that the File connection can only use an already available, verified store and cannot start a listener when it is missing. Prove the failure path in process. If this cannot be guaranteed, keep File disconnected and leave the live configuration alone.
- [ ] Record the exact client, server revision if available, storage provider, tool versions and signed-in roles. Check that the candidate implements the same submission, publication and restore contracts on both sides. A branch name or readiness response cannot prove version compatibility.
- [ ] Keep the original worktree, uncommitted edits, active sessions and existing grades intact. Record only the presence and compatibility of private configuration. Keep credentials, private text, original file names and student records out of logs, screenshots and Git. Record the active launch options too. The last successful start used temporary longer waits for cloud authentication and a separately installed Classroom WebSocket dependency. Check the ordinary locked setup before relying on restart.
- [ ] Capture comparable before states on Home, File, the assignment, Private study, the review queue and Gradebook. Use test records for identifiable material. Record the action, result, width, theme and locale.
- [ ] Confirm task ownership and prerequisites against live Jira and the [execution receipts](../../architecture/tracking/task-executions.json). Reuse work under review through its existing owner. Start new engineering work from verified dev under the [branch workflow](../../architecture/BRANCH_WORKFLOW.md).

**Pass when** the File failure and the two feedback cases can be distinguished, each write has an approved test destination and the team can identify what to put back. Keep the normal product running while preparing the isolated tests.

### A1 · Recover File without risking existing work

- [ ] Recreate the two stale paths using a temporary directory and in-process test doubles. Include a missing backend build, missing or mismatched marker, wrong account, moved folder and interrupted switch. Confirm each unsafe case stops before any write or change of provider.
- [ ] Prepare a reviewed backend from the matching source with the locked dependencies. Verify both the File service and live Classroom dependency are present. Use Node 24 and PostgreSQL 16 for the reference checks. Keep the existing frontend and backend dependency sets separate.
- [ ] Review evidence of a successful backup and restore drill for the matching version under the [operator guide](../../../backend/scripts/LOCAL_FILES.md). Check permissions, original bytes, revisions, quota, incomplete uploads and rejection of corruption. The current drill requires extra ports. Do not run it here. Exercise archive validation offline and identify any missing restore evidence. A manifest check alone cannot establish that a restore works. Without sufficient evidence or a verified way to rehearse the restore without a new listener, leave the store untouched.
- [ ] Resolve the backup prerequisite **before** changing the active binding. The current backup command checks the configured product path. Use a verified recovery copy of the matching tools at that path only if it can be restored safely without overwriting anything. Match the exact recorded product root, verify its provenance, inspect compatibility and refuse junctions or unexpected contents. Otherwise stop for a separately reviewed recovery procedure. Never disable the path, identity, ownership or storage-marker checks.
- [ ] With writers stopped, verify the existing database is already available and the cluster, schema, runtime owner, policies and object marker match. Stop if a tool could bring up a missing dependency. Check free space first. The backup is unencrypted, so restrict access to the local operator. Capture the database and objects together, verify the entire archive and keep its receipt and original configuration separately in protected local storage. Keep all private copies outside every checkout and web root. A partial archive blocks the switch.
- [ ] Explicitly select one reviewed frontend and backend pair. Validate their canonical paths and build, preserve the old marker, pin the intended frontend and change only the connection paths under a rollback procedure. Stage the candidate configuration privately and replace it atomically only if the original is unchanged. Exercise interruption between the marker and configuration steps. Leave the affected provider unavailable until the pair is consistent. Keep the database, credentials, objects and grants unchanged. Prevent a second checkout from silently taking over.
- [ ] Restart the paired launcher with the approved profiles and check **Student** and **Teacher** separately. Check account, Classroom, File and quota independently at the first authorized read. A local diagnostic can name the failed dependency. The product should offer one useful action without showing technical paths.

**Pass when** both portals reopen their own authorized File views after a cold restart, usage agrees with the service, existing records remain intact and a mismatched checkout cannot route a local write elsewhere. If checks fail, stop the new writer, restore the prior binding and pins, restart the prior portal configuration and report any remaining outage. Preserve both the original store and verified snapshot. Never initialize a replacement store, restore over active data or change schema automatically.

### A2 · Prove that File keeps the user’s work

- [ ] Exercise a new folder and a small original worksheet using approved test materials. Open it from File, search and reopen it, download it, then compare the bytes. Check both accounts’ storage totals against the server before and after each operation.
- [ ] Interrupt an upload, reload and resume from the confirmed offset. Retry a lost completion response. Confirm one file, one charge to quota and no broken preview. Cancellation, a full quota and a rejected file each have a distinct next step.
- [ ] Check rename, move, trash and restore using disposable records. Restore a previous version after another editor has changed the file. Protect unsaved edits and require a fresh review of the newer version. Never destroy a real file for this test.
- [ ] Verify Home storage, Connect → File and the assignment picker agree on availability. Check all existing Connect destinations for entry and return. Reopen a saved document and verify the correct item survives navigation. Record unrelated editor gaps for C. Treat lost work, wrong-account access or a blocked classroom step as blockers now.

**Pass when** no interrupted action duplicates work, a failed read never appears as an empty library or zero usage, and both accounts can recover their own work. Use trusted test files only. This local service has no malware scanner. Keep the existing app storage preference unchanged. An absent computer-app marker provides no authority to upgrade that installation.

### A3 · Carry the right material from preparation to class

- [ ] During the planned window, create one restricted class under the test teacher. Use the class code to enroll only the dedicated test student. Verify the roster before publication. Send no external invitation.
- [ ] From Teacher Home, save and resume a test lesson, check the source, preview it, choose the new test class and create one assignment with one optional rehearsal question. Cancel the publication once. Confirm the student sees nothing and the draft survives.
- [ ] Use a teacher-owned, reviewed text copy for the local exercise. Follow the current TXT, Markdown or CSV limit of 12,000 bytes. Show what will be copied and the class-facing label before confirmation. Changing the source between selection and confirmation requires another review.
- [ ] Keep an original link, a published copy and a live document visibly distinct. A copy contains only the approved excerpt. Linking an original grants no new file permission. A live document requires an eligible provider, account and current assignment. Preserve every existing path that qualifies.
- [ ] Publish to the selected test class. Check the audience and time before confirmation. Verify a single version on Teacher and Student after refresh. In isolation, also exercise a scheduled publication across midnight, a stale source, a blocked attachment and a copied class without inherited live access.

**Pass when** the learner sees exactly what was published, the source owner keeps control of the original, and Back restores the correct class. A revoked original loses access on the next authorized read. A separately published text copy follows its own class permissions.

### A4 · Finish the submission, revision and grading cycle

1. **Student.** Open the exact assignment from Home. Begin a response, leave, reopen and compare text, step and cursor. Check that the teacher cannot read the draft. Review and submit once.
2. **Teacher.** Open the matching item from the review queue. Check the submitted version and save a private comment. The student still sees only the submission. Confirm **Return for revision** with feedback and no released grade.
3. **Student.** Reopen directly into the returned work, compare the first answer, revise and submit. Confirm that both attempts survive and the earlier feedback remains with the earlier response.
4. **Teacher.** Open the new attempt, review the rubric and confirm the learner, task, feedback and score. Release once. Check Gradebook, its detail link, the queue and the learner view against the same released record.
5. **Both.** Refresh, navigate Back and reopen from Home or Classes. Check a competing tab, double submit, stale grade, session expiry and a dropped response with in-process fixtures. Retry the same unchanged command with its original identity. Re-read the current version before confirming success. Require a fresh decision if anything changed.

**Pass when** two submitted attempts and their own review decisions are preserved, only one final grade is released, the private review never leaks, and the teacher never grades a different attempt by accident. Verify that an unrelated learner and a removed class member cannot use a saved link to recover protected work.

### A5 · Make the next action honest

| Condition | Student experience | Teacher experience |
| --- | --- | --- |
| Revision requested | Feedback and **Revise answer** first. Private study remains secondary. | Returned work stays distinguishable from an item awaiting review. |
| Grade released with rehearsal | Open the exact assignment’s reviewed exercise. Show a checked explanation only after the student answers. | The class grade stays fixed. No access to private practice. |
| Grade released without rehearsal | Open the matching answer and feedback together. Offer a private question as a secondary action. | The teacher can prepare another task without seeing private drafts. |
| Study availability unknown or changed | Offer a neutral review action. Show a retry on failure. Never present an earlier version as current. | Keep historical evidence separate from the current decision. |
| No reviews pending | No new student task is implied. | Say it once. Offer the class result if one exists or preparation if there is no work to review. |

- [ ] On 5197, after the revised submission has been graded, open the private rehearsal for the original assignment. Show **Only you** and **Check answer**. Never offer a class submission from this exercise. Save a private test question, check the answer and reopen the same exercise after restart 2.
- [ ] On 5198, compare the teacher’s review queue, Gradebook, Insights and in-app notices immediately before practice, after practice and after restart 2. The two submitted attempts, their reviews and the one final grade must remain unchanged. No new task, notification, completion indicator or practice detail may appear.
- [ ] Use the [Classroom contract tests](../../../backend/tests/contracts/classroom/classroom.test.mjs) to identify the access rules. Cover the private practice and no-rehearsal cases with in-process fixtures. Check teacher and peer denial, learner resumption and unchanged submission revision. Verify server authorization separately and record any untested access boundary. Never publish a second assignment in the test class.
- [ ] Keep **Review feedback** on Home. Use the [existing Classroom loader](../../../frontend/src/services/classroomClient.js) and authenticated study response. A submitted response alone does not tell us whether rehearsal exists. Until the learner opens study, use **Review my work** for a graded task with unknown availability. Recheck class, learner, assignment, submission and version before displaying the matching action. For a confirmed empty set, show the answer comparison open and omit a disabled rehearsal control. Preserve the private draft when changing views.
- [ ] Keep the general Practice queue tied to confirmed due work. No generated question, fabricated due date, automatic mastery score or inference from private study. Personalization and longer-term learning evidence belong to B.

**Pass when** the learner can compare or practise against the right assignment, the exercise survives restart 2 and no trace of private practice reaches the teacher. The class contains exactly one assignment and one grade.

## How we will judge the experience

Use [Visionary’s design brief](VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md) and [section hierarchy](SECTION_HIERARCHY.md) for every changed surface. Compare the teacher’s choices with Apple Schoolwork’s [assignment review](https://support.apple.com/en-in/guide/schoolwork-teacher/phxcf173f02d/ios) and [revision workflow](https://support.apple.com/en-in/guide/schoolwork-teacher/phxe931b6269/ios). Use the [student guide](https://support.apple.com/guide/schoolwork-student/welcome/ios) to review how a learner recognizes returned work. The following are Visionary’s acceptance tests.

### Ask these questions on every screen

| Imagine using it | What earns a pass |
| --- | --- |
| “I just arrived. What do I do?” | In five seconds a student or teacher can identify the task, the next action and who can see the work. Verify with a person before claiming comprehension. |
| “What if I remove this control?” | Remove repetition when it adds no decision. Keep a visible route to every necessary action, including cancel and recovery. The consequence of sharing, submitting or grading stays visible. |
| “What if I tap twice or lose signal?” | Give immediate, restrained feedback where the action happened. Distinguish saving, saved, offline, checking, failed and denied. Preserve eligible input and show one safe recovery action. |
| “What if I go back or return tomorrow?” | Reopen the last confirmed record, step, filter and relevant position. Back never publishes, submits or abandons a pending edit silently. |
| “What if I change accounts?” | Clear protected content, previews and selections before showing the next workspace. Check access again before reading or writing. |
| “What if I use one hand, a keyboard or a screen reader?” | Keep focus visible and ordered, give controls names, announce state changes once and keep the primary action reachable without gestures or hover. |

### Review each screen family independently

- **Hierarchy.** One page title, one clear next decision, short verbs and secondary detail on demand. Reuse the shared type, spacing, icons, controls and motion. Keep 12–16 px from headings to content, 32–56 px between normal-density groups and at least 44 × 44 CSS px for standalone targets. Keep the existing compact-density rules.
- **Adaptation.** Match before and after at 320, 390, 768, 1024 and 1440 CSS px. Also check short 375 × 667 screens, intermediate breakpoints, rotation, keyboard open, desktop zoom and 200% text. Preserve readable content without page-wide horizontal scrolling.
- **Access.** Check English, Hindi and Bengali with long labels, mixed scripts and local dates. Inspect light, dark, increased contrast and reduced motion. Complete the flow by keyboard and with a screen reader. Keep unavailable manual or physical-device evidence explicitly open.
- **Evidence.** For Home, File, the material picker, assignments, revision, private study, review and Gradebook, capture the same state before and after. Review the first viewport, a scrolled view, a narrow view and the hardest recovery state. Score each against the existing 20 checks. Require at least 18 verified checks per family. Any lost work, wrong disclosure, incorrect grade, hidden essential action, blocked focus or clipped essential text fails regardless of score.

## A6 · Prove the local result

**Local test boundary.** Use trusted synthetic content. Only the dedicated profiles may write to the selected computer store or the private development server during the test. The original file stays local. Only the reviewed text copy goes into the class material. The server may retain the test class, enrollment, assignment, submissions, review decisions, private study and in-app events. Respect their separate access rules. No external invitations, real grades or automatic deletion. Run withdrawal, corruption, clock shifts, forced disconnects and other negative tests with synthetic in-process fixtures. Never interrupt the shared service for these tests.

### Where to work and what to test

All paths below start at `visionary-app/`. These are owners to inspect, not a mandate to edit every file. Work through the existing React and Vite client, Node development bridge and NestJS and PostgreSQL services. Keep identity, membership, publication and grades server-owned.

| Area | Existing owners | First evidence to collect |
| --- | --- | --- |
| Readiness and recovery | [Launcher](../../../frontend/scripts/worktree-dev.mjs), [File bridge](../../../frontend/scripts/worktree-file-service.mjs), [computer binding](../../../backend/scripts/computer-file-database.mjs), [backup](../../../backend/scripts/computer-file-backup.mjs), [operator guide](../../../backend/scripts/LOCAL_FILES.md) | Reproduce the two broken paths, a good path, an incomplete installation and rollback. Extend `worktree-file-service.test.mjs` with a stale-checkout case. Review restore evidence and test archive validation offline. |
| File and attachments | [File page](../../../frontend/src/pages/dashboard/WorkspaceFiles.jsx), [storage scope](../../../frontend/src/lib/fileStorageScope.js), [picker](../../../frontend/src/components/dashboard/AssignmentFilePicker.jsx), [materials](../../../frontend/src/services/assignmentMaterials.js) | Verify provider, owner, quota, retry, reviewed-copy integrity and revoked access. Include a source changed during confirmation and a wrong-account retry. |
| Submission and return | [Classwork panels](../../../frontend/src/components/dashboard/ClassroomWorkPanels.jsx), [draft handling](../../../frontend/src/hooks/useClassroomDraft.js), [classwork service](../../../backend/upstream/backend/src/classroom/classwork.service.ts) | Lose a reply after commit, replay once and compare the saved revision. From another tab attempt to release stale feedback. No duplicate attempt, false success or overwritten work. |
| Feedback and results | [Review matching](../../../frontend/src/services/classroomAssessment.js), [private study](../../../frontend/src/components/dashboard/ClassroomStudyPanel.jsx), [study service](../../../backend/upstream/backend/src/classroom/classwork-study.service.ts), [Insights](../../../frontend/src/components/dashboard/TeacherInsights.jsx), [Gradebook](../../../frontend/src/components/dashboard/ClassroomGradebook.jsx) | Test with and without rehearsal, a changed version, a late response for an earlier student, zero reviews and a missing grade. Show no private text or unreleased answers. |

### Verification order

1. **Focused tests.** Review each test and its helpers for new listeners or writes before running it from `frontend/`. The two commands below record the baseline groups. Run only compatible files. Require a zero exit code, no unexpected skips and a meaningful assertion for every repaired failure. Add tests for new behavior.
2. **Integration cases.** Use [File recovery](../../../backend/tests/local-files/local-file-recovery.mjs), [File operations](../../../backend/tests/local-files/local-files.test.mjs), [Classroom contracts](../../../backend/tests/contracts/classroom/classroom.test.mjs), [attachments](../../../frontend/scripts/qa-classroom-file.mjs) and [classwork](../../../frontend/scripts/qa-classroom-classwork.mjs) as references only. These scripts rely on additional listeners, disposable services or a different login environment. Do not run them or redirect them to the live portals. Reproduce the applicable cases in process. Mark any missing real integration evidence explicitly.
3. **Whole product.** Review `npm run check` and backend suites before use. Run the compatible build, type, lint, import, translation, contract and provenance checks without serving a preview. If a suite would bind another port, select safe checks individually and record the remaining gap. Inspect the proposed diff. Verify entry and return for Learn, Ask drafts, 3D exploration, Build and other Connect destinations through the two role portals. Cover other roles with in-process tests only.
4. **Actual product.** Once A1 is safe, run the single maintenance session above on Student 5197 and Teacher 5198. Verify the authorized file, submission history, feedback, grade and private study after restart 2. Keep in-process results separate from the two-portal evidence.
5. **Independent review.** Record the exact reviewed revision, relevant actions, environment, results, rollback evidence and open limits in a [review receipt](../../architecture/delivery/TASK_REVIEW_TEMPLATE.md). Require independent review and integration checks before accepting a change into dev. Recheck the accepted tree within the same two-port rule. A changed candidate requires fresh evidence. Never silently add a restart to the live session.

```powershell
node --test tests/worktree-cloud.test.mjs tests/worktree-file-service.test.mjs tests/file-storage-scope.test.mjs tests/file-transfers.test.mjs tests/file-picker-sources.test.mjs tests/assignment-files.test.mjs
node --test tests/classwork-submit-boundary.test.mjs tests/classwork-review-commit.test.mjs tests/classroom-feedback.test.mjs tests/classroom-feedback-journey.test.mjs tests/classwork-practice-boundary.test.mjs tests/teaching-overview.test.mjs
```

### Stop conditions

Stop before any action that could open an additional port. Pause immediately for a missing or unverifiable backup, a storage provider change without consent, unintended access, an incorrect recipient or grade, an unconfirmed write that cannot be reconciled, lost work or an incompatible client and server pair. Keep the failing evidence private and preserve the last verified state. Roll back the scoped code or connection change separately. Reverting code cannot cancel a published assignment or grade.

### What A can establish

Record each row as **verified**, **failed** or **not exercised**, with a date, revision and evidence. No row is verified by this document.

- [ ] Both paired restarts and the full class exercise took place in one maintenance session. File access and usage match the intended store for each test account.
- [ ] Upload recovery, rollback and access isolation pass. The receipt distinguishes recovery evidence, in-process checks and actions verified on the two portals. A missing required check keeps A open.
- [ ] Only the two dedicated accounts participated in the new class. One assignment has two submitted attempts, a return and one final grade. No existing account, class or grade was used for test writes.
- [ ] The student can resume the private follow-up after restart 2. The teacher sees no practice signal. The isolated no-rehearsal case opens the correct answer comparison.
- [ ] Each affected screen family clears the design checks and every critical failure is resolved.
- [ ] Independent review confirms the exact changes and identifies remaining limits.

Use [KAN-94](https://visionary-team.atlassian.net/browse/KAN-94) and [KAN-95](https://visionary-team.atlassian.net/browse/KAN-95) for related publication and submission work. Both were in Testing at planning time. [KAN-118](https://visionary-team.atlassian.net/browse/KAN-118) covers broader hosted acceptance and remains open. [KAN-157](https://visionary-team.atlassian.net/browse/KAN-157) covers controlled learning outcomes. Neither can be closed by two local sessions. No Jira change is part of planning.

**Later milestone.** Prove the matched hosted client and server, private object storage and inspection, independent devices and networks, revocation, backup recovery and operational rollback. A local computer store cannot establish cross-device storage. Separate-device testing and any deployment require their own decision. B will take up a second, teacher-visible assignment with a new, explicit submission. Earlier private activity stays private. C follows B.
