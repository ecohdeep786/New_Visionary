# Student and teacher workspaces

20 December 2026 · Local review of Visionary

## What changed

- **Home and Learn** give the most recent item room for its cover, name and one next action. Class and board information sits apart from the subject heading. The existing course art stays in the product.
- **Courses** show the book beside the chapters on wider screens. A compact header on phones leaves space for search and the first rows. Continue uses the saved subject and book IDs and still works when filtering hides the saved row. The chapter screen links to the official syllabus. That link opens the source document. It does not add full textbook lessons.
- **Ask** keeps a lesson or assignment next to the question. Conversation management is available under Conversation options. History distinguishes curriculum and classwork, and includes the time when the same title appears twice in a day.
- **Build** gives a single project a clear Open project action. The editor keeps writing, preview, project files, milestones and versions reachable. On short landscape screens the tools scroll with the page so that they leave room for editing.
- **Teaching** uses a shared preview layout for lessons and assignments. Wider screens pair a small cover and title with the instructions. Phones use a single scrollable sheet. Assignment controls fit narrow screens, the close button stays visible, and teachers can inspect content before sharing it.
- **Progress and review** retain numbers next to visual indicators. Each ratio uses the available counts. The interface omits a ring if there is no meaningful total.

## Design decisions

The supplied SVG and the three supplied Apple web frames guided spacing and hierarchy. [Apple’s saved list](https://mobbin.com/screens/273d82c8-6a25-4166-a99b-3ad43940e19a) informed the more open project presentation. The [availability](https://mobbin.com/screens/0ff8a03e-b429-4d36-a85c-6b475f6c8a99) and [delivery](https://mobbin.com/screens/853dc197-499f-4429-84ef-7bb32a7d2786) sheets informed the previews.

I checked [Apple Books chapter navigation](https://mobbin.com/flows/f0ac329b-9d7f-4293-971b-ea8247b26bf2), [Gemini for iOS](https://mobbin.com/flows/b7b89424-b9a4-46ba-b86b-b7aa01d77fa6), [Canvas on the web](https://mobbin.com/flows/3eef5095-19d6-46aa-b220-8c6cfa078397) and [Classroom review](https://mobbin.com/flows/2621ca40-f612-4a09-8874-67df1d4e1ea8) in Mobbin. The references guided navigation and task order. The course diagrams are part of Visionary.

Apple’s guidance on [layout](https://developer.apple.com/design/human-interface-guidelines/layout), [split views](https://developer.apple.com/design/human-interface-guidelines/split-views), [sheets](https://developer.apple.com/design/human-interface-guidelines/sheets) and [accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) informed the responsive behavior. [Apple’s teaching tools](https://www.apple.com/education/k12/teaching-tools/) and [Google Classroom assignment guidance](https://support.google.com/edu/classroom/answer/6020273) informed how preparation, preview and review stay separate.

## Evidence

The local in-app browser review covered every primary navigation destination visible to the two signed-in accounts and selected secondary states. Examples included the 14-chapter Physics syllabus, Calculus, a saved question about charges, the Electric field lines project, the Superposition of electric fields lesson and the Electric fields at the midpoint assignment.

| Workspace | Views and states | Viewport checks | Views in gallery | Before and after pairs |
| --- | ---: | ---: | ---: | ---: |
| Student | 49 | 210 | 28 | 21 |
| Teacher | 50 | 214 | 24 | 18 |
| Total | 99 | 424 | 52 | 39 |

A check is one combination of workspace, view or state, and requested CSS viewport. A repeated measurement replaces the earlier one. The count includes dark mode, search, previews, dialogs, landscape and model simulations. The 99 states include variants of the same page. The gallery contains 237 current screenshots and 39 earlier captures. It omits account details, lists of learners and individual scores.

- Phone widths were 320 and 390 pixels. Tablet widths were 768, 834 and 1024 pixels. Desktop widths were 1440 and 1920 pixels. Selected views were also checked at 844 × 390. The main flows received the widest coverage. The matrix records each actual combination.
- Final measurements found no page or main-content horizontal overflow, no flagged clipping in the measured headings, paragraphs, labels, links, buttons and containers, and no unloaded visible images. The check excludes intentional internal scrolling and allows two pixels of rounding on individual elements. A long single-line input can still scroll horizontally.
- 405 checks used signed-in local workspaces. The remaining 19 used an isolated test environment with simulated model output. Lesson and assignment drafts, the library, project files and history used existing content where available. Missing data remained visible as empty states. A temporary title was entered and cancelled to check assignment creation. No real invitation, publication or grade change was made.
- Frontend lint, type checking, 1,120 tests and the production build passed. The repository layout check and the product surface inventory check passed. Regression cases cover saved-book matching and topic illustrations.

## Release limits

This was a local browser review in the worktree serving the product on branch `codex/visionary-live-product`. The primary checkout was left alone. The companion patch contains this pass against the existing worktree, including the regenerated inventory files. Earlier local work is a prerequisite.

The signed-in accounts could save drafts but had model replies disabled. The simulation exercises response presentation and project tools only. It cannot verify the live provider. Device sizes were emulated in the in-app browser. Physical iPhone and iPad testing, Safari and assistive technology checks, hosted verification, and actions requiring real collaborators remain open. The repository-wide inventory also records missing service integrations. No release was deployed.
