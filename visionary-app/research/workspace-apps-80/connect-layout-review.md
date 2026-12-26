# Connect apps · Student and Teacher review

See [Live Classroom documents and synchronization](live-classroom-sync-verification.md) for the later two-role layout checks, saved work and recovery.

## Decision

Use Calendar's rule for available space. Keep Visionary navigation, the app bar and the phone dock in place. Give the app the remaining width and height. Scroll long content inside the app. Allow horizontal movement within a spreadsheet, a template gallery or a canvas when the content needs it.

The live local views used Student on 5197 and Teacher on 5198. Both use the development service. No deployment or production change was part of this review.

## Browser measurements

The browser checks opened each of the twelve entries through Connect in both roles, at desktop and phone widths. The root of each app matched the main content area with zero horizontal overflow in those checks. Measurements are in CSS pixels. They describe the landing screens, not every possible editor, dialog or embedded object.

| Check | Available area | Result |
| --- | --- | --- |
| Student and Teacher at 1280 × 720 | 1037 × 656 | 12 of 12 per role |
| Student at a requested 390 × 844 | 391 × 699 | 12 of 12 |
| Teacher at a requested 390 × 844 | 391 × 698 | 12 of 12 |

Previously the Student Documents library extended to 1062 px in a 656 px workspace. Teacher Sheets occupied just 228 px when short. The feedback footer could fall below Calendar. The app frame now opens the same feedback dialog through the account menu. The rest of the product retains its original feedback entry.

## What was compared and checked

Google references were inspected in the app browser. The comparison covered visible controls and representative flows. The interaction and layout checks below used Visionary. An open dialog or a loaded editor verifies that step only.

| App | Reference and observed result |
| --- | --- |
| Calendar | Compared Calendar and its Tasks switch. The switch opens Visionary Tasks. The sidebar retains the separate tasks visibility filter. |
| Documents | Compared Docs library and editing menus. Reopened a report after Sheets and reached Chart from Sheets. Checked the outline no longer covers the page and inspected the phone editor. Consolidated the duplicate recent views and folder controls. |
| Sheets | Compared the Sheets template and recent work areas. Selected Gradebook and checked the selected template and title without creating an item. Changed the sort order and layout, then inspected a Teacher workbook. |
| Slides | Compared Slides home and an editor. Verified name sorting, list view, Bin and template previews. The desktop controls now begin at x=243 inside the editor. Checked the phone filmstrip. |
| Forms | Compared Forms templates and recent work. Verified that typing an unmatched query on a phone yields no results and clearing it restores the list. Opened the editor and checked its Questions, Responses and Settings tabs were present. |
| Notes | Compared Keep navigation, reminders and labels. Checked the app frame. Reminder delivery was not tested in the browser. |
| Tasks | Compared the task lists opened from Google Calendar. Removed the viewport-wide divider that caused horizontal scrolling. Checked navigation from Calendar. |
| Messages | Compared Chat navigation and search. Search now describes message lookup. No real messages were sent. |
| Meetings | Compared Meet code entry, starting a meeting and scheduling controls. Checked layout only. No real audio or video session was joined. |
| Canvas | Google's public Canvas overview is a different workflow. Visionary supports boards. Verified Mind map preselection, inspector open and close, and Link objects mode. The board now fits with its own scrolling tools. The phone toolbar measured 54 px after previously collapsing to 14 px. |
| Projects | No direct Google equivalent was established. Checked the compact library header, an existing project, milestones and the attached work area. |
| File | Compared Drive search, creation menu and file navigation. Checked the full workspace and mobile details open and close. The default closed details panel leaves room for the file grid. |

## Automated checks

- The project check passed, including 1,725 frontend tests, lint, type checks and both client and server builds. The focused Canvas and Connect suite passed 15 tests after the final adjustments.
- The surface inventory generator and verification passed. Its counts describe source declarations. They do not certify hosted behavior.
- The workspace app and File backend suites passed 117 tests against isolated local PostgreSQL. They include file permissions, revision handling, document collaboration, Forms response sync to Sheets, linked Calendar meetings, task assignment, and board persistence. The first database run used an unsupported test database name. The final run used the required synthetic database name with the original guards intact.

## Remaining release checks

1. Verify the enabled server capabilities before releasing. The development service reported that Canvas drawing was unavailable. The checked-in backend advertises Canvas version 2. Keep the drawing control disabled until the service confirms support.
2. Use two authorized test accounts to verify browser writes, reopening after reload, sharing, revocation, concurrent edits and desktop-to-phone recovery. Test real meeting media and notification delivery separately. Automated local tests cannot verify those hosted paths.
3. Compare the remaining advanced tools individually. Docs citations, e-signature and add-ons were not established as equivalent. Canvas and Projects need education-specific success criteria. No claim of complete Google parity follows from this review.
4. Run a keyboard and screen reader pass, long translated labels, dark appearance and intermediate widths across editors, dialogs and permission errors. Keep separate labels for the app launcher and content actions. Preserve product-level navigation when removing app duplicates.
