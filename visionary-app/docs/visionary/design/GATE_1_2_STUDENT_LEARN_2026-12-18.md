# Gate 1.2 · Student Learn · 18 December 2026

## Decision and scope

**Passed for Learn, published outlines and saved reading.** [Gate 0](./GATE_0_SHARED_FOUNDATION_SHELL_2026-12-18.md) and [Student Home](./GATE_1_1_STUDENT_HOME_2026-12-18.md) precede this review under the [engineering specification](./VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md). The next section is 1.3 Lesson and session. This decision covers the current published scope only.

[Live Learn](http://student.localhost:5197/dashboard/learn) · [Live Class 12 Physics](http://student.localhost:5197/dashboard/learn?node=uk-ubse-class12-drive-pdfs-20261218-en%3Asubject%3Aphysics) · [357 visual comparisons](http://student.localhost:5197/artifacts/premium-gate-1-2-20261218/review.html) · [Verification](http://student.localhost:5197/artifacts/premium-gate-1-2-20261218/verification.json)

- The worktree is `visionary-live-product` on `codex/visionary-live-product`. Changes are local. The two product ports serve worktree code against the existing private development Cloud Run tag `worktree-v81` and shared staging database. Neither production nor the normal staging traffic target changed. ML stayed disabled.
- An authenticated adult test student selected Uttarakhand Board of School Education, Class 12, English and two interests. Learn listed 14 subjects. Mathematics and Physics appeared first with 10 and 14 chapters. The teacher on 5198 retained one active Physics class, one enrolled student and no assignments. Development accounts and administrative verification are described in Gate 0 and Student Home.
- The separate, repeatable local test realm provided CBSE Class 10 with 44 subjects, a 15-chapter Mathematics book, two topics in Real Numbers and four Social Science books. A disposable integration realm exercised two Class 9 boards, curriculum revisions, preparation and access control. No test identities, simulated responses or fallback content were added to either product listener.

## Reference basis and composition

The component reviews in Sections 8.12, 8.13 and 8.27 informed the outline, split view and path. Evidence in `frontend/artifacts/premium-gate-1-2-20261218/references/` includes the fresh full-page 390px and 1440px captures and extracted guidance for Outline views, Split views and Path controls. The specification's 8A layout, typography, imagery and color entries, Schoolwork and Classroom in 8B.1–2, and Google Classroom navigation and accessibility in 8B.24–25 informed grouping, target order and return focus. These are application decisions using Visionary typography and artwork.

The original sequence put a separate book decision between the student and every chapter. Expanding every book in the library would have made 44 subjects expensive to fetch and hard to scan. The chosen approach stays on the exact selected subject. If it contains a single published book, the student sees its chapters alongside the syllabus. A multi-book subject keeps the genuine book choice. On a chapter, a neighboring list appears only when there is room for both. The active chapter and server-saved reading place have independent signals.

## Sections 9.8 and 25 · Craft and subtraction

- One page title leads into saved reading or the collection. The generic subtitle and repeated shared publisher, single-book counts and identical PDF page references were removed. A distinct publisher remains on ambiguous subject titles. A shared citation appears once. Individual source sections and topic counts remain when meaningful.
- The Home illustrations carry into the subject index and selected subject. The compact 60px illustration sits 8px inside the 20px row radius with a 12px inner radius. A narrower enlarged-text container gives copy its own line. Self-hosted Google Sans Flex and Google Sans, 1.75px nonshrinking icons, tabular counts, restrained dividers, semantic colors, keyboard focus and the 180ms Apple easing token remain in the existing owners. Reduced motion removes transitions. The source disclosure remains native.
- The shared shell adds no search bar. No new service, route, stylesheet, role branch, local reading record or model call was introduced. A single book never becomes a guessed lesson. A missing topic list offers the verified source. Opening an official document is distinct from browsing to another chapter.

## Section 11 · Page contract

| Question | Rendered and service behavior |
| --- | --- |
| 1. Student need | Find my subjects and resume where I was reading. |
| 2. Primary object | The authenticated workspace's published selection and its server-owned place. |
| 3. Next action | Continue when confirmed, otherwise choose a subject. In the outline choose a chapter or a book. |
| 4. Context | Class or exam, board, year, language and scale orient the student. Full verification and edition details stay in the disclosure. |
| 5. Anchor | Home's subject figure, selected title and the current chapter marker carry identity. |
| 6. Destinations | Each row is one link. Book, chapter and saved node have distinct canonical targets. The selected row retains current-page semantics. |
| 7. Containers | The saved reading panel groups the title with Continue. Sections separate the outline, official document and optional verification. |
| 8. Authority | The existing personal curriculum overview, node, progress, preparation, start and chapter study-position reads supply the experience. A related book must match account, workspace, subject, book, medium, release ID, digest and selected chapter. |
| 9. Permissions | Existing owner checks and authenticated service boundaries remain. A foreign board or workspace does not expose an outline. |
| 10. Loading | Separate localized status text identifies curriculum, saved-place and chapter checks. |
| 11. Offline | Offline navigation pauses the new selection. Connectivity restores it. An isolated failed progress request leaves the confirmed curriculum available. |
| 12. Recovery | Try again refreshes the applicable read. Edition disagreement withholds the secondary list. Valid request references appear when supplied. |
| 13. Empty | No saved place means no Continue. Unpublished selections offer preparation. Empty concepts, topics and inaccessible selections have distinct treatment. |
| 14. Responsive order | One reading flow fits the smallest width. The chapter pane is conditional on 52rem of actual available space. |
| 15. Accessible interaction | Heading focus, a named breadcrumb, one H1, keyboard links and disclosure, current-page semantics, forced colors, non-color selection and status announcements were inspected. |
| 16. Languages | English, Hindi and Bengali controls surround the authentic source-language titles. Enlarged type wraps instead of cutting off the parent link. |
| 17. Navigation | Direct and through-book links reach the same node. Back returns to the initiating row, including after a deferred book read. The existing session, topic paging and history links are preserved. |
| 18. Return | The account's saved node survives reload. Browsing another chapter keeps that place. A newly published edition can retire it. |

## Evidence and separate rendered review

All paths below are relative to `frontend/artifacts/premium-gate-1-2-20261218/`.

- `before/` and `after/` match 340 captures by account, workspace, route, rendered title, state, language, appearance, text scale and image size. The four levels are subjects, subject, book and chapter. Samples use 320, 390, 768, 1024 and 1440px, both appearances, 100% and 200% root text, English, Hindi and Bengali. Additional bottom views and 720×450 reflow equivalents are included. The zoom script runs separately.
- `before-extra/` and `after-extra/` add 17 matched views using the preserved original sources for the baseline. They cover four books, the open citation, an interrupted progress read and successful retry, forced colors, final chapter selection, expanded index scroll and Back. `paired-results.json` records the measurements. The final light and dark minima among measured text pairs were 4.697 and 5.643 to one. The automated checks found zero undersized visible controls, heading count errors, out-of-bounds targets, icon defects and measured horizontal overflows across these 357 final samples.
- The first pass reduced core overflow flags from 85 to 25. A long breadcrumb was still ellipsized and the index's negative margin extended past the panel. The last review verified full titles, in-column focus spacing, legible subject figures, distinct selected and saved states and correct topic wrapping. The final list selected Probability after switching from a narrow chapter view. Back visibly restored keyboard focus to Probability. The four Social Science book counts were 5, 7, 5 and 5.
- In the app browser on 5197 the real student opened Physics, Electrostatic Potential and Capacitance, Nuclei and Ray Optics and Optical Instruments. Back returned to the same scrolled row. Continue reopened Electric Charges and Fields. The 14 chapters share the official page 10 reference. The selected chapter has no published topic rows. The full document action and the saved date were available. Full viewport inspection confirmed the expanded list after the secondary read. Some clipped browser captures showed a transient loading state. The exact-size comparisons use the isolated realm. The split was inspected on the real ports separately.

## Verification and limits

- The 86 focused tests passed. The earlier focused run recorded one failing assertion in the concurrently edited landing illustration test. The current worktree passed the repeat without modifying that illustration or weakening its assertions.
- Frontend `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` exited 0. The frontend suite passed 1,025 tests. Root `npm run check` exited 0 in 258.7 seconds and repeated all four frontend commands after the final stylesheet edit, including client and server builds.
- The final runs of `qa:navigation`, `qa:fonts`, `qa:design`, `qa:motion`, `qa:taps`, `qa:reduced-motion`, `qa:zoom`, `qa:i18n`, `qa:settings`, `qa:continuity`, `qa:route-sweep`, `qa:journeys` and `qa:role-e2e` exited 0. The five roles walked 59 routes with no reported page errors. The isolated test server timed out during one screenshot startup and two repeated login navigations. The screenshot run used a longer startup allowance. The two command retries waited for a ready server with their original timeouts. `verification.json` retains results and source digests.
- `npm run qa:curriculum` passed 49 checks, then 50 with the controlled mismatched-edition response and retry. Reports are in `frontend/artifacts/curriculum-integration/run-2026-12-18T09-36-37-332Z/` and `run-2026-12-18T09-43-23-690Z/`. Confirmed reads returned 200 for curriculum, nodes and progress. The separate local trace also recorded a pre-login identity 401 and a local migration status 404. Server rendering of the separate Learning Library logged a layout-effect warning. These are recorded for the relevant owners.
- Physical devices, manual assistive-technology speech, delivery to real email inboxes, third-party Google sign-in, ML and production traffic were outside this verification. [Cloud coverage](http://student.localhost:5197/artifacts/premium-gate-0-20261218/cloud.html) still has unmatched sources. This gate does not establish nationwide completion, full role acceptance or release readiness.
