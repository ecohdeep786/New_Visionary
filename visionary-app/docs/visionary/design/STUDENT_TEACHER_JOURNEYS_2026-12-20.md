# Student and teacher journeys

20 December 2026 · Local visual and interaction review · Independent review pending

[Browse 231 captures](../../../artifacts/research/journey-review-20261220/Visionary-journeys.html) · [View the 399 viewport checks](../../../artifacts/research/journey-review-20261220/Viewport-checks.csv) · [Open the patch](../../../artifacts/research/journey-review-20261220/Visionary-journeys.patch)

Use the role and screen controls to move through 65 views. Select a screenshot to zoom. At 390 pixels, 12 screens have a Before button. Start with Teacher → Ask, Teacher → Teaching insights, Student → Classes and Student → Practice. Earlier images were taken in the same local workspaces. A change in the saved state can affect the content.

[Phone preview](../../../artifacts/research/journey-review-20261220/Journey-preview.png) · [Tablet preview](../../../artifacts/research/journey-review-20261220/Tablet-preview.png) · [Desktop preview](../../../artifacts/research/journey-review-20261220/Desktop-preview.png)

## What changed

The supplied `apple visual rule.svg` connects Apple design guidance and Google workflows with real product needs, implementation, browser testing and independent review. I used live course, class, assignment and project states for the signed-in review. The gallery omits personal profiles, class codes, student answers, names and individual grade records.

| Task | Design decision | Reference |
|---|---|---|
| Find a subject and resume reading | Subject symbols carry through to the chapter. The source includes an official reading link even when a chapter has no separate topics. A chapter list appears beside it when there is room. The phone layout uses one back link. The tablet and desktop layouts keep the full path. | [Apple layout](https://developer.apple.com/design/human-interface-guidelines/layout) and [Books](https://apps.apple.com/us/app/books/id364709193) |
| Make sense of an empty view | Small original drawings identify practice, reading history, projects and support. Screens with content give space to the work. Public introductions use the existing photographs. Sign-in uses one role symbol. | [Apple images](https://developer.apple.com/design/human-interface-guidelines/images) and [writing](https://developer.apple.com/design/human-interface-guidelines/writing) |
| Ask a question | A visible Save control describes what the first step does. The draft remains private. An unavailable response service is disclosed before use. | [Gemini composer on Mobbin](https://mobbin.com/screens/0ad6d88c-71be-4e67-a25b-d34e57ff863d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Write and preview a lesson | Desktop puts instructions and class choices side by side. Phones follow the writing order. Assignment previews open in a sheet with a named close button. | [Apple Notes on Mobbin](https://mobbin.com/screens/f3dafb4e-2677-4bde-9b7d-9cd0095b5766?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp), [Apple sheets](https://developer.apple.com/design/human-interface-guidelines/sheets) and [Google Classroom on Mobbin](https://mobbin.com/screens/0c8ad6a6-6431-409c-adb8-a28e69eac853?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Review a class | Insights displays the service totals for classes, students, assignments and work awaiting review. The class list keeps its names and symbols together. | [Apple Health on Mobbin](https://mobbin.com/screens/97104df5-f817-4e56-80a0-0c46eee67e06?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp), [Schoolwork](https://apps.apple.com/us/app/schoolwork/id1355112526) and [Google Classroom assignment guide](https://support.google.com/edu/classroom/answer/6020273?hl=en) |
| Find an update or a setting | Inbox actions have their own space. A settings link appears only when its destination exists. Teacher Connections gives one explanation and a route to Students. | [Apple Mail on Mobbin](https://mobbin.com/screens/01bef0fe-a2b6-435e-8fc9-bf84ca11a75f?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) and [Apple sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars) |

## Verification

The browser ran locally against the existing student and teacher hosts. The screen and width combinations below count distinct checks, including open dialogs, menus and alternate appearances. They are not counts of independent routes or completed transactions.

| Nominal width | Checks |
|---|---:|
| 320 px | 45 |
| 390 px | 118 |
| 834 px | 116 |
| 1440 px | 116 |
| 1920 px | 4 |

The 56 student and 62 teacher views cover the personal workspaces available to these accounts, the public introductions and study-stage dialogs, and isolated signed-out forms. I checked all 118 at 390 px. The two phone navigation menus have no equivalent desktop sheet. Dark appearance and reduced motion were sampled on reading, practice, projects, questions, classes, insights and lesson editing. Browser rounding can change a capture by one pixel.

- **Reading and work.** Checked subjects, syllabus, chapters, reading sources, classwork, submission history, private study, project editing, draft creation, cancellation, progress and notifications. A saved reading position and a lesson session now have distinct labels.
- **Teaching.** Checked class creation, assignment creation, the class library, lesson drafts, both previews, attachment selection, student search, submissions, gradebook and Teacher Growth. The picker returned an error once and loaded on retry. The cause of the intermittent response remains unconfirmed.
- **Forms and navigation.** Inspected account entry, email, recovery and password reset layouts in a separate local preview with authentication offline. Verified the settings anchors, workspace chooser, privacy, support, billing availability and account menus in the signed-in sessions.
- **Measurements.** No horizontal overflow was detected in the recorded main columns or public documents. Three centred tablet sheets crossed the content column into the sidebar area. A separate viewport check confirmed that all three and their controls fit. Closing the assignment preview restored focus and left the instructions unchanged. The CSV leaves control measurements blank on standalone public and account pages.

## Engineering handoff

The implementation is in the active `codex/visionary-live-product` worktree, based on `2480e8c48fb6298519494726046c0d445f0111b8`. The patch uses the exact local files at the start of this pass, including earlier workspace work. It is an incremental review artifact. Applying it to the already updated workspace would repeat the changes. The patch was checked on independent copies with forward and reverse application and a byte comparison. No database migration, service contract change, commit, push or deployment was made.

The final frontend runs finished on 20 December between 08:45:12 and 08:45:56 UTC. `npm test` passed 1,079 tests with no failures or skips, including six new regressions. `npm run lint`, `npm run typecheck`, `npm run build` for browser and server, the product surface audit and the repository layout check all exited successfully. Updated browser scripts passed syntax checks. The inventory includes 72 app routes across all roles and 1,936 control declarations. It describes the codebase, not the number of interactions tested.

## Remaining checks

No account was created. Authentication, email verification, first-time onboarding, payment, delivery of generated replies, unavailable Build tools, live sharing and invitations still require appropriate test accounts or services. Review reached editors and previews without publishing assignments, changing grades, sending work or performing destructive actions. Normal navigation may save reading positions or preferences. The emulated viewports do not establish behavior on physical iPhones, iPads or Safari. Independent review of an exact candidate commit and hosted acceptance remain open.
