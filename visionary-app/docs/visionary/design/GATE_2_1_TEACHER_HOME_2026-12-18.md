# Gate 2.1 · Teacher Home · 18 December 2026

## Scope and account state

This is the first teacher section after [Student Progress](./GATE_1_9_STUDENT_PROGRESS_2026-12-18.md). The governing requirement is [§13.1 of the engineering specification](./VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md). I reviewed the existing local changes, artifacts, classroom client, server rules for continuity and the actual Home owners on branch `codex/visionary-live-product`. The six files are listed with before and after hashes in the [verification record](http://teacher.localhost:5198/artifacts/premium-gate-2-1-20261218/verification.json). The public page is unchanged. ML stayed off.

- [Teacher Home on 5198](http://teacher.localhost:5198/dashboard/home) used the worktree’s tagged Cloud Run staging revision, the teacher’s personal workspace and its Class 12 · Electrostatics classroom. At 320px I followed Electric fields at the midpoint to the published version and returned. I created a private lesson titled Superposition of electric fields. Home picked it up, Continue preparation reopened the identical lesson URL and saved title, and Back returned to Home. No new assignment was published or sent from this section.
- The before and after work on isolated teachers used the real application service, temporary PostgreSQL, Firebase emulators and UI sign-in. One teacher had no classes, one had two private lessons, one had a published assignment with no submissions and one had two classes, an unpublished assignment, a private lesson and three written submissions. These accounts are separate from shared development. The test teacher approved the test learner’s pending membership. The submissions belong only to that isolated exercise.

## Reference basis

I used Apple's [Layout](https://developer.apple.com/design/human-interface-guidelines/layout), [Typography](https://developer.apple.com/design/human-interface-guidelines/typography), [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables), [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) and [Review assignment work in Schoolwork](https://support.apple.com/en-ca/guide/schoolwork-teacher/phxcf173f02d/ios). Corrected desktop and phone captures after the 60-second wait and the four HIG guidance files are in `frontend/artifacts/premium-gate-2-1-20261218/references`. They contain 17,451, 27,461, 7,498 and 16,221 characters respectively. The comparison also draws on the specification’s Schoolwork, Classroom, Material list and [Google Classroom teacher keyboard](https://support.google.com/edu/classroom/answer/9849192?hl=en) research.

The guidance concerns reading order, alignment, scaled type and the connection between an assignment and its review. The rendered lists use repeated edges and short intervals inside each item. I applied those principles to Visionary’s saved work and preserved its type, palette and route structure.

## Composition and §§9.8 and 25

I compared a split next-task and classroom summary with a single task above the relevant lists. The split view reserved a second column for two counts even when nothing was waiting. At the narrowest width it pushed the first actual classroom off screen. I chose the single task. Its button sits to the right when the container can support both and follows the title at compact widths. The empty state gives one route to creating a class.

The generic teacher photograph, repeated class links, duplicated zero counts, empty assignment module, generic explanation disclosure and standalone Guide promotion are gone. The current assignment preparation and the current lesson draft are excluded from their respective lists. Submitted work opens the exact review. A class with reviews also offers the full class queue. Drafts belonging to the teacher remain a separate group. The existing Guide link is grouped with teaching tools. A teacher’s other saved activity can still be resumed outside the class sections.

The task uses the existing soft panel and raised dark surface. The same left edge carries the page title, group headings and rows. Task inset runs from 20 to 32px. Row padding is 12px, metadata has a 4px interval, and the section gap comes from the existing page grid. The layout retains self-hosted Google Sans Flex and Google Sans, 1.75 stroke shrink-protected icons, tabular dates and review counts, restrained 180ms D1 color feedback and reduced motion. There is no search bar or new stylesheet.

## §11 · Page contract

| Question | Answer |
| --- | --- |
| 1. Intent | What should I prepare or review next? |
| 2. Object | The saved teaching activity, exact pending submission, class, published version or private preparation. |
| 3. Action | Resume one real task. A new teacher can open the lesson drafts list. |
| 4. Context | Class and subject, publication status, due date and a positive review count where available. |
| 5. Anchor | The task title identifies the work. No generic portrait remains. |
| 6. Uniqueness | One main-area link per destination. The class queue, submission and preparation have distinct URLs. |
| 7. Containers | A soft lead surface groups the title with its action. Dividers separate adjacent records. Tools use one or two columns. |
| 8. Authority | The validated continuity response, class list, class detail, insights and existing private preparations service. Home uses the bounded first pages. All classes and Open lesson drafts lead to the complete lists. |
| 9. Permissions | Account, workspace, role and record guards stay in the clients and API. Lost access withholds protected records. No private learner question or submission body appears on Home. |
| 10. Loading | Checking classes and opening drafts have independent status messages. The class creation prompt requires a confirmed empty list. |
| 11. Offline | Confirmed classwork remains readable with a reconnection message. Reconnection reads the workspace again. |
| 12. Failure | Independent Retry controls, safe request reference when available, and clear denial without an invalid write. |
| 13. Empty | Starting a lesson and creating a class are the useful options. No fabricated assignments, scores or reviews. |
| 14. Responsive order | Task, real pending reviews, classes, assignments, remaining private drafts and teaching tools. Each group follows its reading order at compact widths. |
| 15. Keyboard and assistive technology | One h1, labeled sections, native lists and links, status and alert semantics, visible focus, keyboard entry and Back. |
| 16. Language | Saved English, Hindi and Bengali preferences. Server titles retain their original language and wrap. Dates and counts use the active locale. |
| 17. Routes | The original lesson query, assignment, preparation step, review tab and submission remain exact. Existing workspace switching stays in ContinueCard. |
| 18. Return | A saved lesson displaces the generic first step. Active review and publication status come from the latest confirmed service reads. |

## §§19 and 20 · Like-for-like evidence

[Compare Teacher Home](http://teacher.localhost:5198/artifacts/premium-gate-2-1-20261218/review.html) · [Review service states](http://teacher.localhost:5198/artifacts/premium-gate-2-1-20261218/service.html) · [Measurements](http://teacher.localhost:5198/artifacts/premium-gate-2-1-20261218/paired-results.json)

All files below are under `frontend/artifacts/premium-gate-2-1-20261218`. The comparison joins 148 published and review views from `before` and `final` with 148 draft and first-use views from `before-extra` and `after-extra`. The manifest identifies each pair by filename, saved activity, account, workspace, dimensions, interface language, actual theme and text size. Each of four teachers has 74 comparisons, including English, Hindi and Bengali, both themes, all five widths, normal and 200% text, lower-page captures, a forced-color view and a keyboard focus view. The narrow 200% reflow view and separate zoom script supplement these.

The following measurements are CSS pixels on the English published-assignment account. The first three columns describe alignment. The last three compare the original to the final screen.

| Width | Heading and class left | Task inset | First class top | Assignment top | Class link width × height |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 320 | 20 | 20 | 855 → 444 | 1141 → 576 | 180×20 → 274×72 |
| 390 | 20 | 20 | 809 → 393 | 1076 → 524 | 180×20 → 344×72 |
| 768 | 128 | 23 | 868 → 427 | 1140 → 563 | 180×20 → 590×72 |
| 1024 | 128 | 31 | 868 → 381 | 1140 → 516 | 180×20 → 846×72 |
| 1440 | 349 | 32 | 700 → 402 | 976 → 541 | 180×20 → 960×72 |

### Separate rendered review

On the initial in-app pass the All classes link sat lower than its heading, and in dark mode the task blended into the page. Removing the inherited bottom margin, matching row spacing, increasing the emphasis on the task title and using the raised dark surface corrected this. The wide tool list now balances across two columns. I inspected the 320px Hindi assignment, a Bengali review queue, the English private draft in dark mode, a 1440px classroom and the staging screen at 320 and 390. The long assignment wraps beside the chevron, while the class remains legible beneath. The shared Cloud screen measured 854 → 444px for the class and 1139 → 575px for the assignment at 320px. The small differences from the table reflect actual in-app and headless rendering.

Detected overflow fell from 48 to zero views and small targets from 118 to zero. All 296 initial views had a duplicate destination in main. No duplicate destinations, heading-count errors, icon defects, visible search controls, bottom-navigation overlap or lateral escapes remained in the final comparison. Minimum measured enabled text contrast rose from 4.27 to 4.697 in light and 5.156 to 5.643 in dark. Forced colors were examined separately.

## §§22–24 · Verification and limits

- 243 targeted tests and 63 shared tests passed. The final app-root `npm run check` passed in 194 seconds. Its frontend `npm run lint`, `npm run typecheck`, `npm run test` (1,029 passed) and `npm run build` all completed. The scoped whitespace check passed.
- Frontend `qa:fonts`, `qa:navigation`, `qa:motion`, `qa:taps`, `qa:design`, `qa:reduced-motion`, `qa:zoom`, `qa:i18n`, `qa:continuity`, `qa:role-e2e`, `qa:route-sweep`, `qa:journeys`, `qa:settings` and `qa:curriculum` passed. The curriculum run completed 51 steps with zero page errors. The design gate checked 82 student views and a separate run checked 81 teacher views.
- There are 25 extra service assertions and 18 rendered views under `service` and `recovery`. Keyboard entry reached the requested submission, the active class preparation and the earlier private lesson. A second teacher received an actual 404 when requesting a different teacher’s class list. A delayed initial response could not claim an empty list. The application retained the confirmed assignment offline. Class-list, private lesson and saved-activity requests were interrupted separately and restored from the API by keyboard retry. I checked the 296-option viewer, both rendered comparisons and all 18 service images in the app browser. The repeatable matrix used headless Chromium.
- The setup helper initially omitted version 1 on draft creation and attempted submission before membership approval. Both were rejected. The first offline check ran before a class load, so I split pending and previously confirmed cases. The comparison helper released a held request twice. For the two affected teachers I restarted the isolated comparison from the six backed-up sources and retook both sides after the list resolved. The retry test initially pressed a busy button, then located an alert message instead of its adjacent action. It now waits for an enabled control and uses the actual state container. The extra teacher design check first reached a disabled Build service and then a disabled Support service. I enabled the existing project and support case services only against the temporary PostgreSQL runtime and repeated the full test.
- The shared Cloud class has an unsubmitted learner draft. Submission review, cross-owner rejection and network interruptions used isolated accounts. No real learner feedback was sent. Long histories remain accessible through the full service lists. Physical devices, a spoken screen reader, sign-in through a Google identity provider and a live model were outside the verified scope. Later teacher screens were covered for regressions only. The public page, production data, IAM and release branches are unchanged.

## Decision

**Pass for Teacher Home in the stated environments.** Gate 2.2, Prepare and lesson drafts, is the next design section. The remaining roles and final integration still require individual closeout.
