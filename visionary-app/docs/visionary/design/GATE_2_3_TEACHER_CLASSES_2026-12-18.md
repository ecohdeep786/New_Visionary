# Gate 2.3 · Teacher Classes, assignments, review and gradebook · 18 December 2026

## Scope and account state

[Prepare and drafts](./GATE_2_2_TEACHER_PREPARE_2026-12-18.md) precedes [§13.3 of the engineering prompt](./VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md). The signed-in worktree on `codex/visionary-live-product` already contained edits in the classroom and shared owners. I reviewed those changes, existing artifacts, the classroom and assignment clients, the classroom styling, and the role and service tests. The [verification record](http://teacher.localhost:5198/artifacts/premium-gate-2-3-20261218/verification.json) preserves the comparison hashes and command results. The public entry page, production and ML remained unchanged.

In the [live 5198 classroom directory](http://teacher.localhost:5198/dashboard/classes), the staging account owned Class 12 · Electrostatics with one approved test learner. The student had a private draft for Electric fields at the midpoint. I checked all five sections. Gradebook and Review correctly had no submissions. The Class library opened, the Roster exposed the existing membership actions, and Assignments opened published version 1, due 23 December 2026. Publish was disabled for that unchanged version. Back opened the assignment list. No membership, release or grade changed on shared Cloud Run staging.

The comparative work used the application API, temporary PostgreSQL, Firebase emulators and signed-in teacher accounts. One had no classes. The other had two classes, one empty and one with four assignments including a long title, one enrolled test learner and three submitted responses. I approved that learner through the existing command. Evidence masks the join code.

## Reference basis

I reviewed Apple's [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables), [Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars), [Pop-up buttons](https://developer.apple.com/design/human-interface-guidelines/pop-up-buttons), [Disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls) and [Review assignment work in Schoolwork](https://support.apple.com/en-ca/guide/schoolwork-teacher/phxcf173f02d/ios). The four HIG text records of 7,498, 9,089, 2,446 and 2,848 characters, manifests and phone and desktop captures after 60-second waits are in `frontend/artifacts/premium-gate-2-3-20261218/references`. I compared [Google Classroom grading](https://support.google.com/edu/classroom/answer/6020294?hl=en) and the specification’s Material guidance on adaptive layouts, collections, controls and status. The documented principles support legibility, accessible destinations and clear handling of a submitted item. The wrapping section strip and the choice to show a single response at once follow Visionary’s own layout and permission constraints. Class evidence is confined to permitted submissions.

## Composition and §9.8 audit

A horizontally scrolling collection of five teacher links cut off Gradebook and hid Roster and Library. A dropdown would place changing sections behind an extra step. I chose the existing student classroom navigation pattern with native links that wrap as needed. On an individual assignment or response the section links give way to one contextual Back link and one refresh action. The class name supplies context. Switch class appears only when another option exists. Teacher assignment and submission links use their entire row. The class name and subject identify each record without a redundant initial or a promotional subtitle.

- Class creation follows the class list. New assignment follows actual assignments. A separate divider and aligned fields distinguish the form from existing work. Publication text separates private drafts, live versions and later edits. The assignment editor keeps the question order, source, optional rehearsal, deadline, score and rubric controls.
- The queue identifies the assignment, person, date and saved review state. Opening a submission gives the learner’s answer the quiet surface. Feedback and points follow, with the score limit visible next to the input. Grade and return retain distinct confirmation dialogs with Cancel focused first.
- The gradebook uses a single semantic table. At narrow container widths the same headers, names, assignment links, status and score reflow into rows without an inner horizontal scroll. Column and row associations survive. The learner’s name accompanies the accessible assignment link. An unreleased grade has a spoken description.
- Shared 20px phone margins, 16px row padding, 4px metadata spacing, a 4px control inset with 20px outer and 16px inner radii, and 24–32px section gaps give the reading edge a predictable rhythm. At desktop width the form and reading measure remain centered. Self-hosted Google Sans Flex / Google Sans, tabular dates and points, 1.75-stroke nonshrinking icons, D1 180ms color and disclosure feedback, and reduced-motion behavior remain in the shared owners. No search bar or new CSS layer.

## §11 · Universal page contract

| Question | Decision |
| --- | --- |
| 1. Intent | What needs action, and what did this learner submit? |
| 2. Object | A teacher-owned class, assignment version, submission revision or saved review. |
| 3. Action | Open the assignment or response. Save feedback before an explicit return or release. |
| 4. Context | Class and subject, approved learners, task version and date, authorized learner and score limit. |
| 5. Anchor | The assignment title, real learner identity and submitted answer. |
| 6. Uniqueness | One main-area destination per class or assignment. In detail there is one path back to the source. |
| 7. Containers | Native rows and dividers for lists, a quiet answer area, inline editing, and a table where comparisons matter. |
| 8. Authority | Membership, classroom details, roster, assignments, published material, review queue, gradebook preference and submission history. No client-inferred mastery. |
| 9. Permissions | Existing account and workspace guards. Submitted responses only. Drafts and published versions have separate read paths. |
| 10. Loading | Opening classroom and status messages precede the first confirmed read. |
| 11. Offline | Confirmed classroom data remains readable, writes pause, and reconnect checks the current membership. |
| 12. Failure | Retry for recoverable failures, safe request reference when returned, back to classes for unavailable records. |
| 13. Empty | Create a class, start an assignment, or read a specific empty state for the active queue, grade filter or library. |
| 14. Responsive order | Back and refresh, class name and context, sections, then rows and creation. A selected submission starts with the work and leads to feedback. |
| 15. Accessibility | Native links, visible focus, grouped filters, one h1, explicit labels and score range, table header associations, named dialogs and keyboard dismissal. |
| 16. Language | Saved English, Hindi and Bengali settings. Native names and work titles wrap. The account’s text remains unchanged. |
| 17. Routes | Class, tab, assignment, submission, step, queue filters, learner and gradebook filters remain scoped to the exact record. |
| 18. Return | Back restores the current queue or gradebook. An unchanged assignment cannot be republished. Saved feedback stays private until the teacher confirms release. |

## §§19 and 20 · Like-for-like evidence

[Compare the 754 pairs](http://teacher.localhost:5198/artifacts/premium-gate-2-3-20261218/review.html) · [Service journeys](http://teacher.localhost:5198/artifacts/premium-gate-2-3-20261218/service.html) · [Measurements](http://teacher.localhost:5198/artifacts/premium-gate-2-3-20261218/paired-results.json)

The paired files under `frontend/artifacts/premium-gate-2-3-20261218/before` and `confirmed` use the same account, workspace, routes, dimensions and server data digests. The matrix includes first use, directory, empty and populated class, review queue, an individual submission, gradebook, unpublished and published assignment editor, roster and library. Each state covers all five widths, English, Hindi and Bengali, light and dark mode, 100% and 200% text, keyboard focus and forced colors. Six longer views include the lower controls. There is a separate zoom suite. The measurements below use the English classroom with a long name. They show the top edge of each item in CSS pixels.

| Width | Text left | Measure | First assignment | Queue row | Submission | Feedback field | Grade link | Assignment field |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 320 | 20 | 274 | 667 → 428 | 829 → 655 | 959 → 431 | 1259 → 685 | 1070 → 771 | 588 → 420 |
| 390 | 20 | 344 | 541 → 428 | 703 → 655 | 801 → 404 | 1075 → 632 | 890 → 771 | 532 → 396 |
| 768 | 128 | 590 | 511 → 386 | 617 → 549 | 674 → 361 | 910 → 577 | 754 → 585 | 470 → 345 |
| 1024 | 159 | 784 | 481 → 352 | 583 → 515 | 649 → 361 | 899 → 579 | 724 → 553 | 475 → 345 |
| 1440 | 449 | 760 | 425 → 360 | 523 → 523 | 596 → 369 | 856 → 587 | 668 → 561 | 486 → 353 |

### Separate rendered review

The staging 320px screen initially had a 32px learner link and horizontal section links extending to x=516. It now uses five 44px-high section links within x=24–290. The staging assignment moved from y=606 to 372 and its creation field from 854 to 592. It has a shorter class name and only one real assignment, so those numbers differ from the test matrix. I inspected the wide and narrow directories, class, review, assignment, gradebook and roster screens against the original renders. The original gradebook could display a title one or two letters per line. The compact layout now shows the full title above the result.

An initial dark render needed a distinct selected section, and the initials used insufficient contrast in the roster and gradebook. I changed those owner rules and repeated the measurements. The measured initial sets included 578 views with overflowing elements, 468 with controls extending past the viewport and 424 with targets under 44px. The final matrix detected none of these, no duplicate destinations in main, no shell overlap and one h1 in each view. Minimum sampled text contrast is 4.697 to 1 in light and 5.643 to 1 in dark, excluding forced colors and disabled controls.

## §§22–24 · Verification and limits

- The first `npm run check` caught a regression in `profile-photo.test.mjs`. Removing the queue avatar had dropped the learner photo contract. I restored AvatarFace beside the learner name, kept the score and roster initials readable, and corrected the nested check heading. The final suite includes all five photo tests. It ran after those edits, as did the `confirmed` capture set and the service checks. Earlier exploratory and pre-correction renders remain separate.
- The final 265 focused and 63 shared tests passed. The root `npm run check` passed in 369.2 seconds, including frontend `npm run lint`, `npm run typecheck`, `npm run test` with 1,029 passing tests and `npm run build`. The scoped whitespace check passed. The local development server emitted its server rendering useLayoutEffect warning. No page errors were recorded in the final comparisons or service flows.
- Frontend `qa:fonts`, `qa:navigation`, `qa:motion`, `qa:taps`, `qa:design`, `qa:reduced-motion`, `qa:zoom`, `qa:i18n`, `qa:continuity`, `qa:role-e2e`, `qa:route-sweep`, `qa:journeys`, `qa:settings` and `qa:curriculum` passed. The final curriculum run had 51 steps with zero page errors. The additional teacher design run confirmed 81 samples.
- I checked 48 service assertions and 28 rendered states in `routes`, `recovery`, `publishing`, `grading` and `cross`. These include selecting another class, keyboard queue and gradebook navigation, exact filter restoration, cancelling removal, empty and pending reads, 404 for a different teacher, 404 for the learner requesting the gradebook, offline and failed refresh with confirmed rows retained and writes paused, and successful reconnect. A separate isolated empty class received one published assignment. Invalid criterion totals blocked publishing. Cancelling kept the assignment private. Only a confirmed version retained the date, rubric and checks. A later change remained private.
- In the isolated populated class the teacher saved private feedback and 8 of 10 points. An out-of-range score blocked saving, and cancelling release kept the grade private. After confirmation the learner saw the exact feedback and grade, the saved Submitted filter became empty, and the Graded filter found the release. A second submission returned with feedback for revision and no score. The third remained in the queue. On shared staging the live 5197 learner instead saw the unchanged saved draft of the same published assignment seen on 5198. No private student question, answer draft or review was exposed on staging.
- The in-app browser displayed both sides of the classroom and gradebook comparisons, the 754-option menu and all 28 service images. One original image needed a second load during concurrent checks. The same file resolved at its correct dimensions on a fresh selection. The repeated matrix ran in headless Chromium. Four completed earlier curriculum runs had their disposable compiled web outputs moved into local QA scratch to keep generated bundles out of the development watcher. Reports, source and images stayed in place.
- The live staging class has no submitted work. Grades, returns, queued answers and writes were verified only in the isolated application environment. No physical-device or spoken screen reader pass, Google-provider login, live inference, production release or migration was performed for this section.

## Decision

**Pass for Teacher Classes within those boundaries.** Gate 2.4, Learners and Insights, follows. The remaining role gates and cross-product verification still need separate closeout.
