# Live Classroom documents and synchronization

26 December 2026 · Windows development checkout · [Student on 5197](http://student.localhost:5197/dashboard/classes) · [Teacher on 5198](http://teacher.localhost:5198/dashboard/classes)

**Development result** — A teacher published a live document, a student saw later saves without republication, and the teacher stopped access even for a student working on the earlier assignment version. Independent browser profiles also passed editing, recovery and revocation tests. All profiles ran on one computer. Physical devices, separate installations and hosted deployment remain unverified. Keep the [school pilot and production gates](#remaining-pilot-checks) open.

This updates the [earlier classroom report](classroom-collaboration-verification.md), [Connect checks](local-workspace-verification.md), [Documents review](documents-verification.md) and [layout review](connect-layout-review.md).

## How to use live sharing

1. Select **Apps on this computer** in Connect on both development hosts. The signed-in teacher and student must have eligible verified adult personal accounts. Classroom uses the development service for enrollment, assignments and submissions. File and the document source use this installation.
2. In the assignment draft choose **From File → Add from Documents**. Review the selected tab and provide a label for students. **Share this tab and future edits** is off by default. Select it and choose **Attach live document**, save the assignment and publish. Leaving it off attaches a fixed copy.
3. Students open the label to read eligible saved text. An open, visible panel checks for updates every eight seconds after a successful read. The panel clears its text when hidden, offline or unable to confirm access. Student answer drafts stay separate.
4. In the teacher's draft choose **Stop sharing** and confirm. Revocation takes effect at the service immediately. An open reader clears at its next check. Save and publish the updated draft to remove the label. A separate File grant or a text copy has its own lifetime.

The live attachment holds the public label and an opaque reference. The private mapping binds one assignment, class, teacher, document and stable tab ID. A copied reference gives no permission. Each read checks the caller's assignment, class, role and published material, then the active local mapping and current source rights. The owner may also preview a saved draft. The reader accepts up to 12,000 UTF-8 bytes of eligible headings, paragraphs and simple lists. It excludes other tabs, hidden content, suggestions, embedded links and source metadata. Teachers should review future edits for private information. The student cannot edit the source through this view.

The [local setup guide](../../backend/scripts/LOCAL_FILES.md) describes the repeatable upgrade through migration 106 and the additional private reference table. The upgrade ran twice against a test fixture and once on the configured development instance. No hosted schema was changed. To withdraw a test, revoke the live attachments, remove the labels and switch the development browser back to online apps. This leaves local work intact.

Copying a class can carry an old live marker into a different assignment. The copied marker cannot authorize a read there. Remove it from the new draft and review and attach the intended tab again before publishing.

## Signed-in end-to-end results

| Check | Observed result |
| --- | --- |
| Enrollment and publication | Created a separate QA class, approved its sole request and disabled its code. The student could not see the assignment draft. The published assignment displayed the public label without the private document name. |
| Live edits and network loss | The teacher changed the reading from twelve to eighteen millimeters. The student saw revision 3 after revision 2 without republication. Disconnecting only the student tab cleared the document. A further teacher edit appeared at revision 4 on reconnect with the exact saved answer intact. The reconnect used 260 ms latency, 95,000 bytes/s down and 60,000 bytes/s up. |
| Review and return | The teacher received the exact submitted answer. Private draft feedback stayed hidden until the teacher returned the work for revision. The original answer reopened with the released feedback. |
| Stop and remove | Stop sharing cleared the student's open material on the earlier version. The next read and retry returned 404. The original stayed intact. The teacher published version 2 without the attachment, removed the test enrollment and archived the class. The open student view and a reload both denied access. |
| Document handoff | Two teacher tabs at different widths received changes in both directions. An opted-in owner reopened an unsent edit from **Available offline on this device** in the active session. Reconnection saved it and a fresh tab read it. Offline availability was turned off again. |
| Simultaneous edits | Two tabs edited the same paragraph. One saved and the other showed **Changed elsewhere**. **Save a copy** retained the second edit in a private recovered document. Reopening the two documents confirmed both texts. |
| Layout | Both roles opened File, Documents, Sheets, Slides, Notes, Calendar, Tasks, Forms, Canvas, Messages, Meetings and Projects through Connect at 1280 × 780 and 391 × 844. All 48 landing views had one main landmark and no main or page horizontal overflow. The expanded live reader also fit at 320 × 720 and 844 × 391. |

The first live open showed a temporary retry message, and the pending-request panel once reported a failure beside a correct joined roster. Subsequent reads succeeded. Temporary live reads now back off from two to thirty seconds. Pending-request failures have a separate message and retry on temporary server errors. Rate-limited reads respect the retry time. Automated checks cover these changes. Calendar, Notes, Messages and Meetings also received clearer first-level headings after the layout pass.

Network and viewport overrides were reset. The archived practice class, its test response, the private source and the private recovery copy remain available to their owners. No live classroom reference from this exercise remains active. The service still approves the entire pending group together.

## Repeatable checks

Ran from `visionary-app` with Node 24 and the compiled backend. The browser fixtures use synthetic identities. Database tests require dedicated local PostgreSQL 16 test clusters with the fixture roles described in the [setup guide](../../backend/scripts/LOCAL_FILES.md). Keep credentials out of the checkout.

| Check | Result |
| --- | --- |
| `npm run check` | Exit 0 after [independent review and corrections](../../docs/architecture/reviews/CLASSROOM_LIVE_SYNC_2026-12-26.md). Lint, both type checks, 1,856 frontend tests with zero skips, both Vite builds, contracts and inventory checks passed. Vite warned about the existing static and dynamic imports of StudentPage. |
| `node --test infrastructure/gcp/tests/*.test.mjs` | Exit 0, 113 passed with the installed Python interpreter on PATH. The initial Windows app alias failed to launch twice. These checks inspect local plans and fixtures. No deployment ran. |
| [Backend contracts](../../backend/tests/contracts/workspace-apps/apps.test.mjs) and [local adapter](../../backend/tests/local-files/local-workspace-contract.mjs) | Exit 0, 163 passed, zero skipped in 66.1 s. Includes Classroom, workspace apps, File, local provider and recovery tests. The adapter's 18 scenarios include both roles, copied references, unpublished and revoked access, changed tabs, and socket checks. |
| [Document browser checks](../../frontend/scripts/qa-document-sync.mjs) | Both `node frontend/scripts/qa-document-sync.mjs` and its `--computer` mode passed. The latter uses `NODE_ENV=test` and a disposable `DATA_TEST_DATABASE_URL`. Three isolated profiles exercised the real editor, HTTP, CSRF, WebSocket and PostgreSQL. Five edits reached revisions 2–6. A stale write returned 409. A second owner session read the saved work with a fresh local store. A named editor could neither enable offline copies nor read the recovery copy, and access stayed denied after removal and reload. |
| [Meeting browser check](../../frontend/scripts/qa-meeting-media.mjs) | `node frontend/scripts/qa-meeting-media.mjs` passed. Two Chromium peers used the compiled signaling channel, synthetic membership and generated media. Both received audio and decoded frames. Mute, camera loss, recovery, simultaneous negotiation, presentation changes and teardown passed. Switching cameras while presenting previously sent camera frames. The receiver now keeps the presentation until sharing ends. |
| [Matched recovery](../../backend/tests/local-files/local-file-recovery.mjs) | Restored synthetic records and matching objects into a second cluster with recreated roles and a new password on the same host. Verified quotas, revisions, authorized downloads, denials, interruption and corruption detection. Snapshot capture blocks competing writes. The optional local backup command creates an unencrypted archive. No recurring job or private backup was created in this pass. |

### Review corrections

The first independent review demonstrated that the caption recognizer could remain active while muted. Incoming captions now stay readable while speech recognition starts only with a live, enabled meeting input. The client passes that track to the browser, aborts recognition on self, host or hardware mute and discards old results across restarts and device changes. The browser test substitutes synthetic recognition events. The receiving peer got only the results before mute and after unmute. Browser-specific speech services and physical microphones remain unverified.

New documents, ordinary copies and version copies now wait for the original to save. A failed or blocked save keeps the author in the original. If the author types during creation, the new document remains in the library and the editor stays on the original. The focused recovery tests for both apps passed 44 of 44. Both document browser modes and the meeting test passed again. After restart, the four adjusted headings were present in both signed-in roles with no horizontal overflow.

### Database test selection

The database suite used the following test selection with both disposable cluster URLs set. The test hosts were stopped after the checks.

```sh
node --test --test-concurrency=2 backend/tests/contracts/workspace-apps/*.test.mjs backend/tests/contracts/workspace-files/*.test.mjs backend/tests/contracts/classroom/*.test.mjs backend/tests/local-files/*.test.mjs backend/tests/local-files/local-workspace-contract.mjs backend/tests/local-files/local-file-recovery.mjs
```

The suite reconciled 210 form submissions in groups of three with the linked sheet, then checked scoring, deletion, duplicate delivery, capacity races and overflow. Respondent receipts no longer disclose private workbook identifiers. CSV now includes populated rows beyond 200 and columns beyond Z. A sparse 1,000-row workbook included evaluated formulas. Additional contracts covered a recurring class across daylight-saving time, stale concurrent board, deck, checklist and project edits, three-member task and project handoff, group message history, and two meeting guests with separate permissions.

The linked worksheet currently holds 999 responses plus its header. On overflow it keeps the last complete sheet, and can catch up once enough responses are removed. The Forms summary and response CSV read up to the most recent 1,000 responses.

## Remaining pilot checks

- **Physical equipment and networks.** Repeat handoff on separate devices and networks with an approved shared provider. This computer adapter accepts loopback only. Verify a fully disconnected cold launch separately from an in-session offline reopen. Test real cameras, microphones, screen capture, TURN relay, stylus input, presentation hardware and device notifications.
- **School access.** Verify supervised and unrelated accounts in an approved institutional workspace, group admission policy, delegated work, private feedback, project grading, reminder delivery, messaging retention and removal. Isolated role tests do not establish school policy.
- **Accessibility and interoperability.** Complete screen-reader, keyboard, zoom, language and constrained-network coverage across nested editors and form questions. Check large boards, broader formulas, Office and PDF round trips, complex slides, advanced citations, approvals and signing with the intended readers and providers.
- **Operations.** Compare the actual authorized nonproduction deployment, schema, grants, retention, client compatibility and object bindings before any release. Test a separate-host restore and a managed backup schedule. Preserve the 25 MiB item and 500 MiB workspace limits until a larger transfer contract is approved. The product inventory still reports hosted verification as open.
