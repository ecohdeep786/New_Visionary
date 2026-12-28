# Student, Teacher and Connect · 22 December 2026

This note extends the [workspace review](WORKSPACE_REFINEMENTS_2026-12-21.md) and the [connected app inventory](WORKSPACE_FLOWS_2026-12-20.md). The audience is the people who maintain Visionary’s responsive web product. [Open the local readiness report](../../../artifacts/research/connect-20261222/index.html) for original screenshots and verification records. Those generated artifacts stay local.

## One entry point and a way back

The leading task for a learner is continuing a subject or a saved activity. For teachers it is finding their own classes, private lessons and review queue. These tasks keep the primary navigation. Connect lives between Join class or Invite and the account actions. Connections remains the separate relationship manager.

Use the grid icon with the Connect name where space permits. With a connected app open, show its mark and name. Compact headers retain a 44 px target, the current mark and a full accessible name. The current tile uses a check mark and a semantic current-page state. Double bars, new navigation rails and duplicate app cards are unnecessary.

We compared the original name-only grid, an always-visible list of explanations and a grid with an optional guide. The grid keeps all twelve positions familiar. An always-visible list needs substantially more vertical scrolling. The guide allows first-time users to compare purposes at the same location without leaving their current page. Keep its heading and return controls reachable while the list scrolls. On very short screens let the whole menu scroll. Let translated labels determine row height.

The approved app registry drives the launcher and page finder. Only available destinations are surfaced. Use the localized app purpose as search text. The twelve grid entries require neither a second search box nor fabricated popularity rankings. In grid mode the accessible description supplements the short name. In guide mode both visible lines are the accessible name. Use Radix’s typeahead and Escape behavior. Left and right move by one item and vertical arrows by a three-column row inside the grid. Tab leaves the menu. Escape restores its trigger.

The Files tile leads. Recent files uses the real Files recent view with its own availability, permissions and ordering. A local classroom text import produces a separate copy. A link requires access at its destination. Switching to Meetings starts no call. Display real disabled or unavailable states for providers.

The return action takes the latest safe non-app route in the same person, role and workspace scope. Per-route allowlists preserve lesson nodes, example controls, assignment and submission identifiers, conversations and project revisions. The action uses local navigation and same-entry history state. It excludes arbitrary return URLs, search text, fragments, credentials, invitations and document text. A direct app opening with no eligible activity falls back to Home. A new browser session or unrelated navigation can lose the earlier origin. Every destination still performs its own authorization check.

## Reading and teaching

- Place saved learning, active classes and personal lesson drafts ahead of examples, archive links or setup prompts. Keep a brief heading, clear next action and the original subject cover. An empty queue belongs alongside any practice tracks that remain available.
- Keep the topic number and title in distinct columns. Let long names wrap inside their own column. Return focus to the original chapter row. Preserve the difference between a chapter, a topic and a lesson when labeling links from Ask.
- Make course covers distinguishable by silhouette. Use the master Visionary mark only in brand placements. Keep the original ink and blue palette and the existing rounded tile geometry. Review the 12 marks at 24–28 px in the header, 40 px in the guide and 48–52 px in the compact and regular grid. Decorative marks have no redundant spoken name.
- Keep draft, published and edited-after-publication states distinct. Confirm the audience, version and attachment before publishing. Show a released score and feedback next to the submitted work. Reviews without released grades keep their revision message.
- Put explanatory information in expandable sections only when this leaves the content and next action evident. Preserve the review history, source titles, keyboard focus and error recovery.

## Saving and interruptions

All seven native editors share an editor navigation guard. Keep the editor mounted through an outstanding save. A response may update its revision, but only an acknowledgement of the latest content can indicate Saved. If an earlier document response arrives while typing, keep the local text and save again. On failure, present Keep editing first and require an explicit decision to leave without saving. A browser unload warning is best effort. It cannot protect against a process being killed.

Use the shared dialog for handling interruptions. When Files is completing a command, both close controls must communicate the same disabled state. Nonmodal menus must leave the rest of the workspace accessible. Respect the operating system and Visionary reduced-motion settings on document jumps.

## Regression checks

- Exercise the Class 9 curriculum, first and returning sessions, private questions, a graded retry, private projects, and a second account without access.
- Use separate classroom identities. Exercise enrollment, publication, a pending private revision, submission retries, return for revision, grading, access removal and exact-route return after switching apps.
- Test English, Hindi and Bengali at 320 px and desktop. Include 390 px landscape height, keyboard-only entry, touch, magnification, dark mode and forced colors. Inspect wrapped labels vertically as well as horizontally.
- Run the focused Connect navigation and icon tests, the native app and Files browser workflows, the learning loop suite and the checked interface inventory before a release decision. Use isolated services for writes. Keep availability and readiness conclusions specific to the environment tested.
