# Files shared requests (2026-12-24)

No shared frontend, shared copyData, shared migration, or shared backend contract change is required for the Files depth pass as implemented locally.

All Files depth changes are contained in Files-owned files:

- `frontend/src/pages/dashboard/WorkspaceFiles.jsx`
- `frontend/src/components/dashboard/FileDestinationPicker.jsx`
- `frontend/src/components/dashboard/FileGrantExpiry.jsx`
- `frontend/src/services/workspaceFilesClient.js`
- `frontend/src/lib/fileLinkExpiry.js` (new)
- `frontend/src/lib/fileActivity.js` (new)
- `frontend/src/lib/workspaceFilesCopyExtra.js` (trilingual copy for the new keys; no shared copyData edit)
- `frontend/src/styles/files-google-material3.css`
- `backend/upstream/backend/src/workspace-files/workspace-files.contract.ts`
- `backend/upstream/backend/src/workspace-files/workspace-files.controller.ts`
- `backend/upstream/backend/src/workspace-files/workspace-files.service.ts`
- `backend/upstream/backend/src/workspace-files/workspace-files.search.ts`
- `backend/tests/contracts/workspace-files/files.test.mjs`

## Deployment / integration notes

- The new backend routes (`POST /workspaces/:id/files/search`, `GET /workspaces/:id/files/activity`, `POST /workspaces/:id/files/trash/empty`, `POST /workspaces/:id/files/items/:itemId/links/:linkId`) are additive and need the normal backend build/deploy path. The frontend degrades honestly on an older server: search returns the existing “Advanced search is unavailable” state, Activity shows an unavailable state, and Empty bin falls back to per-item `deleteForever` on 404/405.
- The existing `20261222000102_workspace_file_share_expiry` migration/column is present in the database history, but `prisma/schema.prisma` currently omits `WorkspaceItemShare.expiresAt`. This pass intentionally did not restore direct recipient expiry (`canExpireDirectShares` stays absent, and the existing FileGrantExpiry UI remains capability-gated). If the platform lane later wants direct-share deadlines, the exact schema line to restore on `WorkspaceItemShare` is:
  `expiresAt DateTime? @map("expires_at") @db.Timestamptz(3)`
  (migration 102 already adds the column/constraint; no new migration is needed for that restoration).
- Existing link tokens are stored only as `token_hash` and cannot be recovered for copy after a dialog reload. The new UI supports copying a link in the same session it is created plus copying the restricted item address through the general `Copy link` action; it deliberately does not store bearer tokens in plaintext or browser storage. If product wants reusable link URLs after reload, that needs a reviewed shared API/migration design (for example, server-side encrypted token retention or a rotation endpoint) rather than a client-only change.
