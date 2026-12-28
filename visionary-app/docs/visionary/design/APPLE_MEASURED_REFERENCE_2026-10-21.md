# Apple measured reference — 2026-10-21

Live measurements from `apple.com/apple-vision-pro/` and `apple.com/in/education-initiative/`.
Captured in-browser (CSSOM + computed styles), not from cached notes. Viewport ~1724×1172
(large), 1000×700 (medium sample), with responsive values verified from the shipped
stylesheets at Apple's three breakpoints (large ≥1069, medium 735–1068, small ≤734).

## 1. Type ladders

### Education Initiative — editorial ladder (weights @600 unless noted)

| Role | Large | Medium | Small | Tracking (L→S) |
| --- | --- | --- | --- | --- |
| hero-eyebrow | 56/56 | 40/40 | 32 (inferred) | -0.00028em → 0 |
| hero-headline | 140/140 | 96/96 | 64/64 | -0.0021em → -0.00058em |
| intro-copy | 28/32 | 24/28 | 21/25 | +0.007 → +0.011em |
| section-headline | 64/68 | 56/60 | 40/44 | -0.009 → 0em |
| headline | 48/52 | 40/44 | 32/36 | -0.003 → +0.004em |
| story-headline | 48/52 | 40/44 | 28/32 | -0.003 → +0.007em |
| story-card headline | — | 40/44 | 32/36 → 28/32 | +0.004em |
| label | 24/28 | 21/25 | — | +0.009 → +0.011em |
| tout | 19/23 | 19/23 | 19/23 | +0.012em |
| eyebrow-reduced | 21/25 | 21/25 | 19/23 | +0.011 → +0.012em |
| quote-copy | 28/32 | 28/32 | — | +0.007em |
| quote-caption | 17/21 | 17/21 | — | -0.022em @600 |
| body-reduced | 14/20 | 14/20 | 14/20 | -0.016em @400 |
| caption / figure-caption | 12/16 (600) | — | — | -0.01em |
| router-item-headline | 40/44 | 32/36 | 28/32 | 0 → +0.007em |

### Vision Pro — category ladder

| Role | Large | Medium | Small | Weight |
| --- | --- | --- | --- | --- |
| hero-tagline | 28/32 | 24/28 | 17/21 | 600 |
| foundation-headline | 48/52 | 40/44 | 28/32 | 600 → **700 phone** |
| section-eyebrow | 24/28 | 19/23 | 19/23 | **700** |
| section-headline | 80/84 | 64/68 | 40/44 | **700**, -0.015em |
| section-headline-design | 56/60 | 48/52 | 32/40 | 600 |
| section-headline-reduced | 32/36 | 24/28 | 21/25 | 700 |
| section-body | 21/29 | 17/21 | — | **600**, gray |
| router-headline | 56/60 | 32/36 | — | 600 |
| router-copy | 24/32 | 17/25 | — | 400 |
| highlight (feature title) | 24/32 | 19/23 | 21/25 | 600 |
| headline-elevated | 64/68 | 48/52 | 40/44 | 600 |
| stat numeral (strong) | 48/60 | — | — | 600 |

## 2. Colors (measured)

| Token | Value | Used for |
| --- | --- | --- |
| ink | `#1d1d1f` | headings, primary text, neutral button fill |
| secondary | `#86868b` | Vision Pro section body on dark+light; values copy |
| secondary-alt | `#6e6e73` | System fidelity context (education/tout family) |
| link | `#0066cc` | inline + tertiary text actions |
| commerce blue | `#0071e3` | `.button` fill (nav Buy); hover `#0077ed`, active `#006edb` |
| neutral button hover | `#272729` | `.button-neutral:hover` |
| secondary button | `#757579` | `.button-secondary` |
| alpha secondary | `rgba(0,0,0,0.08)` | `.button-secondary-alpha` (glass) |
| ground light | `#f5f5f7` | hero band, values cards, footer, story gallery |
| ground dark | `#000000` | theme-dark technology/values sections (white text) |
| footer text | `rgba(0,0,0,0.72)` | 12px footer links |
| footer hairline | `rgba(0,0,0,0.56)` border-top over `#f5f5f7` |

Almost **zero decorative accent** on content pages: headlines are pure ink; blue exists only
in links and commerce buttons. One gradient moment max, and only on dark scenes.

## 3. Buttons (exact anatomy, from Apple's shipped CSS)

| Tone | Fill | Text | Hover | Active |
| --- | --- | --- | --- | --- |
| `.button` (commerce) | `#0071e3` | white | `#0077ed` | `#006edb` |
| `.button-neutral` | `#1d1d1f` | white | `#272729` | `#18181a` |
| `.button-secondary` | `#757579` | white | `#79797d` | `#747478` |
| `.button-secondary-alpha` | `rgba(0,0,0,0.08)` | black | 0.07 | 0.09 |
| `.button-tertiary` | transparent | `#0066cc` | — | — |

Geometry: radius `980px`, page-pill size **44px height, padding 11px 21px**, text
**17px / 1.176 / -0.022em, weight 400** (Apple renders SF; for our Google Sans Flex we set
**500** on fills to keep presence — the single sanctioned divergence). Small variant
(nav): padding 7×15, 12px text.

## 4. Rhythm + chrome

- Global nav **44px**; local nav **52px**; both frosted.
- Content columns: **980px** statement column at large (gutter ≈ 364–89px grows with vw);
  **692px** editorial column at medium; 20px gutters on phones.
- Routers band: bg `#f5f5f7`, padding **146–160px top / 164px bottom**.
- Technology/values dark chapters: **180px** top padding; **140px** between adjacent dark chapters.
- Education hero → body gap; eyebrow→headline gap **13px** (L), **11px** (M), **14px** (S).
- Statement → copy gap: **48px** (L), **30px** (M), **28px** (S).
- Story gallery: **122px/130px** top/bottom on `#f5f5f7`, 120px trailing.

## 5. Page architecture pattern

1. **Quiet fixed chrome** — 44/52px, hairline only on scroll.
2. **Ceremonial hero** — wordmark/word lockup + 28/600 tagline + twin CTAs (tertiary + neutral).
3. **Category chapters** — 24px/700 eyebrow → 80px/700 statement → 21px/600 gray body → tiles.
4. **Cross-linked routers** — closing bands on `#f5f5f7` with 56px/600 headlines.
5. **Apple footer** — 12px link field, 5 columns, language select, legal caption band.

Sentence case everywhere. Every module ends with a door (link/CTA). No stacked card-ons-card;
seams are color changes, never stacked borders.

## December 11, 2026 verification and workspace mapping

Measured in the in-app browser with requested viewport widths of 1440, 1024 and 390 CSS px. The browser reported inner widths of 1441, 1025 and 391. Coordinates below are rounded. Apple Education’s document content widths were 1425, 1009 and 375. Material dimensions are published dp specifications. Each Classroom workflow below identifies its source.

### Measurements and interpretation

| Surface measured | Desktop | Tablet | Phone | Application in Visionary |
| --- | --- | --- | --- | --- |
| Apple Education global and local navigation heights | 44 / 52 px | 44 / 52 px | 48 / 48 px | Use a quiet public header and an accessible workspace header. Reserve height for account, workspace switcher and keyboard focus. |
| Apple Education educator section heading, size / line height | 64 / 68, weight 600, tracking −0.576 px | 56 / 60, weight 600, tracking −0.28 px | 40 / 44, weight 600, normal tracking | Confirms October’s editorial ladder. Apply its responsive hierarchy to public category introductions. Keep internal body and controls on the existing rem scale. |
| Educator heading x position and box width | 223 / 830 px | 159 / 500 px | 23 / 328 px | Center the reading column. The observed 23 px phone inset is specific to this section. |
| Supporting paragraph size / line height / width | 24 / 28 / 980 px | 21 / 25 / 520 px | 21 / 25 / 328 px | Use readable line lengths. Align explanatory text with its heading. |
| Education newsroom article box | 458 × 132 px | 316 × 132 px | 328 × 132 px | Flat article links have zero computed border radius and no shadow. Use grouped rows for related records. |
| Education gallery previous arrow | 36 × 36 px, 200 ms transition | same | same | The visible arrow can sit inside a larger hit area. Preserve focus and reduced-motion settings. The gallery uses editorial imagery and separate previous/next controls. |
| Google Classroom home title bar | 65 px high, 240 ms transition | same | same | Use stable navigation during class changes. Avoid a second site-wide navigation system inside Classroom. |
| Classroom home section title and subordinate heading | 22 / 28 at 400 and 16 / 24 at 500. Leading edges at 332 px | Same type, leading edges at 32 px | Same type, leading edges at 24 / 16 px | The navigation rail gives way at narrower widths. Keep assignment identity and the primary action visible. |
| Classroom welcome dialog | 732 × 572 px, 28 px corners, no shadow, #e9eef6 | same dimensions | 391 × 900 px, white, square corners | On small screens, give long forms their own scroll area and a reachable confirmation action. |
| Classroom welcome action | Approx. 108 × 40 px, 24 px inline padding, 20 px radius, 14 / 20 px text and 350 ms transition at the restored browser width | — | — | Keep Visionary’s control sizing and visible text labels. |

Apple Education’s global navigation used rgba(22,22,23,.8). Calculated contrast for its measured ink #1d1d1f on white is 16.83:1, and for #0066cc links on white it is 5.57:1. Classroom’s #1f1f1f ink on its #f8fafd title bar gives 15.76:1. Verify actual Visionary text, state and background pairs in both themes during each slice. [Apple Education](https://www.apple.com/in/education-initiative/) · [Google Classroom](https://classroom.google.com/)

Apple’s layout guidance puts important items toward the leading edge and top, uses alignment to convey relationships, supports larger text by stacking views and calls for testing across widths and locales. Public Apple photography, glyphs, copy and animation assets stay with their source. Visionary already has a product type scale of 1 rem for body, .875 rem for controls, .8125 rem for labels and .75 rem for metadata. [Apple HIG Layout](https://developer.apple.com/design/human-interface-guidelines/layout) · [Visionary workspace typography](../../../frontend/src/styles/workspace-typography.css)

Material 3 specifies 12 dp card corners, 16 dp horizontal padding, a maximum 8 dp gap between cards and start-aligned labels. It distinguishes elevated, filled and outlined surfaces, with hover, keyboard focus, pressed, dragged and disabled states. Use its separation of actions and states for interactive records. Group passive metadata on a single surface. [Material 3 Cards, specifications and measurements](https://m3.material.io/components/cards/specs)

Classroom opened its welcome dialog over the administrator home in the signed-in browser. Entry into a class required an account choice and consent to share contact information. The signed-out research request redirected to Google sign-in. Teacher and student class interiors, private rosters, gradebooks, and their empty/error states have **no direct pixel measurements** in this study. The following mappings use Google’s published workflows and Visionary’s observed states. No external class was created or joined.

### Screen-by-screen decisions proposed for approval

| Visionary screen | Reference pattern | Proposed treatment and reason |
| --- | --- | --- |
| Public Student, Teacher, Parent, Professional, Organization | Apple Education hierarchy, aligned stories and image-led navigation | **Adapt** to one role-specific task, one main link and restrained original imagery. Use Google Sans Flex. Keep public copy truthful about available content and services. |
| Student Home | Apple HIG leading-edge priority | **Adopt** a primary continuation with its real subject, specific assignment or next action. Secondary modules show confirmed subjects and counts. Explain a missing edition at the selected stage. |
| Learn, specific topic, Library and Explore | Apple reading column, HIG hierarchy | **Adapt** the hierarchy to subject → book → chapter → topic. Keep authoritative syllabus links, edition, saved position and the difference between an outline and a published lesson visible. |
| Practice and Progress | M3 stateful rows, HIG reading order | **Adapt** to a due item, a confirmed result and the next action. An empty queue offers the available lesson path. Show only checks and evidence actually saved. |
| Ask, including class-bound study | HIG focus and source context | **Adapt** to a readable transcript with a scoped draft composer. Distinguish saving a question, generating a reply, and voice availability using the actual service state. |
| Build, private release and shared portfolio | Apple’s readable content and discreet secondary actions | **Adapt** to saved revision, recipient or private release, and server-confirmed state. Keep view, run and share actions distinct. |
| Teacher Home, Prepare and Library | HIG next action, Classroom private draft then publish | **Adopt** a private lesson resume, source picker and explicit publish step. Show the version that reached learners. [Assignment authoring](https://support.google.com/edu/classroom/answer/6020265?hl=en) |
| Teacher Learners, Insights and Growth | HIG alignment, M3 differentiated states | **Adapt** roster and workload into scannable rows. Keep private professional development separate from student evidence. |
| Classroom class list, create and join | Classroom create flow and class code | **Adopt** class name, optional subject and an explicit create/join choice appropriate to the role. Keep current membership checks. [Create a class](https://support.google.com/edu/classroom/answer/6020273?hl=en) · [Invite students](https://support.google.com/edu/classroom/answer/6020282?hl=en) |
| Classroom overview and Classwork | Classroom distinguishes chronological announcements from assignments | **Adapt** published classwork and existing library links as the landing view. **Defer** a writable Stream, comments, scheduled posts, topic groups and multi-class publication pending a matching model. [Stream announcements](https://support.google.com/edu/classroom/answer/6020270?hl=en) · [Assignment authoring](https://support.google.com/edu/classroom/answer/6020265?hl=en) |
| Student assignment, private rehearsal, submission and returned work | Classroom Classwork → assignment → Your work → Turn in | **Adopt** one clear submission action with visible saved and returned states. Preserve Visionary’s private rehearsal, source version, feedback and revision history. Use the supported revision path for edits after return. [Student submission](https://support.google.com/edu/classroom/answer/6020285?hl=en) |
| Teacher review queue and Gradebook | Classroom grading, feedback, explicit return | **Adopt** assignment and status filters, an aligned score table and an explicit release action. Show private draft feedback only to the authorized teacher. On phone give the selected submission a readable detail view. [Grade and return](https://support.google.com/edu/classroom/answer/6020294?hl=en) |
| Classroom People and Library | Classroom invitation entry and role-aware People | **Adapt** the existing teacher roster, class code, active enrollment and published sources. **Defer** student-wide rosters, co-teacher invites and Drive attachments pending a product decision. [Invite students](https://support.google.com/edu/classroom/answer/6020282?hl=en) |
| Parent Home, Children, Reports and Connections | HIG contextual hierarchy | **Adopt** child, reporting dates, consent scope and expiry ahead of aggregate evidence. Place revocation and reconnect states next to the report. |
| Professional Career, Growth and employer workspace | Apple reading hierarchy, M3 states | **Adapt** goal → published track → evidence → shared revision. Keep a visible workspace name during switching and a recipient on every shared item. |
| Organization People, Cohorts, Curriculum and Library | HIG grouped controls, M3 state distinctions | **Adapt** to approved workspace, membership, source release and current assignment. Show the approval requirement before displaying administration controls. Use the same pattern for school, college, university, coaching and training contexts. |
| Organization Analytics, Audit, Updates and seats | HIG alignment, M3 interactive rows | **Adapt** to cohort filters, pinned period, source, audit events and seat-request receipts. Separate seat requests from payment completion. |
| Shared Home navigation, Settings, Profile, Support, Notifications, Privacy and Plans | HIG focus and consistent placement, M3 state feedback | **Adopt** scoped navigation, one result per command and recoverable errors next to the affected action. Offer the current supported next step when a provider is unavailable. |
| Login, Register, onboarding, verification, recovery and public information | HIG adaptive forms, role-appropriate next action | **Adapt** to a single task per step, with autofill, errors, focus and verified admission requirements preserved. Use simple document layouts for policy, help and contact. |

Apple’s Schoolwork teacher guide connects a class to its assignments and student progress. A teacher can prepare an assignment privately before sending it. In Visionary, the equivalent starting point depends on the teacher’s stored work. Home opens the pending submission when one exists. Prepare retains private drafts, and the class displays the published assignment version. Schoolwork supplied a workflow reference. The measurements above came from the product screens listed in the table. [Get started with Schoolwork](https://support.apple.com/en-in/guide/schoolwork-teacher/phxb5f8371c2/1/ios/1.0)

### Conflicts and proposed resolution

| Design decision | Resolution for this product |
| --- | --- |
| Editorial scale and whitespace versus dense Classroom lists | Apple leads reading views and page hierarchy. Use tighter rows for Gradebook and teacher queues, with generous control targets and a compact preference. |
| Apple’s flat sections versus Material filled, elevated and outlined cards | Use Visionary’s neutral surfaces and borders. Reserve elevation for overlays or selection where the hierarchy needs it. Apply M3’s interactive state distinctions. |
| Public galleries and photography versus task completion | Place approved original imagery on public category pages. Give working forms, student records and assessment tables the space they require. |
| Apple navigation and materials versus Classroom rail and tabs | Keep one Visionary shell. Use Classroom’s task grouping inside a class, with the existing route and query parameters. |
| Platform-specific icons, colors and typography | Retain Visionary’s brand, Google Sans and Google Sans Flex. Start with existing Lucide icons and text labels. Select final brand accents at the gate. |
| Gallery motion and Material state transitions versus uninterrupted editing | Use short feedback for successful actions, respect reduced motion and restore focus without moving the user’s caret while they type. |
| Classroom social and grading features versus Visionary’s scoped data | Prioritize assignment, roster, private study, revision and release records already in the database. Comments, co-teachers, unsubmit, schedules and grading exports need separate data and privacy decisions. |

### Order and approval

1. **Student** — Home, Learn and Library, Practice, Ask, Build, Progress, then the category entry page. Verify a real subject-to-topic-to-practice journey and a saved private project.
2. **Teacher** — Home, Prepare, Library, Learners, Insights, Growth, then the entry page. Verify a draft, published source, review and private growth record.
3. **Classroom** — Class list and entry, Classwork and Library, learner draft/rehearsal/submission, People, teacher review/return and Gradebook. Verify both sides and reload from an independent sign-in.
4. **Remaining categories** — Parent, Professional, Organization and its institution contexts, then shared account and public information pages. Review one category with the user before advancing.

For each approved slice, use the existing tokens and shared workspace and Classroom styles. Review at 1440, 1024 and 390 px and show before/after desktop and phone screenshots. Exercise keyboard focus, zoom/reflow, loading and error recovery, reduced motion, and server reads and writes. Run frontend lint, typecheck, tests, build and applicable design, navigation, font, motion and tap checks.

**Decisions requested:** retain the current colors and logo or supply approved replacements; choose photography, custom SVGs or no imagery; confirm Lucide; choose whether the new design qualifies both existing themes in this slice; choose comfortable default density or compact; confirm the proposed order and the treatment of Classroom patterns that lack data models. The Phase 2 approval requested in the brief starts the first redesign slice.
