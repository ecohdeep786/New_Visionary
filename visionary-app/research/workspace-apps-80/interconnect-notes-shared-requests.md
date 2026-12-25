# Notes cross-app interconnections — shared requests (2026-12-24)

Notes-owned frontend work (`WorkspaceNotes.jsx`, `noteFormat.js`, `notes-google-material3.css`, Notes tests) now
implements the Notes side of the audit §5/§12 interconnections. Notes feature-detects every new shared capability and
falls back to the existing behavior when it is absent, so this can land before the shared work below.

## 1. Backend contract validation (`workspace-apps.contract.ts`, notes branch)

The Notes UI now persists these additive `content` fields. The shared contract now validates `linkedEventId` (UUID/null);
the remaining fields are still accepted only because the notes validator ignores unknown top-level keys, so please add
validation for them alongside `linkedEventId`:

- `linkedEventId`: optional UUID string, or `null` when absent — already validated in the shared contract. Calendar-linked
  notes ("Take a note") set it together with `reminderAt`/`eventTitle`. The frontend normalizer keeps only UUID-shaped
  values and strips invalid ones.
- `eventTitle`: optional string, max 180 chars (trimmed). Shown on the linked-event chip; omitted from content when empty.
  Not yet validated in the shared contract.
- `eventDate`: optional `YYYY-MM-DD` string. Only written when Notes consumes a Calendar deep link containing `?date=...`
  without an event start time; `noteEventLink` prefers explicit starts-at fields/reminder when present. Not yet validated.
- `copiedDocId`: optional UUID string. Set by "Copy to Docs" after `client.appCreate('documents', ...)` succeeds so the
  editor keeps a persistent "Copied to Docs → Open Doc" action after the snackbar is dismissed or the note is reopened.
  Omit when absent (normalizer strips invalid/non-UUID values). Not yet validated in the shared contract. No server-side
  linkage or back-reference is implied — Google Keep's copy is an independent Doc too.
- `attachments[]`: entries are still `{ itemId, name, mimeType }`; Notes now also writes optional `size` (non-negative
  finite bytes number) for images picked from Files or uploaded from the computer. Current `noteFile` validation ignores
  extra fields, so it is accepted; please allow/validate `size` if attachment validation is tightened. Contract limit of
  20 attachments remains enforced client-side before append.

## 2. Shared client methods (`frontend/src/services/workspaceAppsClient.js`)

These are now present locally in `workspaceAppsClient.js` (platform added them during this pass); Notes still
feature-detects them with `typeof client?.<method> === 'function'` so older clients keep working:

- `embeddedMedia(parentItemId, fileId, signal?) -> { blob }` — present locally and backed by
  `GET /api/workspaces/:workspaceId/apps/items/:itemId/media/:fileId` + `nativeContentReferencesItem` (notes
  `attachments[]` are recognized). `NoteImage` calls it first when the note has a saved item id, accepts `{ blob }` (or a
  `Blob`/`ArrayBuffer`-like result), and falls back to `filesClient.content(fileId)` on absence or failure. Cross-workspace
  shared-note media access should be covered by the route's `requireNative` viewer grant check; verify with a real shared
  link viewer (C8).
- `workspaceDirectory(query, signal?)` — present locally and backed by `GET /api/workspaces/:workspaceId/apps/directory`,
  which returns `{ people: [{ uid, email, displayName, photoURL, role, self }] }`. Notes' `CollaboratorDialog` reads
  `people` (also defensively `members`/`items`/`results`/`contacts`), shows workspace-member suggestions only when the
  method exists, searches with the trimmed query, skips members who already have a share and entries without an email,
  limits to 8 suggestions, and keeps the manual email form as fallback/primary. Clicking a suggestion calls the existing
  `filesClient.addShare(itemId, email, 'editor')`. If the method exists but the request fails (older server), the dialog
  shows "Workspace member suggestions are unavailable." and leaves manual sharing intact.

No new shared client method is needed for image upload: Notes calls the existing
`filesClient.upload(file, { parentId: null })` from its own "Add image" source dialog before opening the shared picker.

## 3. Shared copy rows (`frontend/src/lib/workspaceAppsCopyData.js`)

Existing keys reused (already trilingual): `Add image`, `Upload image`, `Upload from computer`, `Choose from Files`,
`Uploading…`, `Choose an image file.`, `File upload failed. Files storage may be unavailable.`, `No matching people`,
`Copied to Docs`, `Open Doc`, `Close`.

New English keys introduced by Notes that need Hindi/Bengali rows (English fallback works meanwhile):

- `Image is larger than {size} MB.`
- `Choose a PNG, JPG or WebP image.`
- `PNG, JPG or WebP up to {size} MB.`
- `You can add up to {count} images.`
- `Drawings are not copied.`
- `Linked event`
- `Open event`
- `Search workspace members`
- `Workspace member suggestions are unavailable.`

## 4. Calendar-owned "Take a note" handoff

Notes accepts either pattern and displays the linked-event chip on cards/editors (opening
`/dashboard/calendar?event=<linkedEventId>&date=<YYYY-MM-DD>&view=day`; date comes from `linkedEventStartsAt` /
`eventStartsAt` / `startsAt` / `eventDate`, else `reminderAt`):

1. Direct create: `client.appCreate('notes', event.title, { title: event.title, blocks: [...], reminderAt: event.startsAt,
   linkedEventId: event.id, eventTitle: event.title })`, then navigate `/dashboard/notes?item=<noteId>`.
2. Deep link: `/dashboard/notes?new=1&title=<title>&linkedEventId=<event.id>&eventTitle=<title>&reminderAt=<startsAt>` (also
   accepts `eventId`, `startsAt`/`eventStartsAt`, `date=YYYY-MM-DD`, or `sourceKind=calendar&sourceId=<event.id>` as
   fallback). Notes creates the note with those fields, including any `body`/`sourceTitle` params as before.

Editing/saving a linked note preserves `linkedEventId`/`eventTitle`/event date fields because `normalizeNote` keeps them
and card/editor saves spread the existing content.

## 5. Shared FilesPickerDialog follow-up (optional)

Notes now passes `filter={isImageFile}` (image MIME check) to all three `FilesPickerDialog` calls
(editor, quick capture, card) and wraps each picker with a small Notes-owned image source dialog that offers
"Upload from computer" (validated PNG/JPG/WebP up to 25 MB via `validateNoteImageUpload`) plus "Choose from Files".
A future shared picker `allowUpload` prop could replace the Notes wrapper, but nothing is required now.

## 6. Honest gaps kept

- Drawings are not copied into Docs by "Copy to Docs" (Docs drawing blocks use a different `elements` schema and Google
  Keep does not copy drawings either); the UI notes "Drawings are not copied." when a copied linked Doc banner or
  copied note has drawings.
- Copy to Docs keeps image blocks as original Files `itemId` references (`src: ''`); cross-workspace viewers still need
  the `embeddedMedia`/permission work in §2 for shared Docs (same C8 gap as Docs/Slides).
- No Keep side panel in Calendar/Docs/Sheets/Slides and no reminder/task sync was added (Google Keep reminders are not
  Calendar events and Keep has no Tasks integration); the Calendar handoff above covers the event-linked note.
- Collaborative note "Copy to Docs" creates an independent Doc with no live link back; `copiedDocId` only powers the
  persistent Open Doc action in the source note.
