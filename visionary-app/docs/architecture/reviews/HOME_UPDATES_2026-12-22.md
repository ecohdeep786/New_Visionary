# Recent updates on Home · 22 December 2026

## Decision and scope

The product owner asked for one place to recognize and reopen work, with no general activity history on Home. Student and Teacher were the two roles exercised. Shared Home components carry the same change to other Home roles. Their layouts were outside this browser run. The separate Subjects section, storage service, permissions, app editors and deployment settings keep their current design and service contracts.

Local branch `codex/file-home` at `ef66d0684f5beb2f5e1bcb11b710f87aba747074`. The independent reviewer approved the product source at `9a96dca0f` for local integration only. The two follow-up changes affect only the browser harness. The [File review](../../visionary/design/VISIONARY_FILE_2026-12-22.md) still holds at app 01. No new app, production merge, deployment or remote push.

## What changed

- **Recent updates** takes the place of the two history lists, app filter and expansion controls. One item per app, up to four, links to the exact destination. When no item is available, Home leaves room for the learning or teaching task. Search remains available for older work.
- Student Home keeps the current lesson and due work first. It checks the submission identifier when resuming saved work and the assignment identifier before a submission exists. It excludes excused, submitted and graded work. A newly queued assignment no longer describes a learner save or calls for a teacher review.
- Teacher Home prioritizes the existing class preparation and review actions. Cards show actions such as “Created at 10:14 pm” beneath the title. If the library only provides modification times, “Last changed” describes the item. A classmate’s edit does not become the viewer’s save.
- The former launcher visit log was removed. On older services, the active tab can use a single temporary return point per account, workspace and role. It contains the last native editor item identifier and open time. The current authorized library must still return that item, and a newer change takes precedence. There is no persistent client history, stored title or new service. A full reload can lose this fallback. Authoritative server events continue to work normally.
- **Find in apps** appears on computer-backed File Home and My files. Searching or choosing an app loads library metadata, then matches locally by title or app. A search does not send its text to the seven app libraries or include it in the address. My files excludes shared work. The earlier service recovery path still offers import and retry. The service returns at most 120 records per library. A full page is identified as a bounded search before filtering, with an explicit limit and qualified no-match text.

## Design references

The final references were inspected in the existing Mobbin tab in the in-app browser. The [Apple Music Home screen](https://mobbin.com/screens/a917d88f-d15a-4f53-92d3-1daecf59d05f) shows a horizontal group of recently played items, each with its own artwork and title. The [Google Drive Home screen](https://mobbin.com/screens/39aa7bdc-cf9c-4240-9465-9c444f68d223) places the action and time beside the item. The four-app limit, priority for attributable actions, placement relative to classwork and on-demand finder are Visionary decisions. Both roles use existing Visionary artwork, theme colors, type levels and keyboard focus states.

## Connected development sites

| Site | Actual browser observations |
| --- | --- |
| [Student 5197](http://student.localhost:5197/dashboard/home) | Four app cards. Enter opened the original sample file. The finder returned two Documents matches. Opening the older of two identically titled notes through File replaced the other Notes card and moved it first. The resulting Home link matched the older note’s exact address. |
| [Teacher 5198](http://teacher.localhost:5198/dashboard/home) | One File card. Enter opened the teacher’s own worksheet. A no-match search in the finder produced an empty result. The Student note never appeared. At the smallest phone width the single card and all seven choices in File’s finder fit the viewport. |
| Both | The header, bot and sidebar storage link remained in place. The update heading originally had different sizes across the two roles. After the correction both matched the class heading. Escape cleared the finder and returned focus to the disclosure. |

The first return from Notes highlighted a gap in the library-only service. Requiring a fresh network fetch also missed a successful cached open. The correction admits a ready editor and checks for the item again in the fresh library response. No course content, note text or file bytes were edited in the connected checks. Opening sample items updates their recency. The running frontend has separate local work, which was retained. The integrated files passed targeted lint.

## Test follow-up

The initial combined run at `1779cdd45` passed. A later run at `9a96dca0f` reached the Teacher class navigation check after repeated full-page loads. The screen showed a class and draft read error and the All classes link did not appear. The cause was not established. No error status from that run supports attributing it to a rate limit. The harness now follows Home from the editor, checks the class link while the class is present and reuses the last Home address for the storage check. It retains the layout, keyboard and route assertions, and logs a diagnostic on a 429 response. One harness attempt at `c440e16bd` tried to click the navigation behind an open full-screen File preview. The revised fixture starts that case at the Home address and uses the interface when returning from Notes and Classes. Neither harness change modifies the product. On the connected sites I followed All classes for both accounts and returned through Home. Two separate full reloads of Teacher Home showed its class link and cards. This did not reproduce the isolated read error. The cause remains open.

## Automated verification

- The product check passed all 1,574 tests (175, 35, 5, 6 and 1,353). Both type checks, ESLint, client and server builds, the surface audit and whitespace checks passed. Regenerating the audited inventory accounted for four controls removed from Home and four controls added to File. The route and registered endpoint counts stayed at 84 and 378.
- The [File journey](../../../frontend/scripts/qa-file-journey.mjs) with `FILE_HOME_UPDATES=1` exercised a teacher, student and unrelated student in Edge with disposable PostgreSQL, Firebase emulators and private test storage. All 42 recorded checks passed. The journey captured 70 screenshots. The run also covered folder creation, real uploads and downloads, sharing, revocation, version recovery and a simulated quota refusal.
- The [Home checks](../../../frontend/scripts/qa-file-home.mjs) ran at 320, 375, 390, 600, 768, 820, 1024, 1100, 1280 and 1440 pixels. They tested one card per app, exact Notes and File destinations, updated ordering after reopening, retrieval of the older note through search, no activity filter or history list, app bar and bot spacing, matching heading sizes and timestamps. In an earlier small-screen capture the period marker wrapped to its own line. The final stylesheet keeps the time together. Both roles passed the new line-height assertion.
- The [finder tests](../../../frontend/tests/file-app-finder.test.mjs) exercised the seven native app types, 119, 120 and 121 records, English, Hindi and Bengali, shared items, recovery, incomplete sources and empty matches. The [Home tests](../../../frontend/tests/home-activity.test.mjs) cover label and action choices, protected scopes, local storage separation and a missing or newly changed editor item. These complement the signed-in finder checks above.
- The comparison opened offline and passed the 320, 390, 768 and 1440 pixel checks. Each of the 12 figures opened with Enter and closed with Escape.

The [comparison](../../../artifacts/research/visionary-file/home-cards/overview.html) uses only test accounts. The baseline is `453f00cb2`. The new fixtures include two notes and more apps to show the one-item rule. The [journey record](../../../artifacts/research/visionary-file/home-cards/journey.json) and browser images stay outside Git. Phone and tablet checks use browser viewports. Physical devices, a full screen reader review, hosted storage and end-to-end verification of every app remain outside this local verdict.
