# Visionary Workspace integration review

See [Live Classroom documents and synchronization](live-classroom-sync-verification.md) for current results and open pilot checks.

See the [later local verification](local-workspace-verification.md) for the integrated computer provider, PostgreSQL tests and two-role results. This earlier review records the split-provider configuration.

**Release decision — hold.** This pass covers the current development checkout. Both roles can move between their apps, and several workflows were verified with saved work. A teacher sharing a file, a student completing the assignment and a teacher reviewing the result still needs a full two-account test on compatible services.

## Environment and scope

- [Student](http://student.localhost:5197/dashboard/home) and [Teacher](http://teacher.localhost:5198/dashboard/home) used their existing signed-in sessions. No deployment, infrastructure provisioning, branch change, merge or production write was performed.
- The local app servers route File to computer storage and the editors to an online workspace service. This explains why an online document can be saved and reopened while sharing and Trash are unavailable. A failure to find a cloud item in a computer store is not evidence that all storage is offline.
- The browser checks covered the main screens of all twelve apps on both ports at desktop and 390 × 844. The measured pages fit horizontally. This does not prove every nested dialog, language, zoom setting or device works.
- Reference checks used the open Google Sheets, Slides, Forms, Keep, Calendar and Meet pages. The earlier [Documents review](documents-verification.md) covers Docs in more depth. Visionary Canvas is a drawing board. The open Gemini Canvas overview describes a different use case.

## What changed and how it was checked

| App | Work and observed behavior | What still needs verification |
| --- | --- | --- |
| File | The client checks the storage location before an online-only operation. Both File libraries opened. Both Documents Share dialogs explained the storage mismatch. | Hosted uploads, sharing, revocation, moves and recovery with online editor IDs. |
| Documents | Both existing QA documents reopened. The linked chart action opened the exact A2:B4 selection in both source workbooks. The local backend clears the fallback title after an authorized rename. | Live service upgrade, metadata consistency in Home, cross-account editing, conflict recovery, advanced writing features in the Documents review. |
| Sheets | Restored Back, protected pending edits on exit and made New conditional on whether the template strip is visible. Verified desktop and phone selection, search and Back. | Large workbooks, collaboration and import/export fidelity in third-party readers. |
| Slides | Restored Back and separated the presentation controls from the menus. Verified a Teacher test deck and phone controls. Linked chart source routes and save sequencing have focused tests. | Rehearse live presenting, media playback and multi-user changes. |
| Notes | Calendar links prepare a draft rather than saving on arrival. Reminder changes preserve the event date. Both libraries opened. | Complete a live note round trip with a recurring event and a second editor. |
| Calendar | The Student task opened on 22 December 2026 with its specific task focused. Added date-only and occurrence tests. | Daylight-saving crossings with real scheduled meetings and invited users. |
| Tasks | A project milestone created a personal task. Its return link reopened the project and survived reload. The QA task was completed. | Check assigned and shared-list behavior across permitted accounts. The task is independent of milestone completion. |
| Forms | The Teacher response view had a single Link to Sheets action. Back returned to the library. Save handling protects preview and linking. An ambiguous response-link failure retains the workbook. | Publish a dedicated test form, submit authorized responses and verify spreadsheet reconciliation. No real form was published or relinked. |
| Canvas | Selecting an existing Student shape and choosing the budget workbook generated the same workbook ID as the document chart. The dialog was cancelled before changing the board. | Apply and reopen the link on a disposable board and verify denial after access revocation. |
| Messages | Create task prepares a user-written title and a link to the source message. Older message lookup has bounded paging and error states. Both chat libraries opened. | Test against a consented conversation, including removed members, older messages and list permissions. No message was sent. |
| Meetings | Added a Calendar action to scheduled meetings. Both entry screens opened. | Join and leave on two devices, test access boundaries, captions, camera, audio and screen sharing. No meeting was started. |
| Projects | A milestone led to My tasks and back to the original project. The original milestone remained unchanged. Build is in More actions. Failed writes keep the editor open. | Multi-editor conflicts and the hosted attachment permission lifecycle. |

## Before launch

1. Use a reviewed, compatible online File provider and native lifecycle service in a test environment. Preserve the current computer storage and its files. No deployment or recurring cost has been authorized.
2. Reconcile the legacy document title using an authorized rename. A legacy library may return “Untitled document” to Home or the picker even when Documents shows its own saved title. Home must not infer a private title from stale cached content.
3. Verify both sides of a teacher-to-student workflow, including access denial after revocation. Confirm recovery from simultaneous edits, interrupted saves and offline reconnects.
4. Run the database-backed service contracts against an isolated test database, then test keyboard and screen-reader use, zoom, long translated labels and low-bandwidth behavior across nested screens.
5. Treat the checks below as scoped evidence. They cannot establish full Google Workspace equivalence or market readiness.

### Development artifacts

Two existing QA documents are listed in the Documents review. An untitled Student presentation was created by the old New button during comparison. It was left in the library because lifecycle recovery could not be confirmed. **QA · Project link check** is in the Student's Completed tasks. No existing work was permanently deleted.

## Automated evidence

- The repository check passed, including lint, type checks, 1,755 frontend tests and both client and server-rendered builds.
- The local NestJS build passed. All four focused document validation tests passed against that compiled backend. The database-backed integration suite was not run during this pass.
- The authority and product surface inventories were regenerated and checked. The inventory explicitly reports that hosted verification remains open.
