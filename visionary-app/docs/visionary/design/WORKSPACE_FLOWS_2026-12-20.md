# Student and teacher workspaces

20 December 2026 · Local design and engineering review

[View the screenshot gallery](../../../artifacts/research/workspace-flow-20261220/Workspace-review.html) · [Compare Ask](../../../artifacts/research/workspace-flow-20261220/Ask-comparison.html) · [View all checks](../../../artifacts/research/workspace-flow-20261220/Viewport-checks.csv) · [Review sources](../../../artifacts/research/workspace-flow-20261220/Product-references.csv) · [Open the change patch](../../../artifacts/research/workspace-flow-20261220/Visionary-workspace.patch)

The supplied `apple visual rule.svg` connects Apple's interface guidance with Google's learning and creation workflows. I used the same Ask and Build components for students and teachers. Each role keeps its own permissions, workspace data and classroom actions.

## What to look for

| Task | What changed | Reference |
| --- | --- | --- |
| [Ask a question](http://teacher.localhost:5198/dashboard/ask) | A saved draft opens with its lesson. A new question has short suggestions, an optional lesson link and separate save and send actions. History opens on its own on phones and alongside the question on wide screens. | [Apple on generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai), [Google Gemini](https://mobbin.com/screens/e50e041f-a944-4982-ba81-067ab2e9f4ab?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp), [Recent chats](https://support.google.com/gemini/answer/13666746?co=GENIE.Platform%3DAndroid&hl=en) |
| [Find a project](http://student.localhost:5197/dashboard/build) | Search by title and filter by status. Each row carries subject art, title, revision and status. The list remembers the search while the project is open. | [Pages on iPad](https://support.apple.com/en-qa/guide/pages-ipad/tan4d7be9bf0/ipados), [Apple Notes](https://mobbin.com/screens/fc30f48f-5db0-4805-abc2-0cc575be0dcb?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| Write or preview | Canvas opens as a single editor. Preview shares the workspace on large displays and replaces the writing pane on small ones. Project tools link directly to the available sections. | [Gemini Canvas](https://support.google.com/gemini/answer/16047321?co=GENIE.Platform%3DDesktop&hl=en), [Google Gemini editor](https://mobbin.com/screens/f239b318-b44c-473f-a430-879199812413?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| [Plan a lesson](http://teacher.localhost:5198/dashboard/library) | Multi-topic chapters expand as needed. Search reveals matches directly. The selected source follows the teacher into planning. The student directory has a visible search field. | [Google Classroom](https://mobbin.com/screens/ae4bc193-bb0f-4b3a-afd9-8639d8311e12?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp), [Apple on layout](https://developer.apple.com/design/human-interface-guidelines/layout) |
| Review work and preferences | Teacher Growth asks how the teacher will know students are learning. Notification icons identify the event. A section index links to settings, privacy and profile tasks where available. | [Apple settings](https://developer.apple.com/design/human-interface-guidelines/settings), [Apple Fitness](https://mobbin.com/screens/f618bfa8-e996-4cb6-b7b8-f138e29963b1?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |

## Local verification

| Role | Distinct screen states | State and width pairs |
| --- | ---: | ---: |
| Student | 53 | 233 |
| Teacher | 59 | 251 |
| Total | 112 | 484 |

- The in-app browser used 320, 390, 768, 834, 1024, 1440 and 1920 CSS pixels. The main Ask and Build pages were checked at all seven widths. Other views used subsets listed in the CSV. Selected pages were also checked in dark mode. Each pair counts once after fixes.
- Automated layout checks measured page and main-content overflow, selected elements whose contents were wider than their boxes, and visible images that had not loaded. The final samples had zero flags. These checks do not measure every visual overlap, text truncation, pointer target or dialog outside the main region. I also inspected screenshots and measured enabled buttons, action links, summaries, select controls and search inputs on the main Ask and Build screens at four widths.
- The gallery contains 315 updated captures across 71 views and 27 earlier captures for comparison. Sensitive profile details, security screens and student lists are excluded. Test-account captures are labelled.
- In a disposable environment, real app services, PostgreSQL and Firebase emulators handled the sign-ins, drafts and revisions. A simulated provider returned predictable Ask and Build responses. Both roles opened a reply, saved a project, reviewed a plan and applied it to a source draft. After a reload, revision 3 retained the document and both source files. Student checks also covered code, an equation, a model with a selectable part, conversation naming, archiving and an unsent draft.
- The teacher test account created a private lesson, attached a curriculum topic, reloaded it, created an empty class, converted the lesson to an assignment draft and cancelled at publication review. The existing local classroom supplied the published assignment, submission history, feedback, gradebook and review views. Opening assignment-specific Ask added a blank private thread to the signed-in student's history. No question was sent from that account. The app can also save the last view automatically.
- Early tests exposed an incomplete permission setup for saving project positions and a test provider restricted to student prompts. The isolated test configuration was corrected, then the flows were rerun. No production permissions or model settings changed. The temporary servers and disposable test databases were closed.
- The final local run on 20 December 2026 passed `npm test` with 1,111 tests including six new regressions. `npm run lint`, `npm run typecheck`, `npm run build`, `node ../scripts/verify-layout.mjs` and `node ../scripts/surface-audit.mjs` passed in the frontend. The browser walkthrough used the in-app browser. The separate automated guide continuity script was updated and syntax checked, and was not run end to end.

## Release status

This is a local implementation by Codex on `codex/visionary-live-product`. The starting head was `2480e8c48fb6298519494726046c0d445f0111b8` with pre-existing working changes. The patch contains this pass only, including the interface code, translations, tests, audit and this handoff. There are no schema changes. No new candidate commit, independent reviewer decision, Jira transition, integration or deployment is claimed.

The normal signed-in workspaces report unavailable AI replies and Build assistance. Live provider quality, voice, running and deploying an app, payments, account recovery, real classroom publication, physical iPhone and iPad Safari, assistive technology and hosted permissions still require separate checks. Some source topics are split across distinct catalog records. Their titles and IDs were preserved for curriculum review. The repository-wide audit lists 58 missing control declarations and marks hosted verification incomplete.

## Applying or reverting

The running worktree already contains these edits. On a matching starting copy use `git apply --check` on the patch before applying it. Use `git apply --reverse --check` before rollback. Forward and reverse application were verified against isolated copies of the starting files and compared byte for byte. A reverse check was also performed on the live worktree.
