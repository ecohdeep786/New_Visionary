# Phase A · From a teacher’s file to a student’s revision

**Product design and delivery plan · 27 December 2026 · For review before implementation**

**The goal.** A teacher can put a worksheet in front of the right class. A student can come back tomorrow, finish an answer, receive feedback and improve it. Both people can tell which version the teacher marked, and neither has to wonder whether their work survived.

**Decision on scope.** Finish the local experience on [Student 5197](http://student.localhost:5197/dashboard/home) and [Teacher 5198](http://teacher.localhost:5198/dashboard/home) first. A later milestone covers hosted testing on separate devices. The product sequence stays **A · reliability and classwork → B · learning intelligence → C · the wider workspace**. A successful local run supports a development decision only.

## Boundaries to confirm before work starts

**Test accounts.** I propose dedicated adult test accounts in separate browser profiles and a new, restricted test class. Leave the current accounts and open drafts alone. The [File identity service](../../../backend/scripts/local-files.identity.mjs) can create or refresh a local account even on a read. Keep prior sessions from making background requests during the switch. If that cannot be guaranteed, pause the switch. The two portals use a private development server for real class records. Test submissions, feedback and grades can persist there. Confirm the accounts and permitted test writes before starting the exchange. Never invite real people, change an existing class or issue a real grade.

**Follow-up.** I propose a short teacher-authored second assignment in A, using the current publication and submission tools. Only an explicit submission becomes visible to the teacher. If practice should remain exclusively private in A, defer this extra assignment and its evidence to B.

**Local recovery.** Plan for two paired restarts. The first follows the verified backup and switch. The second checks whether the new work survives after grading. Confirm timing after the disposable rehearsal. Before each pause, save work, finish transfers, verify pending commands and stop writers on both ports. If user sessions cannot be interrupted, defer the switch while retaining the rest of the evidence. A planning decision grants no permission to reset a store, modify a real classroom or deploy software.

**How to read this plan.** A0–A1 protect the installation. A2–A3 prove that materials reach the right class. A4–A5 cover revision and follow-up. A6 records the evidence. All boxes describe future work.

## What we know today

| Observed on the current build | Consequence for A |
| --- | --- |
| Both roles opened signed-in Home. Both readiness endpoints returned success. File still reported unavailable after retry and Home could not show storage usage. | Test the exact operation in each role. A green server check cannot stand in for opening a file. |
| The computer’s saved frontend points at an older checkout. Its configured product folder lacks the File service and backup script. The running checkout has no local storage marker or compiled File backend. | Repair the connection to the existing store only after proving it can be recovered. There is no evidence yet about the integrity of the contents. |
| The reviewed assignment opened the correct teacher feedback and submission. It had no rehearsal questions. “Practice this feedback” opened a private question field with rehearsal disabled. The general Practice queue had no work due. | Make the action match the available task. Keep class feedback attached to its exact submission. A learner should never need to search another chapter to act on it. |
| The teacher could see a released result in Gradebook. Insights repeated the empty review count. | Show the next decision once. Preserve the direct route from a result to the submitted work. A grade alone says nothing about later independent understanding. |

The local build at `7997702b1` and the accepted development merge `dda51dfc5` had identical Git trees when checked. [The previous review](../../architecture/reviews/PRODUCT_JOURNEY_REPAIRS_2026-12-27.md) documents the existing protections. I ran the two focused test groups in A6 on the unchanged local build with Node 26.14.0. All 42 File and routing checks and all 34 Classroom and feedback checks passed, with no skips. These tests exercise isolated cases. They cannot prove the computer store opens or that a new grading exchange works.

## Approaches

The chosen priority is to finish the File and Classroom journey before expanding learning intelligence or the app family. I recommend **repairing the existing connection with a reusable safety check**.

| Approach | Benefit | Cost or risk |
| --- | --- | --- |
| Edit the two paths once | Shortest apparent fix | Leaves the next checkout vulnerable to the same failure. A path change alone proves neither compatibility nor recoverability. |
| Reconnect the verified store and check each service at startup | Protects existing work, preserves local use and makes a future mismatch diagnosable | Requires a recovery rehearsal and a controlled restart. This is the proposed route. |
| Move to hosted storage first | Could support access across computers | Requires separate storage, scanning, access and deployment decisions. Defer to hosted acceptance. |

Keep Visionary’s current account model, app destinations, Google Sans typography, live lessons and **Learn → Ask → Practice → Build** journey. No new home dashboard, account migration, automatic storage switch, AI model, curriculum rewrite, real-user outreach, payment change or production release belongs in A.

## The product test

Use a purpose-made, non-identifying physics example. A teacher attaches a worksheet asking how two equal charges affect the field at the midpoint. The first response omits the directions. The teacher requests a revision. The student corrects the explanation and resubmits. The teacher reviews the new response and releases a grade. The student can still find the earlier response and its feedback.

A second question changes one charge’s sign. The student must explain what changes. This distinguishes a student who corrected an answer from one who can apply the idea again. A teacher can judge only work the student deliberately submits. A private question, a rehearsal answer or a saved view of a 3D model never becomes class evidence.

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

- [ ] Record the exact client, server revision if available, storage provider, tool versions and signed-in roles. Check that the candidate implements the same submission, publication and restore contracts on both sides. A branch name or readiness response cannot prove version compatibility.
- [ ] Keep the original worktree, uncommitted edits, active sessions and existing grades intact. Record only the presence and compatibility of private configuration. Keep credentials, private text, original file names and student records out of logs, screenshots and Git. Record the active launch options too. The last successful start used temporary longer waits for cloud authentication and a separately installed Classroom WebSocket dependency. Check the ordinary locked setup before relying on restart.
- [ ] Capture comparable before states on Home, File, the assignment, Private study, the review queue and Gradebook. Use test records for identifiable material. Record the action, result, width, theme and locale.
- [ ] Confirm task ownership and prerequisites against live Jira and the [execution receipts](../../architecture/tracking/task-executions.json). Reuse work under review through its existing owner. Start new engineering work from verified dev under the [branch workflow](../../architecture/BRANCH_WORKFLOW.md).

**Pass when** the File failure and the two feedback cases can be distinguished, each write has an approved test destination and the team can identify what to put back. Keep the normal product running while preparing the isolated tests.

### A1 · Recover File without risking existing work

- [ ] Recreate the two stale paths using a disposable installation. Include a missing backend build, missing or mismatched marker, wrong account, moved folder and interrupted switch. Confirm each unsafe case stops before any write or change of provider.
- [ ] Prepare a reviewed backend from the matching source with the locked dependencies. Verify both the File service and live Classroom dependency are present. Use Node 24 and PostgreSQL 16 for the reference checks. Keep the existing frontend and backend dependency sets separate.
- [ ] Rehearse a paired backup and recovery on disposable clusters. Verify permissions, original bytes, revisions, quota, incomplete uploads and failure on corruption. Then arrange a short pause for active writers, saving drafts first.
- [ ] Resolve the backup prerequisite **before** changing the active binding. The current backup command checks the configured product path. Use a verified recovery copy of the matching tools at that path only if it can be restored safely without overwriting anything. Match the exact recorded product root, verify its provenance, inspect compatibility and refuse junctions or unexpected contents. Otherwise stop for a separately reviewed recovery procedure. Never disable the path, identity, ownership or storage-marker checks.
- [ ] With writers stopped, verify the dedicated local cluster, schema, runtime owner, policies and object marker match. Check free space first. The backup is unencrypted, so restrict access to the local operator. Capture the database and objects together, verify the entire archive and keep its receipt and original configuration separately in protected local storage. Keep all private copies outside every checkout and web root. A partial archive blocks the switch.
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

- [ ] From Teacher Home, resume a private lesson, check the source, preview it, choose a class and create an assignment. Cancel once before publishing. Confirm the student sees nothing and the draft survives.
- [ ] Use a teacher-owned, reviewed text copy for the local exercise. Follow the current TXT, Markdown or CSV limit of 12,000 bytes. Show what will be copied and the class-facing label before confirmation. Changing the source between selection and confirmation requires another review.
- [ ] Keep an original link, a published copy and a live document visibly distinct. A copy contains only the approved excerpt. Linking an original grants no new file permission. A live document requires an eligible provider, account and current assignment. Preserve every existing path that qualifies.
- [ ] Publish to the selected test class. Check the audience and time before confirmation. Verify a single version on Teacher and Student after refresh. In isolation, also exercise a scheduled publication across midnight, a stale source, a blocked attachment and a copied class without inherited live access.

**Pass when** the learner sees exactly what was published, the source owner keeps control of the original, and Back restores the correct class. A revoked original loses access on the next authorized read. A separately published text copy follows its own class permissions.

### A4 · Finish the submission, revision and grading cycle

1. **Student.** Open the exact assignment from Home. Begin a response, leave, reopen and compare text, step and cursor. Check that the teacher cannot read the draft. Review and submit once.
2. **Teacher.** Open the matching item from the review queue. Check the submitted version and save a private comment. The student still sees only the submission. Confirm **Return for revision** with feedback and no released grade.
3. **Student.** Reopen directly into the returned work, compare the first answer, revise and submit. Confirm that both attempts survive and the earlier feedback remains with the earlier response.
4. **Teacher.** Open the new attempt, review the rubric and confirm the learner, task, feedback and score. Release once. Check Gradebook, its detail link, the queue and the learner view against the same released record.
5. **Both.** Refresh, navigate Back and reopen from Home or Classes. Check a competing tab, double submit, stale grade, session expiry and a dropped response in an isolated environment. Retry the same unchanged command with its original identity. Re-read the current version before confirming success. Require a fresh decision if anything changed.

**Pass when** two submitted attempts and their own review decisions are preserved, only one final grade is released, the private review never leaks, and the teacher never grades a different attempt by accident. Verify that an unrelated learner and a removed class member cannot use a saved link to recover protected work.

### A5 · Make the next action honest

| Condition | Student experience | Teacher experience |
| --- | --- | --- |
| Revision requested | Feedback and **Revise answer** first. Private study remains secondary. | Returned work stays distinguishable from an item awaiting review. |
| Grade released with rehearsal | Open the exact assignment’s reviewed exercise. Show a checked explanation only after the student answers. | The class grade stays fixed. No access to private practice. |
| Grade released without rehearsal | Open the matching answer and feedback together. Offer a private question as a secondary action. | The teacher can prepare another task without seeing private drafts. |
| Study availability unknown or changed | Offer a neutral review action. Show a retry on failure. Never present an earlier version as current. | Keep historical evidence separate from the current decision. |
| No reviews pending | No new student task is implied. | Say it once. Offer the class result if one exists or preparation if there is no work to review. |

- [ ] Use one teacher-authored follow-up on the same concept to check the complete flow with existing tools. A separate published assignment is the proposed way to collect a new answer. Preserve the first task’s grade and link the new result to its own submission.
- [ ] Keep **Review feedback** on Home. Use the [existing Classroom loader](../../../frontend/src/services/classroomClient.js) and authenticated study response. A submitted response alone does not tell us whether rehearsal exists. Until the learner opens study, use **Review my work** for a graded task with unknown availability. Recheck class, learner, assignment, submission and version before displaying the matching action. For a confirmed empty set, show the answer comparison open and omit a disabled rehearsal control. Preserve the private draft when changing views.
- [ ] Keep the general Practice queue tied to confirmed due work. No generated question, fabricated due date, automatic mastery score or inference from private study. Personalization and longer-term learning evidence belong to B.

**Pass when** each action describes its destination, no learner is sent to an unrelated lesson, and the teacher can inspect the actual follow-up submission without seeing private activity.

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

**Local test boundary.** Use approved, trusted fixtures. Keep files on the selected computer store. For the class attachment, only the text a teacher deliberately approves for publication goes into the assignment as a copy. The private development server may retain the test class, enrollment, publications, submissions, in-app events and grades. Confirm the permitted records and retention before writes. Do not send invitations or use external delivery. Run withdrawal, corruption, clock shifts, forced disconnects and unrestricted negative tests only in disposable environments.

### Where to work and what to test

All paths below start at `visionary-app/`. These are owners to inspect, not a mandate to edit every file. Work through the existing React and Vite client, Node development bridge and NestJS and PostgreSQL services. Keep identity, membership, publication and grades server-owned.

| Area | Existing owners | First evidence to collect |
| --- | --- | --- |
| Readiness and recovery | [Launcher](../../../frontend/scripts/worktree-dev.mjs), [File bridge](../../../frontend/scripts/worktree-file-service.mjs), [computer binding](../../../backend/scripts/computer-file-database.mjs), [backup](../../../backend/scripts/computer-file-backup.mjs), [operator guide](../../../backend/scripts/LOCAL_FILES.md) | Reproduce the two broken paths, a good path, an incomplete installation and rollback. Extend `worktree-file-service.test.mjs` with a stale-checkout case. Verify the backup exercise on disposable databases. |
| File and attachments | [File page](../../../frontend/src/pages/dashboard/WorkspaceFiles.jsx), [storage scope](../../../frontend/src/lib/fileStorageScope.js), [picker](../../../frontend/src/components/dashboard/AssignmentFilePicker.jsx), [materials](../../../frontend/src/services/assignmentMaterials.js) | Verify provider, owner, quota, retry, reviewed-copy integrity and revoked access. Include a source changed during confirmation and a wrong-account retry. |
| Submission and return | [Classwork panels](../../../frontend/src/components/dashboard/ClassroomWorkPanels.jsx), [draft handling](../../../frontend/src/hooks/useClassroomDraft.js), [classwork service](../../../backend/upstream/backend/src/classroom/classwork.service.ts) | Lose a reply after commit, replay once and compare the saved revision. From another tab attempt to release stale feedback. No duplicate attempt, false success or overwritten work. |
| Feedback and results | [Review matching](../../../frontend/src/services/classroomAssessment.js), [private study](../../../frontend/src/components/dashboard/ClassroomStudyPanel.jsx), [study service](../../../backend/upstream/backend/src/classroom/classwork-study.service.ts), [Insights](../../../frontend/src/components/dashboard/TeacherInsights.jsx), [Gradebook](../../../frontend/src/components/dashboard/ClassroomGradebook.jsx) | Test with and without rehearsal, a changed version, a late response for an earlier student, zero reviews and a missing grade. Show no private text or unreleased answers. |

### Verification order

1. **Focused tests.** From `frontend/`, run the commands below. Require a zero exit code, no unexpected skips and a meaningful assertion for every repaired failure. Add tests for any newly introduced behavior.
2. **Isolated integration.** Use the documented loopback-only PostgreSQL 16 and Firebase fixtures, separate restore cluster and temporary storage. Run [File recovery](../../../backend/tests/local-files/local-file-recovery.mjs), [File operations](../../../backend/tests/local-files/local-files.test.mjs) and [Classroom contracts](../../../backend/tests/contracts/classroom/classroom.test.mjs). Exercise [the attachment journey](../../../frontend/scripts/qa-classroom-file.mjs) and [the classwork journey](../../../frontend/scripts/qa-classroom-classwork.mjs) with their required disposable identities. Set the latter to its supported `http://localhost:5220` origin. Never direct these scripts at the user’s installation or the signed-in portals.
3. **Whole product.** Run `npm run check` from the product root. Run the relevant backend, integration and import checks for any changed contract. Verify a clean proposed diff, translations and source provenance. Ensure Learn, Ask drafts, 3D exploration, Build, other roles and the remaining Connect destinations retain their existing entry and return paths.
4. **Actual product.** Use both role-specific hostnames for the approved local scenario. Reopen after refresh and a paired restart. Verify more than HTTP success by reading the File result, the fixed submission, released feedback and authorized grade. Keep synthetic evidence and real-service evidence separate.
5. **Independent review.** Record the exact reviewed revision, relevant actions, environment, results, rollback evidence and open limits in a [review receipt](../../architecture/delivery/TASK_REVIEW_TEMPLATE.md). Require independent review and integration checks before accepting a change into dev. Recheck on the integrated tree.

```powershell
node --test tests/worktree-cloud.test.mjs tests/worktree-file-service.test.mjs tests/file-storage-scope.test.mjs tests/file-transfers.test.mjs tests/file-picker-sources.test.mjs tests/assignment-files.test.mjs
node --test tests/classwork-submit-boundary.test.mjs tests/classwork-review-commit.test.mjs tests/classroom-feedback.test.mjs tests/classroom-feedback-journey.test.mjs tests/classwork-practice-boundary.test.mjs tests/teaching-overview.test.mjs
```

### Stop conditions

Pause immediately for a missing or unverifiable backup, a storage provider change without consent, unintended access, an incorrect recipient or grade, an unconfirmed write that cannot be reconciled, lost work or an incompatible client and server pair. Keep the failing evidence private and preserve the last verified state. Roll back the scoped code or connection change separately. Reverting code cannot cancel a published assignment or grade.

### What A can establish

Record each row as **verified**, **failed** or **not exercised**, with a date, revision and evidence. No row is verified by this document.

- [ ] File access and usage match the intended store for both roles after restart.
- [ ] Upload recovery, rollback and access isolation pass in the appropriate environments.
- [ ] An authorized teacher and learner complete publication, submission, return, revision, release and readback on the agreed portals.
- [ ] The next action works with and without rehearsal. Private study stays private.
- [ ] Each affected screen family clears the design checks and every critical failure is resolved.
- [ ] Independent review confirms the exact changes and identifies remaining limits.

Use [KAN-94](https://visionary-team.atlassian.net/browse/KAN-94) and [KAN-95](https://visionary-team.atlassian.net/browse/KAN-95) for related publication and submission work. Both were in Testing at planning time. [KAN-118](https://visionary-team.atlassian.net/browse/KAN-118) covers broader hosted acceptance and remains open. [KAN-157](https://visionary-team.atlassian.net/browse/KAN-157) covers controlled learning outcomes. Neither can be closed by two local sessions. No Jira change is part of planning.

**Later milestone.** Prove the matched hosted client and server, private object storage and inspection, independent devices and networks, revocation, backup recovery and operational rollback. A local computer store cannot establish cross-device storage. Separate-device testing and any deployment require their own decision. Carry the verified teaching exchange into B, then use it to prioritize C.
