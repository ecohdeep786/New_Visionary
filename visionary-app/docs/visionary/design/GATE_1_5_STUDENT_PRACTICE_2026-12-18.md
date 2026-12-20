# Gate 1.5 · Student Practice · 18 December 2026

## Scope and account state

[Practice on 5197](http://student.localhost:5197/dashboard/practice) · [All five student sections](http://student.localhost:5197/artifacts/premium-gate-1-5-20261218/student.html) · [Paired screens](http://student.localhost:5197/artifacts/premium-gate-1-5-20261218/review.html) · [Whole pages](http://student.localhost:5197/artifacts/premium-gate-1-5-20261218/scroll.html) · [First tap offline](http://student.localhost:5197/artifacts/premium-gate-1-5-20261218/first.html) · [Measurements](http://student.localhost:5197/artifacts/premium-gate-1-5-20261218/paired-results.json) · [Verification](http://student.localhost:5197/artifacts/premium-gate-1-5-20261218/verification.json)

The [Ask receipt](./GATE_1_4_STUDENT_ASK_2026-12-18.md) precedes this section of the [engineering specification](./VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md). I reviewed the personal student workspace in `visionary-live-product` on `codex/visionary-live-product`, including the service queue, saved sessions, published practice tracks and the question inside Learn. The source audit includes the uncommitted owner files. The public frontend stayed unchanged.

- The visible in-app browser used the worktree proxy on `student.localhost:5197`, the development Cloud Run revision and the dedicated development student. The English Uttarakhand Class 12 profile had saved reading and no due work. Continue learning opened Learn with Electric Charges and Fields and the 14-chapter Physics subject. Browser Back returned to Practice. A saved syllabus page is a reading position. It does not create an assessed session.
- The returning, due and 21-item records were created or retained on isolated service accounts. The published Mathematics test used a private disposable PostgreSQL schema, the app backend, Firebase emulators and reviewed test material. No examples, grades or simulated service responses were added to staging. The teacher host remained on 5198. ML stayed disabled.

## Reference basis and composition

I reviewed the Apple guidance and full-page evidence for [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables), [Toggles](https://developer.apple.com/design/human-interface-guidelines/toggles), [Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) and [Progress indicators](https://developer.apple.com/design/human-interface-guidelines/progress-indicators). The section directory `frontend/artifacts/premium-gate-1-5-20261218/references/` preserves the complete guidance, metadata and wide and compact captures for each. I applied [Layout](https://developer.apple.com/design/human-interface-guidelines/layout), [Typography](https://developer.apple.com/design/human-interface-guidelines/typography), [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) and the [Schoolwork student guide](https://support.apple.com/guide/schoolwork-student/welcome/ios). The specification’s Google Classroom and Material list comparisons informed the single-action row and keyboard radio group.

The guidance favors related controls together and progress that describes known work. My observation on the original 320px render was that a 128px illustration left too little room to read the empty explanation. Removing only that column would still leave two sets of instructions and a generic introduction. I chose one short state, one next action and a separate list when there is work. I also tried the page with a standing history disclosure. On the staging account it opened a second empty message, so now it appears for actual sessions or recovery. The student can decide whether to resume, review or return to Learn without scanning decorative steps.

## Sections 9.8 and 25 · Craft and subtraction

- The page heading, due list, subjects and disclosure share one leading edge. At 320 and 390 the page has 20px side margins. Empty and resume states have a 20px inset on compact screens and 24px on wider screens. The desktop column has 760px for reading at 1440. A row title sits 4px above its metadata. There are 8px between a state title and explanation, 24px before the primary action and 32 or 40px from the last due row to history.
- Measured English type at normal size uses the existing local Google Sans Flex and Google Sans stack. The page title is 24/30 at 320 and 28/34 at 1440. The focal heading is 20/28, body 16/24 and mobile question legend 17/25.5. Dates, rounds and counts use tabular numbers. Text and rows grow vertically in Hindi, Bengali and enlarged text. The source locale belongs to the service content. History, Ask and the lesson prefer the service’s saved title. Where a known sample lesson has no title the shared label shows Fractions or Cube volume in the chosen language.
- Each lesson row has one centered 18px chevron at stroke 1.75 with shrinking disabled. The decorative header target, purple illustration, repeated directions, numbered markers, status dots, arrows on labeled primary actions and redundant card borders were removed. Only the current action or recovery occupies a soft surface. Its outer radius grows from 24 to 28px alongside the inset. The primary pill follows the shared control shape.
- The existing D1 fast transition and `--ease-out-apple` handle feedback. No new motion or override stylesheet was added. Focus, pressed, selected, disabled and busy states remain visible with reduced motion. The radio, outline and selected weight distinguish a choice without relying on hue. The result and explanation follow the answer group. No new search field, score estimate, ring or fabricated activity was added.

## Section 11 · Page contract

| Question | Answer |
| --- | --- |
| 1. Intent | What needs my attention and where did I stop? |
| 2. Object | The owner’s unfinished practice, due sessions and published subject tracks. |
| 3. Action | Resume the exact question, open a due row, or continue learning when nothing is due. |
| 4. Context | Show the subject, question position or confirmed date. Keep session management behind Recent learning. |
| 5. Anchor | The lesson identity or an honest state leads. The question leads once inside a lesson. |
| 6. Destination | A queued session is omitted from the secondary track list. The active continuation also suppresses its own due duplicate. |
| 7. Grouping | One soft state, a flat list with separators between rows and an optional history disclosure. |
| 8. Authority | The existing account learning endpoints supply practice, tracks, history, lesson resume, checkpoints and assessment receipts. A cursor can remain after an entire page was filtered. |
| 9. Access | Personal owner scope remains mandatory. The queue drops private rows on access loss. Expiry offers sign-in, other failures retain retry. |
| 10. Pending | Checking saved sessions appears before confirmation. Pending is distinct from a confirmed zero. |
| 11. Offline | Mark last-confirmed work or explain that availability is unknown. The activity listener waits for an online interaction before renewing an authenticated session. Explicit sign-out, passive checks and permission enforcement are unchanged. |
| 12. Error | A failure message, retry and an available request reference stay together. A failed refresh is identified before retained work. |
| 13. Empty | No practice due requires a completed read, no current item, no unresolved current read, no due row and no remaining cursor. Continue learning opens the real curriculum. |
| 14. Layout | At 320 the title and one decision come first. A wider screen centers a bounded reading column. |
| 15. Semantics | A single H1, labeled sections, real links, native summary and fieldset, legend, radios and status announcements preserve keyboard order. |
| 16. Languages | English, Hindi and Bengali UI strings, translated action labels, local date formats and long text wrap within the column. |
| 17. Route | The exact session identifier and practice or review step survive navigation. Earlier topics retain their node route. Switching account or workspace preserves the service boundary. |
| 18. Return | A saved choice can reappear on a second sign-in. A completed practice leaves the due queue and shows its next confirmed review date in tracks. |



## Sections 19, 20 and 22 · Comparable evidence

The paired review uses the original owner files and the final implementation on the same four isolated accounts. The measured identity includes account, workspace, path, session or route query hash, state, language, theme and viewport. For the 21-lesson case I checked the paged server response separately and followed the last lesson’s exact URL. An initial baseline assertion counted 22 links because the old queue included an extra Continue learning action. The follow-up counted only its 21 session links. The record IDs are hashed in the comparison.

| Width in CSS pixels | Heading and queue x | State inset | Title to queue | Last row to history | Continue learning y, before → after | First due lesson y, before → after | Resume y, before → after |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 320 | 20 | 20 | 28 | 32 | 732 → 283 | 1026 → 247 | 380 → 259 |
| 390 | 20 | 20 | 28 | 32 | 470 → 283 | 620 → 247 | 356 → 259 |
| 768 | 128 | 24 | 36 | 40 | 408 → 295 | 540 → 255 | 356 → 295 |
| 1024 | 159 | 24 | 36 | 40 | 360 → 295 | 492 → 255 | 362 → 295 |
| 1440 | 449 | 24 | 36 | 40 | 374 → 303 | 506 → 263 | 376 → 303 |

The x coordinate includes the desktop rail. The table uses English, standard size and light appearance. The exact paired filenames in `before/` and `main-final/` use account, state, locale, theme, width and text scale. `before-extra/` and `states-final/` hold outages, recovery, first action and contiguous page frames. `before-edges/` and `edges-final/` isolate disclosure and refresh cases. Select a sample in the gallery to open either original-size PNG.

- **Reading and interaction.** The core 275 comparisons include a 5 × 3 × 2 × 2 matrix for each of four states, scroll ends, 720 × 450 reflow, forced colors, keyboard selection and pagination. I inspected the first decision, row alignment, selected answer and last scroll position separately. At 320 × 844, the empty and single due pages each fit at normal size. Their original scroll distances were 383 and 643px. The empty screen at 200% in dark mode went from 1,431 to 170px of scrolling. The 24 additional full-page pairs preserve the viewport and stitch adjacent scroll areas. Some question views open at the saved task position, so the full-page view also shows what precedes the question.
- **Accessibility and languages.** English, Hindi and Bengali were selected through saved settings. The large-text views double the root text size. The 720px viewport represents the layout width of a 1440px browser at 200% zoom. Chromium forced colors has a separate sample. Native arrow keys changed the answer, Clear selection removed it and Enter toggled history. Each radio target includes its enclosing label. The lowest measured light and dark foreground/background ratios were 4.538 and 5.643 to 1. The paired report recomputes luminance from recorded CSS colors, including the normalized sRGB fraction that Chromium returns for the selection tint. Forced colors are excluded from numeric minima.
- **Service states.** The real disconnected browser retained the verified account on its first offline tap and recovered in place. The original first tap showed account retry and needed a reload during this run. Held requests, 503 and 403 responses and a filtered first page are controlled QA conditions. The second page is a real cursor read. No offline or failed read reported a false empty result. [Due lesson](http://student.localhost:5197/artifacts/premium-gate-1-5-20261218/published/practice-due-phone.png), [answer feedback](http://student.localhost:5197/artifacts/premium-gate-1-5-20261218/published/practice-feedback-desktop.png) and [next review](http://student.localhost:5197/artifacts/premium-gate-1-5-20261218/published/practice-scheduled-desktop.png) are separate service-backed captures, outside the paired image count.

## Section 23 · Verification

- Focused learning, continuity, Firebase, route and primitive tests passed 163 of 163. The separate shell and navigation run passed 63 of 63. The sets overlap. The frontend commands `npm run lint`, `npm run typecheck`, `npm run test` and `npm run build` ran from `frontend` through the app’s `npm run check`. The frontend suite passed 1,028 tests. Client and server bundles built.
- The ML-off `node scripts/qa-published-study.mjs` passed nine recorded checks. The queue contained exactly one link to the published Mathematics session. Saving on a phone, signing in on desktop, checking the answer, finishing, reopening the dated track and denying an outdated edition used the actual service. The Practice segment of the cross-device test separately covered a second sign-in, a dropped HTTP acknowledgement, rejection of changed retry content, wrong then correct answers, the second round and completion. The isolated browser harness for that segment is distinct from a full run of every cross-device scenario.
- A first curriculum run reached the end of its product journey without browser errors. Its Settings subtest then saw two independent save announcements. I scoped the test to the top-level account notice and retained its preference PATCH, reload, selected value, server readback and restoration assertions. The product Settings UI was unchanged. A cold auxiliary QA listener initially timed out on login and then hit server rendering timeouts during Settings initialization. The repeated run used the same deadlines, confirmed the stored English locale on Practice and disabled file watching for that single-use listener. The initial foreground test dispatched an event on the document. The harness now uses the window target subscribed by the query client.

- One keyboard capture read an unchecked second answer. I repeated the matrix with an explicit wait for the enabled native radio and checked that the first radio held focus before pressing Arrow Down. The second radio then had focus and the selected state. Arrow Up and Clear selection also passed. The title change exposed a stale Sample assertion on Ask and Lesson. The review now requires Fractions, checks the requested session ID and excludes the newer lesson and the current topic.
- The frontend runs of `npm run qa:navigation`, `qa:fonts`, `qa:design`, `qa:motion`, `qa:taps`, `qa:reduced-motion`, `qa:zoom`, `qa:i18n`, `qa:settings`, `qa:continuity`, `qa:route-sweep`, `qa:journeys` and `qa:role-e2e` all exited 0. Design included 82 student samples. The role journey covered five roles. `npm run qa:curriculum` exited 0 with 51 recorded steps and zero page errors, including the linked design, navigation and Settings checks. The machine-readable record includes the commands, timestamps, final exit codes and earlier failed attempts.
- The full app check and scoped `git diff --check` returned 0. Windows printed existing line-ending notices. Console output also included Node DEP0190 from local test process launch and server-rendering warnings in the public navigation. I kept the public page unchanged. To reduce file-watching and lint load, earlier disposable test build copies with finished receipts were retained in the local temporary work directory outside the app. No source, captured screens or app builds were removed.

## Separate visual review

I reopened the live Practice page at 320px in the in-app browser. The page title, state, action and bottom navigation fit together without competing controls. The real empty account has room below the state because there are no due lessons or learning sessions. The original layout could claim nothing was due above a real lesson. The corrected list starts with the first lesson at 247px on the 320px due screen. Horizontal overflow fell from 16 of 308 paired views to zero. The final checks found no undersized measured targets, repeated primary routes, icon defects or navigation overlaps. The 320px question still needs normal vertical scrolling. The separate hint, answer and submission controls remain available.

I inspected the before and after due rows in the app browser, the selected radio, stale and unavailable work, first offline action, full pages, dark appearance and enlarged Bengali text. The combined gallery checks the dimensions of 1,200 recorded images across Home, Learn, Lesson, Ask and Practice. Switching from the original to the current version loaded all five screens at 320px with Bengali text doubled. The automated matrix was recorded with Chromium on an isolated service. It was reviewed alongside the live staging account. It does not represent 308 separate Cloud Run sessions.

## Blocked or unverified states

- ML was intentionally disabled. No model, live voice, adaptive question generation or simulated model response was used to claim a pass.
- The personal staging student had no due questions. The active, scheduled and graded episodes were exercised on isolated backend records. Network errors and denials were controlled, with no staging permission changes.
- Browser keyboard, focus, semantics, contrast and layout checks do not establish physical device or screen-reader speech behavior. Google federated sign-in, inbox delivery and production deployment were outside this section.

## Gate decision

**Pass for the ML-off student Practice section.** This receipt covers the personal student flow and its adjacent lesson controls. Remaining student surfaces, other role designs, unverified curriculum sources and the product-wide release gate remain open.
