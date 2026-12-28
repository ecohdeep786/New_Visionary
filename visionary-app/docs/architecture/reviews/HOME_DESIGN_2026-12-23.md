# Student and Teacher Home · 23 December 2026

## Design standard

A person returning to Home should be able to name the work, tell what changed and choose the next action. Keep visual details that help recognition, reading or navigation. Use Visionary’s own identity and the familiar layout and writing conventions in [Apple’s layout guide](https://developer.apple.com/design/human-interface-guidelines/layout) and [writing guide](https://developer.apple.com/design/human-interface-guidelines/writing).

- Keep the primary action directly beneath its title and context. Give a second action a text label that tells people where it goes. One action gets the filled button.
- Use the original subject or class cover once in the current work panel. Keep it upright on a neutral surface. The header bot is an interactive shortcut with a visible label. Avoid ornamental objects, display effects and color changes that have no meaning.
- Show the current state once. A teacher reviewing a published assignment with unpublished changes still needs to see its published deadline. An undated assignment belongs under **Assignments**. An unavailable count cannot support an all-clear message.
- Use the same hierarchy in both roles. Keep subject selection, reading position and class identity above app updates. Keep storage in navigation.
- Verify at phone, tablet and desktop widths. Check the actual labels in the long-title state. Tab through the header and both actions. Keep the order, focus ring, touch targets and correct destinations when the layout changes.

[Apple Books Home](https://mobbin.com/screens/55584e59-48c8-4587-9c69-9099a12d8957) and [Google Classroom](https://mobbin.com/apps/google-classroom-web-4ccc5b8e-858f-4ce6-92b9-25a7bc669ef1/ef93c740-7e2c-4fcd-9104-1dd848e901e2/screens) were inspected in Mobbin through the in-app browser. Returning to a book and recognizing a class were the relevant interactions. The Home illustrations and bot are Visionary assets.

## Ownership and review

This local founder follow-up continues the [compact subject review](HOME_PREVIEW_2026-12-22.md). Codex implemented the changes on `codex/home-design`, based on `123cadf979f39346244a0d8d055b280863347a86`. The final source is `516d46c66fb965673d8a17617d56916dbc4a8da2`. It covers Home components, styles, assignment ordering, regression and browser checks, and the generated surface inventory. No backend, schema, ML, data contract or permissions changes were required.

The independent dev_review agent held the first candidate after reproducing a missing published deadline with six older drafts. The fix evaluates the earliest published date independently of the draft marker and the preview limit. The reviewer approved the corrected logic and subsequently approved the final source for local integration on 23 December after 39 focused tests and a cumulative diff check. The student_design agent inspected the separate live checkout and the bot route.

## Verification and boundaries

- Codex exercised the existing signed-in Student and Teacher views at ports 5197 and 5198. The Student actions opened the reviewed submission and a saved project. The Learn link exposed all 14 subjects, including the book with a saved chapter. The Teacher shelf expanded and collapsed with the keyboard. Both the saved lesson and the preparation workspace opened. Phone checks covered 320 and 390 CSS pixels, with additional tablet and desktop inspection. Focus proceeded from the header shortcut through the primary and secondary actions.
- The live checkout has additional in-progress features. It prioritizes feedback and shows a submission queue. Its Home changes preserve those features and remove duplicate dates and conflicting status messages. Its bot opens **Question drafts** with replies disabled. These live-only adaptations remain in that checkout. The dev-based source retains **Ask Visionary** and its existing recommendation logic. Nine focused tests and scoped lint passed on the live files.
- On the final source, `npm run check` exited 0 at 11:19 local time on 23 December. The six test groups reported 175, 35, 5, 12, 6 and 1,367 passes, for 1,600 total with no skipped or failed tests. Lint, both TypeScript checks, the surface and authority checks and both Vite builds passed. `git diff --check` passed.
- The isolated Edge journey used synthetic accounts with disposable PostgreSQL, Firebase emulators and local object storage. The Home checks covered 320, 375, 390, 600, 768, 820, 1024, 1100, 1280 and 1440 CSS pixels for both roles. They checked header search, bot artwork, title and cover separation, primary button position and size, progress, subject limits, class width, recent work and storage. Keyboard expansion led to the correct lesson draft. The first attempt on port 5061 stopped before a browser opened because Node fetch rejected that port. The retry used port 5054.
- The retry of `node frontend/scripts/qa-file-journey.mjs` on the final source exited 0 at 11:24. The local report at `artifacts/research/visionary-file/home-finish/journey.json` records 45 checks and 81 screenshots across the Home and File workflows. The disposable database was stopped, and both live readiness endpoints returned HTTP 200.

These checks cover local navigation and rendering. They do not establish how learners or teachers will feel or how frequently they will return. No human usability study, screen reader certification, hosted acceptance, Jira transition, remote push, dev integration or production deployment was performed in this pass.
