# Slides cross-app interconnections — shared requests (2026-12-24)

Slides implementer handoff. Scope owned: `frontend/src/pages/dashboard/WorkspaceSlides.jsx`, `frontend/src/lib/slideFormat.js`, `frontend/src/lib/slideCommands.js`, `frontend/src/lib/slideExport.js`, new `frontend/src/lib/slideInterconnect.js`, `frontend/src/styles/slides-google-material3.css`, Slides tests (`slide-format`, `slide-commands`, `slide-export`, `slides-google-parity`, `slides-suite`, new `slides-interconnect`). No shared client/contract/copy/backend file was edited. The Slides frontend feature-detects all new shared APIs and keeps honest fallbacks.

## 1. Platform / shared backend contract requests (blocking media persistence until landed)

### 1.1 Slides media element with Files `itemId` (required)

Current `backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts` Slides validator (around line 793) rejects `mediaKind` elements when `itemId` is present or `src` is missing:

```ts
if (el.mediaKind !== undefined) {
  if (!['video', 'audio'].includes(String(el.mediaKind)) || (el.itemId !== undefined && el.itemId !== null)
    || typeof el.src !== 'string' || !mediaEmbedValid(String(el.mediaKind), el.src))) throw invalidAppRequest('Check the slide media link.');
}
```

Requested validation matching the updated frontend:

- `mediaKind` is `'video' | 'audio'`.
- Two valid shapes:
  1. URL embed (existing): `src` is a safe http/https URL accepted by `mediaEmbedValid(mediaKind, src)`, `itemId` absent/null; OR
  2. Files media: `itemId` is a UUID string (same validation as slide image `itemId`), `src` absent/null/omitted, optional `name` string 1–180 chars and existing `alt` string <= 300 chars (Slides stores both `name` and `alt` as the file name).
- Reject: `mediaKind` with neither `src` nor `itemId`; `mediaKind` with both `src` and `itemId` (frontend clears the other when switching source, but reject malformed/older payloads); invalid `itemId`; invalid `name`/`alt`; unsafe URL.
- Error string can remain `Check the slide media link.` (or separate media name error).
- Existing URL-only payloads must stay accepted unchanged (older frontends).

Frontend behavior: Insert Video/Audio dialog gained "Choose from Files" (Files picker filtered by `video/*` / `audio/*`), "Upload from computer" via `filesClient.upload(file, { parentId: null })` (same supported mp4/webm/mp3/wav allowlist as Files), and existing URL paste. Files media elements store `{ type: 'image', mediaKind, itemId, name, alt }` with no `src`; URL elements store `{ mediaKind, src, alt }` with `itemId: null`. Editor/present mode resolve `itemId` to a blob URL (`URL.createObjectURL` with `URL.revokeObjectURL` cleanup); HTML export resolves blobs to self-contained data URLs (falls back to a poster with the media name); PPTX/ODP/PDF/SVG/raster show a poster with the media name. URL embeds remain unchanged.

### 1.2 Linked chart source fields (required for strict validator; currently ignored as unknown keys)

Slides stores a snapshot + link metadata on existing `type: 'chart'` elements (rendered by the existing chart element; no new element type). Requested validation in the Slides element branch:

- `sourceSheetId`: optional UUID string — `workspace_items.id` of a native Sheets item.
- `sourceTabId`: optional string 1–100 chars — tab id inside the workbook (e.g. `sheet-1`). Required to address multi-tab spreadsheets; absent falls back to active/first tab for older data.
- `sourceRange`: optional string max 40 chars matching `/^[A-Z]{1,3}[1-9][0-9]{0,4}(?::[A-Z]{1,3}[1-9][0-9]{0,4})?$/i` (single cell or `A1:B5`; frontend uppercases).
- `chartIndex`: optional integer 0–19 or `null` — index into the source tab's `charts` array when linked to a named Sheet chart; `null`/absent for a custom range.
- Existing snapshot fields `labels`/`values` (strings max 1000) and `title` (max 120) already validated; `chartType` allowed values already include `bar`, `horizontalBar`, `line`, `area`, `pie`, `doughnut`.
- Error: `Check the linked slide chart.`
- Optional integrity check (non-blocking): verify `sourceSheetId` is a readable `sheet` item for the actor at save time; the frontend already handles a deleted/forbidden source honestly when inserting or pressing Update (`The linked spreadsheet is no longer available.`). If the referenced chart index is removed, frontend reports `The linked chart was removed from the spreadsheet.` and keeps the existing snapshot until the user relinks/edits.

Frontend behavior: Insert Chart submenu/toolbar gained "From Sheets" (`client.appList('sheets')` → `client.detail(sheetId)`; workbook read with pure helpers from `sheetFormat.js` and `slideInterconnect.js`; optional `client.evaluateSheets` evaluation with literal-cell fallback). Users pick a chart from any tab or enter a custom range (`Labels in the first column, numbers in the second`). Chart type mapping: Sheet `column`→Slides `bar`, `bar`→`horizontalBar`, `line`→`line`, `area`→`area`, `pie`→`pie`, `doughnut`→`doughnut` (legacy capability maps `doughnut`→`pie`, `area`→`line`, `horizontalBar`→`bar`). The chart panel shows "Linked to Sheets · range", "Update" (re-reads the source and refreshes the snapshot; keeps user title when the source chart has no title), and "Open spreadsheet" (navigates `/dashboard/sheets?item=…`).

## 2. Shared client requests

Platform workstream is adding these to `frontend/src/services/workspaceAppsClient.js`; Slides feature-detects at runtime and works without them:

- `client.embeddedMedia(parentItemId, fileId) -> Promise<{ blob }>` — used by `loadEmbeddedMediaBlob()` in `slideInterconnect.js` for:
  - `SlideFileImage` (embedded Files images in decks, including filmstrip/print/presenter/present views), and
  - `MediaEmbedView` (Files video/audio) and HTML export media resolution.
  Slides calls `client.embeddedMedia(deckItemId, fileId)` first when the method exists; on missing method or any error it falls back to `filesClient.content(fileId)`. Both return `{ blob }`; frontend validates `result.blob instanceof Blob`. Object URLs are created per mounted view and revoked in effect cleanup.
- `client.workspaceDirectory(q)` — not required by the implemented Slides flows (Share in Chat uses existing `client.conversations()` + `client.sendMessage()`). No Slides dependency; safe for other apps' people pickers.
- Files MIME allowlist expansion (optional future): `workspaceFilesClient.upload` currently accepts `video/mp4`, `video/webm`, `audio/mpeg`, `audio/wav`. Slides upload accept attribute matches those four formats and shows `This media file type is not supported.` otherwise. Supporting `.mov/.m4v/.ogg/.flac/.aac` requires updating Files allowlist + contract together.

### 2.1 Embedded media authorization (cross-workspace shared decks)

`GET /api/workspaces/:workspaceId/apps/items/:parentItemId/files/:fileId/content` (or equivalent) must:

- Authorize the actor to read the containing native item `parentItemId` (including cross-workspace share/link grants on that item, i.e. the C8 fix), and
- Verify `fileId` is a non-trashed Files item in the same workspace referenced by the containing item's content (Slides: any image element `itemId` or media element `itemId`), not merely any accessible file id.
- Return the file bytes with content-type; do not require a separate share on the embedded file. Same-workspace fallback `filesClient.content(fileId)` remains workspace-wide.
- Note: export functions remain synchronous/pure and never call the endpoint; static exports show poster/placeholder with the media/image name as before (cross-workspace rendered editor/present/HTML is the fix).

## 3. Shared copy data request (`workspaceAppsCopyData.js`, trilingual)

New Slides labels currently fall back to English for `hi`/`bn` because copy data is shared. Requested keys (verified missing from `workspaceAppsCopy('hi')` on 2026-12-24):

```
Add a message (optional)
Chart source
Check the chart range.
Choose a video file from Files
Choose a video file.
Choose a video or audio file from Files, upload from your computer, or paste a supported link.
Choose an audio file from Files
Choose an audio file.
Could not read the spreadsheet.
Could not share in Chat.
From Sheets
Insert a chart linked to a Visionary Sheets spreadsheet. You can refresh the snapshot later.
Labels in the first column, numbers in the second.
Linked chart
Linked to Sheets
Media could not be uploaded.
Media unavailable
Media uploaded
No conversations yet.
No spreadsheets yet. Create one in Sheets first.
Open spreadsheet
Presentation moved
Shortcut added to Drive
Spreadsheets could not be loaded.
The linked chart was removed from the spreadsheet.
The linked spreadsheet is no longer available.
This file is too large.
This media file type is not supported.
This move changes who can open the selected presentation. Review the confirmed access change to continue.
Updating chart…
Updating…
Uploading media…
Use a range
Using media from Files.
```

Existing shared keys reused: `Move to`, `Add shortcut to`, `My Drive`, `Root folder`, `Search folders`, `Clear search`, `Shared folder`, `No matching folders.`, `Sharing permissions will change`, `Confirm access changes`, `Move here`, `Add shortcut here`, `From Sheets` (new), `Spreadsheet`, `Sheet`, `Untitled chart`, `Range`, `Insert chart`, `Update`, `Share in Chat`, `Conversation`, `Choose a conversation`, `Direct message`, `Message`, `Send`, etc. (`From Sheets` is new; the rest resolved through shared/Files copy dictionaries).

## 4. Other shared requests / notes

- `ResourceShareDialog` (`WorkspaceAppsShared.jsx`, platform-owned): Slides implements a local "Share in Chat" File command/dialog because the shared dialog has no Messages target. Request adding a shared share-to-Chat action in `ResourceShareDialog` (using `client.conversations()` + `client.sendMessage(conversationId, { body, attachmentItemId })`) so Docs/Sheets/Forms/Files inherit it; Slides can then drop its local duplicate. Slides gates its local command on `capabilities.share === true` and `typeof client.conversations === 'function' && typeof client.sendMessage === 'function'`.
- Files library Move/Add shortcut parity for native items (platform/Sheets/Forms/Notes): Slides editor now has File > Move and File > Add a shortcut to Drive via local `SlideDestinationDialog` using `filesClient.folders/reviewMove/move/shortcut` (no `client.reviewMove` bug; includes move-access consent review and audience tokens, updates cached `parentId`, invalidates Files/slides lists). Slides library home cards still only Rename / Move to bin; if a shared native move dialog lands in `WorkspaceAppsShared`, home card menus and other apps can reuse it.
- `FilesPickerDialog`: media pickers use default `kinds=['file']` and `filter={file => mediaKindForFile(file) === mediaKind}`. The shared picker currently filters out `item.shared` items; for shared video/audio/image files in Files those won't appear in the picker. Request reconsidering that filter for media/image pickers (Files workstream), or exposing a prop to include shared files.
- Open/Import slides from Files (`.pptx/.odp`): intentionally not implemented in this pass; no dead picker was added. `file.open` still returns to the Slides library as before. A real importer needs OOXML/ODF parsers; keep hidden until implemented (honest gap documented in `slides-shared-requests.md`).
- Slides frontend uses pure `sheetFormat.js` helpers (`parseRange`, `cellKey`, `expandNamedRangesInSheets`) and `slideFormat.js` helpers; no shared runtime components were edited. `slideInterconnect.js` is new and pure/testable (async loaders use existing client shapes).

## 5. Verification run by Slides implementer

- `node --test tests/slide-format.test.mjs tests/slide-commands.test.mjs tests/slide-export.test.mjs tests/slides-google-parity.test.mjs tests/slides-suite.test.mjs tests/slides-interconnect.test.mjs` — 49/49 passing.
- `npx eslint` on touched Slides JS/JSX/test files — clean.
- `npm run typecheck` in `frontend/` — clean.
