# Gate 1.1 · Student Home · 18 December 2026

## Scope and account state

**Passed for Student Home.** The governing specification is [Visionary Apple Premium Engineering Prompt](./VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md). [Gate 0](./GATE_0_SHARED_FOUNDATION_SHELL_2026-12-18.md) precedes this review.

- The worktree is `visionary-live-product`, branch `codex/visionary-live-product`, starting commit `2480e8c48`. The audit included staged, unstaged and untracked changes, the existing student Home reviews and the latest shared-shell captures. Earlier work was retained. Independent landing illustration edits remained outside this change.
- [Student Home](http://student.localhost:5197/dashboard/home) and [Teacher Home](http://teacher.localhost:5198/dashboard/home) use the private development Cloud Run tag `worktree-v81` and staging Cloud SQL. Local runs serve worktree UI changes. Production and normal staging traffic were untouched. All seven model feature flags remained disabled.
- The hosted test used two adult development accounts, with their reserved email addresses verified administratively. The student selected the Uttarakhand state board, English medium and Class 12. The current place was Electric Charges and Fields, page 10 of the verified syllabus. Mathematics, Physics, Accountancy and Biology reported 10, 14, 6 and 13 chapters. The session survived reload and a worktree restart.
- The separate comparison realm used the worktree API with disposable Firebase and PostgreSQL records. One learner had a quadratic equation lesson, four classes, one dated assignment and three recent rows. The other had a curriculum and no history or class memberships. Only the isolated test realm used controlled network interruptions. Its accounts did not replace the two Cloud sessions.

## Reference basis

- Sections 8.6, 8.8, 8.10 and 8.16 informed the subject collection, source disclosure, activity lists and primary button. The first three have fresh 60-second full-page desktop and mobile captures with activated media and guidance text under `frontend/artifacts/premium-gate-1-1-20261218/references/`. The button capture is in `premium-gate-0-20261218/references/buttons/`.
- The foundations in 8A.F4, F7, F10 and F17 informed color, imagery, layout and type. Schoolwork and Classroom in 8B.1–2 informed the distinction between returning to a lesson and checking assigned work. The Google Classroom navigation, screen reader and assignment references in 8B.24–25 and 8B.27 informed the class and due-work rows. These comparisons come from the requested specification.
- The reference guidance supports recognizable collections, concise text rows and clear controls for secondary information. The subject drawings, one-tap saved place, first-visit hierarchy and decision to keep the curriculum path behind its subject label are Visionary decisions. No platform artwork was imported.

## Composition decision and Section 9.8 review

I compared a subject-first grid with a smaller recent item against a continuation-first panel followed by a subject shelf. The grid made students locate work they had already started. The selected layout gives the verified destination one primary action. A first visit has one curriculum action. Returning users also see the full catalogue link under subjects. The right-hand image shares the source row on narrow screens when there is room. Enlarged text takes precedence.

- The regular Home heading remains quieter than the lesson. The hero title uses the existing Google Sans Flex scale. Its verified formula appears in the accessible name and in the disclosure. The 390px enlarged test measured the title at 40.95px without clipping. English, Hindi and Bengali keep their own line height and the curriculum retains its source language.
- Electric charges and the quadratic curve now have distinct original artwork. Labels stay outside the SVG. The illustrated subject shelf distinguishes a plotted curve, orbital model, ledger columns, leaves, globe and flask. Other recognizable fields use compact icons. Unknown identifiers retain a neutral book. The compact curriculum browser keeps its existing spines.
- The disclosure, headings, cards and actions align to the shared page edges. A 20px row radius surrounds an inset 12px cover with an 8px inset on compact rows. The desktop shelf uses four positions when width permits and avoids a lone card in a third-column wrap. The class and history lists share separators and a trailing action axis. A single list takes the available width.
- The design keeps blue for action, selection and focus. Neutral surfaces and restrained subject colors leave the primary action prominent. Icon controls keep the 1.75 stroke and fixed alignment. Chapter counts and dates use tabular figures. Normal feedback measured 180ms with the shared easing and reduced motion measured 0ms.
- The current chapter no longer appears again in Recent learning. The continuation client keeps the validated node identity. Home filters within the correct workspace and activity type. Older progress records remain reachable, including archived items. The UI retains confirmed content on a transient failure and suppresses restricted records on access failure.

## Universal page contract

| Check | Evidence |
| --- | --- |
| 1. User question | Where can I resume, and what is due? |
| 2. Primary object | A service-confirmed saved lesson, chapter, assignment, or first step. |
| 3. Primary action | Continue opens the original validated destination. The first-use action opens the curriculum. A failed read offers retry. |
| 4. Context | The source control reveals the exact title or syllabus path and date. The saved-place statement remains visible. |
| 5. Anchor | The verified title and its concept illustration share the focal area. |
| 6. Uniqueness | One matching chapter link was measured at all five hosted widths. First use omits the repeated catalogue link. Ask remains in navigation. There is no visible search bar. |
| 7. Grouping | One continuation area, one subject collection and data-backed rows. Empty activity space collapses. Memory and learning stage are disclosures. |
| 8. Authority | Continuity, curriculum outline and reading progress, learning history, practice and classroom queries determine content. |
| 9. Permissions | Personal content uses the active owner workspace. A class request remained pending until approved. The learner could not see teacher controls. Foreign board and workspace reads were denied in integration. |
| 10. Loading | The main read and each class report their own progress. Pending class reads leave the confirmed continuation available. |
| 11. Offline | Disconnected reads show an explanation. Offline retry is disabled. The test verified reconnect and resumption. |
| 12. Failure | Read failures expose retry and the existing reference where supplied. A failed refresh keeps valid rows and shows their status. |
| 13. Empty | First use has a curriculum action. Confirmed empty classes, history and review queues produce no placeholder sections. |
| 14. Order | At 320px the single action precedes the one-column subject shelf, classes, older work and disclosures. A second list column appears when space allows. |
| 15. Keyboard and accessibility | The checks include one H1, section labels, exact link activation, visible focus, native source disclosure, forced colors, Ctrl+K and reduced motion. SVG illustrations are decorative. |
| 16. Language | Matched English, Hindi and Bengali views include both themes and enlarged text. Source titles, dates and chapter counts were retained. |
| 17. Navigation | Continue, subject, class and recent links reached the exact URLs. The Home link restored the student's saved chapter. Cross-workspace actions retain service selection before navigation. |
| 18. Return | Reload restored the saved place. A new class appeared below the same curriculum after approval, without replacing the current reading. |

## Comparable rendered evidence

- [Paired review](http://student.localhost:5197/artifacts/premium-gate-1-1-20261218/review.html) · [Measurements](http://student.localhost:5197/artifacts/premium-gate-1-1-20261218/paired-results.json) · [Hosted observations](http://student.localhost:5197/artifacts/premium-gate-1-1-20261218/hosted-home.json) · [Run history](http://student.localhost:5197/artifacts/premium-gate-1-1-20261218/verification.json).
- The worktree evidence root is `frontend/artifacts/premium-gate-1-1-20261218/`. It is local and ignored by Git. `paired-before/` and `paired-after/` each contain 242 matched views. The account, workspace, URL, width, theme, locale and enlargement match. Each account contributes five widths × two themes × three languages × two text sizes × two scroll positions, plus a 720px reflow view. The widths are 320, 390, 768, 1024 and 1440 CSS pixels.
- A first attempt used a saved light preference for part of the returning pass. Class detail timing also differed. The repeated returning pass used the original saved source files for the baseline, waited for a real due date, selected system appearance through settings and verified actual rendered colors. All returning captures show four classes, one dated assignment and three older rows. Each first-use capture shows four subjects with no class or history rows. The initial files remain for inspection.
- Twelve additional matched states from `qa/before/HOME/before/` and `qa/confirmed/HOME/confirmed/` cover focus, hover, loading, failed list, recovery, stale list, stale curriculum, unavailable classwork, saved position, forced colors, continuity failure and offline. The Home reviewer also exercised exact navigation and the source disclosure. The 200% text matrix uses root text enlargement. The zoom review also tests reflow. It does not simulate a physical device.
- The hosted app browser measured 320, 391, 769, 1025 and 1441 CSS pixels after device rounding. Continue ended at 353–423px. Each width had one matching chapter link, one H1, no overflow and no alerts. The interactive review uses the exact-width isolated captures.

### Separate rendered review

The initial hosted Home repeated one chapter as a title, breadcrumb and history link. Three distinct subjects shared an identical blue book. The revised view showed the saved title once, a usable subject disclosure and distinct illustrations. A first compact pass stacked the letters of Physics. The disclosure now occupies the available width and the retest showed an intact single-line label at 320px. The first-use Hindi dark screen kept the subject list and omitted empty class and history sections. The desktop dark view showed the same reading order and aligned actions. The classroom recovery view restored the actual rows.

The paired run reduced out-of-bounds control samples from 24 to zero. All revised views recorded one heading, no clipped control bounds, no horizontal overflow, no small control targets, no icon alignment defects and no bottom navigation overlap. The minimum measured foreground/background text ratios were 4.697 to 1 in light mode and 5.643 to 1 in dark mode. The earlier minimum in dark mode was 3.355 to 1. Contrast measurements cover sampled text against its nearest opaque surface.

## Verification

- In `frontend`, the focused Home, continuity, artwork, student journey and primitive tests passed 56 of 56. The first pass had three failures concerning archived history and compact geometry. The implementation retained the Progress destination and adjusted narrow padding. The assertions stayed in force.
- `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` exited 0 in the frontend. The complete test run passed 1,022 tests. Client and server builds completed. The dedicated `node scripts/student-home-premium-review.mjs` run passed all ten width/theme samples with 19 recorded observations and zero page errors. The dated assignment was confirmed in class rows. Practice due was absent in that account.
- The `qa:continuity`, `qa:motion`, `qa:taps`, `qa:navigation`, `qa:fonts`, `qa:design`, `qa:settings`, `qa:reduced-motion`, `qa:zoom`, `qa:i18n`, `qa:route-sweep`, `qa:journeys`, `qa:role-e2e` and `qa:curriculum` commands all exited 0 in their completed runs. The second curriculum integration passed all 48 steps with zero page errors. It checked a CBSE chapter and topic, keyboard source expansion, current chapter exclusion from history, an account switch to CISCE, restricted scopes, retirement, recovery and the official source link. The last receipt is `frontend/artifacts/curriculum-integration/run-2026-12-18T09-17-36-881Z/receipt.json`.
- The first two role walks read the student document during navigation. The QA helper now waits for the dashboard URL and visible workspace after the final profile write. All five roles completed their 59 route visits. One successful run logged a pre-route Suspense hydration warning on Professional onboarding. The repeat passed all five roles with no recorded page errors. The earlier hydration warning remains recorded for the Professional review.
- The root `npm run check` completed successfully in the actual worktree and in a separate checked copy. The final live worktree run took 192.1 seconds. Earlier attempts caught repeated source inventory changes under the concurrently edited landing illustrations. The affected inventory was regenerated after reviewing those changes. A malformed local command was corrected. The separate copy initially lacked imported TypeScript files and two installed dependency links. The completed snapshot includes them. All 13 changed Home production and QA files have identical hashes in both successful checks.

## Hosted records and remaining limits

The teacher created a private development class named Class 12 · Electrostatics. The single student requested entry through Join. The teacher approved that request through Invite. Student Home then opened the enrolled class. Teacher Home showed one learner, one active class and zero assignments. The enrollment and accounts are retained for development. No work was issued to a live learner. The hosted chapter has no published topic rows. A reader can open the official syllabus on page 10. The data source and publication gaps remain documented in Gate 0.

The broad route walk verifies basic rendering and identity. Later sections need their own full service, accessibility and design reviews. Physical devices, manual screen-reader speech, external mailbox delivery and Google provider login remain unverified. No claim is made for unpublished curriculum, model behavior, production deployment or a release decision.
