# Gate 2.4 · Teacher Learners and Insights · 18 December 2026

## Scope and evidence

[Gate 2.3](./GATE_2_3_TEACHER_CLASSES_2026-12-18.md) precedes [§13.4](./VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md). I inspected the existing owner components, scope keys, server render, classroom clients, the underlying counts and enrollment queries, owner style rules, test expectations and earlier artifacts on `codex/visionary-live-product`. I kept the Google Sans family, workspace, router, role permissions, classroom commands and public pages intact. The four owner files and their hashes are listed in [verification](http://teacher.localhost:5198/artifacts/premium-gate-2-4-20261218/verification.json). ML remained disabled.

On [5198 Insights](http://teacher.localhost:5198/dashboard/insights), the shared Google Cloud staging teacher had one class, Class 12 · Electrostatics, one assignment and one approved test learner. The teacher could open that learner's queue from [Learners](http://teacher.localhost:5198/dashboard/learners) and see the filter and the true empty result. The private student draft stayed out of the queue. No staging membership, submission, feedback or grade changed during this review.

The repeated comparisons use isolated teacher accounts with the application API, PostgreSQL and emulated Firebase. One teacher had no classes, one had two classes with no submitted work waiting, and one had three classes with five assignments and one pending submission. The paired rows bind role, account, workspace, selected URL, response digest, screen state, language, scale, size and theme. Additional isolated checks exercise the server cursor and the same person in more than one class.

## Reference basis

I reviewed Apple’s [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables), [Charts](https://developer.apple.com/design/human-interface-guidelines/charts), [Disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls), [Search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields) and [Schoolwork class and student insights](https://support.apple.com/guide/schoolwork-teacher/view-class-assignment-and-student-insights-phx3d24d3607/ios). The four component readings, manifests and phone and desktop captures after the 60-second wait are under `frontend/artifacts/premium-gate-2-4-20261218/references`. [Google Classroom grading](https://support.google.com/edu/classroom/answer/6020294?hl=en) and the prompt’s Material guidance on lists, spacing, status and controls provided comparisons. The documented principles support readable data and discoverable navigation. The specific order and density come from testing Visionary’s available class data.

## Composition and §9.8

A row of three large statistic cards used nearly the first phone screen. A chart would suggest a trend despite the response containing no time series. The report now opens with current submitted work, then the classes that have something to review on this page. A name leads to its classroom and a count leads to that class’s review queue. Multi-class totals follow. At one class the class evidence suffices. The report contains no estimate of learner understanding, invented timestamp or risk label.

For the directory, a four-column grid originally compressed letters down the screen. Scrolling a desktop table horizontally would separate a name from its action. A class now has one linked heading per page. Its table reflows into a reading sequence of name, join date and review. Each learner retains a real photo or initials. The native name filter is closed until requested or a name is active. Clear keeps the class. There is no persistent search bar.

Both views inherit the classroom reading width and tabular numbers. The phone page starts at 20px with 24px between sections. Wider layouts use 32px between sections and a maximum 840px page. Rows have 16px vertical padding, with 4px for related lines and a 12px gap alongside the avatar. At larger text sizes the 2rem avatar grows with the face. Links retain a 44px minimum, measured action buttons are 48px at normal size and chevrons use a 1.75 stroke with no shrink. The disclosure uses the existing D1 timing and reduced-motion rule. No new animation, charts, initials for class names, illustration or decorative layer were added.

## §11 · Universal page contract

| Question | Answer |
| --- | --- |
| 1. Intent | Which class has submitted work, and where is this learner's work? |
| 2. Object | A classroom summary or approved class enrollment. |
| 3. Action | Open that class queue or the chosen enrollment's review. When the queue is empty, open the classroom. |
| 4. Supporting detail | Subject, actual counts, class title, learner identity and UTC join date. Name filtering is optional. |
| 5. Anchor | The pending class, then its work. The learner's identity and date under a linked classroom name. |
| 6. Destinations | One classroom link, one queue if work awaits review and one roster per directory group. Different enrollments have different review routes. |
| 7. Containers | Inline class rows separate actions. Tables give dates consistent alignment. A quiet empty state explains how the first class or learner appears. |
| 8. Sources | Existing workspace APIs `/classroom/insights` and `/learners` with the server-provided cursors. Pending counts consider only submitted revisions. Totals use distinct learner IDs. |
| 9. Permissions | Teacher role and owned workspace and class. Denied records reveal no names, grade or response information. A guessed class or cursor cannot grant access. |
| 10. Loading | Opening status for an unresolved read. A changed class selection does not reuse rows from the old class. |
| 11. Offline | The teacher can still read the last confirmed class list with an offline notice. Learner rows disappear until the fresh read completes. |
| 12. Failure | Failed reads have an alert and Retry. Safe request IDs render through RequestReference where provided. The initial server-rendered directory error contract only supplies retry or unavailable. |
| 13. Empty | Link to classes and explain how to share a class code. Keep a filter with no results recoverable. A quiet queue needs no action or speculative advice. |
| 14. Responsive order | Heading, class and review. The directory places a linked class before each learner. At 42rem of table space and below, the name, date and button stack. |
| 15. Access | One h1, section headings, labeled tables, scoped header cells, native keyboard disclosure, contextual action descriptions, alerts and statuses. |
| 16. Locale | English, Hindi and Bengali labels, localized counts and dates. User-supplied names preserve their own direction. The 200% text check inspects wrapping, focus and button reach. |
| 17. Routes | Class, roster, review and learner-specific queue links preserve IDs. Back restores class and name. Clear removes the filter. Pagination retains the class context. |
| 18. Return | Fresh reads on focus and reconnect reflect approved enrollments and pending work. No engagement scores or private drafts are inferred. |

## Rendered comparison and accessibility

[Compare the screens](http://teacher.localhost:5198/artifacts/premium-gate-2-4-20261218/review.html) or inspect [paired measurements](http://teacher.localhost:5198/artifacts/premium-gate-2-4-20261218/paired-results.json). The 532 matched pairs in `frontend/artifacts/premium-gate-2-4-20261218/{before,final}` include the full light and dark matrix at 320, 390, 768, 1024 and 1440px in all three languages, with normal and doubled root text, plus scrolled, focus and forced-color cases. The 200% check is a text enlargement test. The capture utility does not turn it into operating-system zoom.

| Width | First class before → after | Review before → after | Directory action before → after |
| --- | --- | --- | --- |
| 320 | 674 → 229 | 983 → 361 | 680 → 408 |
| 390 | 674 → 229 | 983 → 338 | 468 → 380 |
| 768 | 465 → 261 | 762 → 287 | 369 → 328 |
| 1024 | 465 → 261 | 689 → 275 | 373 → 291 |
| 1440 | 487 → 269 | 711 → 283 | 385 → 299 |

These are top edges in CSS pixels in the same isolated three-class account. On 5198 with a different, one-class account and a two-line empty queue message, the first class moved from 674 to 253px. The live learner action spanned y351–399 at 320px. I checked that it lands on the same left edge as the date and name and that the one-class view no longer repeats a summary. The table keeps column headings in the accessibility tree at narrow widths.

Across the matched renders, overflow affected 46 before and zero after. Off-screen targets fell from 18 to zero, small controls from 66 to zero. Minimum measured enabled text contrast increased from 3.846 to 4.697 in light and 4.622 to 5.643 in dark, excluding forced colors. No final duplicate main-area destinations, extra h1, shell overlap or chevron geometry errors were recorded. In a separate visual review I checked the 320px doubled initials, Hindi dates and digits, Bengali multi-line action and desktop column alignment. The first attempt with a fixed avatar allowed initials to overlap the date. The final version grows the circle with the text.

## Service and verification

- The [service gallery](http://teacher.localhost:5198/artifacts/premium-gate-2-4-20261218/service.html) has 29 additional renders for 50 checks across `service`, `recovery`, `paging` and `short`. I tested keyboard filter, no match and Clear, a learner-specific queue and the class route, Back, two unauthorized roles, no data before confirmation, unavailable cursors, reconnect, delayed and failed reads and successful retries. The negative tests only interrupted isolated requests. Restored records came from the API. The same approved student counted once across two classes and had two distinct review destinations. Classes 1–20 and 21 had the same all-class totals. A second read of the last learner cursor rendered a valid end state. A bulk directory of 21 different people was not seeded.
- In eight additional light and dark views at 640×400 and 320×220, both centered focused actions measured 48px, were fully inside the scrollable area and owned the hit target at their center. These are reduced CSS viewports for zoom equivalence. The app browser displayed the live screens and both evidence galleries. The repeated matrix used headless Chromium. No physical-device or spoken screen-reader pass was performed.
- The initial `npm run check` detected a stale declaration inventory after the one-class adjustment during its run. I regenerated both source inventories and reran it. The final root check passed in 431.4s with frontend `npm run lint`, `npm run typecheck`, `npm run test` (1,029 passed) and `npm run build` for client and server. The 265 focused tests, 63 shared tests, 81 teacher design samples and scoped `git diff --check` passed. The server-side directory failure envelope does not include a request reference. The client still shows one if the service returns it.
- One browser suite restart overlapped the prior runner on its test port and exited before starting. After its predecessor exited, the full post-edit run passed `qa:fonts`, `qa:navigation`, `qa:motion`, `qa:taps`, `qa:design`, `qa:reduced-motion`, `qa:zoom`, `qa:i18n`, `qa:continuity`, `qa:role-e2e`, `qa:route-sweep`, `qa:journeys` and `qa:settings`. The separate `qa:curriculum` passed with 51 steps and zero page errors. The supplementary older classroom exercise that expects an always-exposed learner field and earlier class navigation wording was not run or edited. Current controls and scoped navigation are exercised in the service gallery.
- The cloud-backed teacher has one class and no submitted work. Multi-class, submitted-work, interruption and denial states used isolated service accounts. No Google-provider sign-in, ML inference or production deployment is claimed.

The [teacher overview](http://teacher.localhost:5198/artifacts/premium-gate-2-4-20261218/teacher.html) compares eight representative screens from §§13.1–13.4. All 960 linked files were checked. In the app browser, all eight loaded before and after at 320px. All 29 service images loaded.

## Decision

**Pass for Teacher Learners and Insights within these boundaries.** Gate 2.5, teacher Ask, Growth, Library and Build, is next. The later roles and the full integration gate remain open.
