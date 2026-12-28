# Tasks workstream: shared controller/contract/migration/validation/client requests

Date: 2026-12-24. Owned implementation: `frontend/src/pages/dashboard/WorkspaceTasks.jsx`, `frontend/src/lib/taskFormat.js`, `frontend/src/styles/tasks-google-material3.css`, `frontend/tests/tasks-google-parity.test.mjs`, `frontend/tests/task-format.test.mjs`, `backend/upstream/backend/src/workspace-apps/workspace-tasks.service.ts`.

## Implemented without editing shared files

`workspace-tasks.service.ts` now implements all of the following through existing shared routes. No shared controller/contract/authority/native edits are required for these behaviors:

- **Server-backed task restore / Undo**: `PATCH /api/workspaces/:workspaceId/apps/tasks/:taskId` accepts `{ "version": 1, "commandId": "<uuid>", "restore": true }` (restore must be the only mutation field). It uses the existing `workspace_tasks.deleted_at` soft-delete column, locks the list via `listAccess` (same editor/workspace permission rules as update/delete), restores the task plus the subtree that was soft-deleted in the same delete operation (deletes now stamp a single timestamp on the whole subtree), is idempotent for an already-active task, replays via `apps.tasks.restore`, and returns `{ task, restoredIds }`. `DELETE /tasks/:taskId` now returns `{ id, deleted: true, deletedIds, deletedAt }`.
- **Move task to list**: `PATCH /tasks/:taskId` accepts `listItemId`. The service requires edit access to both source and target lists (`lockTaskForEdit` + `listAccess(tx, actor, targetListId)`), rejects non-editors/viewers/shared readers/outsiders, moves a top-level task with its subtask subtree to the end of the target list, detaches a subtask to top-level when moving it to another list, preserves title/notes/due/priority/starred/labels/assignee/recurrence, updates each moved row's `list_item_id` and `workspace_id`, and assigns fresh target-list positions. Moving to the same list is a no-op. Moving a task to another list also preserves the legacy hidden labels field.
- **Repeat ends via existing `workspace_tasks.recurrence` TEXT column**: no migration needed. The API keeps `recurrence` as `daily|weekly|monthly|yearly` and adds `repeatEndType: 'never'|'on'|'after'`, `repeatEndDate: 'YYYY-MM-DD'|null`, `repeatEndCount: 1..999|null` on create/update and task responses. Storage encoding is internal (`weekly:until=2027-01-15` or `weekly:count=3:left=2`); old clients reading `recurrence` still receive the base frequency. `completeTask` computes the next due date, stops creating a next occurrence when the next due is after the `on` end date (inclusive end-of-day UTC comparison) or when `left <= 1` for `after N` occurrences, and decrements remaining occurrences on the next task. Existing plain recurrence values remain compatible.
- **List ordering / Move list to first position**: list responses now include `position` (effective order, persisted in the tasklist native document JSON `content.position`) and `revision`, plus `isDefault`. The frontend tries the existing `PUT /items/:itemId` native save (`client.save(listId, { color, position }, expectedRevision)`) and falls back on 404/405 to `PATCH /tasks/:listId` `{ position }` handled by the owned service (see task-list fallback below); `listRows` sorts by `position` and falls back to creation order for legacy lists. No controller change needed.
- **Default `My Tasks` behavior**: the earliest non-trashed `tasklist` in the actor's workspace is returned as `isDefault: true` and cannot be deleted from the UI (disabled `Delete list` with inline note). Server fallback also rejects `DELETE /tasks/:listId` for the default list with 409 `{ code: 'default_list_locked', message: 'The default list can’t be deleted.' }`.
- **Task-list rename / trash / restore / position fallback (works even before the shared lifecycle admits `tasklist`)**: the frontend tries the platform lifecycle methods first (`client.renameItem`, `client.trashItem`/`restoreItem`, `client.save`). Because shared `WorkspaceAppsAuthority.requireNative` currently rejects `kind === 'tasklist'` (see request 3 below), a 404/405 falls back to the existing task routes handled by the owned service using the same list id:
  - `PATCH /tasks/:listId` `{ title }` renames the list (`workspace_items.name` + native content `title` preserved with `color`/`position`), requires list edit access; returns `{ id, name, updated: true }`.
  - `DELETE /tasks/:listId` trashes the list by setting `workspace_items.trashed_at/trashed_by/trash_token`, requires workspace editor/owner + own workspace (rejects shared lists), rejects the earliest active default list with `default_list_locked`, records command kind `apps.tasks.list.trash`; tasks rows stay intact and become visible again on restore.
  - `PATCH /tasks/:listId` `{ restore: true }` restores a trashed tasklist for workspace editors/owners, records `apps.tasks.list.restore`, returns `{ task: null, restoredIds: [listId], list }`.
  - `PATCH /tasks/:listId` `{ position }` persists `content.position` (accepts negative integer positions such as `-1` for first) while preserving `color`/`title`, records `apps.tasks.list.update`.
  On an older deployed server where both the platform lifecycle and the new task-route list fallback are absent, rename/trash/restore additionally fall back to the legacy Files tasklist routes (`filesClient.rename/trash/restore` with the returned trash token), which preserves prior deployed compatibility but may surface the known Files 503 blocker; current local backend never calls Files for these list operations. No list fallback is offered for order on an older server because it has no persisted list position; the `Move list to first position` menu item is capability-gated and hidden there.
- **Capabilities**: `GET /tasks/lists` now returns `{ lists, capabilities }` with:
  `{ repeatEnds: true, moveToList: true, restore: true, listOrder: true, allDay: boolean, attachments: boolean, starredAt: boolean }`.
  The UI hides repeat ends, move controls, Undo, list reorder, all-day, attachments and Starred-recently timestamp behavior on servers that do not advertise the capability. `allDay`/`attachments`/`starredAt` are `false` until the optional migration below is applied; the service detects columns through `information_schema.columns` so no further service patch is needed after migration.
- **All-day / date-only tasks** (capability-gated on `all_day` column): create/update accept `allDay: boolean`; when the column is missing the service returns HTTP 409 `{ code: 'task_feature_unavailable' }`. When present, `allDay` is persisted and returned; frontend stores date-only tasks at local midnight and does not show them as overdue until after the due calendar day, while explicit time picks stay timed. Existing servers without the column keep the historical 09:00 fallback.
- **Attachments** (capability-gated on `attachments` column): create/update accept `attachments: [{ itemId }]` (or string IDs), max 20, deduplicated; the service verifies each referenced workspace item is non-trashed, a file or supported native item, and visible to the actor, then stores/returns `{ itemId, name, mimeType }`. Missing column -> HTTP 409 `task_feature_unavailable`. Frontend picker uses `filesClient.list({ q })` only when the capability is true; no upload is faked and no Files 503 is hidden.
- **Starred recently metadata** (capability-gated on `starred_at` column): starring sets `starred_at` to now and unstarring clears it; subsequent recurring occurrences get a fresh timestamp when starred; tasks expose `starredAt`, enabling the existing `Starred recently` sort only when real timestamps exist.
- **Nested subtask guard**: `createTask` rejects a parent that is itself a subtask (`Choose a top-level task in this list.`), matching `updateTask` and one-level subtask UI. Server search (`q`) now also matches subtask titles for top-level results.
- **Open tasks**: no controller route was added for restore/list update; the existing generic native save route and PATCH task route are used as described above.

## Shared requests

### 1. Migration + Prisma schema + migration registry (required for all-day, attachments, starred_at)

The service already reads/writes these columns when present and advertises capabilities when detected. Requested additive migration (next available timestamp/version; suggestion `20261224000104_task_parity_fields`):

```sql
BEGIN;
ALTER TABLE "workspace_tasks" ADD COLUMN IF NOT EXISTS "all_day" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "workspace_tasks" ADD COLUMN IF NOT EXISTS "attachments" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "workspace_tasks" ADD COLUMN IF NOT EXISTS "starred_at" TIMESTAMPTZ(6);
COMMIT;
```

Requested `prisma/schema.prisma` `WorkspaceTask` additions:

```prisma
allDay      Boolean   @default(false) @map("all_day")
attachments Json      @default("[]")
starredAt   DateTime? @map("starred_at") @db.Timestamptz(6)
```

Register the migration in `src/data/migration-registry.ts` (next available version, requires previous head) and update the upstream patch ledger / production-target expected version if that contract tracks migration 96→new head. Also add the SQL file to `backend/upstream/backend/prisma/migrations/<timestamp>_task_parity_fields/migration.sql`. Runtime role table grants already cover new columns; no new index is required for current list/task query patterns.

Until migration 97+ is applied, `tasks/lists` capabilities return `allDay: false, attachments: false, starredAt: false`, so older deployments show no dead controls. After migration, no shared contract/controller change is needed; the owned service reads the columns through `SELECT *` and updates them only when the detector sees them.

### 2. Shared validation (`workspace-apps.contract.ts`, optional / hardening)

`validateNativeContent('tasks', content)` currently has no tasks-specific branch. The tasklist save used for list ordering sends `{ color: '#rrggbb', position: <integer> }`; generic validation accepts it. If you want strict shared validation, add for `app === 'tasks'`:

- `color` optional hex `#rrggbb`;
- `position` optional safe integer in `[-100000, 100000]`;
- reject unknown keys or >1KB content.

This is hardening only; the owned service already validates everything before returning/writing task lists and uses `color`/`position` defensively.

### 3. Shared native lifecycle must admit `tasklist` items (required for the platform client methods on Tasks lists)

`WorkspaceAppsAuthority.requireNative` currently rejects `kind === 'tasklist'` because `nativeKinds` only contains `document, note, sheet, slide, form, canvas, project`. That makes `client.renameItem`, `client.trashItem`, `client.restoreItem`, `client.deleteItemForever`, `client.detail` and the `client.save` list-position path return 404 for task lists even though `nativeRoutes.tasklist` and `mapNativeRow` already support `tasklist`. Requested exact patch in `workspace-apps.authority.ts` `requireNative`:

```ts
const [doc] = await tx.$queryRaw<NativeRow[]>`
  SELECT * FROM workspace_native_documents WHERE item_id = ${id}::uuid`;
if (!doc) throw resourceMissing();
const allowedKind = access.item.kind === 'tasklist'
  ? doc.app === 'tasks'
  : nativeKinds.includes(access.item.kind as any);
if (!allowedKind) throw resourceMissing();
if (app && doc.app !== app) throw resourceMissing();
```

(keep the existing early `if (access.item.trashed_at && !includeTrashed) throw resourceMissing();` before this block). With that one change, the platform lifecycle methods and `client.save` work for task lists directly; the owned-service fallback above remains as compatibility for servers without the patch. Also in `nativeTrash`, add the default-list guard for parity if desired: when `access.item.kind === 'tasklist'` and it is the earliest non-trashed tasklist of `access.item.workspace_id`, reject with 409 code `default_list_locked` message `The default list can’t be deleted.`. `emptyTrash`/`appList` for `tasks` is not needed for the current Tasks UI (no list Bin view); if added later, allow app `tasks` by matching `doc.app === 'tasks'` rather than `nativeApps`.

Alternatively, keep the fallback as the only path and remove the primary lifecycle calls in `WorkspaceTasks.jsx` — but the user direction explicitly requests using platform native lifecycle methods where appropriate, so fixing `requireNative` is preferred.

### 4. Shared client `createTask` optional extension (resolved by platform client)

`workspaceAppsClient.createTask` now forwards `allDay`, repeat-end fields, `attachments`, `starred`, `labels` and `assignedEmail`. `WorkspaceTasks.createTaskCompat` calls `client.createTask(fields)` first and keeps the raw authenticated `taskTransport` only as an HTTP-400 fallback for older deployed servers (C12 closed on the Tasks side; see `interconnect-tasks-shared-requests.md`).

### 5. Copy rows (`workspaceAppsCopyData.js`, owned by integrator)

Add trilingual English/Hindi/Bengali rows for every key in `artifacts/research/google-workspace-80/tasks-copy-keys.txt` (16 lines). One of them, `year`, was already used before this pass by the recurrence label and is currently missing from the copy table. The other 15 are new UI strings for Undo/list/repeat-end/all-day/attachments/empty/list-order/cleanup. Existing keys reused without changes: `Undo`, `All day`, `Ends`, `After`, `Attachment`, `New list`, `Search Files`, `No matching files.`, `Files could not be loaded.`, `Remove {name}`, `Loading…`, `Try again`, `Close`, `Cancel`, `Delete`, `Details`, `Description`, `Add details`, `Add date/time`, `Date and time`, `Repeat`, `Does not repeat`, `Repeats every`, `day`, `week`, `month`, `Task deleted`, `Task could not be saved.`, `Task could not be updated.`, `Task could not be deleted.`, `List could not be updated.`, `List could not be deleted.`, `No tasks yet`, `No starred tasks`, `Starred tasks`, `List options`, `Task options`, `Sort by`, `Print list`, `Delete all completed tasks`, `Rename list`, `Delete list`, `Create a new list`, `List name`, `Done`, `Lists`, `List`, `Tasks`.

## Live Google Workspace audit notes (signed-in real account, 2026-12-24, standalone tasks.google.com)

Observed live DOM/menus (temporary test list `Visionary QA Temp 20261224` cleaned up/restore-tested; no existing account task modified):

- Standalone Tasks page: sidebar `Create` menu, `All tasks`, `Starred`, `Lists` with per-list checkbox/count, `Create new list`; list cards with `List options` (kebab), task `Details` chip, red overdue chip `Scheduled for ...`, `Completed tasks section`; empty list `No tasks yet` + “Add your to-dos and keep track of them across Google Workspace”.
- Task options (3-dot) menu: `Add deadline`, `Add a subtask`, `Add attachment`, `Delete`, separator, one `Move to <list>` menuitemcheckbox per list (current list checked+disabled), `New list`.
- List options menu: `Sort by` (`My order`, `Date`, `Deadline`, `Starred recently`, `Title`), `Rename list`, `Delete list` (default list disabled with subtitle `The default list can’t be deleted`), `Move list to first position` (non-first lists), separator, `Print list`, `Delete all completed tasks`, `Clean up old tasks`.
- Create new list dialog: `Create new list`, input `Enter name`, invalid hint `Invalid input`, `Cancel`, `Done`; snackbar `List created`. Deleting a list showed snackbar `Task list is now deleted` (Visionary adds Undo/restore because the platform lifecycle supports it).
- Add/edit task dialog: `Add title`, `Set date`, `Set time` (30-minute options), `All day` checkbox, `Set recurrence` (`Does not repeat`, `Daily`, `Weekly on Thursday`, `Monthly on day 24`, `Annually on December 24`, `Custom`), `Task list`, `Add description`, `Close`, `Save`.
- Google Tasks API reference confirms `due` is a scheduled date (time discarded by API), `deadline` is a separate `{ date: { year, month, day } }` object not allowed on recurring tasks, `tasks.clear` hides completed tasks, and tasklist ordering is UI-internal.

Honest live gaps not closed here (not code-backed without extra schema/design):
- **Deadline** (`Add deadline` menu, Deadline sort): no `deadline_date` column yet. Requested follow-up if desired: migration `deadline_date DATE` plus service validation (cannot combine with recurrence) and a detail date field; current `Deadline` sort remains hidden until tasks carry `deadlineAt` (existing `taskFormat` data-gated behavior).
- **Custom recurrence interval** (Google `Custom` option: every N days/weeks/months/years): current repeat supports daily/weekly/monthly/yearly plus endpoints `Never`/`On date`/`After N occurrences` (the requested depth); arbitrary intervals need an encoded interval in recurrence and UI dialog.
- **Attachments open/download** (closed in interconnect pass): attachment rows are now actionable — native kinds navigate to their owning app (`?item=<id>`), tasklist attachments navigate to `/dashboard/tasks?list=<id>`, and file attachments download through `filesClient.content(itemId, { download: true })` with an honest `Attachment is unavailable.` notice on Files 503. Descriptors now include additive `kind`/`sizeBytes` (older rows resolve kind via `filesClient.detail`); name/mime/size show in the row. Assignee picker (`workspaceDirectory` feature-detect + Chat contacts fallback + manual email), `Assigned to me` pseudo-list and `?list=`/`?task=` deep-link resolution are also implemented; see `interconnect-tasks-shared-requests.md`.
- **Clean up old tasks semantics**: live menu enabled on the account's default list and disabled on an empty custom list; without an official description captured, Visionary implements it as deleting completed tasks older than 30 days (with Undo/restore). If Google's retention window differs, change the single threshold in `WorkspaceTasks.jsx` (`completedTargets(30 * 86400000)`).
- **Standalone sidebar multi-list board**: live tasks.google.com shows a collapsed/minimal list picker in embed form and a left sidebar with multi-list columns in standalone form. Visionary stays with the already-approved minimal `TASKS` + `My Tasks` picker layout from `GOOGLE_WORKSPACE_EXACT_PARITY.md`; list ordering/default/rename/delete depth is implemented within that structure.
- **Server search**: matches task title, notes, legacy labels and (new) subtask titles when the parent is returned; no standalone search UI is added because minimal Tasks surface has none.
