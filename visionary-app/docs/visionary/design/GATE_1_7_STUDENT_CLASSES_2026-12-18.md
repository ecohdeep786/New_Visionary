# Gate 1.7 · Student Classes · 18 December 2026

[Live Classes](http://student.localhost:5197/dashboard/classes) · [Student review](http://student.localhost:5197/artifacts/premium-gate-1-7-20261218/student.html) · [Before and after](http://student.localhost:5197/artifacts/premium-gate-1-7-20261218/review.html) · [Full pages](http://student.localhost:5197/artifacts/premium-gate-1-7-20261218/scroll.html) · [Privacy and recovery](http://student.localhost:5197/artifacts/premium-gate-1-7-20261218/service.html) · [Measurements](http://student.localhost:5197/artifacts/premium-gate-1-7-20261218/paired-results.json) · [Verification](http://student.localhost:5197/artifacts/premium-gate-1-7-20261218/verification.json)

## Scope and records

This follows the [Build closeout](./GATE_1_6_STUDENT_BUILD_2026-12-18.md) under [§12.7 of the engineering specification](./VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md). I reviewed the current worktree on `codex/visionary-live-product`, including unstaged changes in classroom, typography, teacher tools and the existing evidence directory. The verification file records the seven affected owners and hashes, including their pre-existing edits. I used the account classroom page and its existing panels, draft textarea, copy and workspace premium stylesheet. The service and permissions contracts were preserved. There is no new search bar, role stylesheet or ML request.

I opened the existing personal student workspace on 5197 and verified the one active membership for Class 12 · Electrostatics, its empty assignments, Library and the selected-class return. On 5198 I confirmed that the private development class had one learner, the dedicated test account. I created and published one standalone assignment, Electric fields at the midpoint, version 1, due 23 December 2026. The development Cloud Run service supplied the title, class and date under Due next. At 320px the entire assignment and Open classwork action were visible. The student saved an answer in Respond. A reload restored the answer and selected step, and the directory displayed Draft saved. That development response remains private and unsubmitted.

**Data boundary.** The classroom catalog showed 20 releases and two more on its second page. Its query in `backend/upstream/backend/src/classroom/classroom-curriculum.ts` requires a current published release with active topics and a verified subject source. The UK-UBSE Class 12 English bundle contains 14 Physics chapters and no topic rows in the release. Student Learn has chapter access. The teacher cannot attach a topic for this release using the current contract. I left the attachment empty. I did not supply another board, create topics or weaken the source check. See [source coverage](./CURRICULUM_SOURCE_CHECK_2026-12-18.md).

## Reference basis and composition

- Captured and reviewed [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables) (7,498 characters), [Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls) (5,712), [Text fields](https://developer.apple.com/design/human-interface-guidelines/text-fields) (4,943) and [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) (16,221). Full text, 390px and 1440px PNGs, capture manifests and metadata are under `frontend/artifacts/premium-gate-1-7-20261218/references/<component>/01-<component>/`. I applied the existing [layout](https://developer.apple.com/design/human-interface-guidelines/layout), [typography](https://developer.apple.com/design/human-interface-guidelines/typography), [accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) and [Schoolwork student](https://support.apple.com/guide/schoolwork-student/welcome/ios) research. The product comparison used the [Classroom work list](https://support.google.com/edu/classroom/answer/6020284?hl=en) and Material adaptive list guidance in the specification.
- Documented guidance favors concise rows, clear selection feedback, related choices grouped together and a prominent action where there is one likely next step. My observation from the original app was that a pending membership could take priority over all active classes. At 1440px, an approval badge squeezed a class name into a very narrow space. In a class, version chips, device, assignment count, title and repeated navigation competed with the assignment.
- I considered a grid showing one deadline per class. That hides a second deadline from the same class and makes it harder to compare dates. I chose a single chronological list of unfinished dated assignments followed by memberships. A wide workspace gives these two lists separate columns. With no deadlines or partial reads the optional section disappears. The classroom still holds undated work and submissions. A student can identify the class before opening the work, choose it directly and return to the right section.

## §§9.8 and 25 · Interaction and detail

- A shared assignment row uses a 17px medium-weight title, quiet context, status and a localized calendar date with tabular figures. The title, date and class form a single link. The context appears in the cross-class list and the class heading supplies it inside a class. The three earliest items appear first. A keyboard-operable disclosure shows the rest, with the actual available count. Waiting classes have no link, show the teacher and photo when supplied, and continue polling for approval.
- The class name, subject and teacher replace the cluster of chips. The teacher's device no longer takes space in this heading. Assignments and Library remain two links with an explicit current page. The work view has one title and a single return to its source list. Private study returns directly to the saved classwork step. Version, points, dates, source details, review, confirmation and unsaved-work behavior remain available where relevant.
- The layout retains the self-hosted Google Sans Flex and Google Sans stack. Primary rows have 16px vertical padding and 4px within a group. Empty states share 20px compact and 24px wide insets and 24px or 28px radii. Grouped controls use a 20px container, 4px inset and 16px control radius. The 44px minimum applies to each target. Navigation icons use a 1.75 stroke, no shrink and the common optical axis. The disclosure arrow, hover and press feedback follow the 180ms D1 duration and `--ease-out-apple`. Reduced motion removes transitions and forced colors retain outlined selection.
- I removed the generic introduction, repeated headings, duplicated back routes on the same task, decorative initials for subjects, redundant counts and learner-facing publication badges in the list. An empty Library explains what belongs there. A waiting request sits below usable classes. Authored names, text and versions remain intact. A draft restores its selection before paint in the browser. On the server the textarea uses a passive effect.

## §11 · Page contract

| Question | Answer |
| --- | --- |
| 1. Intent | Know what is due and open the right class or response. |
| 2. Object | The learner's active or pending memberships, published assignment, submission or study record. |
| 3. Primary action | Open dated work, choose a class, join with a code, begin or resume work, or confirm submission. |
| 4. Priority | Dated work first. Memberships and requests remain separate. Class lists separate unfinished and submitted work. |
| 5. Context | Current class, teacher and subject plus the relevant due date, state and source edition. |
| 6. Authority | Scoped class list, detail, library, assignment, submission and study clients. |
| 7. Loading | A class can be entered while assignment details load. A partial response never claims there is no work. |
| 8. Failure | Failed reads surface Retry and the request reference when supplied. Other successful classes remain usable. |
| 9. Empty | No classes, no assignments and no attached material each have different text. No fake work, totals or deadlines. |
| 10. Access | Denied deep links retain their URL. A pending request never opens a class. Teacher controls require the matching role. |
| 11. Offline | Existing work has a visible save pause and a reconnect path. Server checks precede writes. |
| 12. Durability | The confirmed draft, step, selection, version and immutable submission history remain on the existing service. |
| 13. Privacy | The teacher can see the submitted response. Private study and an unsent answer stay out of that read. |
| 14. Return | Real class, selected-class, assignment, submission, study, library and saved step links keep their record IDs. |
| 15. Responsive | One reading column for classwork. Memberships move below the agenda in compact layouts. Controls wrap with text. |
| 16. Semantics | One H1, labeled groups, full-row links, named Refresh, pressed step buttons, expanded state, visible focus and current links. |
| 17. Languages | English, Hindi and Bengali control labels. User text keeps its own script. Dates use the existing UTC calendar formatter. |
| 18. Recovery | Retry the failed class, reopen the saved response or return to the selected active membership with focus restored. |

## §§19 and 20 · Render and service evidence

All paths below are in `frontend/artifacts/premium-gate-1-7-20261218/`. The [paired report](http://student.localhost:5197/artifacts/premium-gate-1-7-20261218/paired-results.json) matches 501 screenshots by dimensions, identity, session, route, locale, color scheme, size, forced colors and motion. It checks the assignment and class destination sets even when their order changes. The matrix uses actual backend reads in isolated QA workspaces. No QA responses are used on 5197 or 5198.

- `before/` and `approved/` contain 477 paired views. The seven base states are no classes, directory with pending and active classes, assignments, class without assignments, assignment instructions, response draft and Library. Each uses 320, 390, 768, 1024 and 1440px, light and dark, English, Hindi and Bengali, and 100% and 200% root text. Scroll ends, a selected class, forced colors and 720 by 450 CSS pixels for 1440 by 900 at 200% are included. The first English assignment list predated the test submission. I replaced those 28 baseline measurements with `before-room/`, captured on the original implementation once the submission was visible. The earlier records remain in `early-room/`.
- `before-edge/` and `approved-edge/` add 24 matched views. QA held a read and returned controlled 403 and 503 responses, disconnected the browser, retried and verified focus on the selected class. The response and enrollment data were authentic to the isolated backend. No shared service was disconnected.
- The final set had zero measured visible overflow, out-of-bounds or sub-44px controls, icon exceptions, navigation overlaps, repeated row destinations, H1 count defects or visible search fields. The baseline had 105 views with measured overflow, 26 with controls outside and 45 with small controls. Final minimum sampled contrast was 4.697 to 1 in light and 5.643 to 1 in dark. Contrast excludes disabled controls and forced colors. The first teacher initials treatment scored 3.846 in light. Using the workspace foreground and a larger place for initials fixed this.
- `before-scroll/` and `approved-scroll/` hold 42 continuous full-page pairs. At 320 by 844 in English, light, standard type, the assignment list required 611px of scrolling before and 224px after. Instructions changed from 127px to zero and the response from 681px to 343px. The populated directory went from 177px to 490px because it now includes the dated work itself. The first due row is at 187px. The student no longer has to visit each class to identify it.
- In `proof/`, the service test expanded five tasks by keyboard, checked date order, verified that no pending membership was a link, failed just one class read and retried it. The learner opened the original assignment and saved a response. The teacher received 404 both for the private draft and the private question. Cancel created no submission. Confirm produced one history record. The teacher could read its response but could not see the private question. Submitted work disappeared from the cross-class agenda but remained in class history.

### Separate final review

| Width | Directory title and first row left edge | Empty inset | Gap below title | First class assignment top before → after | Response top before → after |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 320 | 20 | 20 | 28 | 591 → 373 | 1143 → 699 |
| 390 | 20 | 20 | 28 | 471 → 343 | 934 → 621 |
| 768 | 128 | 24 | 36 | 467 → 383 | 872 → 599 |
| 1024 | 159 | 24 | 36 | 471 → 383 | 860 → 604 |
| 1440 | 329 | 24 | 36 | 483 → 391 | 879 → 615 |

These are viewport coordinates in CSS pixels for English light at standard type. At 1440px the populated directory uses a wider two-column arrangement. Single work and empty views retain a narrower reading measure. The draft editor grew from 70px to 176px at all five widths. The app browser showed the actual development data at phone and desktop sizes. I checked the two 390px class captures side by side and the seven-section gallery with enlarged Hindi and Bengali. The gallery verifies 2,640 screenshot paths including the earlier student sections.

I also traversed the real Private study route on 5197. During a position update, the leave guard offered Keep editing and Leave editor. I chose Keep editing, confirmed the saved state, opened Private study with the keyboard and returned to the original response and step. The guard can still appear when a position change is saving. Physical assistive devices were outside this test.

## §§22–24 · Verification and limitations

- 112 focused class, privacy, profile, route and continuity tests passed. The overlapping shared gate passed 63 of 63. Scoped `git diff --check` passed. The first full run caught the pending teacher photo and an existing Your classes heading contract. Both were restored in the owner component. The first curriculum wrapper also failed that heading check. A delayed class read in a separate scroll pass exceeded the recording timeout. I repeated the pass after waiting for real rows.
- `npm run check` passed from `visionary-app`. It ran frontend lint, typecheck, tests (1,029 passed) and the production client and server builds. The final `npm run qa:curriculum` passed 51 checks and recorded zero page errors.
- From the frontend, `npm run qa:fonts`, `npm run qa:navigation`, `npm run qa:motion`, `npm run qa:taps`, `npm run qa:design`, `npm run qa:reduced-motion`, `npm run qa:zoom`, `npm run qa:i18n`, `npm run qa:continuity`, `npm run qa:role-e2e`, `npm run qa:route-sweep`, `npm run qa:journeys`, `npm run qa:settings` passed. The design script reviewed 82 samples. The zoom audit passed at 200% and 400%. The language audit found no untranslated English sentence nodes on Classes in Hindi or Bengali. All 23 declared routes rendered with zero page errors. The role suite remains a navigation and service check across five roles. It does not close subsequent design gates.
- Limits include physical keyboards, spoken screen reader output, real inbox delivery and live model behavior. No model was started. The student-facing release and the class attachment contract have the topic distinction described above. More pages are signaled where the service returns a cursor. The aggregate represents only loaded pages. Pre-existing warnings from Node DEP0190 and the public navigation server render remain. No production deployment, release, permission or branch operation was performed.

## Decision

**Pass for Gate 1.7, student Classes with ML off.** The next section is Gate 1.8, student Connections. This decision does not certify full source coverage or readiness for production.
