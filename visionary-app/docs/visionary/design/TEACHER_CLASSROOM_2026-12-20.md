# Teacher classrooms and shared Ask and Build

20 December 2026 · Local implementation review · Hosted release and independent review pending

[Compare the screens](../../../artifacts/research/classroom-study-20261220/Visionary-classroom.html) · [Check all 212 supplied references](../../../artifacts/research/classroom-study-20261220/Classroom-reference-map.csv) · [See viewport results](../../../artifacts/research/classroom-study-20261220/Viewport-checks.csv) · [Download the patch](../../../artifacts/research/classroom-study-20261220/Visionary-classroom.patch)

## What to try

Open [Teacher Classes](http://teacher.localhost:5198/dashboard/classes) in the local workspace. Select a class to see work and deadlines, then use Assignments to search across pages or narrow by topic. Check [Calendar](http://teacher.localhost:5198/dashboard/classes?view=calendar) and [Review](http://teacher.localhost:5198/dashboard/classes?view=review) to work across classes. The review queue separates work awaiting review from work already reviewed. Opening a submission keeps its existing feedback and release controls.

The weekly calendar becomes an agenda on phones. Original subject diagrams and selectable tints help teachers recognise classes. A chosen class photo takes precedence. The cover preview uses the same treatment as the class header. The gradebook links each available student result to the underlying submission. Its summary uses a simple mean of available graded results. A missing grade is not counted as zero.

Students, teachers, parents, professionals and organisations share the Ask and Build workspaces. Existing account permissions still govern access to saved data and model services. Ask can save the first question before sending an explicit request against its saved revision. The connected service reported that responses were unavailable. Saving and reopening drafts worked. Reply handling was checked in tests with a simulated provider. No new model was provisioned or trained, and live answers and Build generation remain unverified.

Help now opens the existing help topics without a support case form or case history. No stored cases or backend records were deleted.

## What the gallery shows

The offline gallery contains 60 views with 220 width selections and 30 before-and-after comparisons. Choose a role, view and width. Select the picture to zoom. Try Class overview, Weekly calendar and Cross-class review first, then All roles for Ask and Build. Captures were taken during the implementation passes and some predate the last typography and search adjustments. The logged-in workspace and the isolated test classroom are identified separately. The gallery omits identifiable learner results and private conversations.

- The running local site was used to inspect real layouts without publishing to a class or returning grades.
- The local service used by the test classroom exposed features the running workspace did not offer, including announcement controls, class management and grades by student. These features require the corresponding service capabilities and permissions.
- Five temporary accounts used a Firebase emulator and a disposable PostgreSQL schema. Test data included classes, access requests, assignments, submissions, an announcement and a released grade. Checks included class copy, archive and restore, assignment publication, scheduling preview, reviewing submissions, the comment bank and gradebook. The organisation account reopened a saved Ask draft and a Build project after signing in again. The isolated environment was then shut down.
- These checks used browser viewports at 320, 390, 834 and 1440 pixels. All 276 recorded screen and width combinations passed the page overflow, clipped text and missing image checks. These measurements do not cover physical iOS devices, Safari or every possible account state.

## Reference coverage

The supplied Google Classroom Web Nov 2026 folder contained 212 screenshots. Each image was inspected visually and read with local text recognition. The [reference map](../../../artifacts/research/classroom-study-20261220/Classroom-reference-map.csv) groups them into 39 flows and records where Visionary uses existing functionality, where the experience changed, and where the two products differ.

The design review also used the supplied apple visual rule.svg, [Apple layout guidance](https://developer.apple.com/design/human-interface-guidelines/layout), [Schoolwork for teachers](https://support.apple.com/guide/schoolwork-teacher/welcome/ios), [Google Classroom in Mobbin](https://mobbin.com/screens/0c8ad6a6-6431-409c-adb8-a28e69eac853?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) and [Gemini in Mobbin](https://mobbin.com/screens/0ad6d88c-71be-4e67-a25b-d34e57ff863d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). The subject artwork is original. No supplied screenshots were embedded in the product.

Google file pickers, Drive permissions, Google Sheets export, weighted categories, a new co-teacher role, direct student unsubmit and new late-submission enforcement are outside this implementation. Visionary retains link attachments, CSV export and its existing access and submission rules.

## Verification and handoff

The code lives in the local codex/visionary-live-product worktree under visionary-app/frontend, based on 2480e8c48fb6298519494726046c0d445f0111b8 with previous uncommitted product work. The patch is relative to that starting file state. It includes the changed source, tests, QA script, audit files and this note. It excludes screenshots and account data. Apply only to a matching baseline after running `git apply --check` from the repository root. For rollback on an unchanged result, check the reverse patch first with `git apply --reverse --check`.

From visionary-app/frontend, `npm test` passed 1,092 tests with no skips, including 13 classroom regression tests. Lint, type checking, the Vite client and server builds, the account continuity script syntax check, `node ../scripts/surface-audit.mjs` and `node ../scripts/verify-layout.mjs` passed. The audit covered 72 routes and 285 registered endpoints.

Before release, review the exact candidate commit independently, verify server capabilities in the hosted workspace, exercise live model responses with an authorised test account, and check physical iPhone and iPad layouts. No deployment was made.
