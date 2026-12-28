# Gate 2.2 · Teacher Prepare and lesson drafts · 18 December 2026

## Scope and account state

[Teacher Home](./GATE_2_1_TEACHER_HOME_2026-12-18.md) precedes [§13.2](./VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md). I reviewed the signed-in worktree, local edits, artifacts, classroom clients, route owners and existing CSS on `codex/visionary-live-product`. The [verification record](http://teacher.localhost:5198/artifacts/premium-gate-2-2-20261218/verification.json) lists all six owner files and comparison hashes. No public, production or model change.

On [5198](http://teacher.localhost:5198/dashboard/prepare), the development teacher opened Superposition of electric fields from the list in the personal workspace served by tagged staging Cloud Run. I entered two paragraphs and one question, waited for confirmation, opened the private preview and reloaded. Both values matched exactly. No shared class copy, invitation or publication was needed. The before and after teacher accounts used the real application service, isolated PostgreSQL and Firebase emulators. One had no drafts or classes. The other had a class, one lesson without instructions and one with two questions. Failure injection only affected these isolated tests.

## Reference basis

I reviewed Apple’s [Text fields](https://developer.apple.com/design/human-interface-guidelines/text-fields), [Text views](https://developer.apple.com/design/human-interface-guidelines/text-views), [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons), [Disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls) and [Schoolwork for Teachers](https://support.apple.com/en-gu/guide/schoolwork-teacher/phxf6c7e1085/ios). The four desktop and phone captures after the 60-second waits, text records of 4,943, 2,172, 16,221 and 2,848 characters and their manifests are under `frontend/artifacts/premium-gate-2-2-20261218/references`. The specification’s Google Classroom teacher draft, keyboard, publication and Material text-field guidance informed the comparison. The documented principles support persistent labels, native editing, explicit actions and disclosure of optional information. The wider measure for instructions, use of a single writing column and distance between groups come from this product’s rendered lessons.

## Composition and §9.8 review

A persistent index above the editor pushed the actual work below the first viewport. A split pane would shorten the writing measure and leave the index competing for attention. The selected route now shows one lesson with Back to lesson drafts. The list keeps creation, dated links and pagination. The lesson has its own title, goal and instructions, questions, optional source, save state and a separate class step. A preview reads the current fields, including unsaved changes, in a native dialog. A blank preview explains what to add. The existing contract has one instruction value, so a short hint invites the goal first. No independent objective, completion flag or publication status was invented.

- Labels sit 8px from their controls. Fields are 16px apart and major groups 24px apart, expanding to 32px on wide layouts. At 320px the preview label fits next to the heading by omitting the decorative eye. At 1440px the text measure is 760px. The last panel alone has a quiet background and a 16–28px inset. Its corners and native fields use the existing panel and control radii.
- The first review found a remove control touching a question field and a loose header on desktop. The remove button now has a 48px row, independent of wrapping. Its label reserves 52px at the end. The input accepts visual wrapping, with pasted line breaks converted to a space to respect the one-line question contract. Plus, remove, back, forward, close and preview use 1.75 strokes and fixed optical sizes. No decorative image competes with the lesson.
- The preview split a word at 320px with doubled type. Fixed 16px outer margins keep the title readable and the content scrolls vertically within the viewport. Dates and question numbers use tabular figures where supported. Self-hosted Google Sans Flex and Google Sans, translated interface copy, native focus handling and the existing D1 180ms color response remain. Reduced motion removes the list transition. No new search field, style layer or role fork. The existing library topic lookup stays inside the published collection.

## §11 · Page contract

| Question | Decision |
| --- | --- |
| 1. Intent | Is this lesson ready for a class? |
| 2. Object | One teacher-owned, revisioned preparation. |
| 3. Action | Create or resume a private draft, check it, then choose a class to receive a separate draft. |
| 4. Context | Title, goal, instructions, question order, curriculum source and saved or unsaved state. |
| 5. Anchor | Teacher-authored content and a clear title on the writing edge. |
| 6. Uniqueness | The index and current document have separate routes. A single Back link restores the list. |
| 7. Containers | Dividers separate related fields. The class step alone has a surface. Source details expand in place. |
| 8. Authority | Classroom list, preparations, library, exact preparation read, versioned command receipt and assignment readback. |
| 9. Permissions | Teacher, personal workspace, class membership and record authorization remain server-owned. A denied lesson never substitutes cached private work. |
| 10. Loading | The list and selected lesson each have a pending status until a real response is available. |
| 11. Offline | Keep confirmed content, explain reconnection, pause saves and class changes, recheck on reconnect. |
| 12. Failure | Failed reads offer Retry when recoverable. Save retry retains the command. Conflicts allow loading the saved version or keeping local edits. |
| 13. Empty | A confirmed first visit has a named field. Missing instructions block class handoff. A teacher without classes can open class creation. |
| 14. Responsive order | Back, heading, Preview, title, instructions, checks, source, save status, class. Actions wrap as units. |
| 15. Keyboard and assistive technology | One h1, linked hints and errors, native fields and selectors, named removal buttons, focus recovery and Escape. |
| 16. Language | English, Hindi and Bengali UI with localized dates and numbers. Saved teacher content retains its language. |
| 17. Routes | Preserve lesson and lessonAfter, class, assignment and step=prepare. The copy is checked against the targeted class and draft. |
| 18. Return | Autosave restores text and selection. Back from the assignment returns to the original private lesson. Reload verifies saved edits. |

## §§19 and 20 · Comparable rendered evidence

[Compare 272 views](http://teacher.localhost:5198/artifacts/premium-gate-2-2-20261218/review.html) · [Service checks](http://teacher.localhost:5198/artifacts/premium-gate-2-2-20261218/service.html) · [Measurements](http://teacher.localhost:5198/artifacts/premium-gate-2-2-20261218/paired-results.json)

The manifest pairs `before` with `final` under `frontend/artifacts/premium-gate-2-2-20261218`. It verifies viewport, theme, text scale, route, locale, actual workspace, account and server record digest on both sides. Four states cover a first visit, populated list, blank lesson and saved lesson across five widths, two themes, 100% and 200% text and all three languages. The lower class step, forced colors and keyboard focus supply the extra captures. The separate zoom suite checks zoom. The table measures the English saved lesson in CSS pixels.

| Width | Text left | Measure | Title field top | Instructions top | Question top | Class action top |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 320 | 20 | 274 | 420 → 243 | 516 → 387 | 979 → 766 | 1330 → 1453 |
| 390 | 20 | 344 | 420 → 243 | 516 → 387 | 931 → 766 | 1248 → 1371 |
| 768 | 128 | 590 | 364 → 271 | 460 → 391 | 855 → 694 | 1107 → 1186 |
| 1024 | 159 | 784 | 368 → 271 | 464 → 391 | 859 → 646 | 1111 → 1143 |
| 1440 | 449 | 760 | 380 → 279 | 476 → 399 | 871 → 654 | 1123 → 1151 |

The class action moves down intentionally. Questions have room to wrap and the class step explains that the copy remains unpublished. I inspected the narrow English and Bengali editors, Hindi class step, doubled Bengali list, desktop editor and phone source and dialog views. The 5198 app browser confirmed the compact layout at 320px and the same desktop writing edge for the heading, fields and questions. The full matrix used headless Chromium. Detected overflow fell from 12 views to zero, undersized targets from six to zero. The final pairs had one h1 and no measured overlap, escaped controls, stroke issues or duplicate destinations. The minimum sampled text contrasts were 4.697 to 1 in light and 5.643 to 1 in dark mode, excluding forced colors and disabled controls.

## §§22–24 · Verification, recovery and limits

- 260 focused tests, 63 shared tests and the scoped whitespace check passed. The final app-root `npm run check` passed in 352.8 seconds. Its frontend `npm run lint`, `npm run typecheck`, `npm run test` (1,029 passed) and `npm run build` all completed.
- Frontend `qa:fonts`, `qa:navigation`, `qa:motion`, `qa:taps`, `qa:design`, `qa:reduced-motion`, `qa:zoom`, `qa:i18n`, `qa:continuity`, `qa:role-e2e`, `qa:route-sweep`, `qa:journeys`, `qa:settings` and `qa:curriculum` passed. There were 51 curriculum checks with zero page errors and an additional teacher design run covering 81 samples.
- I opened the comparison viewer and the 28-image service gallery in the app browser. The four sets `service`, `recovery`, `conflict` and `handoff` contain 47 assertions. They cover edit focus, error messages, question removal, keyboard selection, Back, unsaved changes, long multilingual instructions, offline retention, reload, interrupted reads and writes, invalid links, a real 404 for another teacher, both revision conflict choices, CBSE 9th English source attachment and removal, and retry after loss of a committed copy response. That retry reopened the same assignment with published=null and all four saved fields. No learner was sent work.
- The first title-error selector matched the closed preview. The corrected test uses visible status. Shift+End selected 38 characters of a 46-character paragraph at phone width, and that exact selection was saved. Direct navigation sometimes used server markup and Back reused the cached index. I interrupted uncached navigation instead. Reusing identical edits was insufficient to cause a second conflict, so the two writers used distinct text. The first uninstrumented retry assertion was inconclusive. On the repeated save the two requests carried the same command and expected revision 8. The confirmed revision was 9.
- The handoff destination belongs to §13.3. Its screenshot shows a small class link and two tabs outside the initial narrow viewport. Those remain for the Classes pass. The main lesson comparisons exclude that destination. Physical devices, a spoken screen reader, Google sign-in and live inference remain unverified. Production was untouched.

## Decision

**Pass for Teacher Prepare within the tested scope.** Gate 2.3 covers the class destination, assignments, review and gradebook. No later section is certified here.
