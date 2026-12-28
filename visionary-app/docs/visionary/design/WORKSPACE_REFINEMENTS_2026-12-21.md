# Workspace design review · 21 December 2026

The implementation uses the existing Visionary shell, family of typefaces, subject covers and app marks. The student account on port 5197 supplied a view of populated learning and project data. Independent clean accounts exercise each role. Use the conventional `frontend` scripts for verification and keep local browser output in `artifacts/research/design-implementation-20261221`.

## Navigation and hierarchy

* Start each first-level page with its destination. Home answers “What can I do next?” and prioritizes a real continuation. On first use, offer curriculum selection or class setup. Reveal the subject shelf on demand. Never generate sample progress.
* The primary learning destinations are Home, Learn, Ask, Practice and Build. Build is the learning project environment. Projects is the separate collaborative app. The account menu's Settings link and Personalization resolve to the same preferences experience. Curriculum detail routes can include a return link ahead of the title.
* Parent setup requires a real sharing relationship and review. Organization setup requires an approved workspace or an invitation. Keep the access checks on both direct navigation and Home. Surface a genuine contact or switch action when provisioning is external.
* Use visible labels for tablet navigation and a width-aware bottom bar on phones. The application switcher names its current destination. Check arrow keys, Tab, Escape, restored focus, and browser Back.

## Frames and type

| Purpose | Placement |
| --- | --- |
| Learning, role home, settings and account | Use the centered 82.5rem frame with a 1rem to 2rem responsive gutter. Ask aligns its heading to this frame and retains a narrower reading column. |
| App libraries | Center the 82.5rem outer frame. Include creation once in the header, plus secondary import where supported. |
| Split views and editors | Align Files, Calendar, Messages and Notes to the same frame. Keep the Notes heading above both panes. Give open document, sheet, slide, canvas, form and project editors the full available stage. |
| Detail and reading views | Keep the back action before the title when needed. An editable document name or topic title belongs to the content. |

`workspace-layout.css` owns frame spacing. Use the shared type tokens for page titles at 32px or 28px, weight 600 and 1.2 line height. Hindi and Bengali use additional line height. Reserve larger display sizes for the next learning task or subject artwork. Use 16px or larger for prose, keep secondary metadata at 12px or above and interactive targets at least 44px in the principal touch workflows.

## Requests and interaction

Use the 44px `SearchField` with a localized label, a clear action that returns focus, and either a controlled value for live filtering or a keyed initial value for GET forms. Preserve the label for compact icon buttons. Clickable pagination indicators need distinct targets.

Use `WorkspaceSkeleton` or the specialized Files, Home or editor skeleton while a read is pending. Keep the current list visible while it refreshes. Disable actions on stale rows during a filter change. Only switch to the next page placeholder once the router confirms a new pathname. Keep both initial snapshots idle during hydration. A `StateMessage` should name the outcome and offer a real action. Use `ReadRecovery` to distinguish a temporary failure from offline, expired, rate-limited or unavailable access. Keep diagnostic references in a collapsed disclosure. Never reveal a generated test email as a contact, suppress a valid address or enable a service without approval.

Keep date navigation in Calendar separate from the search and creation controls. Use real table headers and roving keyboard focus. Keep message actions in an overflow menu and replies in a focused dialog. Give Tasks filters room for translated text. Keep editor history, formatting and insertion discoverable. Defer secondary inspectors on small screens. Group related commands in toolbars of up to seven controls. Preserve focus when leaving a tool panel.

Use one decorative `EmptyArtwork` scene to identify a first-use destination. Pair it with a short heading and an available next step. Keep illustrations out of search misses, service errors and working canvases. Use familiar outline symbols for ordinary controls. Verify text and backgrounds as a pair in dark mode and forced colors.

Compare the [first pass](../../../artifacts/research/design-implementation-20261221/index.html) with the [follow-up review](../../../artifacts/research/design-implementation-20261221/follow-up.html).

## Review basis

[Apple’s design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles), [typography](https://developer.apple.com/design/human-interface-guidelines/typography), [loading](https://developer.apple.com/design/human-interface-guidelines/loading) and [motion](https://developer.apple.com/design/human-interface-guidelines/motion) informed emphasis, feedback and transition choices. [Apple's education tools](https://www.apple.com/education/k12/teaching-tools/) informed the distinction between classroom actions and learners' next steps. Visionary retains its own web controls and artwork.

For release review, repeat browser checks against a single, unchanged source revision. Keep live credentials, notifications, invitations, uploads and payment attempts out of destructive tests. A successful isolated service run does not establish availability on a particular workspace.
