# Forms remaining-depth shared requests (2026-12-24)

Owner: Forms subagent. Shared files are intentionally untouched by this workstream. The Forms UI
(`frontend/src/pages/dashboard/WorkspaceForms.jsx`, `frontend/src/lib/formFormat.js`,
`frontend/src/styles/forms-google-material3.css`) is implemented against these exact requests and
degrades honestly when a method is not present (response review/delete actions stay hidden until
`client.updateFormResponse`/`deleteFormResponse`/`deleteAllFormResponses` exist; public responder
links fall back to a direct workspace fill URL when Files storage cannot mint a link).

## 1. `workspace-apps.contract.ts`

### 1.1 Persisted question/item types and fields in `validateNativeContent('forms', value)`

Extend `formTypes` to:

```ts
const formTypes = [
  'short_text', 'long_text', 'multiple_choice', 'checkboxes', 'dropdown', 'file_upload',
  'rating', 'star_rating', 'multiple_choice_grid', 'checkbox_grid', 'date', 'time',
  // existing legacy/Visionary types kept for older forms:
  'number', 'picture_choice',
  // standalone non-answerable items stored in the same questions array:
  'title_description', 'image', 'video', 'section',
];
```

Keep `value.questions` required array length ≤ 100. Validate every item:

- Common: `id` non-empty string ≤ 100 (unique recommended), `type` in `formTypes`, `title` ≤ 300
  string, `description` ≤ 1000 string, `sectionTitle` ≤ 180, `sectionDescription` ≤ 1000.
- Standalone display items:
  - `title_description`, `section`: no answer fields required; reject/ignore `options`,
    `correct`, `points`, `required`, `rows`, `columns`, `fileUpload`.
  - `image`: `imageItemId` optional null/'' or UUID string (`/^[a-f0-9-]{36}$/i`).
  - `video`: `videoUrl` optional string ≤ 500 and must start with `https://` (reject
    `javascript:`/`http:`/other schemes).
- Answerable common: `required` boolean optional; `imageItemId` optional null/'' or UUID string;
  `shuffleOptions` boolean optional; `allowOther` boolean optional (only meaningful for
  `multiple_choice`, `checkboxes`, `dropdown`, `picture_choice`); `feedback` optional object
  `{ correct?: string ≤ 500, incorrect?: string ≤ 500 }`; `validation` optional `null` or object
  (only for `short_text`, `long_text`, `number`):
  - `{ type: 'number' | 'length', operator: 'greater_than' | 'greater_than_or_equal' | 'less_than' |
    'less_than_or_equal' | 'equal_to' | 'not_equal_to' | 'between' | 'not_between', value:
    numeric string ≤ 40, value2?: numeric string ≤ 40 required for between/not_between, message?:
    string ≤ 300 }` — `value`/`value2` must parse finite; reject invalid values at save time.
  - `{ type: 'text', operator: 'contains' | 'does_not_contain' | 'starts_with' | 'ends_with',
    value: string ≤ 200, message?: string ≤ 300 }`.
  - `{ type: 'regex', pattern: string 1..200, message?: string ≤ 300 }` — must compile with
    `new RegExp(pattern)`; reject invalid patterns as 400.
- `multiple_choice` / `dropdown`: `options` required array 1..100 strings ≤ 200; `allowOther`,
  `shuffleOptions`, `correct` string ≤ 200 (empty or one of options), `points` number 0..100,
  `feedback`, `validation: null`.
- `checkboxes`: same options; `correct` array ≤ 100 strings each one of options (optional);
  `points` 0..100; `feedback`.
- `picture_choice`: existing requirement options ≥ 1, `optionImages` ≤ 100 UUID/null; keep
  `allowOther`/`shuffleOptions` optional.
- `optionImages` (also allowed on `multiple_choice` and `checkboxes`, not dropdown): array ≤ 100
  of `null | '' | UUID`; length should equal options length (pad/truncate allowed).
- `rating` (linear scale): existing scale validation (`scaleMin` 0/1, `scaleMax` 1..10,
  `scaleMax - scaleMin ≥ 1`, labels ≤ 60); keep.
- `star_rating`: `ratingIcon` one of `'star' | 'heart' | 'thumbs_up'` (default `'star'`);
  `scaleMax` integer 2..10 (default 5); `lowLabel`/`highLabel` ≤ 60; no `correct`/`points`.
- `multiple_choice_grid` / `checkbox_grid`: `rows` array 1..20 strings ≤ 200; `columns` array
  1..20 strings ≤ 200; `requireOnePerRow` boolean; `limitOnePerColumn` boolean; `shuffleOptions`
  boolean; no options/correct/points.
- `file_upload`: `fileUpload` object:
  `{ allowedTypes: string[] 1..9 subset of ['any','document','spreadsheet','presentation','pdf',
  'image','video','audio'], maxFiles: 1 | 3 | 5 | 10, maxSizeMb: integer 1..100 }`
  (defaults `{ allowedTypes:['any'], maxFiles:1, maxSizeMb:10 }`); if `any` is present it must be
  the only entry.
- `time`: no special fields; `validation` must be null/undefined.
- `date`: as before.
- `short_text`: `correct` optional string ≤ 500, `points` 0..100, `validation`, `feedback`.
- `long_text`: no correct/points/feedback (ungraded); `validation` optional, `feedback` optional.
- `number`: `correct` number|null, `points` 0..100, `validation`, `feedback`.

Top-level form settings validation (all optional for legacy content, normalized defaults shown):

```ts
published: boolean; acceptingResponses: boolean (default true);
allowMultiple: boolean; allowResponseEditing: boolean; showProgressBar: boolean;
shuffleQuestions: boolean; showSubmitAnother: boolean (default true); showResultsSummary: boolean;
disableAutosave: boolean; quiz: boolean; releaseFeedback: boolean;
showMissedQuestions: boolean; showCorrectAnswers: boolean; showPointValues: boolean;
defaultPoints: number 0..100 (default 1);
collectEmail: boolean (legacy); collectEmailMode: 'none' | 'verified' | 'input';
sendResponseCopy: 'off' | 'when_requested' | 'always';
closeDate: '' or ISO-8601 timestamp string that Date.parse accepts (≤ 40 chars);
responseLimit: integer 0..100000 (0 = no limit);
closedMessage: string ≤ 2000;
linkedSheetId: '' | null | UUID string;
theme: {
  accent: hex; style: 'card' | 'plain';
  fontHeader/fontQuestion/fontBody: one of ['Roboto','Open Sans','Georgia','Arial','Verdana',
    'Trebuchet MS','Courier New'];
  headerSize: 20 | 24 | 28 | 32; questionSize: 10 | 12 | 14 | 16; bodySize: 9 | 11 | 13 | 14;
  background: hex; headerImageId: null | UUID; backgroundImageId: null | UUID;
};
```

Validation errors should use `invalidAppRequest(...)` with the same friendly messages the UI uses
(`Check the form theme.`, `Check the response validation.`, `Check the file upload settings.`,
`A form can contain up to 100 items.`, etc.).

### 1.2 `defaultNativeContent('forms', name)`

Update to return all new defaults so newly created forms have a complete shape:

```ts
{
  title: name, description: '', questions: [], published: false, acceptingResponses: true,
  allowMultiple: false, collectEmail: true, collectEmailMode: 'verified', sendResponseCopy: 'off',
  allowResponseEditing: false, showProgressBar: false, shuffleQuestions: false,
  showSubmitAnother: true, showResultsSummary: false, disableAutosave: false,
  closeDate: '', responseLimit: 0, closedMessage: '', linkedSheetId: '',
  releaseFeedback: false, quiz: false, showMissedQuestions: true, showCorrectAnswers: true,
  showPointValues: true, defaultPoints: 1,
  theme: { accent: '#0071e3', style: 'card', fontHeader: 'Roboto', fontQuestion: 'Roboto',
    fontBody: 'Roboto', headerSize: 24, questionSize: 12, bodySize: 11, background: '#ffffff',
    headerImageId: null, backgroundImageId: null },
  welcomeTitle: '', welcomeDescription: '', buttonLabel: '',
  confirmationTitle: '', confirmationMessage: '',
}
```

### 1.3 `sanitizeNativeContentForActor` for non-managers

For `app === 'forms' && !canManage`, strip `correct`, `points`, `feedback` from every question
(keep `validation`, options, themes, settings so respondents/previews work). Also omit
`linkedSheetId` from viewer content. Keep existing behavior for managers.

### 1.4 `visibleFormQuestions` / `validateFormAnswers`

- `visibleFormQuestions`: keep current branching behavior including jumps to section item ids;
  display items may remain in the returned list but must not accept answers or be graded.
- Reserved answer envelope keys (strip them before question checks):
  - `__respondentEmail`: allowed only when effective email mode is `'input'`; must match
    `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` and length ≤ 254; otherwise reject
    `Enter a valid email address.`
  - `__sendCopy`: boolean optional; only meaningful when `sendResponseCopy === 'when_requested'`.
  - `__copyEmail`: optional email (same validation) allowed only when `sendResponseCopy ===
    'when_requested'` and effective email mode is `'none'`.
  - Every other key must be a visible **answerable** question id; reject answers for display
    items (`title_description`/`image`/`video`/`section`) and unknown ids with existing
    `This form changed. Reload and try again.` message.
- Required: trim whitespace strings as empty; plain objects `{}` and grids with missing rows are
  empty; for required grids every row must be answered (multiple-choice grid: non-empty string
  column; checkbox grid: non-empty array); display items ignore `required`. Keep existing message
  `Answer required: ${title.slice(0,80)}` (or use required per-question semantics matching UI).
- Per-type validation (mirror `frontend/src/lib/formFormat.js` `validateAnswerValue`):
  - `multiple_choice` / `dropdown` / `picture_choice`: string ≤ 500; must be an option, unless
    `allowOther === true` in which case any non-empty trimmed string ≤ 500 is accepted
    (`Choose one of the options.` otherwise).
  - `checkboxes`: array ≤ 100 strings; each must be an option unless `allowOther === true`
    (custom strings ≤ 500); reject non-arrays (`Choose valid options.`).
  - `rating`: existing integer range check.
  - `star_rating`: number, integer, `1 <= value <= (scaleMax default 5)` (`Choose a rating.`).
  - `time`: string matching `^([01]\d|2[0-3]):[0-5]\d$` (`Enter a valid time.`).
  - `multiple_choice_grid`: plain object; keys must be in `rows`; values strings in `columns`
    (`Choose one of the options.`). If `requireOnePerRow === true` and any row is missing →
    `Choose one option in each row.`
  - `checkbox_grid`: plain object; keys in rows; values arrays of strings in columns
    (`Choose valid options.`); reject duplicates in one row; if `limitOnePerColumn === true`
    reject the same column selected in two rows (`Limit to one response per column.`); if
    `requireOnePerRow === true` and any row empty → `Choose one option in each row.`
  - `file_upload`: array length ≤ `fileUpload.maxFiles`; each element object
    `{ itemId: UUID, name: string 1..255, size: integer >= 0, mimeType: string ≤ 120 }`;
    reject non-array `Upload valid files.`, too many `Too many files.`; enforce `size <=
    maxSizeMb * 1024 * 1024` (`File is larger than {size} MB.`); enforce `allowedTypes` with
    the same mime/extension matching as the UI (`This file type is not allowed.`). Best-effort:
    when `this.files` is available verify each itemId is a non-trashed file accessible in the
    actor's workspace; if that service check is not feasible in the controller layer, at minimum
    validate UUID shape.
  - `short_text` / `long_text` / `number`: existing length/type checks, then apply `validation`:
    - `number`: string trimmed must parse finite `Number` (`Enter a valid number.`), then
      compare with `greater_than`, `greater_than_or_equal`, `less_than`, `less_than_or_equal`,
      `equal_to`, `not_equal_to`, `between` (inclusive `min..max`), `not_between`; on failure use
      `validation.message` if non-empty else `Check the number range.`.
    - `length`: compare trimmed? use `String(value).length` (UI uses trimmed length — use trimmed
      string length for parity) with same numeric operators; failure default `Check the answer
      length.`.
    - `text`: `contains`/`does_not_contain`/`starts_with`/`ends_with` on trimmed value; default
      `Check the answer text.`.
    - `regex`: compile pattern safely in try/catch (patterns validated at save time); test
      trimmed value; failure default `Check the answer format.`.
  - Keep `date` existing regex; `long_text` max 8000, others max 500.

### 1.5 `scoreForm`

- Ignore display items. Graded types: `short_text`, `number`, `multiple_choice`, `dropdown`,
  `checkboxes` when `correct` is set (empty string / null / undefined / empty array means
  ungraded). Existing exact matching logic works; keep `checkboxes` array set comparison
  (`given` must be array of strings; sort/join compare).
- Return `{ graded, score: graded ? score : null, maxScore: graded ? max : null, feedback }` where
  `feedback` is a map `{ [questionId]: { correct: boolean, feedback: string } }` for graded
  questions with a non-empty `question.feedback.correct`/`question.feedback.incorrect` (choose by
  whether points were earned). The service only exposes this map to respondents when grades are
  released.

## 2. `workspace-native.service.ts`

### 2.1 `publishForm`

- Existing behavior; when `command.published === true` ensure `acceptingResponses` stays/defaults
  true (`next = validateNativeContent('forms', { ...content, acceptingResponses: content.acceptingResponses !== false, published: true, publishedRevision: ... })`). When false, keep stored `acceptingResponses` as-is (UI saves the accept toggle separately).

### 2.2 `submitForm`

- Effective email mode: `content.collectEmailMode` if valid (`none`/`verified`/`input`) else
  `content.collectEmail === false ? 'none' : 'verified'`.
- Reject when:
  - `content.published !== true` → ad hoc `form_not_published` as now
    (`This form is not accepting responses.`)
  - `content.acceptingResponses === false` → `appConflict('not_accepting_responses',
    content.closedMessage.trim() || 'This form is no longer accepting responses.')`
  - `closeDate` non-empty parses and `Date.parse(closeDate) <= Date.now()` → same
    `not_accepting_responses` (custom closed message preferred)
  - `responseLimit` integer > 0 and `COUNT(*)` responses for form ≥ limit → `appConflict(
    'response_limit_reached', content.closedMessage.trim() || 'This form is no longer accepting
    responses.')`
- Email:
  - `'none'` → respondentEmail `''` (ignore `__respondentEmail`; reject reserved key if supplied
    with invalid format? request says reject if supplied when not input).
  - `'verified'` → actor email via existing `actorEmail`; if unavailable, existing NotFound.
  - `'input'` → command.answers.__respondentEmail (validated); missing/invalid →
    `invalidAppRequest('Enter a valid email address.')`.
- Existing response / editing:
  - Look up existing response for `(form_item_id, respondent_uid)` ordered `submitted_at DESC LIMIT 1`.
  - If exists and `content.allowResponseEditing === true`: UPDATE that row's
    `answers`, `score`, `schema_revision`, `schema_snapshot`, `submitted_at = clock_timestamp()`,
    `feedback_released = ${content.releaseFeedback === true}`; return `{ submitted: true, edited:
    true, responseId, ... }` (same score/max/feedback release fields). This must work even when
    `allowMultiple` is false.
  - If exists and `content.allowMultiple !== true`: throw existing `already_submitted`.
  - If `allowMultiple === true` and editing false: insert a new response row (requires dropping
    the current unique constraint; see migration).
- Insert: use `feedback_released = content.releaseFeedback === true`. `score` stores computed
  score (even when manual review, only released to respondents when `feedback_released` or
  `content.releaseFeedback === true`). Include per-question feedback map in result only when
  released.
- Response copy email:
  - If `sendResponseCopy === 'always'`, or `'when_requested'` and `__sendCopy === true`, and a
    valid recipient email is available (`input` → respondentEmail; `verified` → actor email;
    `none` → `__copyEmail`), send a copy using existing `EmailService` (add method
    `sendFormResponseCopy(email: string, formTitle: string, answersSummary: string)` using the
    existing nodemailer transporter; in dev without SMTP it logs via jsonTransport). Inject
    `EmailService` into `WorkspaceNativeService` (`@Optional() private readonly email?:
    EmailService`) and add `EmailModule` import/provider wiring in the shared module that
    provides `WorkspaceNativeService` (currently `auth/firebase-product/firebase-product.module.ts`
    imports/providers; `EmailModule` already exports `EmailService`). Failure to send must be
    caught/logged and must not fail the saved response. Owner notification emails are NOT
    implemented; UI copy states notifications are not sent.

### 2.3 `myFormResponse`

- Include per-row release state: `feedbackReleased = content.releaseFeedback === true ||
  Boolean(row.feedback_released)`; return `score` only when released, `feedback` map when
  released (computed with the response's schema snapshot/content), plus `allowResponseEditing`
  or `editingAllowed` helper optional. Keep `submitted: false, response: null` when none.

### 2.4 `formResponses`

- Rows: include `feedbackReleased: content.releaseFeedback === true || Boolean(row.feedback_released)`,
  `reviewedAt`, `reviewedBy`, `score`. Keep existing fields.
- Summary:
  - Counts for `multiple_choice`, `dropdown`, `checkboxes`, `picture_choice`, `rating`,
    `star_rating` (numeric labels sorted numeric by UI), plus `time`/`date` string counts if
    desired. Treat `answerIsEmpty`-style empty values as unanswered (trim strings, skip empty
    arrays/objects). `answered` counts non-empty.
  - `average` for `number`, `rating`, `star_rating` (numeric values; parse numeric strings for
    rating/star), null otherwise.
  - For grids add:
    - `gridRows`: rows.map(row => ({ label: row, counts: { [column]: count } }))
    - `gridColumns`: columns.map(column => ({ label: column, count }))
    Count multiple_choice_grid chosen column and checkbox_grid each selected column per cell;
    row-only selections are counted.
  - For `file_upload`, `details` may be omitted; frontend derives file names from responses.
  - Keep `id`, `title`, `type`, `answered`, `counts`, `average` for compatibility; include
    display items? Exclude or keep answered 0; frontend filters via answerable question ids.
- Summary-only access for respondents when form results summary is enabled:
  - Current gate `if (!access.workspaceAccess || access.role === 'viewer') throw resourceMissing()`
    blocks viewers. Change to compute `canManage = access.workspaceAccess && access.role !==
    'viewer'` (match authority rules) and if `!canManage`: allow only when
    `content.published === true && content.showResultsSummary === true && access.workspaceAccess`
    (still workspace member; non-members already fail requireNative), and return sanitized
    `{ formId, schemaRevision, published, maxScore, total: rows.length, responses: [], summary }`
    with no respondent emails/uids/answers. Otherwise keep resourceMissing (404) behavior.

### 2.5 `exportFormCsv`

- Header: `['Submitted at', 'Respondent', 'Score', ...answerableQuestions.map(q => unique title
  or q.id)]` — exclude display items (`title_description`, `image`, `video`, `section`); include
  Score column when any question is graded (or keep always for compatibility; frontend expects
  existing CSV; exact request: only include Score when `scoreForm(content, {}).graded` to avoid
  useless column when not a quiz — if changing, update tests).
- Format answer values:
  - arrays (checkboxes/files): files use `.name` joined `'; '`; option arrays joined `'; '`.
  - grids: `row: col` entries joined `'; '` (checkbox grid `row: col1, col2`).
  - booleans/numbers keep string; everything goes through `escapeCsv`.
- Ignore reserved keys and display items. Keep filename `form-${itemId}.csv`.

### 2.6 New response review/cleanup methods and routes

Add to `WorkspaceNativeService` and `WorkspaceAppsController`:

- `PATCH /api/workspaces/:workspaceId/apps/items/:itemId/responses/:responseId`
  - `parseAppCommand(input, ['score', 'feedbackReleased'] as const)` and require at least one
    field.
  - Requires workspace member with edit/manage authority on form item (same as formResponses;
    viewers/outsiders 404); response must exist and belong to item (`resourceMissing`).
  - `score`: `null` or finite number 0..100000 (set `score` / reviewed score); `feedbackReleased`:
    boolean (set `feedback_released`).
  - UPDATE `workspace_form_responses SET score = COALESCE(...), feedback_released = ...,
    reviewed_at = clock_timestamp(), reviewed_by = ${actor.uid}` (apply only provided fields);
    return updated row shape with `feedbackReleased` resolved; `recordCommand` kind
    `apps.forms.response.review`; replay handled.
- `DELETE /api/workspaces/:workspaceId/apps/items/:itemId/responses/:responseId`
  - command `{}`; manage/edit authority; delete row; return `{ responseId, deleted: true }`;
    record command `apps.forms.response.delete`.
- `DELETE /api/workspaces/:workspaceId/apps/items/:itemId/responses`
  - command `{}`; manage/edit authority; delete all rows for form; return `{ deleted: number }`;
    record command `apps.forms.responses.clear`.
- `GET /items/:itemId/responses` route remains; add controller routes before any conflicting
  `:itemId` GET route; all use `actor(req, workspace, true)` for mutations (CSRF).

## 3. Migration / Prisma / registry

Add migration (next canonical timestamp, suggested
`20261224000104_form_response_depth`) with runtime-safe SQL:

```sql
ALTER TABLE "workspace_form_responses"
  ADD COLUMN IF NOT EXISTS "feedback_released" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "reviewed_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "reviewed_by" TEXT;
DROP INDEX IF EXISTS "workspace_form_responses_form_respondent_key";
CREATE INDEX IF NOT EXISTS "workspace_form_responses_respondent_idx"
  ON "workspace_form_responses" ("form_item_id", "respondent_uid", "submitted_at" DESC);
```

Update `prisma/schema.prisma` `WorkspaceFormResponse`: remove `@unique([formItemId,
respondentUid], ...)`, add `@@index([formItemId, respondentUid, submittedAt], ...)`, add
`feedbackReleased Boolean @default(false) @map("feedback_released")`, `reviewedAt DateTime?
@map("reviewed_at")`, `reviewedBy String? @map("reviewed_by")`. Register the migration in
`src/data/migration-registry.ts` / production target metadata as required by the repo.
(No migration is needed for content JSON fields, which live in workspace native content.)

## 4. `frontend/src/services/workspaceAppsClient.js` (shared client — do not edit in Forms subagent)

Add:

```js
updateFormResponse(itemId, responseId, fields, signal) {
  return call(itemPath(itemId) + '/responses/' + encodeURIComponent(checkedId(responseId)), {
    method: 'PATCH', body: command({ ...fields }), signal,
  });
},
deleteFormResponse(itemId, responseId, signal) {
  return call(itemPath(itemId) + '/responses/' + encodeURIComponent(checkedId(responseId)), {
    method: 'DELETE', body: command({}), signal,
  });
},
deleteAllFormResponses(itemId, signal) {
  return call(itemPath(itemId) + '/responses', { method: 'DELETE', body: command({}), signal });
},
```

## 5. Frontend behavior dependencies / honest notes

- `WorkspaceForms.jsx` calls `client.updateFormResponse`, `deleteFormResponse`,
  `deleteAllFormResponses` only when those methods exist; until integrated the manual-review UI
  shows the honest note key `Manual review requires the response review backend.` and delete
  buttons are hidden.
- File upload questions upload bytes with the existing Files client (`filesClient.upload(file, {
  parentId: null })`) and store `[{ itemId, name, size, mimeType }]` in the answer; if Files
  storage is unavailable/503 the respondent sees `File upload failed. Files storage may be
  unavailable.` (no fake upload).
- Link to Sheets is implemented entirely with existing native client APIs (`appCreate('sheets',
  ...)`, `detail`, `save`) and stores `content.linkedSheetId`; no backend endpoint is required.
- Copy responder link tries optional `client.formResponderLink` if it ever exists, then Files
  links, then falls back to a direct workspace fill URL (`/dashboard/forms?item=...&fill=1`)
  where the signed-in workspace user submits through `submitForm`. Anonymous public responder
  links still depend on Files link sharing; no paid/external service is introduced.
- Response notification emails are not implemented; UI displays the honest note key
  `Response notification emails are not sent by Visionary.`
- Google-account-only/cloud/add-on features (Gemini form creation, add-ons, Google account
  directory, Google Sheets cloud sync, file upload to Google Drive) are intentionally omitted;
  Visionary Sheets local link is used instead.

## 6. Backend test additions (`backend/tests/contracts/workspace-apps/apps.test.mjs`)

Cover:
- save/read form with new setting fields, theme font/background/header image, every new
  question/item type, validation rules, feedback; reject invalid fileUpload, grid rows/cols
  > 20, invalid regex, bad validation operator/value, bad theme font/size, bad star icon/scale,
  bad https video URL.
- submit valid responses for each new type (other answer, star rating, time, grids, file_upload
  descriptors); reject invalid grid cell, duplicate column when limitOnePerColumn, required grid
  partial, too many files, bad validation values, display item answer key, missing input email.
- acceptingResponses false, past closeDate, responseLimit reached reject submit with custom
  message; editing with allowResponseEditing updates the existing row; allowMultiple inserts
  multiple rows; collectEmail modes store expected respondent_email.
- scoring including checkboxes array; releaseFeedback and manual-review release state; feedback
  map only after release; myFormResponse release gating.
- formResponses summary gridRows/gridColumns/star average, viewer summary-only when
  showResultsSummary and no identity/answer leakage; viewer without setting 404.
- CSV excludes display items and formats grids/files/checkboxes.
- updateFormResponse (score/release), deleteFormResponse, deleteAllFormResponses, permissions,
  idempotency; sanitize strips correct/points/feedback/linkedSheetId for viewers.
