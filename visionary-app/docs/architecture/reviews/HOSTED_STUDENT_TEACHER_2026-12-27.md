# Hosted Student and Teacher verification

27 December 2026 · **Source reviewed. Dedicated class acceptance remains open.**

[Hosted scope and decisions](../../visionary/design/2026-12-27-hosted-portals.md) · [Earlier isolated checks](PHASE_A_LOCAL_2026-12-27.md) · [Classroom exercise](../../visionary/design/2026-12-27-phase-a-file-and-classroom-design.md)

| Scope | Record |
| --- | --- |
| Source | Founder-approved continuation of File, Classroom and connected apps. No task status change, push, merge or release. |
| Implementer | Codex on `codex/phase-a-file-classroom` |
| Range | Original dev baseline `dda51dfc5303470feef2c68ec5ba344057d004d6`. Hosted amendment from `0e616aa88a74d41eb1f211c7784aa5caf61b1e35` through `9abe0728ed1062021733996d4a0749863931f2a5`. |
| Reviewer | Independent Superpowers source reviewer `hosted_source_review` approved code integration at `9abe0728ed1062021733996d4a0749863931f2a5`. The reviewer did not run the live checks. |
| Environment | Existing private development revision `worktree-v82` and its existing identity provider. [Student](http://student.localhost:5197/dashboard/home) and [Teacher](http://teacher.localhost:5198/dashboard/home). Frontend and proxy only. No computer database, local classroom relay, cloud change, new service, schema update, deployment or production traffic change. |

## Observed on the two signed-in portals

- The paired process was switched once after verifying hosted settings. Teacher came up after Student on cold startup. Both subsequently returned ready with HTTP 200. The process listened only on the two assigned loopback ports. The original sessions stayed signed in.
- Both roles opened File, Documents, Sheets, Slides, Notes, Calendar, Tasks, Forms, Canvas, Messages, Meetings and Projects through Connect. These were entry-screen checks. No room was joined, message sent, assignment created, editor record opened for modification or grade changed.
- File showed 22 items across all seven enabled editor libraries for Student and 16 items across five populated libraries for Teacher. A mixed-case Sheets search found four and one respectively. Clearing the search restored both totals. The My files route loaded for each role. Empty search results and populated lists fit at phone widths. The desktop list measured 1,024 CSS pixels wide with a 16-pixel gap in the actual shell.
- A fresh reload of both Home screens showed the expected role-specific sections without browser errors. Earlier transient development refreshes had logged a missing workspace context. The development server also reported React layout-effect and cold-render warnings. These remain diagnostics to monitor.
- Student opened an existing released submission from Feedback ready. The same submission was reachable from Teacher Insights through Gradebook. The study screen displayed Only you. The teacher saw no private study action. The blank follow-up opened in the same class, with a focused empty title, audience reminder and disabled creation button. Widths from 320 to 1,024 showed no page overflow or offscreen controls. The form was cancelled without saving.
- The read-only walkthrough found a stale heading after cancellation. A mounted React reproduction failed before the last patch. Afterward both Cancel and Escape restored focus, removed the follow-up flag and hash, preserved the overview tab and reopened the standard blank form.

## Code and regression checks

- Source review identified and verified fixes to the server-side recommendation read, navigation after a failed share, workspace visibility versus owner filters, and expansion of the feedback list. A separate review covered cancellation.
- 424 checks passed across 69 files with new Node listeners blocked. The guard initially stopped an artwork test from creating a WebSocket listener. The in-process fixture now explicitly disables it.
- Scoped ESLint and both frontend type checks passed. The client and server builds completed at the reviewed code revision. Vite reports an existing warning about the static and dynamic imports of StudentPage.

## Private sign-in check

Teacher initially showed a server render timeout on a cold, signed-out visit. At `da20b9fde9afdaef99bc0f59ea9f4dd47bc7be6c`, the two development hosts let the browser mount the regular login after the service confirms there is no session. The independent reviewer approved that change after checking the authentication boundary and redirects.

After the earlier builds and 424 checks, 14 focused checks passed, including a cold-render regression test covering both hosts, signed-in redirects, registration, service failure and an unrelated host. ESLint passed on all three changed files. Both unsigned login requests returned HTTP 200 without an embedded session or render exception. Both hosted readiness checks returned HTTP 200. These checks do not establish a dedicated user session.

## Remaining acceptance

Use a separate adult test student and teacher. Keep both current accounts read-only. In a new test class, publish the approved electric-field worksheet as a Classroom text document. Test the incomplete attempt, returned feedback, corrected attempt, grade release and private opposite-charge question. Check that only the two submitted attempts are visible to the teacher. Complete the remaining paired restart and verify persistence under the same dedicated identities before reporting live acceptance. A second independently authored assignment belongs to B.

The hosted service lacks upload storage, folders, live Guide generation and adaptive practice. Leave recommendations and the computer-only live 3D relay off. Defer raw-file storage, restore, quota and independent-device checks. If the private service is unavailable, keep work in place and retry the existing endpoint. Do not fall back to the old machine store, provision an alternative service or send unconfirmed edits to another destination.
