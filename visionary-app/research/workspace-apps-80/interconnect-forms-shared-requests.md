# Forms cross-app interconnection shared requests (2026-12-24)

Owner: Forms subagent. Shared files are intentionally untouched by this workstream
(`workspaceAppsClient.js`, `workspaceAppsCopyData.js`, shared backend contract/controller/authority/native
service, shared components/styles and other app pages). The Forms UI feature-detects every
shared contract below and keeps older-server fallbacks honest.

Implemented in the Forms-owned files (`frontend/src/pages/dashboard/WorkspaceForms.jsx`,
`frontend/src/lib/formFormat.js`, `frontend/src/styles/forms-google-material3.css`, Forms tests):

1. Responder link calls `client.formResponderLink(itemId)` first when the method exists.
2. Authoritative Link to Sheets respects `capabilities.sheetSync === true`; the client-side
   workbook writer only runs for older servers and now merges into the existing workbook
   (`mergeResponseSheet`) so charts, extra tabs, widths, conditional formats, sheet names and
   cell styles survive a rewrite. New response sheets created by Forms carry
   `linkedFormId`/`linkedFormTitle`.
3. Responses Individual / Question / Summary views render uploaded file answers as download
   actions using `filesClient.content(itemId)` + `downloadBlob` with honest 403/404/503 errors.
4. `FormFileImage` (header, background, question, option and editor images) tries
   `client.embeddedMedia(formItemId, fileId)` first, then falls back to
   `filesClient.content(fileId)`.
5. Editor More menu gains "Send to Chat" when `client.conversations` and `client.sendMessage`
   exist; it posts the form link with `attachmentItemId: itemId`.

## 1. `frontend/src/services/workspaceAppsClient.js` (platform integrated; keep contract stable)

### 1.1 Responder link

Platform now provides:

```js
formResponderLink(itemId, signal) {
  return call(itemPath(itemId) + '/responder-link', { method: 'POST', body: command({}), signal });
},
```

The route returns `{ url: '/dashboard/forms?item=...&fill=1' }` after requiring edit/manage
authority and a published form. Forms normalizes root-relative URLs against
`window.location.origin`, treats 404/501/503 as older-server fallback to Files links / direct fill
URL, and surfaces other validation errors (e.g. unpublished `form_not_published`) directly. The
responder link remains a signed-in Visionary workspace link (no anonymous public responder token);
Forms states this honestly in the publish panel and copy-link fallback dialog.

### 1.2 Embedded media

Platform now provides:

```js
embeddedMedia(parentItemId, fileId, signal) {
  return call(itemPath(parentItemId) + '/media/' + encodeURIComponent(checkedId(fileId)), {
    signal,
    readResponse: async response => ({
      blob: await response.blob(),
      mimeType: response.headers.get('content-type') || 'application/octet-stream',
      disposition: response.headers.get('content-disposition') || '',
    }),
  });
},
```

Controller route: `GET /api/workspaces/:workspaceId/apps/items/:itemId/media/:fileId` returning
bytes. Response resolves to `{ blob, mimeType, disposition }`; Forms also accepts `{ url }` if a
future variant returns one. Authorization must allow an actor who can read the containing native
form item (including cross-workspace share/link grants) when `fileId` is referenced by that form's
content (theme `headerImageId`/`backgroundImageId`, question `imageItemId`, answerable
`optionImages`) in the same workspace. Forms falls back to `filesClient.content(fileId)` for older
servers or same-workspace files not covered by the route.

## 2. Authoritative Link-to-Sheets (platform/backend)

### 2.1 Capability

Platform now advertises `capabilities.sheetSync: true` on form detail
(`workspace-apps.authority.ts`). Forms reads `query.data?.capabilities?.sheetSync === true`.
Until the capability is advertised, Forms keeps the legacy client-side merge fallback so older
servers do not regress.

### 2.2 Server sync behavior

Platform now syncs in `WorkspaceNativeService.syncLinkedFormSheet` called from submitForm,
updateFormResponse (review), deleteFormResponse and deleteAllFormResponses: it updates the linked
sheet in the same workspace server-side (append/update/remove response row, refresh
headers/questions, preserve charts, cell styles, extra tabs, widths, conditional rules and user
notes, and write `sheet.content.linkedFormId = formItemId` and
`sheet.content.linkedFormTitle = formTitle`), returning `result.sheetSync` (`{ synced, sheetId }`
or `{ synced: false, error: 'sheet_unavailable' | 'invalid_link' | 'workbook_limit' }`). Forms
inspects that result on update/delete responses and also probes linked-sheet detail on the
Responses tab; missing/trashed/non-sheet results render "Linked spreadsheet is unavailable" +
Unlink. Initial linking still stamps `linkedFormId`/`linkedFormTitle` into the newly created
workbook via `buildResponseSheet(..., { id, title })` (platform contract validation for those
fields is already present).

### 2.3 Validation

- `validateNativeContent('forms', ...)`: keep `linkedSheetId` optional UUID/null/empty and
  reject unknown/malformed values. Where the service has Files/native access, validate that a
  non-empty `linkedSheetId` refers to a non-trashed `sheet` item the actor can edit or share in
  the workspace; return a clear 4xx validation error instead of silently saving a dead link.
  Forms catches the save failure, reverts local `linkedSheetId`, and best-effort deletes the
  newly created unused sheet (`deleteItemForever`) before showing the error.
- `validateNativeContent('sheets', ...)`: allow optional top-level
  `linkedFormId` (UUID string) and `linkedFormTitle` (string ≤ 180 chars) so Forms can stamp
  initial response workbooks and server sync can refresh them. `sanitizeNativeContentForActor`
  for forms should keep stripping `linkedSheetId` from non-managers/viewers.
- On linking, Forms creates the sheet with `buildResponseSheet(..., { id: itemId, title })`
  which adds `linkedFormId`/`linkedFormTitle` at workbook top level. Older current sheet
  validation ignores unknown top-level keys; the platform update should validate them.

### 2.4 Optional manual "Sync now" (still open; button hidden until route/client method exists)

Forms shows a "Sync now" button in server-sync mode only when
`typeof client.syncFormSheet === 'function'` (currently absent, so the server-mode button stays
hidden; the legacy capability-off mode has its own merged client-side Sync now):

```js
syncFormSheet(itemId, signal) {
  return call(itemPath(itemId) + '/sheets/sync', { method: 'POST', body: command({}), signal });
},
```

Route behavior: manage/edit authority; idempotently synchronize all form responses into the
linked sheet server-side preserving charts/styles; return `{ synced: true, sheetId, rows }`;
reject with 404 `resource_missing` / 409 `sheet_unavailable` when the linked sheet cannot be
used. If no route is added, the button stays hidden (no fake action). In legacy capability-off
mode Forms shows "Sync now" only when `editable` and uses its merged client-side fallback.

## 3. File upload answer access / cross-workspace uploads (audit gaps)

Current Forms upload flow intentionally remains `filesClient.upload(file, { parentId: null })`
as the respondent and stores `[{ itemId, name, size, mimeType }]`. Same-workspace owners can
open/download these through `filesClient.content(itemId)`. Cross-workspace or external
respondents still upload into their own Files root, which the form owner cannot read; Forms now
shows honest 403/503 messages ("You do not have access to this file." / "Files storage is
unavailable. Try again later.") instead of dead file names.

Requested platform/Files APIs to close the gap:

1. Owner-readable response file route, e.g.
   `GET /apps/items/:formId/responses/:responseId/files/:fileId/content` (or reuse
   `embeddedMedia(formId, fileId)` extended to authorize files referenced in stored responses,
   not only form content). Needs contract/authority check that the actor can manage the form and
   that the file descriptor belongs to a stored response for that form.
2. Owner-scoped upload route, e.g. `POST /apps/items/:formId/uploads` (multipart or
   pre-signed session) that stores respondent bytes under the form owner/workspace (e.g.
   "<Form> (File responses)" folder) and returns `{ itemId, name, size, mimeType }`; wire Forms
   `handleFileUpload` to it when `client.formUpload` (feature-detect) is available, keeping
   current `filesClient` upload as legacy fallback. Anonymous respondents additionally need an
   unauthenticated responder session/token and storage quota policy.
3. Response/file cleanup on answer removal or response deletion is still not implemented;
   platform/retention policy request.

## 4. Chat sharing (`Send to Chat`)

Forms uses existing `client.conversations(signal)` and
`client.sendMessage(conversationId, { body, replyToId: null, attachmentItemId: itemId })` from the
editor More menu. The message body contains the form link (`/dashboard/forms?item=...`) plus an
optional note; the form item is attached as a native `form` attachment card. This works
same-workspace (workspace-wide item access). Cross-workspace conversation members do not get a
grant for the attached form item (audit gap C11); platform should decide whether `sendMessage`
auto-grants viewer access or returns a needs-access state. The editor UI could also surface
"Send to Chat" inside the shared `ResourceShareDialog` once platform adds a reusable action.

## 5. Copy keys

New Forms strings are listed in `artifacts/research/google-workspace-80/forms-copy-keys.txt`
(merged sorted). Primary integrator should add trilingual rows to `workspaceAppsCopyData.js`;
English fallback is the key already, so nothing breaks before translation rows land.

## 6. Verification notes

- Forms tests: `frontend/tests/form-format.test.mjs`, `frontend/tests/forms-google-parity.test.mjs`,
  and new `frontend/tests/forms-interconnect.test.mjs` cover merge-preservation (charts, styles,
  extra tabs, stale response clearing, linked metadata), capability gating, feature detection,
  responder-link ordering, upload download actions and embedded media threading.
- No anonymous public responder link, no fake Google Forms URL, no fake sync confirmed in UI.
