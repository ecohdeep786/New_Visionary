# Visionary Connect development verification

See [Live Classroom documents and synchronization](live-classroom-sync-verification.md) for current results and open pilot checks.

**Follow-up** — [Real classroom collaboration, recovery, Meetings and Forms](classroom-collaboration-verification.md) records the later two-account checks, corrections and remaining limitations. This earlier report preserves the initial baseline.

26 December 2026 · Student 5197 · Teacher 5198 · Windows development checkout

**Release decision — hold.** Both signed-in roles completed representative workflows in all 12 apps. This is evidence for the development configuration. Exhaustive feature parity, hosted classroom delivery, device coverage and launch readiness remain open. No production deployment, merge, infrastructure purchase or online data migration occurred.

## Where work is saved

An older private development revision handled app operations while File used the computer’s separate PostgreSQL database. Those stores could not resolve each other’s items. A private database backup was made and its archive listing checked before applying migrations 103–106. The setup checks the installation, credentials, schema owner, receipts and file storage binding. The application continues to use the limited runtime role. The backup covers database records only. Recovery with the original file objects still needs a restore drill.

The two development hosts now offer a storage choice from **Home → Connect**. In this browser both hosts were switched to **Apps on this computer**. New pages use a host-specific preference for 30 days. Already-open editors retain the location they started with. Select **Apps on this computer → Open online apps** to see existing online editor items. To return, choose **Online apps → Use this computer**. This choice does not transfer work, merge accounts, or repair the older remote revision. File stays on this computer in either mode.

The private computer installation requires the development identity service. Only verified personal workspace owners can use it. Sharing, live collaboration, Messages and Meetings are restricted to eligible adult accounts in this setup. Direct messages require membership in the same workspace. A confirmed storage location is required before passing native item IDs to File. School assignments cannot silently adopt a computer-only item. Unscoped offline drafts are preserved without attaching them to a guessed account.

## Observed in the in-app browser

Each row covers both signed-in roles unless specifically qualified. Tests used new QA items. Existing learning content was left alone. The test items remain available on this computer, including two completed tasks, two private notes to self and two unsent links named New meeting.

| App | Verified behavior | Remaining release evidence |
| --- | --- | --- |
| File | Created separate folders, uploaded a 57-byte text file per role through the picker and confirmed preview text, names and storage after reload. Student usage went from 93 to 150 bytes and Teacher from 118 to 175. Protected and unprotected Version 1 in each account. File Activity loaded events. | Interrupted, multi-gigabyte and cross-device transfers, hosted quota and recovery. |
| Documents | Created inside each folder, renamed, edited, opened Share without granting access, moved to Bin, restored, reopened with text intact. A second tab for the same account received a new revision without reload in each role. | Simultaneous conflicting author edits, offline reconciliation, full import/export fidelity, signatures and approvals. |
| Sheets | Created a Student budget and Teacher marks workbook. Both calculated 30 for a SUM of 10 and 20 in G1 and preserved the result on reload. | Large data, formula coverage, external spreadsheet round trips. |
| Slides | Created a proposal and a lesson deck, changed titles, started playback and advanced to slide 2 of 3. | Presenter hardware, complex media and multi-author changes. |
| Notes | Reproduced the creation failure on both ports. Corrected the unset sort position in writes. Saved and reloaded two notes with distinct text. | Reminder delivery across devices and concurrent checklist edits. |
| Calendar | Created personal dated tasks from Calendar and saw each on its selected day. | Recurrence and daylight-saving edits with multiple real participants. |
| Tasks | Opened the corresponding Calendar tasks in My Tasks and marked them complete. | Authorized shared lists and delegated work in an actual school workspace. |
| Forms | Named private feedback forms, opened Responses, linked each to a new spreadsheet and verified its separate tab, matching title and Timestamp column. Used Organize forms in File to move each form into its owner-only test folder. Opened each response spreadsheet again from its moved form. The response spreadsheets retained their own names and headers. | Real class distribution, reconciliation under load and accessibility review of every question type. |
| Canvas | Created a mind map and flowchart, verified saved state and presence, and located each in the project attachment picker. | Large boards, stylus input and concurrent editing. |
| Messages | Created an owner-only Notes to self conversation per account and confirmed the matching private message appeared. No message was sent to another person. | Real multi-member workspace delivery, notifications and message retention. |
| Meetings | Created a private link for later per role and verified the unstarted meeting after reload. Nobody was invited. | Actual audio, video, screen sharing, TURN relay and restricted network conditions. |
| Projects | Created two learning projects with three milestones each, attached the corresponding Canvas item from File, and confirmed the attachment survived reload. | Teacher review, grading and class handoff with real permissions. |

Home showed each account’s own File, Documents and Sheets entries with the app, action and time. Both roles were exercised at desktop widths. A second pass through all twelve apps at approximately 1280 CSS pixels for Student and 391 for Teacher found a single main landmark per page and no horizontal overflow of the main region or document. This does not cover every secondary panel, touch gesture, keyboard path or assistive technology.

## Issues found during testing

- The first uploads were interrupted during development reloads. A controlled retry on each port succeeded. A Teacher document initially displayed an unavailable state and succeeded on retry. Its original HTTP status was not captured. Temporary read errors now have distinct copy and one bounded retry. Access denial and writes are not retried by that change.
- Cold development rendering once aborted while opening Slides. A timeout on a recognized local workspace route now falls back to the empty authenticated client shell. A failed access check never takes this fallback.
- Restored checks for expiring named grants, anchor validation, version management, protection during Bin cleanup and permitted indexing of older text previews. Live content delivery rechecks the recipient’s grant.
- Corrected the Meetings menu to point to Visionary Calendar, removed the duplicate empty-state action and clarified notification behavior. Removed nested main landmarks and distinguished the two form title controls.

- File had shifted timestamps by the local offset. File and Home now show the same observed times. Two tabs displaying the same document now count the signed-in person once.
- Private Forms kept the new title in the editor while the library displayed the template name. Forms and Projects now send an explicit title edit in the same transaction as the revision on a capable backend. An older service can still save content. File renames update the native title in the same transaction. There is no background rewrite of existing names.
- Reopening a project straight from File initially restored an old title from a cached editor snapshot. A successful File rename or Undo now discards that inactive snapshot and refreshes the matching library for that account and workspace. Both roles passed the two-way browser check. Titles changed in the editor appeared in the library and File. An immediate reopen after a File rename showed the same new name in both Forms controls and the Projects editor, with the Canvas link still visible.

- Replaced the disabled folder button in Forms with **Organize forms in File**. It opens the filtered library. Forms, Slides, Sheets, Tasks, Notes and Messages now require the File service to confirm its storage location before sending item-specific requests.

## Additional automated evidence

The final repository check passed lint, type checks, 1,779 frontend tests, client and server-rendered builds, and the repository contract checks. The authority and surface inventory checks passed with 419 registered endpoints. Registration is not proof of a working user flow. The inventory explicitly leaves hosted verification open.

The pinned backend compiled. All 143 tests in the isolated PostgreSQL 16 run passed, with no skips or cancellations. Rename coverage includes Documents, Sheets, Slides, Notes, Forms, Canvas and Projects. The disposable database suite uses synthetic accounts. It exercises permitted and denied operations, revocation, expiration, stale writes, replay, revisions, native app lifecycles, a two-actor live connection, form publishing and responses, CSV, linked sheets, invitations, calendar replies, tasks, meeting admission and signaling. Those tests do not establish media quality, real classroom delivery or production reliability.

The final test cluster was stopped with zero fixture databases or fixture roles. Automatic approval review blocked a recursive cleanup request. Stopped test cluster directories and logs remain under `%TEMP%\visionary-workspace-contract-*` and in the ignored cache. Keep the private development database backup separate from these test files.

## Remaining launch checks

1. Exercise one complete real class workflow on a shared, authorized service. Assign a document, submit as a student, return feedback as a teacher, confirm visibility and revoke access. Cover an underage account and an unrelated account. Do not relax the local access rules to pass this test.
2. Rehearse backup and recovery of records and objects together. Exercise offline changes, failed uploads, concurrent edits and reconciliation on two devices.
3. Check the outstanding scenarios in the table, plus keyboard-only and screen reader navigation, zoom, phone landscape and slow connections. See the [Documents review](documents-verification.md) for additional editor scope.
4. Compare hosted schema, access rules, storage and client capabilities before any future release. Keep the production hold until those outcomes are recorded.
