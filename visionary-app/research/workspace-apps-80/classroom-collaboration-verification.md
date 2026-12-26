# Classroom and collaboration verification

**Follow-up** — [Live Classroom documents and synchronization](live-classroom-sync-verification.md) records the subsequent live attachment, independent browser sessions, recovery, media and multi-user checks. The results below describe the earlier copy-only run.

26 December 2026 · Development only · [Student 5197](http://student.localhost:5197/dashboard/classes) · [Teacher 5198](http://teacher.localhost:5198/dashboard/classes)

**Decision — keep production on hold.** The real two-account classroom workflow passed on the running development hosts. These tests used controlled practice material and two new QA classrooms. No existing class was graded or enrolled. The classroom service saved the test work online in the development environment. File, Documents and Meetings used this computer. This is a follow-up to [the 12-app verification](local-workspace-verification.md).

## Teacher and Student workflow

| Check | Browser evidence |
| --- | --- |
| Enrollment | The first Student request was visible in Invite, but Students showed an empty roster. After the fix the second request surfaced under Students with a count of one, without reopening the page. Approval unlocked the class in the Student tab. The existing service approves all pending requests together. |
| Unpublished work | The Student class had no assignments when the Teacher had only created a draft. After publication the Student could expand and read the exact observation in the attached class document. |
| Copies from Documents | The Student previewed a saved personal document and added its text after an existing answer. Teacher received the submitted answer intact. Teacher used From File → Add from Documents, previewed a private source, chose a separate classroom label and published. Student saw the exact text and label, with no private source ID or filename in the displayed assignment. |
| Assignment delivery | Initially the Student list needed manual refresh. After the update the second published assignment appeared automatically. Background reads pause when the tab is hidden. Editing views check access separately to preserve drafts. |
| Review and return | A private Teacher review saved while Student still saw no feedback. Returning it reopened the draft with the original response intact. Student revised it and submitted a second version. The Teacher queue updated without manual refresh. Both versions were readable in Student history. |
| Feedback | The final private feedback was absent from Student until Teacher released the test result. The Student review and Teacher gradebook both showed 10 of 10 for the synthetic exercise. |
| Removal | Teacher switched off each join code and removed only the QA enrollment. The reviewed response disappeared in the open Student tab and remained denied on reload. In the second run both open Student tabs showed that access was unavailable. Both classes were archived, and the Teacher can restore them. |
| Responsive checks | The Teacher roster and Student classroom had one main area and no page or main horizontal overflow at 391 CSS pixels. The Student class also fit at 844 pixels in landscape. These layout checks do not certify assistive technology support. |

The new import is a reviewed **text copy** from one saved tab of an eligible owner's document. It supports headings, paragraphs and simple lists, omits unsupported content and requires a separate publish or submit action. It rechecks the provider, ownership and revision. Changes to the original do not update a published copy. Access to that copy follows Classroom rules. Direct sharing of the original is a separate action, and revoking class membership does not cancel an independent File grant. Minor and unrelated-account access was checked in isolated database tests only.

## Shared Documents and recovery

- A temporary named edit grant gave the Student access to just the Teacher's new investigation document. Two signed-in people appeared. After a focused-paragraph fix, each editor displayed the other's text while both cursors remained in the paragraph. Incoming changes clear outdated undo history.
- Simultaneous changes produced one acknowledged revision and one retained edit. Keep editing preserved the draft. Initially the copy was created but navigation waited indefinitely. After correction, the second test opened a separate private recovered document with the Teacher text and preserved the Student text in the original.
- The Teacher switched the grant to view only. Student lost editing controls without a document revision. Removing the grant cleared the open content. Retry stayed denied and Teacher saw no other recipients. No public link was created.
- A temporary per-tab network interruption on the Student's private QA document showed Saved on this device. A second online tab synchronized that pending edit. Reconnecting the original initially produced a false conflict. After correction, both tabs showed Saved, matched the full text and survived a fresh read. Network emulation was disabled and the QA document's offline setting was restored. A cold browser launch while completely disconnected was not tested.

## Meetings

The first room exposed a request limit. Meeting details, the lobby list and signaling all required fresh account checks. Together they could exceed the development overview budget before a host tried to end the call. The first end request failed. After the cooldown the host closed the room, and a further attempt to join was rejected. The correction pauses unnecessary list refreshes, slows in-room reads for computer storage and respects retry delays. It retains local disconnect and exit actions when a request fails. The server's limit and authorization checks stayed in place.

In a fresh room the Teacher required host approval. Student waited, Teacher admitted the one request, and both appeared in the room. Student raised a hand and Teacher lowered it. After **117 seconds** Teacher ended the meeting on the first attempt and Student saw the ended-room screen. Guest departure was also checked in the first room. An enabled chat field was visible after admission. No chat message was sent. Both rooms were ended.

Microphone and camera now start off, including cold reentry. No camera, microphone, screen capture or real TURN connection was used. This verifies the membership and control flows. It does not establish audio or video quality. Track cleanup, reconnection, throttling and failed-host-exit rendering have simulated regression coverage.

## Forms and Sheets

At phone width the Teacher editor hid Share, Preview and Redo, and its icon-only Publish control lacked a name. Those hidden actions now appear in More options, Publish has a readable label and the menu supports keyboard navigation. The 391-pixel check found one main area, no document or main overflow and no visibly unnamed buttons on that editor. Arrow Down moved focus and Escape returned it to the trigger.

Teacher shared the private QA form with only the same signed-in Student as a viewer. Publishing made it available for response. Student sent one synthetic response. Teacher saw exactly one response and the expected text in Summary. The original linked spreadsheet showed the four answer values in D2–G2 after reload. The form was then unpublished. Student saw that responses had closed. After Teacher removed the named grant, a fresh Student read returned Form unavailable. The QA response and linked sheet were retained. No public form link was created.

Separately, legacy spreadsheet synchronization now detects same-count answer and score edits. It serializes work, clears obsolete formulas from overwritten cells and preserves independent cells. Modern servers perform their own synchronization. Reconciliation under sustained load still needs measurement. Tasks now gives an explicit assignee ID precedence over a coincident email.

## Coverage and remaining decisions

Both signed-in browsers reopened File, Documents, Sheets, Slides, Notes, Calendar, Tasks, Forms, Canvas, Messages, Meetings and Projects. The suite pass covered the main views at 1280 and 391 CSS pixels with one main landmark and zero document or main horizontal overflow. Meetings on the compact toolbar exposed its New meeting button by accessible name. A successful open and size check does not demonstrate every operation.

| Area | Evidence in this pass | Still open |
| --- | --- | --- |
| Classroom and access | Real two-account loop, copy review, live changes, direct grant downgrade and revocation. Synthetic pending and admitted minors, nonmembers, profile changes and stale review denials. | Institutional workspace and approved supervised accounts. The service approves all current requests together. A live Classroom attachment to the computer's original is unsupported. |
| File and recovery | Isolated PostgreSQL 16 dump and restore to another empty database and file root. Verified content hashes, two versions, storage binding, permissions, quotas, corrupted object detection and interrupted upload recovery. | Fresh-host restore with separately provisioned roles and secrets, automated backup operations and hosted quota tests. The current server contract caps a single file at 25 MiB and the workspace at 500 MiB. Multi-gigabyte support requires a different upload and quota contract. |
| Documents | Real concurrent changes and conflict recovery, private copies, permission changes and temporary per-tab offline synchronization. | Physical-device handoff, true offline cold boot, advanced editor features and third-party import/export fidelity. See [Documents verification](documents-verification.md). |
| Calendar, Tasks, Forms and Sheets | Simulated daylight-saving and recurring-edit requests, task assignment checks, a 150-response regression, one real form-to-sheet delivery. | Real school delegation, recurring events with multiple participants and time zones, high-volume responses, formula coverage, large workbooks and external readers. |
| Slides, Notes, Canvas, Messages and Projects | Opened saved work in both roles. The earlier report covers representative flows. | Presenter hardware and media, reminder delivery, concurrent boards and stylus, multi-member messaging and retention, real project grading and handoff. Separate personal workspaces are not evidence for shared-school membership. |
| Accessibility and design | Focused keyboard and responsive checks. | Full screen-reader, keyboard, zoom, translations and low-bandwidth review across nested screens and form question types. |
| Infrastructure | Local deployment-plan and upload-worker configuration checks only. The local schema goes through migration 106. Classroom database tests also require the separate curriculum baseline and restricted grants. | Compare the actual hosted schema, storage binding, retention, credentials and release configuration in an approved environment. Hosted verification remains false. |

## Verification commands and artifacts

- The [classroom controller tests](../../backend/tests/contracts/classroom/classroom.test.mjs) passed on isolated PostgreSQL 16. Eight checks included four new database contracts and four related File and grant tests. This total overlaps earlier File coverage.
- The [recovery drill](../../backend/tests/local-files/local-file-recovery.mjs) passed using synthetic data on a disposable cluster. Existing roles and credentials survived this same-cluster restore. Temporary test databases, archives, logs and files remain in stopped test clusters. No production restoration was attempted.
- Six configuration tests passed for the migration plan and upload worker. They inspect generated plans without executing them.
- The two archived QA classes, private documents, private recovery copies, closed form response, linked workbook and ended meeting records remain available for review. The separate classroom deployment and local storage services were not merged. No production deployment, release, cloud purchase or new worktree was made.
- The final repository check passed lint, type checks, all 1,829 frontend tests with no skips, browser and server-rendered builds, and the inventory checks. The product-wide inventory counts 4,881 connected controls, 59 in preview, 68 missing and 102 intentionally unreleased. These are code classifications across the product. They do not count successful browser tests. Hosted verification remains open.

## Before a school pilot

1. Provision approved test accounts in one school workspace. Repeat enrollment, submission, review and removal with a supervised test profile. Verify that an unrelated profile cannot open a copied link or receive private feedback. Confirm the intended approval policy before admitting a group.
2. Use a second device and a separate network. Repeat the disconnected edit and conflict recovery. Exercise screen sharing, microphone, camera, call recovery and media relay with consent. Check the critical classroom path with assistive technology.
3. Restore a matched database and object snapshot on a fresh isolated host. Confirm content hashes, permissions, quotas and interrupted uploads before opening the restored service. Compare the hosted configuration against the verified build in an authorized nonproduction environment.
4. Keep the remaining app-specific checks above open until each has a recorded result. Do not infer launch readiness from the test count or inventory.
