# Compact subject previews on Home · 22 December 2026

## Decision and ownership

This founder follow-up revises the Home section of [the earlier subject review](HOME_SUBJECTS_2026-12-22.md). Work stayed on `codex/file-home` between `7a2f4d79de6df026b4464532193396c746b20c72` and `08a87dde25ce8cadb89fbfd8030ca17662d535d6`. The local dev reference was `a1f744ff64243518cbdd0a9131c8145a0f878607`. No Jira issue was selected or transitioned.

Codex implemented the frontend and automated checks. The independent dev_review agent approved `816cfe0708e295ecad7a0f78fc735d5076348665` for local integration and raised a wording concern for partial results. The reviewer approved `0aa1cda082dd2918208309c03d9f6d95484d11e2` after examining that change, the keyboard checks and 32 focused tests. The reviewer then approved the final source at `08a87dde25ce8cadb89fbfd8030ca17662d535d6` after checking the CSS selector for both artwork variants and the browser geometry assertion.

## Product decisions

The design question was whether a returning user can identify the work to resume and reach a different subject or a class in one step.

- Students see up to four subjects on wider screens and two in a narrow layout. The preview prioritises saved reading, then unfinished practice, then student preferences and curriculum order. Only current subject IDs are eligible. Search and Learn retain the full curriculum. A card opens that subject in Learn. The numbered link opens Learn with the full set.
- Teachers see up to two subjects. A lesson draft without a matching assignment comes first, ordered by the most recent verified edit. The disclosure shows the number of available subjects, expands the collection in place and gives access to the teaching library. When results are pending or partial, the control says “Show more”. With one or two subjects the library is already linked. A single lesson action is aligned with the draft title on wide screens, leaving space for classes and assignments.
- This preserves the existing account boundaries, progress indicators, study destinations and search. No new persistent state or service contract was introduced. English, Hindi and Bengali include the new controls.

## Verification

- On Student Home at port 5197, the 14-subject account showed four cards. The all-subjects link opened 14 Learn entries. Searching for Sociology opened the corresponding subject even though its card was absent from Home. The top action opened the project that matched the displayed title. At the same desktop width the Classes and Recent learning headings moved from approximately 1,015 to 637 pixels from the top of the viewport.
- On Teacher Home at port 5198, the three-subject account showed two cards. Enter revealed the third and Space collapsed the section. An early 390-pixel check exposed a grid rule that squeezed the text. After the correction both cards stacked with readable labels and progress. Edit lesson opened the matching draft. Both tabs were returned to Home. At a desktop width of 1,643 pixels, the primary action started at y=253 on Student and y=254 on Teacher after the final CSS update.
- Codex ran `npm run check` in the application root. The first run detected a stale inventory after the final label edit. After regenerating the inventory, the run at `0aa1cda082dd2918208309c03d9f6d95484d11e2` exited 0 at 23:39 local time. All 1,585 tests passed across five suites (175, 35, 5, 6 and 1,364). The checks included lint, both type checks, layout, inventory and both builds. Vite reported a mixed static and dynamic import for an existing landing page.
- The first production-build Edge run on `816cfe070` passed with 44 checks and 80 captures in `artifacts/research/visionary-file/home-preview-816cfe070/`. The role tests used synthetic accounts, an isolated schema on a loopback PostgreSQL instance, local Firebase emulators and a private test object store.
- The complete second run on `0aa1cda08` exited 0 at 23:46 with 45 checks and 81 captures in `artifacts/research/visionary-file/home-preview/`. It covered Student and Teacher at ten widths from 320 to 1,440 pixels. Science became the first preview card after saving a topic. The Teacher fixture expanded from two to four entries, confirmed the button state, collapsed the list and reopened the saved test draft through the exact published topic. The screenshot also revealed the tall fallback layout for a lesson without a subject illustration. The last change extended the compact single-action style to that case.
- Codex reran `npm run check` on `08a87dde2` at 23:48. It exited 0 with all 1,585 tests and both builds passing. A focused Edge test on that same source used the Teacher portion of the journey with a fresh classroom fixture. At 1,440 pixels the heading began at y=241.8 and the Edit lesson action at y=243.2. Keyboard expansion, collapse and opening the saved draft passed. See `artifacts/research/visionary-file/home-preview-alignment/journey.json` and `teacher-all-subjects.png`. This last run targeted the desktop layout change. The complete two-role workflow ran on the preceding candidate.
- Test evidence stays outside Git. The isolated database was stopped. The Student and Teacher readiness endpoints both returned HTTP 200.

## Boundaries

These are local browser measurements and engineering checks. The design assessment reflects the observed paths to a lesson, a project and a class. No independent user study or engagement analysis was performed. The existing limits on recent reading, practice pages and verified teaching material from the previous review still apply. Teacher entries can represent separate grades of the same subject. No backend, ML, hosted acceptance, remote Git update, dev merge or production deployment was part of this follow-up.
