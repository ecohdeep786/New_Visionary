# Gate 1.9 · Student Progress · 18 December 2026

## Scope and account state

This review follows [Connections](./GATE_1_8_STUDENT_CONNECTIONS_2026-12-18.md) and [§12.9](./VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md). I reviewed the uncommitted changes, service owners and existing evidence in the visionary-live-product worktree, branch `codex/visionary-live-product`. The [verification file](http://student.localhost:5197/artifacts/premium-gate-1-9-20261218/verification.json) records all five owners and their original and final hashes.

- [Progress on 5197](http://student.localhost:5197/dashboard/progress) uses the tagged development Cloud Run backend. The signed-in Class 12 student has a saved English Physics chapter on the Uttarakhand Board. The original page claimed the student had no saved learning. Opening the new saved row took me to Electric Charges and Fields at its exact curriculum node with the source on page 10. Back restored Progress and the same place.
- Separate test students used the application API with temporary PostgreSQL and Firebase emulators. An authored CBSE test release supplied gradeable practice and four reading positions. Other accounts covered first use, a due review and a second page of sessions. Only an isolated test session was closed. ML stayed disabled.

## Reference basis and composition

The corrected desktop and phone reads of [Charts](https://developer.apple.com/design/human-interface-guidelines/charts), [Labels](https://developer.apple.com/design/human-interface-guidelines/labels) and [Disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls) are under `frontend/artifacts/premium-gate-1-9-20261218/references`. Guidance files contain 19,182, 3,603 and 2,848 characters respectively. I also used the [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables) capture in Gate 1.8 and the specification’s layout, accessibility, Schoolwork, Classroom and Material list research.

The guidance supports direct labels, readable evidence and secondary detail on demand. The rendered lists give related information a common starting edge. I compared separate summary cards by activity type with one chronological list. A student returning to yesterday’s chapter knows its name and may have no lesson session. A single list gets that student back to the chapter without forcing a choice about how it was recorded. No chart or inferred mastery percentage is warranted.

## §§9.8 and 25 · Detail and subtraction

- The actual owner is `WorkspaceServiceRoom`. It supplies recent reading and practice to the existing learning history and practice components on Progress. Removed the empty practice block above saved work. The library and source explanation each have one destination. The disclosure explains the difference between opening a page, a lesson status and answered practice.
- One column up to 840px. Heading, list and dividers have one outer edge. The active place uses a quiet inset with a 24px radius. Rows use 16px spacing and keep details 4px from their title. Self-hosted Google Sans Flex and Google Sans, tabular numbers, 1.75 stroke icons with shrink protection, semantic colors, 180ms interaction feedback with the D1 curve and a reduced-motion alternative. No new style layer, search bar, artwork or public-page change.
- A one-word title initially had a 40px-wide link. The entire title row now opens the saved item. Its chevron remains separate from wrapping text. Close stays a secondary button. The confirmation starts on Keep open for Progress and returns focus on Escape. Existing Learn behavior remains intact.

## §11 · Page contract

| Question | Answer |
| --- | --- |
| 1. Intent | What have I saved and where can I pick up again? |
| 2. Object | A reading position, saved session or authored practice result. |
| 3. Action | Reopen the exact item. First-time students can begin learning. |
| 4. Context | Subject, status and date accompany the title. Answer details and source notes expand separately. |
| 5. Anchor | The latest record and the clearly labeled current reading position. |
| 6. Uniqueness | One link per item and destination. Practice has its own step. Older pages omit recent reading. |
| 7. Containers | Dividers separate records. Only the saved place or first-use action needs emphasis. |
| 8. Authority | Account and workspace queries provide up to four recent places, the session cursor and the practice queue. Dates and status come from the services. |
| 9. Permissions | Owner-scoped data. Lost access withholds places. A second account received a real denial. |
| 10. Loading | A pending read cannot claim an empty history. Independent session and practice results remain usable. |
| 11. Offline | Preserve confirmed items and disable closing. Recheck on return. |
| 12. Failure | Retry the failed read independently. Preserve the last valid place on transient failure. Show safe service references when available. |
| 13. Empty | Start learning only after confirmed empty. Omit the empty practice block. |
| 14. Responsive order | The title, saved work and practice stay in that order at 320px and above. There is no independent comparison task requiring a second pane. |
| 15. Accessibility | One h1, list semantics, named refresh, native links, date semantics, disclosure controls, status messages and dialog focus return. |
| 16. Language | Saved English, Hindi and Bengali UI preferences, formatted dates and wrapping titles, including enlarged type. Original lesson names remain intact. |
| 17. Exact routes | Reading uses Learn with node, lessons keep session and supported step, library uses /dashboard/learn/sources. Existing workspace scope and navigation remain in control. |
| 18. Return | The new saved position moves into place while previous records and a session cursor remain available. |

## §§19 and 20 · Rendered and service evidence

[Compare 584 pairs](http://student.localhost:5197/artifacts/premium-gate-1-9-20261218/review.html) or [inspect 20 service checks](http://student.localhost:5197/artifacts/premium-gate-1-9-20261218/service.html). Under `frontend/artifacts/premium-gate-1-9-20261218`, `paired-results.json` maps 398 before → final and 186 before-study → final-study images. Matching includes account, workspace, record, viewport, text, actual theme, locale, route and state. The primary series covers 320, 390, 768, 1024 and 1440px, light and dark, English, Hindi and Bengali, regular and 200% text. Additional forced-color, reduced motion, long history, older page and first-use samples extend that series. The 14 workflow, recovery and close views are separate from the pairs.

| Width | Title and section left | Gap below title | First session top in long history, before → after | First-use action top |
| ---: | ---: | ---: | ---: | ---: |
| 320 | 20 | 24 | 1578 → 199 | 343 |
| 390 | 20 | 24 | 854 → 199 | 319 |
| 768 | 128 | 32 | 658 → 231 | 334 |
| 1024 | 159 | 32 | 599 → 231 | 335 |
| 1440 | 449 | 32 | 564 → 239 | 343 |

### Separate final review

The 320px session title, long equation, date and Close action read in sequence. The Hindi first-use button fits the inset. The expanded dark practice row keeps keyboard focus visible. Reading failure still leaves practice available. The narrow layout previously squeezed the empty-state description and pushed real history below the fold. Twelve measured rail overflows fell to zero. No detected visible overflow, overlap, small targets, duplicate destinations, incorrect h1 count or icon defects remained. Minimum sampled text contrast was 4.697 in light and 5.643 in dark. In-app review covered the Cloud chapter, return, compact layout, all nine [student sections](http://student.localhost:5197/artifacts/premium-gate-1-9-20261218/student.html), the comparison and all 14 service images. Automated Chromium provided the repeatable matrix.

## §§22–24 · Verification and limits

- 86 focused and 63 shared tests passed. The final app-root `npm run check` passed, including frontend `npm run lint`, `npm run typecheck`, `npm run test` (1,029 passed) and `npm run build`. Scoped whitespace check passed.
- Frontend `qa:fonts`, `qa:navigation`, `qa:motion`, `qa:taps`, `qa:design`, `qa:reduced-motion`, `qa:zoom`, `qa:i18n`, `qa:continuity`, `qa:role-e2e`, `qa:route-sweep`, `qa:journeys`, `qa:settings` and `qa:curriculum` passed. The curriculum run had 51 steps and zero page errors. The role and route checks are regression coverage.
- Retry after a controlled read interruption restored the real chapter. Keyboard navigation preserved lesson and practice step. Offline blocked close. Keep open left the session active. Confirm close changed only that session and reload retained all four positions. The first setup helper expected 200 for a new save. The API returned 201 and the helper was corrected. A control inventory generated during edits became stale. Regenerating it and rerunning the full check passed.
- No published topics are supplied for the staging Physics chapter. The authored practice, multiple accounts, cursor and close paths were exercised in isolation. No model session, physical device, spoken screen reader, production deployment or cross-role design certification is implied.

## Decision

**Pass for the signed-in Progress design and the stated service checks.** This completes the nine student design sections in the tested scope. Missing source material and disabled services remain separately tracked. Teacher Home is next under §13.1.
