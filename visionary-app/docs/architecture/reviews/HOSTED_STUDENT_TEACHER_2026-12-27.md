# Hosted Student and Teacher verification

27 December 2026 · **Both classroom exchanges verified. Standard enrollment remains blocked on the hosted revision.**

[Hosted scope and decisions](../../visionary/design/2026-12-27-hosted-portals.md) · [Earlier isolated checks](PHASE_A_LOCAL_2026-12-27.md) · [Classroom exercise](../../visionary/design/2026-12-27-phase-a-file-and-classroom-design.md)

| Scope | Record |
| --- | --- |
| Source | Founder-approved continuation of File, Classroom and connected apps. No task status change, push, merge or release. |
| Implementer | Codex on `codex/phase-a-file-classroom` |
| Range | Original dev baseline `dda51dfc5303470feef2c68ec5ba344057d004d6`. Hosted amendment from `0e616aa88a74d41eb1f211c7784aa5caf61b1e35` through `9abe0728ed1062021733996d4a0749863931f2a5`. |
| Reviewer | Independent Superpowers source reviewer `hosted_source_review` approved code integration at `9abe0728ed1062021733996d4a0749863931f2a5`. The reviewer did not run the live checks. |
| Environment | Existing private development revision `worktree-v82` and its existing identity provider. [Student](http://student.localhost:5197/dashboard/home) and [Teacher](http://teacher.localhost:5198/dashboard/home). Frontend and proxy only. No computer database, local classroom relay, cloud change, new service, schema update, deployment or production traffic change. |

## Initial read-only checks on the two signed-in portals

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

## In-app acceptance on the hosted service

The founder directed us to use the already open in-app pages. Both account menus showed matching Visionary test identities on the reserved test domain. A reload confirmed the same teacher and student. We used them for a new Physics test class and an original lesson draft. No previous class, lesson, submission or grade was edited. The new records remain on the existing development service.

### Enrollment limitation

The first reviewed approval returned HTTP 400. The current client sends the reviewed enrollment IDs. The older hosted contract accepts only a class-wide approval. Both views still showed one pending request after refresh.

For this single test class we disabled the join code, verified there had been one successful join request since creation in the hosted request log, and checked that the class was empty. A temporary test change used the older teacher command only for this class. It required a closed code at the first disabled revision on both sides of a fresh read, an empty roster, no assignments, and exactly one pending ID matching the teacher’s review. Eleven isolated checks covered the guard. The service approved one learner. Both roles showed the same membership. The code remains off.

The temporary change was removed immediately. We verified a clean diff for the client before starting the lesson. The ordinary product still requires exact IDs. There is no automatic retry with a wider audience. **Standard enrollment on this hosted service has not passed.** A compatible hosted revision must accept the reviewed IDs before that check can pass.

### A · Classwork and recovery

- The teacher saved a private lesson, reopened it, previewed the instructions, checked the Class 12 Physics source label and selected the new class. The curriculum entry identifies an extraction pending review. The worksheet was original classroom text. No storage upload was involved.
- The draft included one text document, a ten-point rubric and one rehearsal question. Canceling publication kept the class empty for Student. Reopening restored the draft and answer key. Confirming once published version 1 to the one-student class.
- Student opened the correct assignment from Home despite a same-title assignment in another class. The writing step, response and cursor were restored after leaving and reopening. Teacher saw an empty queue until the first submission.
- A saved teacher comment remained private until returned without a grade. From Home, Revise answer focused the saved response. The corrected draft stayed private. On submission both roles could expand the first attempt with its original feedback and read the second attempt.
- One grade release produced one Gradebook row and a matching learner rubric. The private question revealed its explanation only after checking the answer. The teacher review and Gradebook showed no private choice, result or additional submission.
- After saved-state checks, the paired restart initially failed to bind Student. We waited for both ports to clear and brought the pair back on 5197 and 5198. Initial readiness returned 503, then 200 on both. After the slow first render both original sessions, both attempts, the original feedback, one released grade, the private result and its explanation were present. This tested process recovery with existing sessions.

### B · Independent follow-up

The released grade opened a blank composer with a focused title and an audience reminder. The teacher wrote a different problem and published it separately. Student Home showed it after reload. The second response stayed private until submitted. Teacher received a single new submission with no answer, feedback or rehearsal result carried over from the first task. Both assignments appeared as reviewed on Student. Gradebook contained exactly two distinct graded rows. No recommendations or generated practice were involved.

### C · Connected editors

After recovery each Connect menu still listed all 12 apps. File showed 22 saved items in seven populated student libraries and 16 in five populated teacher libraries. All displayed editor links stayed on their own portal. Mixed-case Sheets search returned four and one respectively. A search with no matches produced a clear empty state and clearing it restored both full lists. We checked link destinations without modifying existing documents.

### Source verification following the walkthrough

- The independent reviewer approved `2534b2dd2dfdbd725a86affe1cd25a44aa61d0c2`. Rejected approvals clear confirmation, and manual refresh now reloads the scoped list. A live roster refresh returned successful class, roster and join-request reads.
- The independent reviewer approved `03b6deaac93aa66aeaa176772f75e93befa9aedb`. Return and release confirmations separate the title from the sentence in English, Hindi and Bengali. Returning to Home may refresh successful reads after eight seconds. Regular polling remains at 30 seconds. These refinements were checked in component tests without creating extra grades.
- 150 tests passed across 23 files with listeners blocked. ESLint passed on all ten source and test files changed since the sign-in fix. Both TypeScript checks and the client and server builds passed on this revision. The existing Vite warning about StudentPage remains. Review covered source only.

## Remaining service limits

The hosted service lacks upload storage, folders, live Guide generation and adaptive practice. Leave recommendations and the computer-only live 3D relay off. Defer raw-file storage, restore, quota and independent-device checks. If the private service is unavailable, keep work in place and retry the existing endpoint. Do not fall back to the old machine store, provision an alternative service or send unconfirmed edits to another destination.
