# Notes / Google Keep — shared integration requests (2026-12-24)

Notes now depends on the platform native lifecycle methods already staged in the shared client:
`appList(app, { trash: 1 }, signal)`, `trashItem(itemId, signal)`, `restoreItem(itemId, signal)`,
`deleteItemForever(itemId, signal)`, `renameItem(itemId, name, signal)` and `emptyTrash(app, signal)`.
Notes no longer calls Files storage for note rename/trash/restore/delete-forever/empty-bin.
Staging must contain the corresponding backend routes before these flows work against the deployed server.

## 1. Backend contract validation (`backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts`)

The current notes branch of `validateNativeContent` validates title/notebook/pinned/tags/checklist/attachments/linkedNotes/reminderAt,
but silently accepts arbitrary new top-level fields. Please validate the additive fields the Notes UI now persists in note content:

- `theme` (optional string): one of `default`, `groceries`, `food`, `music`, `recipes`, `notes`, `places`, `travel`, `video`, `celebration`.
- `order` (optional finite number): persisted manual card order, integer/range `-1_000_000_000..1_000_000_000` (notes saves write 10, 20, 30... per section).
- `drawings` (optional array, max 20 drawings): each drawing `{ id: string (1..100), strokes: array max 400 }`.
  - each stroke `{ id: string, tool: 'pen'|'marker'|'highlighter', color: /^#[0-9a-f]{6}$/i, size: finite number 1..64,
    points: array max 1500 of `[x, y]` pairs with finite x `0..1000` and y `0..750` }`.
  - Drop/deny malformed entries (the frontend normalizer already clamps and drops bad points, but the server remains authority).
  - Existing `validateRuns` / `validateBlocks` already sanitize note text runs; drawings are stored beside blocks, not as HTML.
  - Keep the existing 1.5 MB content size cap (`This item is too large to save.`).

Add backend `apps.test.mjs` acceptance/rejection cases for note theme, order and drawing strokes/limits.

## 2. Native 7-day note bin retention + auto-purge (`workspace-apps.authority.ts` / `workspace-native.service.ts`)

Live Google Keep copy: “Notes in the Recycle Bin are deleted after 7 days.” Our UI now shows a 7-day countdown
from `trashedAt` and calls `emptyTrash('notes')`, but the backend has no native note purge:

- Files storage has `TRASH_RETENTION_DAYS = 30` (`workspace-files.service.ts`) and purges only on Files `list()`; native
  apps (`notes`) are not covered and Files' 30-day rule must not be applied to Notes.
- Request a note-specific `7`-day purge for `workspace_native_documents.app = 'notes'`:
  - In `nativeList` (active and trash lists) and `nativeDetail`/`nativeRestore` for app `notes`, purge/deny trashed notes
    whose `workspace_items.trashed_at <= clock_timestamp() - interval '7 days'` for the actor's workspace, using the existing
    `deleteNativeRows` cleanup (revisions, comments/reactions, stars, shares, links, responses, etc.). Run the purge inside the
    same transaction before returning trash/active results so an expired note cannot be restored or listed.
  - `nativeRestore` must reject an expired note (treat as `resourceMissing()` after purge); `nativeDeleteForever` continues to
    remove an in-window trashed note immediately.
  - No Prisma migration is required if this uses existing `workspace_items.trashed_at`; no new columns requested.
- Return authoritative retention metadata on native rows/detail when available (matching Files' list fields):
  - `trashPurgeAt: ISO string` = `trashed_at + 7 days` for `notes`, and `trashDaysRemaining: integer >= 0` = `ceil((purgeAt - now)/86400000)` (0 when expired).
  - Optionally include `trashRetentionDays: 7` on `nativeList` responses for app `notes`. Frontend currently computes the same
    countdown from `trashedAt` (`TRASH_RETENTION_DAYS = 7`, `trashRetention()` in `frontend/src/lib/noteFormat.js`) and is ready to
    consume these fields if added.
- Add backend tests for 7-day note purge boundary (note trashed 6d23h remains; note trashed 7d+ is purged and cannot restore),
  and confirm Files' 30-day semantics stay unchanged.

## 3. Reminder delivery (no backend request)

Reminder delivery is intentionally client-side while the Notes tab is open (`dueReminderAlerts`, in-app alert cards, and
browser `Notification` when permission is granted; per-note fired keys stored in `localStorage`). No fake server push/purge
endpoint is requested. Server-side reminder jobs/email/push remain an honest gap.

## 4. Labels / cross-device labels (deferred, no request this round)

Labels remain per-note `content.tags` plus a device-local label list (`visionary:notes-labels`). Filtering/renaming/deleting
across notes is implemented client-side over loaded notes; a first-class server label entity/endpoint is not required for this round.

## 5. Shared frontend integration notes

- `frontend/src/lib/workspaceAppsCopyData.js` needs the 43 new rows listed in `notes-copy-keys.txt` (English/Hindi/Bengali).
- `frontend/tests/workspace-apps.test.mjs` line 208 asserts `filesClient.rename(id, title)` for Notes; Notes now uses native
  `client.renameItem(id, title)` / `client.trashItem(...)` etc. Update that shared assertion when integrating.
- `WorkspaceNotes.jsx` still uses `filesClient.star` for per-user pin and `filesClient.shares/addShare/revokeShare` for
  Collaborators / `filesClient.content` for image attachments because the platform lifecycle API does not replace those.
