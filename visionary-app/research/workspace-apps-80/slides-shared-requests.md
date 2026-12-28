# Slides shared requests and contract spec (2026-12-24)

Slides subagent scope: `WorkspaceSlides.jsx`, `slideFormat.js`, `slideCommands.js`, new `slideExport.js`, `slides-google-material3.css`, Slides tests and these two research artifacts. No shared file was edited.

The local backend `workspace-apps.contract.ts` Slides validator currently ignores unknown nested keys, so all fields below already persist against the local contract. The exact validation spec is recorded here so the shared contract can enforce them explicitly and reject malformed payloads from older/other clients. Recommended messages match existing style (`invalidAppRequest(...)`).

## 1. Exact persisted schema additions (Slides)

### Deck root

- `customThemes`: optional array, max 8 entries. Each entry is a plain object with:
  - `id`: string, 1–40 chars, unique within the array.
  - `label`: string, 1–60 chars.
  - `background`, `foreground`, `accent`, `surface`: `#rrggbb` hex strings.
  - `font`: one of `system`, `serif`, `rounded`, `mono`.
  - Error: `Check the deck themes.`

### Slide

- `slideNumber`: optional boolean. Per-slide override of deck `slideNumbers` (`true` forces the number on, `false` hides it for that slide, absent inherits deck `slideNumbers`).
  - Error: `Check the slide number setting.`

### Element fields (all element kinds where noted)

- `shapeVariant`: optional string. Valid values and their required base `shape`:
  - `triangle` base: `rightTriangle`
  - `star` base: `star4`, `star6`, `star8`, `star12`
  - `arrowRight` base: `arrowDouble`, `arrowUp`, `arrowDown`, `arrowLeftRight`, `arrowBent`, `arrowUTurn`
  - `speech` base: `calloutRound`, `calloutOval`, `calloutCloud`
  - `hexagon` base: `octagon`
  - `rect` base: `cloud`, `lightning`, `frame`
  - `circle` base: `sun`, `moon`, `donut`, `teardrop`
  - Error: `Unsupported slide shape variant.` (also reject when the base `shape` does not match the variant's base).
- `linePath`: optional string for `shape`/`line`: `straight | elbow | curved`. Default `straight`.
  - Error: `Check the slide line path.`
- `startArrow`, `endArrow`: optional strings for `shape`/`line`: `none | triangle | open | circle | diamond | square`. Default `none`.
  - Error: `Check the slide arrowheads.`
- `baseline`: optional string for text/shape/table text: `normal | super | sub`. Default `normal`.
  - Error: `Check the slide text baseline.`
- `autofit`: optional string for text/shape: `none | shrink | resize`. Default `none`.
  - Error: `Check the slide text fitting.`
- `listStyle`: optional string for text/shape: `disc | circle | square | decimal | lowerAlpha | upperAlpha | lowerRoman | upperRoman`. Default `disc` for bullets and `decimal` for numbering.
  - Error: `Check the slide list style.`
- `listStart`: optional integer 1–99 for numbered lists. Default 1.
  - Error: `Check the slide list start.`
- `animation.trigger`: optional string inside existing `el.animation`: `onClick | withPrevious | afterPrevious`. Default `onClick`.
  - Error: `Check the slide animation trigger.`

### Table element additions (`el.type === 'table'`)

- `merges`: optional array, max 100 entries. Each entry `{ r, c, rs, cs }` with integer `r >= 0`, `c >= 0`, `rs >= 1`, `cs >= 1`, `r + rs <= rows`, `c + cs <= cols`, not `rs === 1 && cs === 1`, and rectangles may not overlap.
  - Error: `Check the table merges.`
- `cellStyles`: optional plain object, max `rows * cols` entries. Keys must match `/^\d+:\d+$/` with `r < rows`, `c < cols`. Each value is a plain object with only these optional fields:
  - `fill`, `color`, `borderColor`: `#rrggbb`
  - `bold`, `italic`, `underline`, `strike`: boolean
  - `align`: `left | center | right`
  - `verticalAlign`: `top | middle | bottom`
  - `size`: finite number 8–80
  - `borderWidth`: finite number 0–24
  - `lineStyle`: `solid | dashed | dotted`
  - Error: `Check the table cell styles.`
- `colWidths`: optional array of length `cols`; each finite number > 0 and <= 100 (weights/percentages; frontend normalizes to 100).
  - Error: `Check the table column widths.`
- `rowHeights`: optional array of length `rows`; each finite number > 0 and <= 100.
  - Error: `Check the table row heights.`
- `borderWidth`: optional finite number 0–24. Default 1.
- `lineStyle`: optional `solid | dashed | dotted`. Default `solid`.
- `cellPadding`: optional finite number 0–40. Default 10.
  - Combined error: `Check the table style.`

### Media embed fields (currently encoded on `type: 'image'`)

Slides inserts video/audio as an image element with `itemId: null` (or omitted), `mediaKind: 'video' | 'audio'`, and `src` set to the validated media URL. Requested validation:

- If `mediaKind` is present: must be `video` or `audio`; `src` is required (string, max 2000, safe http/https URL with no embedded credentials); `itemId` must be absent/null.
- URL rules matching frontend `parseMediaEmbed`:
  - video: YouTube hosts (`youtube.com`, `m.youtube.com`, `music.youtube.com`, `youtube-nocookie.com`, `youtu.be`) with a 6–20 char id (`v`, `/embed/<id>`, `/shorts/<id>`, `youtu.be/<id>`), Vimeo (`vimeo.com`, `player.vimeo.com` numeric id ≤12 digits), or direct video extension `.mp4 | .webm | .ogv | .mov | .m4v`.
  - audio: direct audio extension `.mp3 | .wav | .ogg | .oga | .m4a | .aac | .flac` only.
  - Reject non-http(s), credentials, unparseable URLs, mismatched kind and unsupported extensions.
  - Error: `Check the slide media link.`
- Alternative (future): dedicated element type `media` with `{ mediaKind, src, alt }`; if added, keep the current `image + mediaKind` accepted for backward compatibility until the older frontend is retired.

## 2. Native lifecycle client contract relied on by Slides

The platform workstream is adding shared client native lifecycle methods. Slides feature-detects methods at runtime, so older clients/servers degrade honestly. Expected methods:

- `client.renameItem(id, name, signal?)` — editor rename uses this first (falls back to `filesClient.rename` + `titleOverride` only when unavailable/older server returns 404/405/501/503).
- `client.trashItem(id, signal?)` — editor File > Move to bin and home card Move to bin.
- `client.restoreItem(id, signal?)` — home Bin view Restore.
- `client.deleteItemForever(id, signal?)` — home Bin view Delete forever (confirm dialog).
- `client.appList(app, params, signal?)` with `params = { trash: 1 }` returning `{ items: [{ id, name, updatedAt, trashedAt?, shared?, ... }] }` — home Bin query for native slides.
- `client.emptyTrash(app, signal?)` — home Bin "Empty bin" confirmation action.

Slides home Bin tab and card actions only render when `typeof client.restoreItem === 'function' || typeof client.trashItem === 'function'`; rename in home is disabled if `renameItem` is absent; Empty bin is only shown when `emptyTrash` is present. Editor Move to bin is visible when native `trashItem` exists or `filesClient.trash` exists (fallback), and reports server errors without faking success. The platform workstream's `workspaceAppsClient.js` (2026-12-24) now provides these methods; Slides uses them first and keeps the Files rename/trash fallback only for older clients/servers.

## 3. Live Google Slides audit notes and honest omissions (2026-12-24)

Attempted inspection of live Google Slides as a real user with a copied Edge profile in temp: Google redirected to `accounts.google.com` sign-in, so no authenticated Google session was available in this subagent environment; no temp Google deck was created/modified. Live audit relied on the captured `google-workspace-exact/screens/slides.png`, `GOOGLE_WORKSPACE_EXACT_PARITY.md`, and Google Slides menu/help behavior. Visionary preview build is currently blocked by unrelated baseline syntax errors in `src/lib/documentFormat.js` (line 2308) and `src/pages/dashboard/WorkspaceCalendar.jsx` (line 2482); Slides source/tests were verified independently.

Implemented/backed Google-style menu and toolbar surface:

- File: New (Blank presentation, From template gallery), Open, Make a copy, Share (capability-gated), Download (Microsoft PowerPoint .pptx, OpenDocument Presentation .odp, PDF Document .pdf, JPEG image .jpg, PNG image .png, Scalable Vector Graphics .svg, Plain Text .txt), Rename, Move to bin, Version history (capability-gated), Print. Visionary-only HTML/Markdown/JSON remain in the separate Visionary exports overflow.
- Edit: Undo, Redo, Cut, Copy, Paste, Delete, Select all; Duplicate on context menu/slide menu.
- View: Mode (Editing/Commenting/Viewing), Motion, Comments (capability-gated), Show filmstrip, Show speaker notes, Full screen, Zoom.
- Insert: Image (Upload from computer, Choose from Files), Text box, Link, Line submenu (Line, Arrow, Elbow connector, Curved connector), Shape submenu (base shapes + shape variants), Table, Chart submenu, Video, Audio, Animation, Slide numbers, Comment (capability-gated).
- Format: Text (bold/italic/underline/strike, Superscript/Subscript, font size +/-), Align, Line spacing, Bullets & numbering (none/bullet/number + bullet styles + number styles), Text fitting (Do not autofit, Shrink text on overflow, Resize shape to fit text), Format options, Table options, Clear formatting; Replace image/Alt text are available on image selection.
- Slide: New slide, Duplicate slide, Delete slide, Change background, Change layout (11 layouts), Change theme (8 presets + custom themes), Transition (effect/direction/duration + apply to all), Move submenu, Skip slide.
- Arrange: Order, Align, Distribute, Center on page, Rotate, Group/Ungroup.
- Tools: Preferences (snap to slide center). Help: Search the menus, Keyboard shortcuts. View-only mode keeps File/Edit/View/Tools/Help.
- Context menus: object actions include cut/copy/paste/duplicate/delete, Link, Animation, Comment, order, rotate, group, Format options, Table options (table only), Replace image/Alt text (image only); slide context includes new/duplicate/delete, background/layout/theme/transition, move, skip.

Implemented depth:

- Real exports: PPTX/ODP stored ZIP OOXML/ODF packages with text, shapes/shape variants, lines/arrowheads/dash, tables/merges/cell styles, SVG chart/image/media parts, backgrounds, speaker notes, hidden slide markers (`show="0"` / `presentation:visibility="hidden"`), basic PPTX transitions; PDF 1.4 vector/text writer (hidden slides skipped); per-slide SVG files (zip when multi-slide, hidden skipped); browser canvas PNG/JPEG (zip when multi-slide, hidden skipped); plain text; HTML/Markdown/JSON; browser Print via print deck.
- Tables: cell selection/range on canvas and panel grid, in-canvas cell editing, insert row above/below and column left/right at selection, delete row/column, merge/unmerge rectangular ranges, distribute rows/columns, table-level borders/width/line style/fill/header fill/text color/size/align/padding, per-cell fill/text color/bold/italic/underline/strike/align/vertical align/size/border color and clear formatting.
- Shapes/connectors: 18 base shapes + 22 variant shapes (right triangle, star4/6/8/12, double/up/down/left-right/bent/U-turn arrows, rounded/oval/cloud callouts, octagon, cloud, lightning, sun, moon, donut, teardrop, frame); straight/elbow/curved line paths; start/end arrowheads (none/arrow/open/circle/diamond/square); solid/dashed/dotted styles; variants persist via allowed base `shape` + `shapeVariant` so old backends accept them.
- Text: bullet/number lists with disc/circle/square and decimal/lowerAlpha/upperAlpha/lowerRoman/upperRoman markers, start number, line spacing, letter spacing, super/subscript, shrink-to-fit and resize-to-fit autofit (heuristic wrapping), highlight, shadow, padding, vertical alignment, font/weight/color.
- Templates/themes/layouts: 6 built-in Google-style templates (Project proposal, Lesson plan, Portfolio, Pitch deck, Team update, Report) with category tabs in Template gallery (home + editor File > New); template strip on home; 11 layouts including Title only and Title and two columns; custom theme color editing (background/text/accent/surface), save/delete custom themes persisted in deck.customThemes; per-slide slide-number override (all slides / this slide) and skip-slide; animation triggers On click / With previous / After previous with auto-advance in present mode; animation panel trigger/order/duration/delay.
- Presenter/slideshow: timer pause/resume/reset, next-slide preview, speaker notes, slide picker, black/white screen, laser pointer (L, real dot following pointer), keyboard shortcuts help overlay (?, F1) and options menu, presenter view in both presenter/normal mode; fullscreen, go-to-slide digits, arrow/space navigation.
- Media: Insert Video/Audio by URL dialog with validation; safe YouTube/Vimeo iframe embeds (youtube-nocookie/player.vimeo), direct HTML5 video/audio embeds with real rendering/controls in present mode; editor shows real preview with pointer events blocked so objects remain selectable; HTML export embeds iframe/video/audio; PPTX/ODP/SVG/PDF/raster include poster/placeholder SVG + URL.

Honest remaining gaps (not faked):

- No live authenticated Google deck verification in this environment (sign-in required); no Visionary browser E2E run because unrelated baseline `documentFormat.js`/`WorkspaceCalendar.jsx` syntax errors break full Vite build.
- Cloud/Gemini/paid/add-on-only items remain omitted: Gemini side panel, Upgrade, Email sharing via Gmail, Move/Add shortcut/Details/Language/Page setup, Print preview, offline availability, Drive-linked charts/Sheets sync, web/Photos/Camera image search, Diagram/Word art/Equation, Drive video/audio picker, add-ons/Apps Script, cloud fonts.
- PPTX/ODP import not implemented. PPTX animation timing/triggers are not exported (only basic slide transitions); ODP animations/transitions not exported. PPTX images/charts/media are embedded as SVG pictures (PowerPoint 2016+ renders SVG; older PowerPoint may not); ODP uses SVG pictures; PDF/raster/PPTX/ODP cannot fetch cross-origin/authenticated Files images synchronously, so those render as placeholders or SVG wrappers referencing the URL (HTML/raster browser can load accessible `src` URLs). Notes are exported as notes slides/pages in PPTX/ODP and as hidden overlay in HTML/Markdown/Text; PDF/image exports omit speaker notes.
- Media embeds are URL-based only (no upload); only YouTube/Vimeo/direct video and direct audio extensions; iframes are sandboxed and may be blocked by a site's embed policy; playback in exported PPTX/ODP is poster/link only, not native PowerPoint/Impress media.
- Shape variants persist via `shapeVariant` (base + variant) rather than new `shape` enum values; they need the shared validator additions above for strict future contracts. Old frontends show the base shape for variants.
- Table max remains 20 rows × 10 columns (backend limit), merges limited to 100, no row/column resize handlers (only distribute/equal shares), no cell padding UI (default 10 persisted), no border per side.
- Autofit uses deterministic character-width heuristics (no font-metrics measurement), so tight fits may differ slightly from browser layout; resize-to-fit updates height on text edits.
- Live collaboration remains presence + server-authoritative save conflict + polling; no OT/CRDT, no per-object remote cursors, no comments anchored to text ranges inside objects.
- No right-to-left paragraph direction, 4:3/custom page size, master/layout editing, theme color per-slide overrides, speaker notes font sizing, or pen/annotation drawing in present mode (only laser pointer). Slide number dialog scope is all slides or current slide, not arbitrary multi-slide selection. Presenter view is an in-page two-pane layout inside the same fullscreen presentation dialog, not a separate window.
- Native trash/restore/delete forever/rename and Bin listing depend on the platform workstream's client methods; until those exist, Bin is hidden on home and editor rename/trash fall back to the older Files endpoints (which may return 503 on the stale local computer-file binding).
