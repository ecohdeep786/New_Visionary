# Teacher experience · Visionary

Working design and verification record for the founder's Teacher-first request. Work on one complete journey at a time. Start at its first frame in the [ordered Classroom flow inventory](CLASSROOM_FLOW_REVIEW_2026-12-19.md), inspect every transition, then walk the equivalent product path as both the initiator and the recipient. Check the first visit, the populated state, a mistake, a retry, and what survives a reload. Finish the Teacher journey before doing a separate Student design pass. Keep shared patterns consistent across roles.

## Design choices

Use one clear page title and keep a person's place when they move between classes. Represent each class with the same original book cover in the directory, classroom, and Home. Match the selected account's accent, type scale, and supported interface language. Keep secondary actions near the item they affect. Put disclosure, explanation and recovery where the person needs them. A single intentional change should have one visible result.

The research combined [Apple Schoolwork for teachers](https://support.apple.com/guide/schoolwork-teacher/welcome/ios), [Apple Books](https://mobbin.com/flows/e3e64e41-6f5c-4cd4-8fb7-78f226abbb38?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp), [Apple Notes](https://mobbin.com/flows/b4543a4c-3d4e-4c76-a50b-970413de187b?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) and [Google Drive](https://mobbin.com/flows/daa277c9-6c5d-4ef2-a82a-38bca04efd8a?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). See Apple's guidance on [onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding), [account management](https://developer.apple.com/design/human-interface-guidelines/managing-accounts), [text fields](https://developer.apple.com/design/human-interface-guidelines/text-fields), [sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars), [feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) and [accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility). Visionary keeps its own artwork, typography, actions and permission model.

## 1 · Onboarding

| Mobbin screen | Visionary behavior checked |
| --- | --- |
| 1 · Public entry | Teacher page keeps the account creation action and adds a direct Sign in link on phones and desktop. |
| 2 · Sign-in menu | The Teacher link carries a setup preference. The account determines actual permissions. Only configured providers appear. |
| 3 · Identifier | The address field has an enduring label and a recovery link. |
| 4 · Filled identifier | Returning to change the address restores its value and focus. |
| 5 · Selected account | The email address and Change action remain next to the password heading. |
| 6 · Concealed entry | The initial password uses the browser's current-password control. |
| 7 · Reveal | Show password requires an explicit action. |
| 8 · Failed submission | A local identity emulator rejected an invalid password. The error appeared below the input, which was cleared, concealed and focused. |
| 9 · Retry | Editing the retry clears the previous credential warning. A valid password opened setup. |
| 10 · Empty Home | Role, name, age range, preferences and review precede the teacher introduction. A reload retained the profile. A following sign-in skipped the dismissed introduction. A confirmed empty workspace offers Create class and Prepare a lesson. |

## 2–9 · Classroom membership and work

- **Joining.** Home and Classes open the same sheet. A visible learner name, eight-digit format, paste recovery and explicit teacher approval replace the example's immediate entry. Checked invalid, corrected, pending and approved states with separate accounts. The teacher sees the pending names and an explicit bulk approval action. A pending request has no link into class materials.
- **Submitting.** Assignment instructions stay with the response editor. Review includes the saved answer. Confirmation names the assignment and class. Checked cancel, submit, reload, return for revision, and scored feedback. Written responses use the existing classwork contract. The Google attachment and unsubmit examples are outside this contract.
- **Creating.** A class preview follows the typed name and subject. A notice explains who approves requests. Saving opens Overview. First assignment, roster, access and gradebook use the created class. Visionary does not add Google school agreements or claim to store unsupported room, level or section fields.
- **Cover design.** A teacher can preview original designs and colors, cancel, save, or choose automatic artwork. The authenticated server checks ownership and revision before changing the class. Verified the new appearance as an enrolled learner, a rejected stale update and a rejected write from both the learner and another teacher.
- **Photo.** The header is a book cover. A browser crop lets the teacher zoom and reposition a local photo. Only the compact JPEG is submitted. Verified invalid input, cancel, save, replace with a design and learner readback. Pending accounts receive no cover image.
- **Copying the code.** The class context stays visible in the presentation dialog. Copy feedback and manual selection were exercised with a test clipboard. The clipboard and selection each contained exactly eight digits. The teacher's class picker lists names and subjects without exposing codes.

- **Resetting the code.** The confirmation names the class, explains what changes and focuses Cancel. Escape returns to the original action. A real reset prevented a request with the previous number and retained the enrolled account.
- **Turning the code off.** A second action disables requests after confirmation. The invitation sheet retains the pending list and links back to the class code control. The server checks the number again under the class lock. An enrolled learner retained access, pending requests survived, and the old number was rejected both before and after a new one was generated. Replaying the disable command changed the revision only once. An unauthorized write and a stale revision were rejected.

## 10–13 · Reviewing and exporting

- The class review queue now separates waiting work from released grades and returned work. Changing status retains the assignment and learner. Switching classes clears class-specific filters. The cross-class link opens teaching insights. It reports teacher-authorized counts.
- The submission and the private review editor sit side by side on wide screens. Phones keep the response above the draft. An over-limit score was blocked. The confirmation names the recipient, assignment, points and actual feedback. Verified that a private draft was absent from the learner response, then verified the 9/10 grade and feedback after reload. A second submission went back for revision. Both appeared in Reviewed.
- The private comment bank belongs to the signed-in teacher and workspace. One line creates one comment. Selecting a comment only adds it to the draft. Tested the character limit, editing the bank, combining comments, a second teacher's empty list, a denied student read, a stale save and a page reload.
- Gradebook export reads every authorized page for either the applied filter or the whole class. The browser downloads a UTF-8 CSV after an explicit choice. The full export had two submissions. The graded filter returned one. Tested quoted text, Unicode, unscored work, zero points, spreadsheet operators and interrupted reads. Photos, identifiers, responses and feedback are omitted. The export contains learner names and should be handled privately.

## 14–20 · Announcements

Post from Overview. The composer shows the destination class and audience. An empty message cannot be posted. The schedule uses the teacher's local date and time and records a UTC instant. The server checks availability when the class feed is read. A refresh after the due instant revealed the announcement to a learner. There is no background delivery or email notification.

Only the owner teacher can publish or add public follow-ups. Enrolled members can read posts, and pending accounts cannot. Checked that a second teacher could not read the class, the learner could not write, and a future post was excluded from the learner response. The editor rejects past times. Scheduled posts can be cancelled. An edit preserved the original text until saved, and cancellation preserved a comment before the actual removal. Reuse copies only published text from an authorized class. Editing it in Calculus left the Physics source unchanged. Reordering and undo both produced the expected learner-visible order.

## 21–36 · Assignment authoring

The title opens a private draft. The editor groups the writing, curriculum and questions separately from the audience, points, due date and rubric. Publishing requires an explicit review of the title, class, score and due date. Cancelling preserved the private draft. Bold, italic, underline and bullets use plain-text marks with a learner preview. Confirmed that a bold heading and two list items appeared in the published student view. This is a limited text editor. Existing paired markers in plain instructions may be interpreted as formatting.

The connected attachment path uses the published curriculum. The chooser supports release selection, topic search and source inspection. In the synthetic classroom, selecting a topic and publishing it made the resource available to the student. Removing it from the draft left the existing published reference in place. A due date could be cleared or replaced. Spreadsheet paste accepts tab-separated rows for name, points and optional guidance. An 8-point total for a 10-point assignment failed validation. A valid two-row rubric survived an API read. Removal requires confirmation.

## 37–57 · People, grades, Home and account

The roster distinguishes confirmed membership from requests in the invitation sheet. The class, roster, gradebook, calendar and review actions keep the active workspace. Teacher Home gives priority to an unfinished item and waiting submissions. A first visit offers a class or a private lesson. From Your classes on Home, Calendar reads all available pages of published deadlines. Checked four deadlines, a filtered class with one deadline, a week with no work and a return to the current week. The gradebook can sort complete filtered results by displayed learner name or assignment. Filters remain server-owned. A teacher can reach Settings from the account menu. Sign out on all devices returned the synthetic teacher to sign-in. Navigating directly to the gradebook again returned to sign-in without showing learner information.

### Remaining product decisions

| Reference flows | Current boundary |
| --- | --- |
| 2–3, 37–38 | Eight-digit access with teacher approval. No unsubmit, arbitrary file submission or external email invitations. |
| 11–20 | Class comments are teacher-authored. Student-to-student discussion and separate messaging require visibility and moderation decisions. |
| 24–30, 32, 34 | No Google Drive, Docs or YouTube integration, arbitrary assignment uploads, external link cards, individual recipients, freeform topic groups or direct spreadsheet import. Curriculum references and pasted rubric rows have their own supported paths. |
| 31, 33, 36 | Date-only deadlines and scored criteria. No timed closing, level matrix or scheduled assignment publication. Scheduling applies to announcements. |
| 39–46 | Per-submission grading. No missing or excused override, bulk overwrite, weighted categories or general class settings editor. |
| 48–50, 53–56 | No shared ordering, full class duplication, archive and restore lifecycle or new teacher notification switches. The existing Settings screen retains only supported account preferences. |
| Other roles | Shared entry and navigation were updated. A full independent Student, Parent, Professional and Organization review is still open. |

## Local review and verification

The working branch is `codex/visionary-live-product` at base `2480e8c48fb6298519494726046c0d445f0111b8`. The workspace already contained changes. There is no separate review or release decision for this working copy. No Jira status was changed. No shared user records, access codes, hosted environments or production databases were used for the workflow tests.

The [local screenshot viewer](../../../artifacts/research/teacher-design-20261219/index.html) and [viewport measurements](../../../artifacts/research/teacher-design-20261219/measurements.json) are local research artifacts, excluded from Git. They show synthetic accounts at specific points during development. The viewer contains Visionary UI, with no copied reference frames.

- The local browser exercise used Edge, PostgreSQL, the Nest API and Firebase emulators. There are 43 states at eleven viewport sizes and four additional localized states at six sizes. The main sweep covers widths 320, 360, 390, 430, 768, 820, 1024, 1280, 1440 and 1920, plus 844 × 390 landscape. No recorded page overflow. Each measurement contains width, excess horizontal pixels, controls extending outside main, a sample of targets below 44 pixels, and the primary Home action's bottom coordinate when available. Compact day controls and some text links still need a physical-device check. These measurements do not certify every target, screen reader, zoom level or device.
- English was exercised throughout. Hindi and Bengali and light and dark presentation received selected spot checks. Keyboard, focus restoration and recovery were exercised on entry, joining, draft creation, codes and dialogs.
- Frontend lint, both TypeScript checks, all 1,060 frontend tests, client and server builds, backend build, Prisma validation, product surface audit, repository layout and import verification passed locally. All six migrations ran on a disposable schema. The classroom grant script and the runtime readiness SQL also passed under a temporary restricted role inside a rolled-back transaction.
- Before shared rollout, review migrations `20261219000082` through `20261219000087`, the [classroom role grants](../../../infrastructure/gcp/classroom/grants.sql), the [schema patch record](../../../integration/upstream-patches.json) and the [surface inventory](../../architecture/PRODUCT_SURFACE_AUDIT.md). Deploy the matching API and web client together after migration and grant review. Verify older clients, cached sessions, access revocation, scheduled reads, localized dates, native keyboard behavior, zoom and assistive technology on the target environment. No shared migration, deployment or merge was performed.
