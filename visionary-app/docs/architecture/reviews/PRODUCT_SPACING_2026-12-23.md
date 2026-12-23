# Student and Teacher workspace spacing · 23 December 2026

## Design decisions

This pass extends the [Home review](HOME_DESIGN_2026-12-23.md) to the signed-in Student and Teacher journeys. It keeps Visionary’s illustrations, bot, navigation and existing actions. The spacing applies only to core workspace pages on screen. The twelve Connect applications, other roles, sign-in, public pages and print retain their existing layouts.

At the default text size the page starts with 16 px of horizontal space on each side. The inset increases to 20, 24, 32, 40 and 48 px at the 384, 640, 960, 1200 and 1440 px breakpoints. Related labels stay close to their fields. Cards use 16–24 px of internal space. Sections use 24–40 px as a starting point. Reading columns, artwork, navigation and compact layouts can adjust independently.

- Give the page grid responsibility for the space between collections. Adding top margins and padding to the next collection had left a gap of more than 110 px on Build.
- Keep the heading, course identity and progress together when moving from a subject to a chapter and topic. Show the class cover beside a published assignment in both roles.
- Keep the name, enrollment date and review action together on a narrow roster. Use the outer panel to frame lesson assignment controls. The phone preview uses the full available width.
- Retain the accessible workspace name when the toolbar switches to its icon. Keep the search field centered on desktop and allow room for its own row on a phone.

## Local review

The student_design agent worked on Learn, classroom and lesson layouts. The dev_review agent independently reviewed the code against `23b39a42662bf7341515172e970feb5594f66b93`. No change was made to backend services, access rules, stored user content or the deployment configuration.

In the in-app browser I checked Student on port 5197 and Teacher on port 5198. The walkthrough included subject and chapter navigation, Practice, Build, a returned assignment, lesson editing and preview, Students, Insights, Teacher Growth, Progress, Personalization and the unavailable Connections state. I opened the Student new-project form and canceled without saving. Teacher Library initially showed a service timeout. Retry loaded the curriculum, and an unmatched search offered Clear search. Keyboard search opened the expected class, Back returned to Home, and Escape closed Student results.

## Repeatable checks

Run `npm run check` from `visionary-app`. With the disposable loopback PostgreSQL test database, Firebase emulators and Microsoft Edge available, run `node frontend/scripts/qa-product-spacing.mjs` from the same directory. The script creates temporary Student and Teacher identities and seeds a class, an assignment and a curriculum-linked lesson. Its local outputs are in `artifacts/research/product-spacing`. Keep generated screenshots outside source control.

## Results on the reviewed source

The reviewer approved `0db4f9f2750563ddfa3e1041a8d178a0ae7a9907` for local integration after 65 focused tests. The four interface files in the running checkout matched the reviewed source.

`npm run check` exited 0 on that source. The six test groups reported 1,600 passes, no failures and no skips. The surface audit, lint, type checks, client build and server build passed.

The first browser passes surfaced a React recovery on both Home loads. Mounting the search portal now uses a transition so the page can finish hydrating. The test also follows Learning Library directly because Explore redirects there, and opens the response editor after the Understand step.

The final Edge run on that commit exited 0. It measured 24 views and states per role at seven widths, recorded 336 observations and saved 96 screenshots. The reported page errors and horizontal overflow checks were clear. The measurements covered both rendered inline paddings, class artwork bounds, and the outer edges of the mobile lesson preview.

| Viewport width in CSS pixels | 320 | 390 | 600 | 768 | 1024 | 1280 | 1440 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Measured left and right inset | 16 | 20 | 20 | 24 | 32 | 40 | 48 |

Both roles covered Home, Ask, Classes, Build, Progress, Connections, Notifications, Personalization, Profile, Privacy, Plans, Support, expanded Help, Workspaces, Learning Library, a class and a published assignment. The Student session also covered Learn, a subject, a chapter, a topic, Practice, understanding the task and writing a response. The Teacher session also covered Prepare, lesson editing, preview, Curriculum Library, Students, Teacher Growth and Insights.

After the browser run I stopped the temporary PostgreSQL instance. Both local readiness endpoints returned HTTP 200.

The local test configuration renders unavailable states for several services, including payments, projects, Guide conversations and Teacher Growth. The in-app checks also exercised populated Build and Teacher Growth pages. These results cover layout and the recorded interactions. They do not certify every account state, locale, assistive technology or hosted service. No remote push, merge or release was performed.
