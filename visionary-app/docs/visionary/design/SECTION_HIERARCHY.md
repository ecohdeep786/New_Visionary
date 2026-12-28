# Section hierarchy for Student and Teacher

## The first five seconds

A student should be able to point to the next useful action, the subject it belongs to and a way back to recent learning. A teacher should be able to tell what needs attention, what the class can see and what is still a private draft. Put those decisions ahead of the app catalogue and storage.

[Apple’s layout guidance](https://developer.apple.com/design/human-interface-guidelines/layout) describes how alignment, space, containers and separators communicate relationships. The measurements and review thresholds below are Visionary’s choices for the web. Apple does not issue a similarity score.

## Anatomy of a section

1. Start with an ordinary heading that names the contents. Place its one contextual link or disclosure on the same line. A long title can wrap while its action stays usable.
2. Keep scope and status immediately under the title. Give class, board and year one line when possible. Attach a progress bar to the item it measures, with a readable status even when color is unavailable.
3. Put the first item close to the heading. Keep details, dates, errors and actions in their own item. Use one surface for one decision. Separate repeated items with alignment and short intervals.
4. Leave at least twice the heading-to-content interval before an independent group. Use a fine rule midway only where consecutive open groups still look continuous. Keep a single frame around a feature, form or selection.
5. On a phone, finish a group before beginning the next one. Put the primary action in reach, allow text to grow and leave space for the fixed navigation after the last control.

### Spacing at a 16 px root

| Viewport width in CSS px | Outer edge | Page title to first group | Heading to items | Between groups |
| --- | ---: | ---: | ---: | ---: |
| Below 384 | 16 | 16 | 12 | 32 |
| 384–639 | 20 | 20 | 12 | 36 |
| 640–959 | 24 | 20 | 16 | 40 |
| 960–1199 | 32 | 24 | 16 | 44 |
| 1200–1439 | 40 | 24 | 16 | 48 |
| 1440 and above | 48 | 24 | 16 | 56 |

Use 4–8 px between related lines, 8 px from a label to its field, 12–16 px for row padding and 16–24 px inside panels. Compact density uses 12 px after headings and 28 px between groups. Keep 44 px interactive rows and primary touch targets. A tab bar, editor toolbar, table, source note or single list has its own internal spacing. Avoid applying section spacing to every row.

The parent stack owns the gap. Use the shared rem variables in [product-spacing.css](../../../frontend/src/styles/product-spacing.css), with the reading and classroom rules in [learning-spacing.css](../../../frontend/src/styles/learning-spacing.css). Align the first visible items in parallel columns. On collapse, measure from the bottom of the whole preceding group. Never use fixed heights to force unrelated content to line up.

## Screen-by-screen acceptance criteria

| Surface | What belongs together | Where to start the next group |
| --- | --- | --- |
| Student Home | Date and Question drafts beside Home. The next assignment, feedback or project keeps its primary action and source. | Your subjects with the Learn link and a small preview. Then Your classes and Recent learning, followed by Recent updates. An app update names the app, item and change. |
| Teacher Home | The priority lesson or review owns its subject, status and action. Keep the bot shortcut for Question drafts distinct from lesson work. | Your teaching subjects, then Your classes beside Assignments and Lesson drafts. Keep the two kinds of work separately titled when stacked. Avoid repeating the sidebar destinations. |
| Learn and subjects | Subject heading, search, class context and subject covers belong together. Keep chapter progress beside its title. | Separate the saved chapter from the catalogue and separate learning options after it. Preserve the path back to subjects. |
| Chapter, topic and reader | Keep the chapter index, current position and context near the reading. Limit continuous prose to about 68 characters per line. | Separate prerequisites, reading, practice and sources. Let diagrams, tables and equations use their available width. |
| Practice | Keep question, choices, validation and feedback together. | Place review or the next exercise after the complete response. With no work due, offer a single useful next step. |
| Question drafts | Context, question, privacy or availability and Save draft form a single task. | Separate suggested questions and conversation history. Preserve the history pane on desktop and its own view on phones. |
| Build | Keep search and filters with the private project results. In an editor, keep tools with their canvas or document. | Separate examples from projects and output from editing. Keep project controls reachable at narrow widths. |
| Classes | Put the class title, teacher-selected cover and tabs in one header. Preserve the class identity in each item. | Separate due work, current classes and archives. On a class page, separate announcements, published work, drafts, deadlines and access. |
| Assignments and review | Keep instructions with criteria, the answer with its submit control and feedback with the exact submission. | Separate submission history, review queue and grading. Stack writing and review panes without changing keyboard order. |
| Prepare | Title and New lesson go together. Label private drafts once, then show cover, title and edit date for each lesson. | Start teaching examples after the complete draft list. Separate instructions, checks and sharing in the lesson editor. |
| Curriculum library | Keep search by the page title and editions under their own board. | Start each board and each topic group with a new heading. Keep the embedded assignment picker compact. |
| Students and Insights | Keep class selection, filters and results together. Attach a unit and time range to each measure. | Give review priorities and evidence their own groups. Preserve table headers and row associations on smaller screens. |
| Progress, Teacher Growth, portfolio and exploration | Give the current summary a clear time frame. Pair each entry with its source and status. | Separate saved learning, records and sources. Keep edit controls in the relevant record. |
| Connections and workspace management | Show current membership or connection status with the relevant person or workspace. | Separate invitations, requests and access changes. Isolate consequential actions and their explanations. |
| Notifications and support | Keep filters with the inbox, actions with the message and disclosure text with the question. | Separate support recommendations from help topics. A retry belongs to the failed section. |
| Profile, Settings and Personalization | Keep the index beside the active group on wide screens and directly above it on phones. Keep a setting with its help and error text. | Separate identity, appearance, language, accessibility, default workspace and security. Preserve anchored navigation. |
| Privacy, plans and usage | Explain a permission, limit or price at the point of decision. | Separate current access, options and confirmation. Keep the storage summary in the navigation. |
| Search, sheets, dialogs and empty states | Label the current task, its results or fields, and its action. Keep cancellation and recovery visible. | Separate distinct result types. Loading, offline, empty and error states occupy the affected group. Omit empty headings and orphan separators. |

## What qualifies for 90 out of 100

Score **each screen family separately**. Award five points per verified check. Keep unknown checks open. For a control that does not exist in a family, verify the equivalent reading or navigation behavior. Do not average away a weak screen.

| Review area | Five points per check |
| --- | --- |
| Purpose and grouping, 25 | Primary task clear in five seconds · Each heading predicts its content · Contextual actions stay with their group · Related details stay with the item · No duplicate destination groups |
| Layout, 25 | Common leading edge · Consistent outer inset · Heading gap matches the scale · Independent groups have at least twice that gap · No double margins or orphan rules |
| Reading and writing, 15 | Headings outrank item names · Labels describe the actual result · Status and progress understandable without color |
| Adaptation, 15 | Phone and desktop reading order agree · Text at 200% and longer translations remain readable · Empty, loading, offline and error states preserve task boundaries |
| Interaction and access, 20 | Keyboard focus visible and in order · Touch targets usable · Screen reader identifies sections and actions · Content readable in light, dark and increased contrast |

Require at least 18 verified checks per family. Block release for clipped essential text, inaccessible actions, focus behind navigation, lost work, misleading privacy or progress, or unintended page scrolling at any size. Confirm comprehension with students and teachers using real tasks. Ask them to point to their next action and explain what is private before they click.

## Review record

The local checks cover the signed-in Student and Teacher experiences. Connect app editors, sign-in, marketing and other roles are outside this review.

- At 1280 px, the measured Home gap changed from about 38 px between groups and 24 px inside the subject group to 48 px and 16 px. The first feature follows Home by 24 px.
- At browser viewport settings of 320, 375, 390, 600, 768, 1024, 1280 and 1440 px, the populated Home screens were checked for section gaps, action alignment, overflow and the switch between stacked and parallel groups.
- Browser checks included following All subjects into Learn, opening Physics, expanding and collapsing teaching subjects, opening All drafts, and inspecting populated classes and an assignment in each role. Other page families were sampled or reviewed in source. This table defines the acceptance criteria for the whole product.
- After anchoring the scrollable surface, the Teacher classroom had zero extra document height at 320, 375, 768 and 1280 px. The curriculum library had zero extra document height at 320, 390, 768, 1280 and 1440 px. Both retained their own vertical scrolling.
- Repeat the geometry checks in [the spacing QA script](../../../frontend/scripts/qa-product-spacing.mjs) with its isolated test data. Complete the remaining manual checks for keyboard and assistive technology, increased text sizes, translated layouts, appearance modes and recovery states before assigning a score.
