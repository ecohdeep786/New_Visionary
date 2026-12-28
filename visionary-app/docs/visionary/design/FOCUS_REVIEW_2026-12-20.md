# Visionary design review · 20 December 2026

The work focused on the four phone screens in the supplied comparison, then followed the surrounding tasks across the signed-in local product, the public site and isolated role components. The existing course artwork stays. Students can get to an example, ask a question and return to work with fewer competing choices. Teachers can explain the result, reveal an answer or present it without losing their position.

**Release status** — Local implementation and frontend checks passed. Hosted acceptance, full account journeys for the remaining three roles, physical devices and assistive technology are still open. Visual quality has no objective “100% Apple” score.

## What changed

| Area | Problem observed | Implemented change |
|---|---|---|
| Course chapters | The heading, provider, PDF page and actions competed with the demonstration. On tablets the chapter list squeezed the lesson. | Keep the cover, title and class together. Lead with the interactive diagram and Explore. Keep the source, board and PDF page under Official syllabus. The narrow layout gives the example the full column. Wider workspaces keep search and chapter navigation beside the lesson. |
| Ask | Context, calculation, privacy notices and starters displaced the field and repeated information. | Put the editable question first. Show chapter inclusion beside its name. Offer a preview on demand, attach a single reading and let the writer remove it without discarding their text. Show availability beside the action. Keep starters available when the question is blank. |
| Student examples | The effect of changing a value and checking an answer could be hard to locate. | Group the diagram, control and result. Keep the selected value visible in the equation and give a reason for the answer. Preserve the working state on return from Build. |
| Teaching | Too much instructional text appeared immediately. Closing the presentation reset the example. | Expand an explanation, prompt and answer separately. Provide a focused phone view and an image-and-controls layout on wider screens. Keep the selected value, disclosure state, keyboard focus and catalogue return point. |
| Build | The empty state and project ideas competed. Search tools filled space even with a single project. | Show a single creation action with a short description. Give each idea its own illustration and title. Offer filters on request for one project and keep them visible for a larger collection. Keep the lesson return link in the new project form. |
| Shared components | Closely stacked actions, inconsistent section gaps and unclear retry states made screens harder to scan. | Adjust section and action spacing, empty artwork, entry forms and public role wording. Group account errors and missing links around an explanation and one recovery action. Preserve retry behavior and request references. |
| Parent, professional and organization | The primary action touched the next link. Generic recommendations repeated the same idea. The career overview always reported an unavailable state. | Align everything to the page margin. Separate the main action from secondary links. Show the permission boundary on the parent home. Keep the details under What can I see? Separate Study time from Career overview. Name the team invitation task. Use a single Ask link. |

## Evidence and limits

The source inventory has **72 route declarations**. The dashboard layout and its index have the same path. Redirects and the catch-all count as declarations. A verified view means the stated local screen or redirect was observed. Partial means only part of the journey was available or tested. Blocked means the destination could not be inspected with the available account or record. These labels apply to the observed environments, with no inference about other roles or server permissions.

| Evidence | Coverage |
|---|---|
| Verified views | 48 route declarations, including read-only pages and redirects |
| Partial | 15 declarations, including account actions, onboarding recovery, practice, the Ask and Build handoffs, classroom and teaching workflows, plans and release entry |
| Blocked | 9 destinations covering child connections, family reports, people, career, a shared portfolio, organization curriculum, analytics, cohorts and audit |
| Student | 180 checks across 46 view states in a signed-in local workspace |
| Teacher | 157 checks across 44 view states in a signed-in local workspace |
| Public and account entry | 112 checks across 35 states with a separate local frontend and no active identity provider |
| Isolated components | 57 checks across 15 sample states. First use and returning home, six localized variants, two open disclosures and restricted access |
| Gallery | 300 current images in 72 selectable views plus 36 earlier images. The gallery uses a curated subset of the measurements. Sensitive profile, roster and feedback details are omitted. |

The source audit identified 2,029 control declarations. Its classifications are 1,856 connected, 52 preview, 58 missing and 63 intentionally unreleased. These are source classifications. A component can appear on several routes. The 51 operation records have separate classifications. Neither inventory proves hosted behavior. Full details are in the route and operation tables and in the generated product surface audit.

## Journey checks

- **Student.** Searched Mathematics for “Matri”, opened Matrices, viewed the syllabus information and scaling example, and confirmed the older chapter link redirects to the same lesson. Changed the circuit to 9 V across 3 Ω, observed 3 A, tried an incorrect answer, then chose the correct answer. Entered Build from the lesson and returned with the selection and answer preserved. Checked the example in Hindi and Bengali.
- **Ask.** Toggled chapter context, expanded the reading, attached and removed the calculation with a typed question, tested the leave warning and stayed on the page. Cancelled creation of a blank draft. No model reply was available in the session. Saving, retrying a real send and receiving a live reply remain unverified.
- **Teacher.** Opened teaching examples from Prepare, selected 9 V, opened the explanation and checked the answer disclosure. Presented the three slides and returned to the same value with the explanation open and focus back on Present. Opened a filtered example and returned to the matching tile. Verified empty search results. Opened an existing saved lesson and returned without making edits.
- **Classrooms.** Checked the class overview, assignments, library, calendar, submissions, grades, students and student feedback where available. Followed the teacher Connections fallback to Students. No invitations, publication, submissions or grading were performed.
- **Projects.** Compared the teacher empty library with a populated student library, search, no results, idea and blank project forms, a saved editor and preview. Stopped before writing a record or deploying a project.
- **Additional roles.** Rendered the actual home and continuation components with sample inputs and local navigation context. Checked permission details, career options and organization activity. The account shell, personal data, server permissions, editing and persistence for these roles were outside those isolated checks.

## Layout and accessibility

The viewport table keeps the final observation for each role, state and requested width, excluding earlier images. **506 unique checks across 140 states** span widths of 320, 360, 375, 390, 430, 768, 820, 844, 1024, 1280, 1440 and 1920 CSS pixels. Core examples used all 12 widths. Most other views used 390, 820 and 1440. Landscape used 844 × 390. Requested dimensions and the browser’s reported inner width are recorded separately where available. The latter sometimes differed by one pixel.

- No recorded page or main-region horizontal overflow or completed visible images with zero natural width. The element check flags a text control whose internal width exceeds its visible box by more than two pixels. It flagged **44 public checks across 13 pages**. Repeated patterns include expanded touch areas on links, trust-section items, carousel controls and FAQ content. These flags warrant visual review and do not by themselves prove clipping. No signed-in or isolated component checks raised this flag.
- A focused question with an attachment stayed visible in a 390 × 490 short viewport. The measured bottom of the composer was about 476 px. This simulates limited height. A physical on-screen keyboard may behave differently.
- Reviewed selected dark and reduced-motion views, input focus, keyboard dismissal and return focus, the native chapter checkbox, localized labels, numerical results and answer text. No screen-reader certification, full contrast audit, large text matrix, physical iOS or Android run or cross-browser sign-off was performed.
- The gallery opens on the supplied Matrices scenario. Use **Before** and **After** at 390, 820 or 1440 for the recorded comparison pairs. The samples use synthetic records. Content and scroll position may vary. Each capture is a viewport, not a full scroll transcript.

## Engineering verification

The final local run passed all 1,134 frontend tests, with zero failures or skips. Lint, both TypeScript checks, the client and server production build, layout verification and product surface verification passed. Added regression coverage for opt-in question context, text preservation, length accounting, retry identity, translations and explanations. Existing account and classroom permissions remain unchanged.

The application edits are in the running `codex/visionary-live-product` worktree at base `2480e8c48`, on top of the local changes already present there. The development checkout at `97051bf79` contains the review package. The incremental patch targets the pre-review working files including prior local work. No change was committed, pushed or deployed.

## References used

The supplied SVG, Apple Store comparisons and Classroom examples informed the amount of space around a decision. Apple’s [layout](https://developer.apple.com/design/human-interface-guidelines/layout), [disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls), [sheets](https://developer.apple.com/design/human-interface-guidelines/sheets) and [accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) guidance informed grouping, reflow, dismissal and control behavior.

The in-app Mobbin review covered [Apple Books](https://mobbin.com/screens/f4100da8-5edc-46ba-93bf-a68d2a541c02), [Google Classroom](https://mobbin.com/flows/10e0d914-2c54-477c-b16c-ecfafe62c5c7), [Gemini](https://mobbin.com/screens/bf2470dd-8854-4c62-a77d-f7608693ff0e) and [Brilliant](https://mobbin.com/screens/3b7ce1ce-dc9d-4b67-b4f2-b9071be6f81c). These references informed chapter selection, step-by-step choices, the question field and answer feedback respectively. The reference table includes related resources from earlier passes.
