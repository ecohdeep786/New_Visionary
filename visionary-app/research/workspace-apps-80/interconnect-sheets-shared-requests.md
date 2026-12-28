# Sheets cross-app interconnection — shared requests

Owner: Sheets subagent. No shared files were edited (`workspaceAppsClient.js`, `workspaceFilesClient.js`, `WorkspaceAppsShared.jsx`, `workspaceAppsCopyData.js`, `deviceImport*`, backend contract/authority/native/controller, or other app pages). The Sheets side only touches `frontend/src/pages/dashboard/WorkspaceSheets.jsx`, `frontend/src/lib/sheetFormat.js`, `frontend/src/styles/sheets-google-material3.css`, backend `workspace-sheet-formula.ts` if needed, tests and this artifact.

## 1. Contract validation for Sheets metadata and images (shared: `workspace-apps.contract.ts`, `if (app === 'sheets')`)

Unknown top-level workbook keys and unknown per-sheet keys currently pass through validation and are persisted/sanitized unchanged by `sanitizeNativeContentForActor`, so the frontend can store and read these fields immediately (feature-detected). Add explicit validation with clear errors as defence in depth:

```ts
// Workbook-level link back to a Form (written by the server-side Forms -> Sheets sync).
if (value.linkedFormId !== undefined && value.linkedFormId !== null && value.linkedFormId !== '') {
  if (typeof value.linkedFormId !== 'string' || !uuidPattern.test(value.linkedFormId)) throw invalidAppRequest('Check the linked form.');
}
if (value.linkedFormTitle !== undefined) {
  if (typeof value.linkedFormTitle !== 'string' || value.linkedFormTitle.length > 180 || /[\u0000-\u001f\u007f]/.test(value.linkedFormTitle)) throw invalidAppRequest('Check the linked form title.');
}
// Per sheet: up to 20 image objects anchored to a cell and backed by a Files item.
if (sheet.images !== undefined) {
  if (!Array.isArray(sheet.images) || sheet.images.length > 20) throw invalidAppRequest('A sheet can contain up to 20 images.');
  for (const image of sheet.images) {
    if (!image || typeof image !== 'object' || Array.isArray(image)) throw invalidAppRequest('Check the image.');
    if (typeof image.id !== 'string' || !image.id.trim() || image.id.length > 100) throw invalidAppRequest('Check the image.');
    if (typeof image.itemId !== 'string' || !uuidPattern.test(image.itemId)) throw invalidAppRequest('Check the image file.');
    if (typeof image.name !== 'string' || !image.name.trim() || image.name.length > 180) throw invalidAppRequest('Check the image name.');
    if (image.mimeType !== undefined && (typeof image.mimeType !== 'string' || !/^image\/[a-z0-9.+-]+$/i.test(image.mimeType))) throw invalidAppRequest('Check the image type.');
    if (image.anchor !== undefined && (typeof image.anchor !== 'string' || !/^[A-Z]{1,3}[1-9][0-9]{0,4}$/i.test(image.anchor))) throw invalidAppRequest('Check the image position.');
    if (image.width !== undefined && (!Number.isInteger(image.width) || image.width < 40 || image.width > 800)) throw invalidAppRequest('Check the image size.');
    if (image.height !== undefined && (!Number.isInteger(image.height) || image.height < 40 || image.height > 600)) throw invalidAppRequest('Check the image size.');
  }
}
```

The frontend `normalizeSheetImages` already cleans exactly this shape (UUID check, 20-image cap, 40–800 × 40–600 px, cell anchor, control characters stripped), so malformed imported/older content never reaches the contract. Do not strip `linkedFormId`/`linkedFormTitle` for viewers (both header/backlink and copy-safety rely on them); only the title is needed for display.

## 2. Forms → Sheets sync metadata contract (platform / Forms backend)

The Sheets UI now feature-detects `content.linkedFormId` (UUID-validated via `linkedFormForSheet`) and optional `content.linkedFormTitle`:

- Header chip "Linked to form" (title/aria-label includes "Open form") navigates to `/dashboard/forms?item=<linkedFormId>`.
- File menu shows "Open form" only when a valid `linkedFormId` is present; missing/invalid ids render no link (no dead links).
- The editor preserves top-level workbook keys on every cell/sheet/chart/image edit and save, and `normalizeWorkbook` no longer drops unknown top-level fields. `copyWorkbookContent` strips only `linkedFormId`/`linkedFormTitle` on Make a copy so a copy is not falsely linked.
- When the platform writes `linkedFormId`/`linkedFormTitle` into linked sheet content, keep `capabilities.sheetSync: true` (or similar) so clients can advertise sync; the Sheets indicator currently gates only on valid content metadata so it works with either contract shape.
- Server-side row sync must merge into existing sheets/rows without replacing user charts, images, formatting or `linkedFormId`/`linkedFormTitle` (`buildResponseSheet` remains the Forms-owned template generator only).

## 3. Files storage / upload / picker type policy (shared)

- `workspaceFilesClient.js` `allowed` map accepts `.xlsx` but not `.ods` (or `.xls`). Add `ods: 'application/vnd.oasis.opendocument.spreadsheet'` if users should be able to store ODS workbooks in workspace Files and import them back through Sheets. `.xls` remains honestly unsupported by the pure-JS importer.
- Shared `FilePickerContent` / `filePickerImport.js` only allow owned UTF-8 text copies (`text/plain`, `text/csv`, `text/markdown`, `application/json`) in computer-storage copy mode, and `deviceImport.js` `deviceTypes.sheets` is `.csv` only. Sheets now:
  - extends its Files picker filter to hosted `.xlsx`, `.ods`, `.csv`, `.tsv`, `.txt` files (`isImportableSheetFile`) and parses XLSX/ODS bytes via pure JS in `sheetFormat.js` (`parseWorkbookFile`, `parseXlsxWorkbook`, `parseOdsWorkbook`, stored+DEFLATE ZIP reader, XML reader);
  - supplies its own `SheetComputerImport` local file input accepting `.xlsx/.ods/.csv/.tsv/.txt` (10 MB cap) while keeping the shared `DeviceImport` as the optional CSV text copy (≤20 KB) so existing safety tests stay intact.
- If the shared picker/upload should natively support binary spreadsheet copies from computer storage, extend `ownedPickerText`/`allowed` and `DeviceImport`/`deviceTypes.sheets` to include `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` and `application/vnd.oasis.opendocument.spreadsheet`; until then hosted Files imports and the Sheets-specific local input cover both paths.
- Hosted XLSX/ODS imports preserve the source Files item's `parentId` through `client.appCreate('sheets', title, content, signal, parentId)` (`appCreate` already passes `parentId` when supported). Local computer imports have no Drive folder parent.

## 4. Embedded image access across workspaces (C8 / media)

`sheet.images[].itemId` references a Files item and renders via `filesClient.content(itemId)`. Same-workspace viewers have access, but cross-workspace shared Sheets will show "Image unavailable" unless the platform media-access path from the audit (§9.4/C8) is added (e.g. `client.embeddedContent(sheetItemId, fileId)` authorized by the containing native item's content references). Sheets already accepts loaded blob URLs/`src` in `SheetFileImage`, so switching to the shared helper later is small.

## 5. Insert Link smart search / chips (optional shared unification)

The Sheets Link dialog now includes a debounced workspace search (`SheetLinkSearch`) across Files (`filesClient.list({ q, type: 'all' })`), Documents/Sheets/Slides (`client.appList(app, { q })`), Tasks (`client.tasks({ view: 'all', q })`) and Calendar events (`client.calendarEvents` next 60 days, title-filtered). Results fill the cell link URL and link text. This uses existing clients only; no `workspaceDirectory` contract is needed yet. If a shared directory/smart-chip endpoint is added later, Sheets can reuse it for People/File/Event/Task chips alongside the spreadsheets' existing cell `link` field.

## 6. Localization rows for new Sheets copy

New UI strings were added through `t(...)` / `deviceImportCopy`: e.g. `Linked to form`, `Open form`, `Open linked form`, `Move`, `Add shortcut to Drive`, `Move to`, `Add shortcut to`, `Move here`, `Add shortcut here`, `Search folders`, `My Drive`, `Root folder`, `Shared folder`, `Confirm access changes`, `Sharing permissions will change`, `Sheet destination` copy, `Image from Files`, `Upload from computer`, `Images`, `Remove image`, `Image unavailable`, `No image selected`, `Search Files, Docs, Calendar and Tasks`, `Search workspace items`, `Link suggestions`, `Share in Chat`, `Search conversations`, `Conversations`, and import hints. English falls back to the key via `workspaceAppsCopy('en')`; add Hindi/Bengali rows in the shared copy catalogue if full localization is required for this pass.
