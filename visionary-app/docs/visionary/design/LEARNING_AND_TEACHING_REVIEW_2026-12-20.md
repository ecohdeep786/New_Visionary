# Visionary · Learning and teaching review

20 December 2026 · Student and teacher web workspaces · Local implementation

**Release assessment — more work required.** Visionary now connects a selected chapter to an explanation, a question, Ask and a project idea on five topics. A teacher can prepare a lesson and present its questions without showing the private editor. These improvements address specific problems in the current build. The complete curriculum, personalisation, live services, accessibility and real-device experience still need evidence.

## What changed

### A student following a question

Open Physics → Current Electricity → Explore an example. Change the battery from 6 V to 9 V. The circuit shows the current rising from 2 A to 3 A through a 3 Ω resistor. Open Ask from the page or the main navigation. Use Back to example to recover the setting. Choose Try a question, select an answer and check it. A wrong answer suggests two readings to compare. The correct answer explains the relationship and offers a project.

| Screen | Problem observed | Implemented behavior |
| --- | --- | --- |
| Home, Learn and chapters | A generic cover did little to distinguish related physics topics. The selected row and the saved place could refer to different chapters. | The cover reflects the topic where a diagram is available. A separate save action keeps the learner in control. The official source remains directly available. |
| Reading and exploration | The syllabus was the main route forward even when a short demonstration could explain the idea. | Five activities cover superposition, Ohm’s law, parallel plates, the tangent to a parabola and a fair die. Each has a result in text, a diagram, controls, a question, a hint and an explanation. Unmatched titles retain their published reading options. |
| Ask | Opening Ask from Current Electricity could resume Electric Charges and Fields. A suggested starter could trigger an unsaved edit warning without any typing. | Resolve the selected chapter within the active workspace. A new chapter question does not reopen a prior conversation. The student can exclude the chapter. Only a question with content triggers the leave warning. |
| Practice and Progress | An empty due list offered no direct way to revisit a supported chapter. | If the account has a matching saved chapter and a confirmed empty practice queue, offer one optional question. Its answer is ungraded and stays out of progress, scores and practice scheduling. |
| Build | The transition from a solved question to a blank editor lost the practical task. | Preview an editable project title and brief. Create only on explicit action. In the matching new, empty project, Add to document inserts the brief and puts the cursor after it. A suggestion is temporary until inserted. Existing lessons, versions and document bodies remain untouched. |
| Classes and feedback | Students need their original assignment, history and returned feedback together. | Verified a reviewed assignment in its existing class and checked the layout of its history and feedback. No new submission or grading workflow was added. |

The five activities are original Visionary teaching material. They use an exact set of subject and title matches. Only the setting and question step travel in a return link. Answers, scores and free text stay out of it. Changing pages can reset an answer. The new activities do not create a saved learning session, certify mastery or attach a publisher source to a project.

### A teacher preparing for class

Open Prepare → Curriculum library → CBSE Class 10. Search for Agriculture. Select a topic, choose Plan a lesson and remove the topic. Its title remains editable. Open an existing lesson, choose Present and use the arrow keys or the on-screen buttons to move through the material. Escape or Finish restores the editor.

| Screen | Design and behavior | Boundary |
| --- | --- | --- |
| Home and Prepare | Recent draft rows fit their container. The cover determines the first column width. New lesson opens a focused title field. Longer local draft lists can be searched when all results are loaded. | Search is local to the loaded, unpaginated list. |
| Library and topic | The topic, cover and planning action come before detailed attribution. An imported title wraps on small devices. Removing its source keeps the form open. | The source, its edition and any review warning remain visible. Imported content needs curriculum review. |
| Lesson and assignment drafts | Private preview remains available. Present uses a separate, full-window view. Paragraphs and questions are displayed one at a time. A formatted assignment retains its list structure. | Present includes the title, authored instructions and question prompts. Structured solutions, marks, people and account controls are excluded. Teachers should review their own free text before projecting it. |
| Present | The physics example can be explored in the matching lesson. A large title, a slide counter and fixed navigation keep the current task clear. | Presentation is local to this browser. It does not publish, send, broadcast or save a slide deck. |
| Classes, Students and Insights | Checked class navigation, the submissions view, student directory and class overview. | Measurements are retained without identifiable learner screenshots. No invitations, class changes, scores or grades were sent. |
| Ask and Build | Both roles keep the same tools. The teacher account shows the available drafting controls and empty project state. | Live AI replies were unavailable. No generated teaching content was represented as a live response. |

## Comparison with the product vision

Basis in the live tree includes `docs/visionary/VISIONARY_MASTER_v2.2.md` parts B, G, H, J, K, Q and X, `roles/student.md`, `roles/teacher.md` and `CURRENT_PRODUCT_STATUS.md`. The role documents set acceptance criteria. The running build supplies evidence of current behavior. Dates and task counts in older status notes are historical.

| Product goal | Evidence in this review | Remaining work or evidence needed |
| --- | --- | --- |
| Choose a useful next task | Home surfaces current work and the learner’s subjects. The teacher sees an editable draft and classes. | Prove the reason for each priority using real goals, recent evidence, due dates and relevant changes. Test first use, returning users and school versus personal contexts. |
| Teach through interaction | A learner can change a variable, test a prediction, retry and apply the idea. | Cover more chapters with reviewed content and explicit objectives. Add or verify prior-knowledge checks, alternate explanations, remediation, reflection and interrupted-session recovery for each stage. |
| Ask without losing the learning goal | Desktop and mobile navigation returned to the chosen chapter and setting. The student can include or exclude the chapter. | Verify live answers, voice, evidence attribution, cancellation, failure recovery and language switching against enabled providers. A chapter reference alone does not send the diagram state or student answer to a model. |
| Keep meaningful learning evidence | Authoritative saved learning and actual due work remain separate from exploratory questions. | Connect durable attempts and the next review to objective-level evidence. Explain time periods, denominators, retention and uncertainty. Do not infer ability from an empty history. |
| Turn learning into work | An optional brief can start a project. The existing workspace has a canvas, files, milestones and versions. | Verify creation, save, resume across devices, source association, feedback and sharing with appropriate accounts. Confirm attached work remains available after revision and permission changes. |
| Prepare, teach and review | Topic selection, planning, preview, presentation, class access and returned work were inspected. | Verify end-to-end versioned publishing, accommodations, prerequisites, rubrics, due dates and audience changes with separate teacher and learner accounts. Test permission loss and interrupted writes. |
| Help a teacher act on evidence | Class summaries, directory, submissions and existing feedback are accessible on the tested accounts. | Verify objective-level filters and the route to a useful intervention with appropriately populated classes. Independently verify teacher growth and organisational permissions. |
| Adapt to device, language and learner | Phone controls, tablet layouts, wide layouts and selected dark appearances were exercised. Hindi and Bengali headings were checked in isolated components. | Review younger and competitive learner variants, bilingual teaching, long translations, larger text, RTL, reduced motion, keyboard-only use, VoiceOver, Safari and physical phones and tablets. |

## Design references and choices

The supplied SVG links Apple interface guidance and Google workflows through Visionary’s role goals, implementation and review. The Apple Store screenshots informed spacing around the main object and action. The Classroom examples informed restraint in empty states. Course covers identify a subject. Diagrams explain an idea. Neither belongs in every editor or assessment row.

- [Apple Design Resources](https://developer.apple.com/design/resources/), [Layout](https://developer.apple.com/design/human-interface-guidelines/layout) and [Typography](https://developer.apple.com/design/human-interface-guidelines/typography) informed the stacked phone view, wider side-by-side diagram and explanation, and line spacing. The web implementation retains Visionary’s own design system.
- [Apple guidance on sheets](https://developer.apple.com/design/human-interface-guidelines/sheets), [accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) and [generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai) informed preview dismissal, keyboard navigation, readable results and accurate service availability.
- [Apple Schoolwork](https://support.apple.com/guide/schoolwork-teacher/welcome/ios), [Google Classroom](https://support.google.com/edu/classroom/answer/6020273) and [Mobbin’s Gemini notebook flow](https://mobbin.com/flows/387cce92-c331-4d32-b3b5-8da75d5db4b7) informed the transition between source material, questions and work. The comparison also draws on the earlier Books, Gemini and Classroom review.
- Subject checks included OpenStax on [electric fields](https://openstax.org/books/university-physics-volume-2/pages/5-4-electric-field), [Ohm’s law](https://openstax.org/books/university-physics-volume-2/pages/9-4-ohms-law), [capacitors](https://openstax.org/books/university-physics-volume-2/pages/8-1-capacitors-and-capacitance) and [derivatives](https://openstax.org/books/calculus-volume-1/pages/3-1-defining-the-derivative). Independent curriculum and translation review remains open.

## Verification and limitations

**293 unique screen and viewport combinations across 64 states.** These include 162 student checks and 131 teacher checks. 261 used signed-in local workspaces and 32 used isolated UI components for the project idea, Hindi and Bengali. Repeated checks of the same screen and size count once. The gallery contains 265 current captures across 57 states and 18 earlier views. Earlier and current examples can differ in account content and scroll position.

| CSS viewport | Checks |
| --- | ---: |
| 320 × 740 | 60 |
| 390 × 844 | 64 |
| 768 × 1100 | 13 |
| 834 × 1100 | 64 |
| 844 × 390 | 2 |
| 1024 × 960 | 13 |
| 1440 × 960 | 64 |
| 1920 × 960 | 13 |

The final checks found no horizontal page overflow, flagged horizontal clipping on inspected elements or visibly unloaded images. These checks cannot establish perfect legibility, visual preference or accessibility. Only selected views were tested in landscape and dark appearance. The project idea was inserted in an isolated editor. The account tests ended before project creation, publication, submission or grade changes. No live service or hosted release was deployed.

Frontend lint, both TypeScript checks, 1,127 tests, the production build, the repository layout check and the product surface audit passed. Seven new tests cover matching, translated exercises, navigation, authorized context, link contents, presentation boundaries and project suggestions.

The repository inventory covers all roles and public pages. Its 1,996 control declarations include 1,841 classified as connected, 34 as previews, 58 as missing and 63 as intentionally unreleased. The 58 include 50 public-page controls and eight privacy or consent controls with deployment dependencies. These counts describe source classifications. They cannot measure design quality or certify a working service. Hosted verification remains open.

Implementation is in the running `codex/visionary-live-product` worktree based on `2480e8c48`, including its pre-existing local changes. The companion patch is relative to that worktree immediately before this pass. The separate development checkout did not receive a second copy of the application changes. Public landing screens were outside this pass.
