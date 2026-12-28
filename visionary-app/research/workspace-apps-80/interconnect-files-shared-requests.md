# Files / Drive cross-app interconnections — shared requests (2026-12-24)

Files workstream implemented the Drive-side interconnections in Files-owned files only:

- `frontend/src/pages/dashboard/WorkspaceFiles.jsx`
- `frontend/src/lib/fileCrossApp.js` (new pure helper + tests)
- `frontend/src/lib/workspaceFilesCopyExtra.js` (Files-owned trilingual copy)
- `frontend/src/styles/files-google-material3.css`
- `frontend/tests/files-interconnect.test.mjs` (new)
- `artifacts/research/google-workspace-80/files-copy-keys.txt` and this file

No shared frontend (`workspaceAppsClient.js`, `workspaceAppsCopyData.js`), shared components/styles, or shared backend/contract/controller/authority/native files were changed. Files already instantiates `createWorkspaceAppsClient`; no circular import was introduced.

## Implemented locally (for platform visibility)

1. **Native “Make a copy” from Drive.** Row menu, Details panel and multiselect Copy now support `document`, `sheet`, `slide`, `form`, `note`, `canvas`, `project` (shortcuts are excluded; tasklists are not listed in Files). Copy fetches `appsClient.detail(item.id)`, derives `Copy of {name}` in the Files locale (capped at the native 180-char name limit), normalizes/clones content with the owning app's own pure normalizer (`normalizeDocumentContent`, `duplicateDeckContent`, `normalizeNote`, `normalizeFormContent`, `normalizeBoard`, `normalizeProjectContent`; sheets are cloned with the new title), resets copy-unsafe form/note state, and calls `appsClient.appCreate(appForKind, copyName, content, undefined, parentId)`. Non-shared items keep `item.parentId`; cross-workspace shared items copy to the caller's My Drive root because the source folder is not writable there. After copy, the Files list refreshes and the new copy is selected in Details with an “Open in {app}” action on the toast. Multiselect Copy routes native items through the same helper to the chosen destination folder.
2. **Native item preview/details.** Details shows a Files-local `NativePreviewCard` (type glyph, app + type, name, owner, modified, size, folder location, and a prominent `Open in {app}` action; no remote thumbnail). Row menu Preview and the Details Preview action now open a `NativePreviewViewer` metadata overlay with Open in app/Share/Share in Chat/Make a copy instead of redirecting straight to the editor. Row click / Enter / double-click activation still opens the owning app as before.
3. **Share in Chat from Files.** Row menu, Details panel, the Files Share dialog, and both preview overlays expose “Share in Chat”. The Files-local dialog lists conversations from `appsClient.conversations()`, lets the user choose one, posts `chatShareBody(item, link)` (name + internal item link) through `appsClient.sendMessage(conversation.id, { body, attachmentItemIds: [item.id] })` for files/native items, and sends link-only text for folders/shortcuts (backend rejects folder attachments). A read-only link input and Copy link button provide a manual fallback if the clipboard or conversation list fails. Errors are shown in the dialog instead of silently succeeding.
4. **Links and app opening.** Internal links now route native kinds directly to their owning app route (`/dashboard/documents?item=…`, etc.) and Files/folders/shortcuts to `/dashboard/files?item=…`, used by Copy link and Share in Chat. Existing New native creation and row opening already passed `parentId` and native routes; no change was needed there.

## Shared requests (platform / other owners)

### S1. Shared `sendFileLinkToConversation` helper and conversation picker (audit §15.3, Medium)
Files has a local Share in Chat dialog because it must not edit shared `ResourceShareDialog` or shared components. Request the platform provide the shared client helper `sendFileLinkToConversation(conversationId, { itemId, name, kind })` (using `conversations` + `sendMessage` with `attachmentItemIds` for file/native items and link-only for folders/shortcuts, as in `fileCrossApp.js`) and a shared conversation-picker dialog so Docs, Sheets, Slides, Forms, Notes, Calendar, Meet and `ResourceShareDialog` share one implementation and error copy. Keep `client.conversations()` returning `{ conversations: [{ id, kind, title, members, … }] }` and `sendMessage` accepting `attachmentItemIds`; Files depends on that contract.

### S2. Owner display metadata for native preview (Low/Medium)
Files `detail.item` currently exposes `ownerUid`/`createdBy`/`updatedBy` but no profile name/email. The native preview card shows the signed-in profile name for the owner when `ownerUid === accountId`, and otherwise the honest fallback “Another workspace member”. Request either:
- add privacy-bounded `ownerName`/`ownerEmail` (or a resolved `owner` object) to Files list/detail items, or
- confirm the exact `client.workspaceDirectory(q)` response shape and whether it can be called with an empty query to resolve a single `ownerUid`. Files can then resolve the owner name without guessing a shared client contract.

### S3. Native copy origin, activity and viewer-copy semantics (Low/Medium)
Files copies native items client-side through existing `detail` + `appCreate`, so:
- no `origin_kind='copy'`/`origin_id` is recorded and no Files activity event is emitted for the copy;
- a retry after an ambiguous network failure can create a second copy (each `appCreate` gets a fresh commandId; the Files copy attempt key is not sent to the native endpoint);
- for cross-workspace shared **forms** with `viewer`/`commenter` capability, `sanitizeNativeContentForActor` strips answer keys/correct answers before Files can copy; the copy is valid but loses quiz answer data.

Request a platform-native copy command (`POST /workspaces/:id/apps/items/:itemId/copy` with client-supplied commandId/parentId) or optional `originKind`/`originId`/`commandId` on native create so Files can keep copy idempotency, origin metadata and activity consistent. Until then this is documented as an honest client-side limitation (shared viewers copy the content the server allows them to read).

### S4. Trash/Bin retention unification (C10, Medium — audit §5.4/§15.7)
Files Bin still lists trashed native items and Files `emptyBin` / `purgeExpiredTrash` act on every kind with a hard-coded 30-day policy (`workspace-files.service.ts:503-513, 1375-1382`), while Notes advertises 7-day retention/purge (`workspace-apps.authority.ts:237, 496`, `workspace-apps.contract.ts:1446-1456`). Files intentionally did not change retention in this pass to avoid cross-owner risk. Request one owner decides policy:
- either make Files Bin/purge delegate to app retention (Notes 7 days; others 30 days) so `trashPurgeAt/trashDaysRemaining` and Empty bin agree everywhere, or
- restrict Files Bin listing/Empty bin/permanent delete to `kind IN ('file','folder','shortcut')` and let native apps own their own Bins.
Also make Files Bin banner/copy reflect any native item with a different retention once decided; Files UI already renders `item.trashPurgeAt` / `trashDaysRemaining` per item when supplied.

### S5. Chat attachment access and error contract (C11, Medium — audit §6.3/§6.4)
Share in Chat relies on Messages `sendMessage` validating attachments (`accessToItem`, rejects trashed/folders) and returning `resourceMissing`/404 for an inaccessible item. Same-workspace members already have workspace-wide access, so ordinary workspace shares work. Request:
- keep `sendMessage` rejecting bogus trashed/folder ids and expose a distinct `attachment_unavailable` (or similar) error code so Files/other share dialogs can say which item is unavailable instead of a generic retry message;
- decide the cross-workspace attachment grant/request flow (audit C11). Files currently shows the honest generic “This item or conversation is no longer available.” / “Could not share in Chat. Try again.” message and does not auto-grant access.

### S6. Embedded media access (C8, High — audit §9.4)
Files native preview intentionally does not fetch embedded images or remote thumbnails, so Files has no dependency on `client.embeddedMedia(parentItemId, fileId)` in this pass. If Drive later shows real previews for Docs/Sheets/Slides in the preview overlay, Files should consume `embeddedMedia` (or the platform item-scoped media route) rather than `filesClient.content`, so cross-workspace shared native previews follow the document permission model. No action required from Files now.

## Verification notes

- Files frontend regression: `node --test tests/files-interconnect.test.mjs tests/workspace-files.test.mjs tests/files-depth-parity.test.mjs tests/files-google-parity.test.mjs` (from `visionary-app/frontend`).
- No backend contract/endpoint was added, so no backend build is required for this Files pass. Browser QA should cover: native row → Make a copy (same folder, new item selected), native row Preview → metadata overlay → Open in app, row click still opens editor, Share in Chat to a conversation with file/native attachment, folder link-only share, and copy-link fallback.
