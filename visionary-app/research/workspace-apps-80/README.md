# Google Workspace remaining-depth program (2026-12-24)

Goal: move from the completed exact UI/flow alignment pass to full product depth across all 10 mapped apps while keeping Visionary branding, existing auth/DB/APIs, privacy boundaries, and honest capability gates.

## Workstreams (parallel subagents)

| Workstream | Owned product area | Primary remaining scope |
| --- | --- | --- |
| Platform | Shared Workspace native lifecycle API + client | Native item rename, trash, restore, list trash, delete forever, empty trash independent of Files/object storage; backend + client tests |
| Docs | Google Docs | DOCX/ODT/RTF/EPUB exports, RTL/LTR, table borders/distribute, image recolour, Drawing/Chart blocks, editing/find-replace depth, shared contract requests |
| Files | Google Drive | Link expiry/permissions, 30-day Bin retention, Activity/preview depth, search operators, drag/drop + multi-select lifecycle, Files backend refinements |
| Sheets | Google Sheets | Borders/text rotation/notes/links/number formats, broader formula functions, XLSX/ODS export + CSV trim, validation/conditional rules, hidden sheets |
| Slides | Google Slides | PPTX/ODP export, table depth, expanded shapes/text, templates/themes, presenter/slideshow, media embeds |
| Notes | Google Keep | Drawing notes, themed backgrounds, 7-day Bin retention, reminder delivery while open, manual reorder, native trash lifecycle |
| Calendar | Google Calendar | Event Bin/restore, Filter and view, Time Insights, global Undo/Redo, shortcut completeness, RSVP/reminder depth |
| Tasks | Google Tasks | Restore/Undo, move-to-list backend, repeat ends + all-day/date-only, list ordering, attachments/lifecycle depth |
| Forms | Google Forms | Full question types/sections/Other/validation, settings/accepting responses, response charts/grading/cleanup, Link to Sheets if real, native lifecycle |
| Messages | Google Chat | Real contact names/photos, stars/pins/forward/mark unread, conversation actions, thread/mention/search/attachment depth, notification levels |
| Meetings | Google Meet | Local media preview + real WebRTC mesh/signaling, reactions/captions/host controls, meeting lifecycle delete, Google UX depth |

## Integration rules

- App subagents edit only their app pages/libs/CSS/tests and explicitly assigned app-specific backend service files.
- Shared files (`workspaceAppsClient.js`, `workspaceAppsCopyData.js`, shared styles/components, `workspace-apps.contract.ts/controller.ts/authority.ts/native.service.ts`, module wiring, migrations, registry) are owned by the platform workstream or the primary integrator.
- Each app subagent writes required shared validation/endpoint/migration changes to `artifacts/research/google-workspace-80/<app>-shared-requests.md` and new UI strings to `<app>-copy-keys.txt`.
- Primary integrator applies shared requests, adds trilingual copy rows, resolves test contracts, runs backend build/tests, frontend lint/typecheck/build, combined suites, copy scan, and browser E2E smoke.
- No commit, push, or deployment. Never fake media, cloud/Gemini/provider behavior, or unavailable backend features.

## Verification gates

1. Per-subagent targeted eslint + `node --test` for owned tests.
2. Shared backend: `npm run build` + `apps.test.mjs` via the local runner.
3. Shared frontend: `npm run lint`, `npm run typecheck`, `npm run build`.
4. Combined Workspace parity/format/files tests, zero missing UI copy keys, all 10 routes browser smoke, and real-user E2E for newly implemented flows.
5. Update parity/progress artifacts with verified implementation and honest remaining gaps.

## Completion status (2026-12-24)

All workstreams completed and integrated: shared platform lifecycle API, Docs, Files/Drive, Sheets, Slides, Notes/Keep, Calendar, Tasks, Forms, Messages/Chat, Meetings/Meet, shared backend migrations 104-106 and contract/controller/client/authority integration, Meetings Permissions-Policy + route/manifest integration, and 770 trilingual copy rows.

Verification: frontend lint/typecheck/build pass; combined 56-file frontend suite 444/444 pass; backend build + apps.test.mjs 28/28 pass; production-http 3/3 pass; migration/authority/surface tests pass; copy handoff keys 827 unique / 0 missing runtime Hindi-Bengali translations. Final browser smoke was blocked by a staging auth 503 outage at the very end; all product browser/isolated-preview QA passed during the workstreams.

## Cross-app interconnection wave (2026-12-24)

After the depth wave, the audit in `interconnection-audit.md` was closed out app by app. Docs, Files,
Forms, Notes, Sheets, Slides and Tasks interconnections landed first (see the matching
`interconnect-<app>-shared-requests.md` files); Calendar, Meetings and Messages followed in the final
pass recorded in `interconnect-calendar-meetings-shared-requests.md`.

Shipped in that pass:

- Meetings scheduling creates the Calendar event and the room in one backend transaction
  (`createMeeting` + `calendarEvent`), and the created-meeting dialog offers `Open in Calendar` and
  `Send to Chat`.
- Calendar keeps read-only Visionary Meet projections with a visibility toggle, joins them in-app
  through `parseMeetingInvite`, keeps `meetingId`/`joinCode` attached while editing, focuses
  `?event=…&date=…` deep links by calendar day, suggests workspace directory guests, deep-links Tasks
  with `?list=`, creates all-day tasks when the server allows it, and owns the Notes “Take a note”
  handoff.
- Messages creates Calendar events atomically with their linked room.
- Shared backend regressions for directory, embedded media, responder links, Calendar↔Meet lifecycle
  and Forms→Sheets sync now run in `apps.test.mjs` (31/31).
- Trilingual copy rows were added for every interconnection string; the only key without a translated
  row is the placeholder-only `{title}: {url}` Chat body template.
- `docs/architecture/tracking/product-surface.json` was regenerated after drift made
  `tests/product-surface.test.mjs` fail.

Verification: frontend lint/typecheck/build pass; the nine app parity files pass 119/119 and
`workspace-apps.test.mjs` 21/21; backend `apps.test.mjs` 31/31; the full frontend suite has only the
ten pre-existing unrelated failures listed in `interconnect-calendar-meetings-shared-requests.md` §5.
Hosted browser smoke remains blocked by the staging deployment lag noted above.
