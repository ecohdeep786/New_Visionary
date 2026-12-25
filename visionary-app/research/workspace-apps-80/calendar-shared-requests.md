# Calendar workstream: shared integration requests (Google Workspace 80)

Date: 2026-12-24. Scope implemented in owned files only:
`frontend/src/pages/dashboard/WorkspaceCalendar.jsx`, `frontend/src/lib/calendarFormat.js`,
`frontend/src/styles/calendar-google-material3.css`,
`backend/upstream/backend/src/workspace-apps/workspace-calendar.service.ts`,
`frontend/tests/calendar-google-parity.test.mjs`.

## 1. No mandatory shared edits to ship implemented depth

The Calendar Bin, restore, delete-forever, recurring-occurrence Bin, Undo/Redo,
Filter and view, Time Insights, guest validation/chips, reminder notifications,
all-day/date-only fixes and Settings additions work through the existing
controller routes, existing client methods and current Prisma schema:

- `GET calendar/events` now also returns `bin: Event[]` (workspace-owned trashed
  events from the last 30 days, newest first, with `deletedAt`; `sourceKind` is
  still `null` for real events). Normal events, Tasks deadlines and Meetings
  projections are unchanged; meeting projections remain filtered by the client.
- Trash state is persisted on existing `workspace_calendar_events` columns:
  `source_kind = 'trash'` and `source_id = ISO deleted-at timestamp`, auto-hidden
  and purged after 30 days on calendar writes. No schema migration is required.
- Restore uses the existing `PATCH calendar/events/:eventId` with
  `{ restore: true }` (service resets attendee RSVP rows to `invited`, matching
  Google help: guests must RSVP again after an event is restored from Bin).
- Undo of a single recurring occurrence uses existing
  `PATCH .../:eventId` with `{ restoreInstanceDate: 'YYYY-MM-DD' }`.
- Delete forever uses the existing `DELETE calendar/events/:eventId` with
  `{ scope: 'permanent', instanceDate: null }`; "Empty bin" loops that call
  sequentially because the service has no set-based empty method yet.
- Undo/Redo mutations reuse existing client `createEvent`, `updateEvent`,
  `deleteEvent` and `rsvpEvent`. Single-instance edit/move/resize undo uses
  `deleteEvent(overrideId, { scope: 'permanent' })` plus
  `updateEvent(masterId, { restoreInstanceDate })`.
- Frontend capability-gates Bin UI on `Array.isArray(eventsQuery.data.bin)`:
  older deployed staging backends (without `bin`) hide the gear-menu `Bin`
  entry, fall back to `createEvent` for non-recurring delete undo, and skip
  single-instance undo/redo (Google series/non-recurring edit/move/resize undo
  still works). Deploy the backend service change to enable full Bin + recurring
  occurrence Undo/Redo on staging.

## 2. Copy keys to add to `workspaceAppsCopyData.js` (trilingual en/hi/bn)

See `calendar-copy-keys.txt` (41 keys, one per line). Notes:
- `Clear filters` and `End date` already exist in `workspaceFilesCopyExtra.js`
  as shared fallback labels; adding explicit rows (or relying on the shared
  dictionary) is fine. All other keys have no existing trilingual row.
- Existing keys reused without copy changes: `Bin`, `Restore`, `Delete forever`,
  `Empty bin`, `Done`, `Undo`, `Redo`, `Guests`, `Notifications`,
  `Show completed tasks`, `Show declined events`, `Show weekends`,
  `Show world clock`, `Default`, `Apply`, `Color`, `Color set`, `Density`,
  `Event settings`, `Default duration`, `View options`, `Week starts on`,
  `Custom view`, `Keyboard shortcuts`, `Enable keyboard shortcuts`,
  `Import & export`, etc.
- Dynamic RSVP/reminder/color labels (`Accepted`, `Declined`, `Tentative`,
  `Invited`, `Yes`, `No`, `Maybe`, `At start time`, `10 minutes before`, ...)
  already have rows; the new `hr` / `hrs` units are listed.

## 3. Optional client wrappers (`workspaceAppsClient.js`)

The page currently calls the generic methods directly. Optional ergonomic
wrappers (and matching `workspace-apps.test.mjs` cases) would make the contract
explicit; none are blocking:

| Method | Request | Body |
| --- | --- | --- |
| `client.restoreEvent(id, signal)` | `PATCH calendar/events/:id` | `command({ restore: true })` |
| `client.restoreEventInstance(seriesId, instanceDate, signal)` | `PATCH calendar/events/:seriesId` | `command({ restoreInstanceDate: instanceDate })` |
| `client.deleteEventForever(id, signal)` | `DELETE calendar/events/:id` | `command({ scope: 'permanent', instanceDate: null })` |
| `client.emptyEventBin(signal)` | `DELETE calendar/events/bin` (new route; see §4) | `command({})` |

`client.deleteEvent` already accepts `scope: 'permanent'` through its string
pass-through; `client.updateEvent` already forwards `restore` /
`restoreInstanceDate`.

## 4. Optional controller/service/contract additions

`workspace-apps.controller.ts` and `workspace-apps.contract.ts` need no change
for current behavior. Requested follow-ups for the integrator:

1. **Empty Bin set operation (P2 optimization):**
   - Add `WorkspaceCalendarService.emptyBin(actor, input)` requiring
     `requireWorkspaceRead` role not `viewer`; delete all
     `workspace_calendar_events` with `workspace_id = actor.workspaceId`,
     `source_kind = 'trash'` and non-expired `source_id`; record a command
     result `{ deleted: number }`; controller route
     `DELETE calendar/bin` (declare before `calendar/events/:eventId` or on a
     distinct path such as `calendar/bin`) with the normal
     `actor(req, workspace, true)` CSRF/command path. Client `emptyEventBin`.
   - Until then the frontend loops `scope: 'permanent'` deletes sequentially.
2. **Retention job (P3):** `listEvents` hides expired Bin rows and write
   transactions purge `source_kind = 'trash'` older than 30 days; a scheduled
   purge is optional for storage hygiene.
3. **Contract documentation/tests:** `workspace-apps.contract.ts` does not
   describe calendar-specific fields today; add backend contract tests (see §7)
   so `restore`, `restoreInstanceDate`, `scope: 'permanent'` and `bin` are
   pinned.
4. **Optional migration cleanup (P3):** if desired later, migrate Bin metadata
   to a dedicated `deleted_at timestamptz` column + partial index
   (`workspace_id` where `deleted_at IS NOT NULL`) and update
   `workspace-calendar.service.ts` queries accordingly. Not required now.

## 5. Multi-calendar / Other calendars / Rooms / People backend requests

These Google Calendar surfaces were audited and omitted honestly rather than
faked because the schema/API does not exist:

1. **Multi-calendar model + default calendar (P1 if expanding):**
   - Table `workspace_calendars`: `id uuid pk`, `workspace_id text`,
     `owner_uid text`, `name text`, `color text`, `timezone text`,
     `is_default boolean`, `created_at`, `updated_at`, unique
     `(workspace_id, name)`.
   - `workspace_calendar_events.calendar_id uuid not null references
     workspace_calendars(id) on delete cascade`; backfill one default calendar
     per workspace from existing events; per-user calendar visibility/order
     preferences table; per-calendar trash semantics.
   - Endpoints `GET/POST/PATCH/DELETE calendar/calendars` and default-calendar
     selection; event create/update accept `calendarId`; event list returns
     `calendarId`; ICS export can target a calendar. Client methods +
     sidebar `My calendars` toggles/colors per calendar + `Default calendar`
     setting become real.
2. **Rooms/resources (P2):** `workspace_calendar_resources` (id, workspace_id,
   name, email, capacity, location, availability rules), free-busy endpoint,
   room attendee/resource ACLs, and `calendar/events` filtering by room. Until
   this exists the Filter and view dialog deliberately has no Rooms control.
3. **Other calendars — Holidays/Birthdays/subscriptions (P2):**
   - Holiday calendar feed API (regional holiday source, cached server-side;
     no client-side Google API/trademark assets).
   - Birthday calendar derived from consented profile/contact birth dates.
   - External ICS subscription import with SSRF-safe fetch/caching and export;
     separate trash per calendar. These projections require server URLs/feeds,
     so sidebar `Other calendars` / `Holidays` are omitted today.
4. **Directory + free-busy for "Meet with…"/"Search for people" (P1):**
   `GET calendar/people?q=` (workspace/contact-scoped display name + email,
   privacy bounded) and `POST calendar/free-busy` for working-hours/find-a-time.
   Current guest suggestions are derived only from real event attendees and
   invitations accept only verified Visionary accounts (`recipient_unavailable`
   error otherwise).
5. **External guest invitations + RSVP tokens (P1):** send email invitations to
   arbitrary valid addresses (rate-limited, verified domain/abuse controls),
   external RSVP links, optional attendees (`optional` enum flag), guest
   permissions, "Invite via link". Current server validates format and resolves
   only existing verified Visionary users.
6. **Server-side search + filters (P1):** `GET calendar/search` with
   `q`, `what`, `who`, `where`, `not`, `start`, `end`, `calendarIds`,
   pagination (Google caps 200 results). Current search loads ±180 days around
   the active date and filters client-side (title/description/location/guest);
   Filter and view guest/calendar/declined/completed/weekend filters operate on
   the loaded range.

## 6. Notifications / event types / reminders / recurrence requests

- **Background/push/email reminders (P1):** in-app reminder cards while the
  Calendar tab is open are implemented (per-event `reminderMinutes`, snooze 10
  minutes, dismiss, persisted device-local state; default notification setting
  applied to new events). True background/push/email delivery, server-synced
  notification preferences and multiple reminders per event need backend
  scheduling + Firebase Cloud Messaging/email infrastructure and a migration
  from `reminder_minutes` to a reminders JSON array. Also add default all-day
  notification settings and "Speedy meetings" settings APIs.
- **Calendar settings sync (P2):** timezone, world clock, week start, custom
  view, default duration/notification, density/color/theme are device-local
  (`localStorage`). Server-synced settings require persistence + API.
- **Event types + booking (P2):** Out of office, Focus time, Working location,
  Appointment schedules/Booking pages, and `This and following events`
  recurrence splitting need schema/API (event type, working hours/location,
  booking availability, split-series endpoint); currently omitted from Create
  menu / scope prompt.
- **Event attachments/conferencing (P2):** Drive attachment references,
  automatic video conferencing provider creation, rich locations/rooms need
  service APIs; current manual `meetingUrl` is the only conferencing field.
- **Rich recurrence (P2):** yearly, weekdays/BYDAY, end-of-month, timezone
  drift rules, max 730 occurrences, and exception editing beyond per-occurrence
  cancel/override (currently daily/weekly/monthly interval 1 with count/until
  and per-occurrence cancel; up to 366 count).
- **Color palette names (P3):** live 2026 Google palette labels differ slightly
  from the classic labels kept for compatibility (Tomato, Flamingo, Tangerine,
  ...); changing labels needs trilingual copy rows + client palette update.

## 7. Backend regression cases already verified out-of-tree

Verified against a disposable synthetic schema with the built service (script
removed after run):
- create with verified guest -> guest RSVP accepted -> delete series ->
  hidden from owner and guest calendars, appears in owner `bin` only with
  `deletedAt` and `sourceKind: null`, guest `bin` empty; RSVP and PATCH on
  trashed event return 404; restore clears `deletedAt` and resets guest row to
  `invited`; permanent delete removes from Bin.
- recurring daily count 4: delete one occurrence creates one standalone Bin row
  (`trashedId`) and 3 occurrences remain; permanent delete of Bin row +
  `restoreInstanceDate` returns 4 occurrences.
- all-day ICS now emits exclusive `DTEND;VALUE=DATE` (single day 2026-12-25 ->
  `DTSTART;VALUE=DATE:20261225`, `DTEND;VALUE=DATE:20261226`); restored event
  appears in ICS.
- Existing `backend/tests/contracts/workspace-apps/apps.test.mjs` calendar test
  passes (full file run saw 20/22 pass; 2 unrelated failures in messages /
  file-attachment tests under concurrent edits, and earlier migration-timeout
  races while other workstreams were rebuilding `dist`).

Please add these Bin/restore/ICS assertions to the shared backend calendar test
when integrating.

## 8. Frontend integration notes

- `calendar-copy-keys.txt` is the exact new-key list; no copyData edits were
  made by this workstream.
- No shared styles/components were edited. Calendar styles are in
  `calendar-google-material3.css` (new `.gcal-filter-*`, `.gcal-insights*`,
  `.gcal-bin-*`, `.gcal-reminders`, `.gcal-reminder-card`, `.gcal-end-date`,
  `.gcal-guest-remove`, `.gcal-danger-btn`, responsive/print/dark handling).
- Live Google Calendar re-inspection from this subagent was limited to the
  captured live evidence and Google Calendar Help pages (support.google.com via
  text proxy; live signed-in Google browser profile was not accessible). The
  exact labels/flows implemented follow the captured live screenshot and help
  articles: Settings menu > Bin/Trash (30-day retention, restore, delete
  forever, guest RSVPs reset on restore), Time Insights (today's meeting hours,
  average, More insights breakdown, People you meet with), Google keyboard
  shortcuts sheet (Undo `z`, search `/`, etc.).
