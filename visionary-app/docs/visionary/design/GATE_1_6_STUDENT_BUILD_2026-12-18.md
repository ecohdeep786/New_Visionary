# Gate 1.6 · Student Build · 18 December 2026

## Scope and account state

[Build on 5197](http://student.localhost:5197/dashboard/build) · [Six student sections](http://student.localhost:5197/artifacts/premium-gate-1-6-20261218/student.html) · [Compare Build](http://student.localhost:5197/artifacts/premium-gate-1-6-20261218/review.html) · [Full pages](http://student.localhost:5197/artifacts/premium-gate-1-6-20261218/scroll.html) · [Saved work and recovery](http://student.localhost:5197/artifacts/premium-gate-1-6-20261218/service.html) · [Measurements](http://student.localhost:5197/artifacts/premium-gate-1-6-20261218/paired-results.json) · [Commands and results](http://student.localhost:5197/artifacts/premium-gate-1-6-20261218/verification.json)

The [Practice receipt](./GATE_1_5_STUDENT_PRACTICE_2026-12-18.md) precedes this section of the [engineering specification](./VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md). I worked on `codex/visionary-live-product` in the named worktree, preserving the uncommitted project code, account and upload boundaries, lesson routes, revision receipts and shared styles. The QA report records hashes for the owner files before and after. No public landing or role-specific stylesheet edits belong to this section.

I used the signed-in adult test account for the personal student workspace in the app browser. The worktree proxy reached the development Cloud Run revision on 5197. I started with an empty project list and created one private project, Electric field lines. I saved two paragraphs as revision 1, refreshed and read them back. After the change, I opened Preview, returned to the editor, checked the version date and went back. Filtering by Completed produced a genuine no-match state. All projects restored the original row and opened the same document. The project was left as a private draft. I did not grade it, upload a file, publish it or change server flags.

## Reference basis and composition

- The folder `frontend/artifacts/premium-gate-1-6-20261218/references/` contains full guidance, metadata and 390px and 1440px captures for [Split views](https://developer.apple.com/design/human-interface-guidelines/split-views), [Text views](https://developer.apple.com/design/human-interface-guidelines/text-views), [Disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls) and [Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars). I applied [Layout](https://developer.apple.com/design/human-interface-guidelines/layout), [Typography](https://developer.apple.com/design/human-interface-guidelines/typography), [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) and the [Schoolwork student guide](https://support.apple.com/guide/schoolwork-student/welcome/ios). The comparison with Google Classroom and Material in the engineering specification informed the exact activity handoff, status filtering and the distinction between a draft, work in progress and a saved version.
- The Apple guidance groups frequent actions, keeps long text readable and reserves simultaneous panes for sufficient space. My visual finding was that the original editor showed a 48px working area and then repeated the same content in a much larger preview. Technical details and the primary document all competed at the same level. The list repeated onboarding copy after pressing New project.
- I evaluated retaining both panes on desktop. An ordinary document only needs one reading measure. A single writing area gives the text the full width in both modes. Source-enabled workspaces can still use the extra width for source, run and deployment controls. The editor stays mounted when Preview is open. The project title and source selection are independent of the body and its selection.

## Sections 9.8 and 25 · Craft and subtraction

- The title, list, document and secondary groups share one leading edge. The compact margin is 20px. The new project state and form use 20px of inner space on phones and 24px on wider screens. The outer radius is 24 or 28px, the title field uses a 12px control radius and the document has a 16px inset. A 4px gap connects each row’s title and status. Larger gaps and thin dividers separate document, files, milestones and history.
- The local Google Sans Flex and Google Sans stack remains in use. The page scale changes from 24px at compact widths to 28px on desktop. A measured 20/28 heading identifies the working document, a 16px field with 1.625 leading keeps nine rows readable and revision numbers use tabular figures. The editable name wraps. Display labels come from the project copy owner in English, Hindi and Bengali. Server status values remain unchanged. Dates use the product locale map and explicitly display Indian Standard Time.
- I removed the repeated title, generic introduction, decorative artwork and row icons, empty directions below the creation form, the static search field and disabled search preview. New project, Back, the row chevron, Add file and the disclosure icon use the shared 1.75 stroke with shrinking disabled. The global keyboard shortcut remains. The D1 fast duration and `--ease-out-apple` govern the disclosure rotation, with reduced motion respected.
- Creating and saving keep their own busy labels. Retry appears only when a response needs recovery. I kept one status filter, the separate Save my place checkpoint, the explicit Save version action and the source-specific return link. A simulated lost response used the identical command ID on retry and produced one project and one revision. The form restores keyboard focus after Cancel.

## Section 11 · Page contract

| Question | Answer |
| --- | --- |
| 1. Intent | Start a private project, resume existing work or use a published lesson as the source. |
| 2. Object | The account’s scoped collection, current working document, files and stored versions. |
| 3. Action | Start, open or save a project, according to the current view. |
| 4. Context | The title, revision, saving state and applicable lesson are visible. Earlier revisions stay under Version history. |
| 5. Anchor | The first creation action, list title or editable project name leads, followed by the document. |
| 6. Destination | One destination per project row. The collection action is absent while creating. Preview replaces the editing region. |
| 7. Grouping | A single creation form or state gives way to flat rows. File attachments, milestones and versions remain separate from the editor. |
| 8. Authority | The private project service supplies features, collection, cursor, project head, file permissions, drafts, activity checkpoints and version manifests. Source, runs and releases require their own capabilities. |
| 9. Permissions | A foreign account and a revoked owner cannot replay source drafts. A denied collection read drops rows. The unavailable editor remains read-only with a route back to Learn. |
| 10. Loading | The pending read has a status. Saving, creation and history reads have their own feedback. |
| 11. Offline | Opening and creating are blocked while disconnected. A current edit is retained, leaving requires a choice and the draft can save on reconnect. Source editing rechecks its server revision. |
| 12. Failure | Unconfirmed writes retain command IDs, request references appear when supplied and recovery is separate from the version conflict choice. |
| 13. Empty | A confirmed empty list offers creation. A filtered no-match state keeps the filter. A form or unavailable lesson cannot trigger the first-use state. |
| 14. Responsive | One editor or preview at a time. Controls wrap. The collection and standard editor have a bounded width, with a wider workspace for enabled source tools. |
| 15. Semantics | One H1, accessible document and project inputs, named actions, native checkboxes, status select, history summary, dialog and keyboard Preview. |
| 16. Languages | Controls and dates use the selected locale. Authored text stays intact. The long-title record wraps on narrow screens. |
| 17. Routes | Legacy artifact, project, learning, activity, revision, run, review and private release links keep their query semantics. |
| 18. Return | Dashboard continuation restored history. A separate sign-in restored a draft, selected text, status and milestone with the project at its original saved revision. |


## Sections 19 and 20 · Comparable evidence

All paths below are under `frontend/artifacts/premium-gate-1-6-20261218/`. The 354 pairs match the same account, record and destination at the same viewport, scale and theme. `before/` and `final/` contain 337 pairs including the empty collection, creation form, populated list, editor and history in English, Hindi and Bengali at each of the five widths, both themes, and 100% and 200% type. The additional checks include forced colors, filters, and 720 by 450 CSS pixels for the reflow of a 1440 by 900 viewport at 200%. `before-edge/` and `after-edge/` add 17 matched states. Preview has a separate final capture because it is a new view.

| Width | Shared title, row and document left edge | Panel inset | Gap after heading | First project top before → after | Writing area width × height |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 320 | 20 | 20 | 28 | 398 → 278 | 274 × 268 |
| 390 | 20 | 20 | 28 | 398 → 232 | 344 × 268 |
| 768 | 128 | 24 | 36 | 304 → 260 | 590 × 268 |
| 1024 | 159 | 24 | 36 | 280 → 260 | 784 × 268 |
| 1440 | 449 | 24 | 36 | 292 → 268 | 760 × 268 |

Positions in CSS pixels use English light at default size. The writing area was 48px tall at every width. At 390px the document starts at 323px instead of 381px. At 320px the first creation action moved from 510px to 299px. This puts the decision and enough context together in the first viewport.

- The final pass found zero overlapping or out-of-bounds controls and zero visible horizontal overflow. The original offscreen screen-reader headings were excluded from visible bounds. Views with targets below 44px fell from 69 to zero. Views with visible search went from 71 to zero and those without the expected single H1 went from 130 to zero. Measured minimum text contrast was 4.697 to 1 in light and 5.643 to 1 in dark.
- In `before-scroll/` and `before-doc/` versus `final-scroll/` and `final-doc/`, the 30 full-page comparisons include contiguous scroll positions. At 320 by 844 the empty, creation and list screens took 25, 191 and 74px of vertical scrolling respectively. All three fit after the edit. The editor took 1094px of scrolling before and 482px afterwards. In dark at 200% it took 4709px before and 1761px afterwards. Longer content can scroll.
- I reviewed the real project in the app browser, the compact Preview and filter states and the local comparisons including the 390px editor and Indic scripts at enlarged size. The matrix uses an isolated authenticated browser with the real service implementation. It is separate from the development cloud account. In QA, held requests, 403 and 503 responses and a dropped acknowledgement were controlled interventions. Browser offline mode retained unsaved work. No outage or permission change was made on the shared service.
- My final review caught an editor that was still visible under Preview because field styling defeated its hidden attribute. Moving the hiding boundary to the wrapper fixed it. The selection and draft survived the switch. I repeated the history scroll capture after the reading position had finished saving. The project continuity test now identifies the document separately from the wrapping title.

## Sections 22–24 · Verification

- The focused checks passed 100 of 100 and the overlapping shell run passed 63 of 63. The scoped whitespace check passed. From `visionary-app`, `npm run check` passed, including frontend `npm run lint`, `npm run typecheck`, `npm run test` (1029 passed) and `npm run build` for the client and server.
- The 13 frontend commands `npm run qa:fonts`, `npm run qa:navigation`, `npm run qa:motion`, `npm run qa:taps`, `npm run qa:design`, `npm run qa:reduced-motion`, `npm run qa:zoom`, `npm run qa:i18n`, `npm run qa:continuity`, `npm run qa:role-e2e`, `npm run qa:route-sweep`, `npm run qa:journeys`, `npm run qa:settings` passed, including design across all five roles. `npm run qa:curriculum` passed its 51 steps with no browser errors.
- `service/sources.json`, `service/apps.json` and `service/device.json` record the isolated source and permission checks, private app review, published snapshot continuity and project-only portion of the cross-device suite. The second sign-in restored selection and draft after browser close. The saved Home checkpoint opened history. A different account could not see the previous project source. The isolated worker used disposable storage.
- [Lesson evidence](http://student.localhost:5197/artifacts/premium-gate-1-6-20261218/service/origin.json) records the published-study handoff. The first probe incorrectly assumed a step query would select Build. Using the actual Build step control opened the published topic in the project form. Creation returned 201. The session and edition survived a fresh read, reload and exact lesson return. After a replacement edition the old source no longer offered creation.

## Blocked or unverified states

There was no physical keyboard, device farm or spoken screen-reader review. The browser checks cover keyboard operation, focus, labels and layout. ML stayed disabled. No live inference, real public deployment or production account access was tested. The existing Node DEP0190 warning and public MobileNavigation server-render warning were visible during tests. These checks do not certify production or the completeness of unpublished source data.

## Gate decision

**Pass for Gate 1.6 with ML off.** The next section is Gate 1.7, student Classes and class detail. Other roles and final integration remain separate reviews.
