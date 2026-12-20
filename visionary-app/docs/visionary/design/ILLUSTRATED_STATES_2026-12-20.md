# Visionary classroom illustrations

**20 December 2026 · Local implementation and browser review**

## What to look for

Open [the gallery](../../../artifacts/research/illustration-review-20261220/Visionary-gallery.html) and choose Teacher or Student. The size menu changes the captured viewport. Select a screenshot to zoom. Gradebook · comparison and Practice have Before and After controls at 390 and 1440 pixels.

The review follows the supplied apple visual rule.svg and the two Classroom examples. Course art identifies a subject. A smaller drawing helps explain what will fill a genuinely empty collection. Both leave the primary action in HTML. Seven original SVG scenes share soft gray linework, a blue wash and a small cast shadow. No Mobbin screenshots or Apple illustrations are bundled with the product.

| Where | What changes when data arrives |
| --- | --- |
| Gradebook | A class without students offers Invite students. An enrolled class with only drafts offers Open assignments. A published class keeps filters. Submitted work replaces the drawing with a table. |
| Assign to | Opening the class invitation pauses the picker. Returning fetches the class list again and restores focus. Approval changes the empty sheet into a list of checkboxes. |
| Students | A short toolbar keeps class code and directory access available. The invitation moves to the header when a student joins. |
| Assignments and Library | Student tabs share a stable course cover. Classwork appears only after publication. The teacher’s working tabs use a smaller subject thumbnail. |
| Review | The empty tray changes with review status. A filter that hides work has a clear recovery action. |
| Practice, Progress and Build | One drawing explains each empty collection. Existing documents, learning records and project actions remain in place. |
| Ask | The composer stays available. A small symbol marks empty history or archive. Filtered results use concise text. |

## Reference checks

The [reference list](../../../artifacts/research/illustration-review-20261220/Product-references.csv) contains the inspected web and iOS examples and official guidance. The [Classroom recipient flow](https://mobbin.com/flows/4954041e-bcd4-4283-b168-015ee4c257d8) informed the invitation handoff. [Apple Notes](https://mobbin.com/screens/ac0700be-8242-4269-8ff2-35afac8006fc) and [Apple Music on the web](https://mobbin.com/screens/bdc69b59-1062-43ee-91da-589de56512b6) informed the relative scale of a secondary pane and a whole collection. [Google Drive on iOS](https://mobbin.com/screens/f9f86637-40e2-4126-a850-5106dc9cf02a) informed filter recovery. The implementation also uses [Apple’s sheet guidance](https://developer.apple.com/design/human-interface-guidelines/sheets) and [Google’s discussion of empty states](https://m1.material.io/patterns/empty-states.html).

Mobbin returned Classroom on the web. The iOS comparisons come from other products. The review focuses on the relevant states represented in these sources.

## Verification

- The [viewport matrix](../../../artifacts/research/illustration-review-20261220/Viewport-checks.csv) contains 219 distinct combinations of role, view and width. After repeated checks, each combination retains its last measurement. The checks found no horizontal page overflow, clipped measured labels or unloaded visible raster images. They complement visual inspection and cannot detect every spacing issue.
- Requested browser widths covered 320, 390, 768, 834, 1024, 1440 and 1920 CSS pixels. A separate [landscape capture](../../../artifacts/research/illustration-review-20261220/Landscape.jpg) covers 844 × 390. The gallery contains 183 updated views including dark appearance samples and four matching earlier captures. Some screens have fewer widths. The caption reports the original image dimensions separately from the requested CSS width. Browser captures can differ by a pixel, and the 320-pixel Gradebook submission capture measures 314 pixels across.
- In a disposable local class, a synthetic student requested access and a synthetic teacher approved it from the draft picker. The picker showed the new student. Escape, Cancel and Done preserved the draft. The unpublished draft stayed private. The student opened the published assignment, wrote a sample answer and submitted it. The teacher saw the saved grade filter, cleared it and found the submission in Gradebook and in the review queue.
- The checks used a desktop browser at simulated sizes. Native iOS and iPadOS rendering, real-device accessibility checks, hosted integration and independent acceptance remain open. No real invitation, student submission or deployment was made.
- Local checks passed for lint, type checking, client and server builds, project layout, the control inventory and 1,119 frontend tests. Classroom copy tests cover English, Hindi and Bengali. Visual checks used English.

## Source

The implementation is in the existing codex/visionary-live-product checkout. The design patch is relative to that checkout at the start of this pass, including earlier uncommitted product work. It contains the related UI, styles and regression tests. The shared workspace also acquired a separate feedback control while testing. Its source belongs to that work. The shared control inventory now records its existing feedback endpoint. Generated inventories and that separate control are excluded from the design patch. Run the project’s surface audit after integrating source changes.
