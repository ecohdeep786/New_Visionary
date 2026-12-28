# Calendar / Meetings / Messages interconnection wave — integrated record (2026-12-24)

This file records the cross-app work that landed after `interconnection-audit.md`. Unlike the earlier
`interconnect-<app>-shared-requests.md` files, everything described here is **already implemented and
verified locally**; no shared integrator action is pending for these links.

Owned files changed by this wave:

- `frontend/src/pages/dashboard/WorkspaceMeetings.jsx`
- `frontend/src/pages/dashboard/WorkspaceCalendar.jsx`
- `frontend/src/pages/dashboard/WorkspaceMessages.jsx`
- `frontend/src/styles/meetings-google-material3.css`
- `frontend/src/styles/calendar-google-material3.css`
- `frontend/src/lib/workspaceAppsCopyData.js`
- `frontend/tests/meetings-google-parity.test.mjs`
- `frontend/tests/calendar-google-parity.test.mjs`
- `frontend/tests/messages-google-parity.test.mjs`
- `backend/tests/contracts/workspace-apps/apps.test.mjs`

## 1. Meetings scheduling is atomic with Calendar

`WorkspaceMeetings.createScheduledMeeting` no longer fires a separate `client.createEvent` after
`client.createMeeting` (the old code swallowed Calendar failures, which could leave a scheduled room
with no calendar event). It now sends one `client.createMeeting` call with a `calendarEvent` object:

```js
client.createMeeting({
  title, scheduledAt: startsAt.toISOString(), waitingRoom: Boolean(waitingRoom), inviteeEmails,
  calendarEvent: {
    title, startsAt, endsAt, timezone: meetingTimeZone(locale) || 'UTC',
    description: '', location: '', attendeeEmails: inviteeEmails, allDay: false, origin,
  },
});
```

Backend contract (already shipped in `workspace-meetings.service.ts`):

- `parseCalendarSchedule` accepts only `title`, `startsAt`, `endsAt`, `timezone`, `description`,
  `location`, `attendeeEmails`, `allDay`, `origin`; `origin` is validated with `safeHttpUrl` and
  reduced to its origin.
- The event row and the `workspace_meetings` row are inserted in one transaction
  (`workspace_meetings.event_id`), and `meeting_url` is written as
  `${origin}/dashboard/meetings?meeting=<id>&code=<joinCode>` (relative when `origin` is absent).
- The generated join link is appended to the event description inside the transaction because the
  client cannot know the join code before the room exists.
- The response is the mapped meeting (which includes `eventId`) plus an `event` summary
  `{ id, workspaceId, createdBy, title, description, location, meetingUrl, startsAt, endsAt, allDay, timezone }`.
- `meetings.update` keeps the linked event title/time in sync (`syncLinkedEvent`); `meetings.remove`
  trashes the linked event into the Calendar Bin; Calendar `restore` reactive an ended room only when
  it ended after the event was trashed.

Created-meeting dialog additions: `Open in Calendar` deep link
(`/dashboard/calendar?event=<eventId>&date=<YYYY-MM-DD>&view=day`, shown only when the create call
returned a linked event) and `Send to Chat` (see §3).

## 2. Calendar projects and joins Visionary Meet events

`WorkspaceCalendar` now keeps read-only Meeting projections instead of dropping them:

- `visibleCalendars` gained a `meetings` flag (default `true`); the sidebar “My calendars” list and the
  Filter and view dialog each expose a Meetings checkbox, and “Clear filters” resets all three.
- `visibleEvents` still filters Tasks by `showCompletedTasks`; Meetings are filtered only by the
  Meetings/workspace visibility flags.
- Linked meetings (real events with `workspace_meetings.event_id`) are **not** projected twice: they
  arrive as ordinary events carrying `meetingId`/`joinCode`. Only scheduled meetings without a calendar
  event arrive as `sourceKind: 'meeting'` projections with `readOnly: true`.
- `linkedOccurrence` (the `?event=<id>&date=<YYYY-MM-DD>&view=day` focus target) now matches
  `event.id`, `event.seriesId` or `event.meetingId` and compares the calendar day in the display zone
  instead of one exact instant, so a Notes/Meetings deep link lands on the right day.
- The details popover renders a `Join` action for internal Visionary Meet invites
  (`parseMeetingInvite`) and navigates in-app to `/dashboard/meetings?meeting=<id>&code=<code>`;
  foreign conferencing URLs keep opening as ordinary links. Meeting projections get the same Join
  footer. `ScheduleList` and the details popover carry `data-kind="meeting"` for styling.
- The editor keeps an existing Meet link attached: `formFromEvent` reads `meetingId`/`joinCode`
  (falling back to `parseMeetingInvite(event.meetingUrl)`) and `buildPayload` forwards them, so saving
  an event does not detach its room.
- Guest suggestions in the editor and quick-create form merge `client.workspaceDirectory` people with
  `guestOptionsFromEvents` through a native `datalist` (debounced 180 ms, max 12 options).

## 3. Chat interconnections

- Meetings: the created-meeting dialog offers `Send to Chat`, which lists
  `client.conversations()` and posts `meetingInviteText(...)` (plus an optional note) with
  `client.sendMessage(target, { body, replyToId: null, attachmentItemId: null })`.
- Calendar: the event details “More options” menu offers `Take a note`, the Calendar-owned Notes
  handoff requested by `interconnect-notes-shared-requests.md` §4. It navigates to
  `/dashboard/notes?new=1&title=…&linkedEventId=…&eventTitle=…&startsAt=…&sourceKind=calendar&sourceId=…`
  (the series id is used so Notes can open the occurrence back in Calendar).
- Tasks: `Open in Tasks` now appends `&list=<listId>` when the projection carries `listId`, which
  `WorkspaceTasks` already resolves.
- Messages: `createCalendarEvent` uses the same atomic `calendarEvent` payload when “Add video meeting”
  is checked, so the event and its room are created together; without the checkbox it still creates a
  plain Calendar event. Both paths surface `Open in Calendar` from the returned event.

## 4. Copy

New trilingual rows were added to `frontend/src/lib/workspaceAppsCopyData.js` for the interconnection
strings (`Send to Chat`, `Send this meeting in a Chat conversation.`, `Could not send to Chat.`,
`No conversations yet. Start one in Chat.`, `Message (optional)`, `Suggested people`,
`Open in Calendar`, `Sent to Chat`, `Take a note`, and the Docs/Sheets/Slides/Forms/Notes/Calendar
interconnection strings). The `*-copy-keys.txt` handoff files were refreshed by the integrated copy
scan and now list every app string key with its row status.

One key intentionally has no translated row: `{title}: {url}` (WorkspaceForms Chat body template). It
contains only placeholders and punctuation, so the English fallback is the translation.

## 5. Verification

- `node --test tests/meetings-google-parity.test.mjs tests/calendar-google-parity.test.mjs
  tests/messages-google-parity.test.mjs …` — 119/119 pass across the nine app parity files.
- `node --test tests/workspace-apps.test.mjs` — 21/21 pass (trilingual row/placeholder contract).
- Backend `node run-backend-tests.cjs tests/contracts/workspace-apps/apps.test.mjs` — 31/31 pass,
  including three new interconnection regressions: workspace directory + embedded media + responder
  link authority; Calendar↔Meet atomic scheduling, projection, sync, Bin, restore and ICS; Forms→Sheets
  response sync preserving charts plus Notes linked-event and Slides media-field validation.
- Frontend `npm run lint`, `npm run typecheck` and `npm run build` pass; the full frontend suite has
  only the ten pre-existing unrelated failures (calendar-format, device-import,
  fap81-reduced-motion-marquee, file-app-finder, file-cache, kan217-student-journey, recent-app-work ×2,
  search-and-language ×2).
- `docs/architecture/tracking/product-surface.json` was regenerated
  (`node scripts/product-surface.mjs --write`): 84 routes, 417 registered endpoints, 5077 control
  declarations. The checked-in inventory had drifted (4889 controls / 414 endpoints), which made
  `tests/product-surface.test.mjs` fail while building its diff.

## 6. Honest gaps kept

- Calendar Meetings projections stay read-only: Calendar cannot edit a room’s title, time or guests
  (that stays in Meetings), and non-hosts do not receive `joinCode`.
- No Google Meet/Google Calendar provider integration: links are Visionary Meet deep links only, and
  foreign conferencing URLs are treated as plain links.
- Recurring meetings are not supported by the atomic schedule (one event, one room); `recurrence` is
  not part of `calendarEvent`.
- Background/push reminders, server-synced notification preferences and anonymous public form links
  remain omitted (see `calendar-shared-requests.md` §6 and the Forms responder-link note).
- Live browser smoke against hosted staging is still blocked by the deployment lag recorded in
  `README.md`; everything above is verified through unit/contract tests and local builds.
