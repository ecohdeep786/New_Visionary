# Docs workstream: shared contract / API requests

Date: 2026-12-24. Owner: Docs subagent. Scope: `WorkspaceDocuments` frontend and Docs-owned helpers/tests only.

No new backend endpoints, migrations, or `workspaceAppsClient` methods are required for this round. The Docs frontend now consumes the platform lifecycle client methods that already exist locally:

- `client.appList('documents', { trash: 1 }, signal)` for the Documents Bin/Trash view
- `client.renameItem(itemId, name)` for library and editor title renames
- `client.trashItem(itemId)` for moving docs to Bin
- `client.restoreItem(itemId)` for restoring docs
- `client.deleteItemForever(itemId)` for permanent deletion
- `client.emptyTrash('documents')` for Empty trash

The Docs frontend prefers these native methods and only falls back to legacy Files storage for older deployed servers that return 404/405/501.

## Required backend changes in `workspace-apps.contract.ts` (`validateNativeContent('documents')`)

### 1. Allow and validate new persisted block types

At the block-type whitelist (currently only `heading1`, `heading2`, `heading3`, `paragraph`, `bullets`, `numbers`, `checklist`, `table`, `image`, `math`, `divider`, `pageBreak`, `code`, `chips`, `bookmark`, `signature`), add:

- `drawing`
- `chart`

Validate as follows (also applies inside `tabs[].blocks` and `reusableBlocks[].blocks`):

- `drawing` block:
  - `width`: optional number, finite, `1..4000` (frontend stores `800`).
  - `height`: optional number, finite, `1..4000` (frontend stores `450`).
  - `background`: optional hex colour matching existing colour validation (`#rgb` or `#rrggbb`).
  - `elements`: array, max `200`; each element must be a plain object; `id` non-empty string length `<=80`, unique within the block; `kind` must be one of `rect`, `roundRect`, `ellipse`, `triangle`, `diamond`, `line`, `arrow`, `text`, `path`.
  - For `rect`, `roundRect`, `ellipse`, `triangle`, `diamond`: `x` number `0..800`, `y` number `0..450`, `w` number `4..800` with `x + w <= 800`, `h` number `4..450` with `y + h <= 450`; optional `fill`/`stroke` empty string or hex colour; optional `strokeWidth` number `0..24`; optional `opacity` number `0.05..1`.
  - For `line`, `arrow`: `x1`, `y1`, `x2`, `y2` finite numbers (`x` in `0..800`, `y` in `0..450`); `stroke` hex colour or empty; `strokeWidth` number `0..24`.
  - For `path`: `points` array length `2..400`; each point is `[x, y]` with two finite numbers (`x` `0..800`, `y` `0..450`); `stroke` hex colour or empty; `strokeWidth` number `1..24`.
  - For `text`: `x`/`y`/`w`/`h` bounded as above; `text` string `<=500`; `fontSize` number `8..96`; `textAlign` one of `left`, `center`, `right`; `fontWeight` `normal` or `bold`; `fontFamily` existing font-family regex `^[a-zA-Z0-9 ,"'\-\s]{1,80}$`; `fill` hex colour or empty.
- `chart` block:
  - `chartType` one of `column`, `bar`, `line`, `pie`.
  - `title` optional string `<=120`.
  - `labels` array length `1..12`; each string `<=80`.
  - `values` array length `1..12`; each finite number `-1000000000..1000000000`; `values.length` must equal `labels.length`.
  - `color` optional hex colour (`#rgb`/`#rrggbb`).
  - `showLegend`, `showValues`, `gridlines`: optional booleans.

### 2. Validate new fields on existing document blocks / runs / tabs

These fields are already persisted by the frontend; validation is requested so malformed payloads are rejected consistently:

- Block `direction`: optional enum `'ltr' | 'rtl'` on any document block (used by Format → Left-to-right text / Right-to-left text, rendering and all exports).
- Run `direction`: optional enum `'ltr' | 'rtl'` in `validateRuns` (used when a rich-text run carries its own bidi direction).
- Image `borderStyle`: optional enum `'solid' | 'dashed' | 'dotted' | 'double'`.
- Image `recolor`: optional enum `'none' | 'light1' | 'light2' | 'light3' | 'dark1' | 'dark2' | 'dark3'`.
- `tableStyle.borderStyle`: optional enum `'solid' | 'dashed' | 'dotted' | 'double'`.
- `tableStyle.borders`: optional plain object; allowed keys only `top`, `right`, `bottom`, `left`, `insideH`, `insideV`; each value a plain object with:
  - optional `width` integer `0..12` (0 means no border)
  - optional `style` enum `'solid' | 'dashed' | 'dotted' | 'double'`
  - optional `color` hex colour (`#rgb`/`#rrggbb`).
- `cellStyles[*]` (existing whitelist `allowedCellStyleKeys` currently `backgroundColor`, `textColor`, `bold`, `italic`, `align`, `verticalAlign`, `borderColor`, `borderWidth`): add allowed keys:
  - `borderStyle`: enum `'solid' | 'dashed' | 'dotted' | 'double'`
  - `borderSides`: plain object; allowed side keys only `top`, `right`, `bottom`, `left`; each value a plain object with optional `width` integer `0..12`, optional `style` enum `'solid' | 'dashed' | 'dotted' | 'double'`, optional `color` hex colour (`#rgb`/`#rrggbb`). Reject unknown side keys and unknown properties inside each side object.
- Tabs (in `value.tabs`):
  - `parentId`: optional non-empty string `<=100`; when present it must reference another tab id in `value.tabs` and must not equal the tab's own id. (Prefer also rejecting cycles among parent links; frontend only creates one/two-level trees and ignores invalid parents.)
  - `showOutline`: optional boolean (persisted per-tab outline visibility toggle).

### 3. Suggested backend contract tests

Add cases to `backend/tests/contracts/workspace-apps/apps.test.mjs` covering:

- valid drawing + chart blocks in `blocks`, `tabs[].blocks`, and `reusableBlocks[].blocks` save successfully;
- invalid drawing kind, element id duplicate, out-of-bounds coordinates/size, >200 elements, >400 path points, invalid text font size/textAlign rejected;
- invalid chart type, mismatched label/value lengths, >12 points, >80-char label, non-finite value rejected;
- invalid block/run `direction` rejected;
- invalid image `borderStyle`/`recolor` rejected;
- valid and invalid table `borderStyle` / `borders` side keys and values rejected/accepted;
- valid/invalid `cellStyles` `borderStyle` and `borderSides` (including unknown side key rejection);
- valid/invalid tab `parentId` (missing target/self) and `showOutline`.

### 4. Known local/integration note

The local backend contract did not yet include these changes when the frontend work was completed, so new `drawing` / `chart` blocks cannot be saved against the current local backend until this request is applied (existing paragraph/table/image/etc. flows save normally). All other new fields on existing blocks are currently accepted by the contract because unknown keys are not rejected, but explicit validation above is still required for parity/security.
