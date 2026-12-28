# Student & Teacher design loop: progress record

12 December 2026. Governing brief: `Visionary_Codex_Student_Teacher_Design_Prompt.md` (attached by the user; read directly, kept outside the repo).

## Loop method
For each page: open the resource in the app browser, read the rule, audit our live page with DOM/computed-style probes, apply the change in source, verify live, then run lint, typecheck, tests and the production build.

## Official resources opened in the app board and read
Full per-page reads (12 December 2026, app browser, real rendered pages):
- Google Skills (`skills.google`): learning-platform grammar — large statement H1, one supporting sentence, stat cards that pair a big number with a short claim, one CTA per section.
- Material 3 home (`m3.material.io`): M3 Expressive framing — vibrant color, intuitive motion, adaptive components, flexible typography, contrasting shapes; new toolbar, split button, expressive progress, button groups; motion physics and a 35-shape library.
- Material 3 Typography: 30-role type scale (15 baseline + 15 emphasized), style roles display/headline/title/body/label, variable fonts, Google Sans Flex article.
- Material 3 Color roles: 26 roles in six groups (primary, secondary, tertiary, error, surface, outline); scheme-level thinking.
- Google Classroom student guide (`support.google.com/edu/classroom/answer/9582544`): Home → Stream → Classwork → People; Due soon module; turn-in and feedback flows.
- Google Classroom homepage navigation (`answer/17231999`): role-personalized dashboard, Recently Due, Class insights, collapse-empty-module rule.
- Apple Classroom User Guide (`support.apple.com/.../cla6d39b9338`): class as the object; nearby/remote/hybrid session scope; Schoolwork pairing; the guide pages themselves model quiet Apple typography.
- Apple Classwork (Schoolwork) teacher guide welcome page: task-type entry points, assessment results and progress surfaces.
- Apple HIG overview + Typography + Layout + Buttons + Color + Materials + Accessibility: 17pt default/11pt minimum, avoid Light/Thin, reading order and alignment, grouping by space/container, 44pt hit regions, one or two prominent buttons per view, press states, consistent color meaning, light/dark/increased-contrast variants, Liquid Glass reserved for controls/navigation not content, intuitive-perceivable-adaptable accessibility triad, 200% text support.
- Apple Design (`developer.apple.com/design`): resources overview, SF Symbols, design videos.
- Apple Education initiative (`apple.com/education-initiative/`): editorial storytelling grammar — short declarative headings, single message per band.
- Apple AirPods (`apple.com/airpods`): product-page grammar — short benefit sentence per product, one price + one action, comparison table with explicit "unavailable" marks rather than empty cells.

Application decisions recorded in the matrix (`STUDENT_TEACHER_REFERENCE_MATRIX_2026-12-12.md`); the actionable takeaways already shipped into the product: one primary action per view, status as a sentence, type roles, quiet chrome, sentence-case buttons with verbs, honest unavailable states, 44px targets, 200% text support.

## Completed and live-verified
- Class hub (student + teacher): hero chips, assignment rows with chevrons and state dots, people rows with avatars, scrollable tabs.
- Teacher Prepare: hero with emblem, class-count chip.
- Teacher Learners: hero with emblem, learner-count chip, avatar identity cells in the table.
- Teacher Insights: metric icon tiles, class rows with avatars and chevron links.
- Typography audit fix: compact avatar initials 11px to 12px at weight 600 (HIG legibility floor).
- Layout audit: content column aligns at 88px / 890px across Insights, Learners and Student Progress.
- Component sweep (live-verified on 5197/5198):
  - Tabs: M3 primary tabs (48px row, 3px inset rounded indicator, scroll not wrap) for classroom tabs and legacy `.v-class-sections`.
  - Chips 32px/8px/13px/500; state chips 24px/8px/12px/500 with semantic dots; count badge 22px.
  - Buttons: 48px capsules; topbar controls, invite trigger, audio orb, bottom-nav items all capsule or 12px per role.
  - Snackbar: inverse surface, 12px radius, 500 title, 13px description, 44px close and action, bottom-end 16px; verified through the real toast store.
  - Account menu: 12px panel, 8px items, 48px rows; search dialog 24px.
  - Dialogs: 24px desktop / 20px compact; classroom dialog now wins the `.v-card` cascade.
  - Fields: 12px controls, 13px/500 wrapping labels; checkboxes 20px with brand accent and pointer cursor.
  - View switcher: 12px container, 8px segments, tonal selected segment at 500 (no 700).
  - Segmented steps: M3 segmented buttons, 48px, pill container.
  - Class-switch menu: stays inside a 320px viewport; radius/scale normalized across workspace CSS.
  - Side sheet scrim aligned to 40% black; progress bar pill grammar retained.
  - Radius scale consolidated to 8/12/20/24/999 across the five product stylesheets.

## Section pass: Student Home (live-verified)
The page is designed around one returning learner with a short window: the unfinished work is the first thing after the page title, class work outranks browsing, and statistics stay subordinate. Home now has a single owner in `workspace-premium.css`; the legacy geometry in `workspace.css` and the duplicate stat rules were removed instead of overridden.

- Type roles: page 40, hero 28/600, section 22/600, card title 17/600, row title 15/500, secondary 13.
- Radius roles: panel 20 (hero, stats, class hub, guide), tile/control 12 (subjects, actions, rows), pill 999.
- Hero: 20px panel, 24px copy padding, tonal intro surface with study photo, 28px balanced title, primary capsule at 48px, muted 15px detail.
- Section rhythm: 36px page gap, 24px module gap, 16px card padding, 12px inner padding. Legacy section border-top and the 1120px Home width are gone.
- Class hub: 20px panel, 44px tonal mark, 17/600 title, inset next-assignment row at 12px in the tonal tint.
- At a glance: one outlined 20px panel, 28/600 values, 13px labels, vertical dividers; stacks with horizontal dividers below 768.
- What next: white tiles with the seam border and a 36px tonal icon square, not grey blocks.
- Guide: a 20px panel with the 40px GuideMark on a tonal square; it is a banner, not a naked rule.
- Recent learning rows: 15/500 title, 13px secondary line, 56px rows, 12px hover surface.
- Fixed a real regression: `v-home-modules` lost `display: grid` when the legacy block was removed, so the two modules stayed stacked.
- Real-condition checks: 320/390/768/1024/1440 frames, no horizontal overflow, console clean, heading order intact, 44px+ targets, reduced-motion and forced-colors rules kept.

## Section pass: Student Learn / curriculum (live-verified)
Learn is one continuous subject journey: pick a saved place or a subject, then move through book → chapter → topic without losing the source's facts or the student's place. The root now leads with the saved place, then the subject library; node pages lead with the verified title and the action that matters there.

- Root: page H1 “Learn” with “Your curriculum, subject by subject.” The saved-place card comes first (bookmark mark, destination title, ancestor context, one primary Continue action). H2 “Your subjects” follows with verified aggregate context (CBSE · 3 subjects · 2026-27 · English) and 3-up 20px subject cards with covers, subject name, and book/chapter scale.
- Drill-down: breadcrumb root is a back control named “Subjects” with a chevron; long verified titles truncate visually but keep their full accessible name. Below 1200px the trail keeps root + parent + place; phones keep the parent only and let the H1 name the page.
- Node header: kind eyebrow (“Subject”, “Book”, “Chapter”, “Topic”), H1 verified title, and one factual line (provider, scale, source section) instead of repeating the selection. Long source titles step down in scale at 320–1440 so the next action stays in view.
- Chapter/topic rows: titles lead, compact outline-reference badges (`1.1`) replace prose references, circular chevrons give the destination cue, and a saved-topic chip stays quiet beneath the title. Topic rows no longer print “0 concepts”.
- Topic page: the tinted Study session card is the primary action after the title (one Open/Resume action with the saved position); teaching concepts follow, then the secondary “Official syllabus” panel, then the verified-source disclosure. Chapter pages place topics before the official document.
- States kept real: saved-place loading/reconnect/error, release-change notice, permission/404 states, preparing state, empty topic concepts, and save-place confirmation all remain server-bound. No local state was introduced.
- Layout: 320/390/768/1024/1440 audits, no horizontal overflow, no clipped rows, 44px breadcrumbs and 48px primary actions, one- and two-column subject grids. Breadcrumb wrap at 768/1024 and an 8px row overflow were found and fixed.
- Accessibility: heading order repaired (H1 → H2 → H3) and the continue title kept at 17px as a level-2 heading; Lighthouse Accessibility 1.0 and Best Practices 1.0 on Learn root, chapter and topic. The only remaining Lighthouse failure is the internal app's absent meta description.
- Existing design tests were updated to the new contract (the Continue action is now the card's real destination; release notice remains state-driven; focus ring covers h1/h2).

## Section pass: Student Learn / lesson workspace (live-verified)
The lesson is the place where the student actually studies, so it stops looking like a dashboard page and starts looking like a reading desk: one title, one ordered path, one reading stage, one primary submission.

- The lesson owns the page H1. `AccountLearning` suppresses the generic "Learn" H1 on the lesson route; the lesson title is the H1, split at the first `: ` into a headline plus muted deck when long (`splitLessonTitle`: length ≥ 64, colon ≥ 8, remainder ≥ 36), with the full text still inside the H1.
- Top row: quiet back link plus "Ask a doubt"; phase chip sits in the eyebrow with the "Lesson" label; trail follows as context, not navigation.
- Steps: a numbered, scrollable, one-row rail (1 Understand → 5 Review) with `aria-pressed`, `aria-controls`, auto-reveal of the selected step; labels use a child `.v-study-step-label` at 13px because the global product-typography rule forces `.v-button` to 15px `!important`.
- Reading stage: inset pane with "Step X of 5" eyebrow, H2 step title, then content. Voice status is a compact row. Source card is an H3 verified-source block; "Read official source" is secondary.
- Actions: "Save my place" is a footer utility; "Submit answer" is the only primary action. The duplicate "Ask about this lesson" footer entry point is removed for active published lessons. Build step description is suppressed when the build action is already shown.
- States: normal in-progress status paragraph removed; phase notes kept only for imported drafts, closed lessons, check passed, review suggested, or a failed assessment. H1 state/recovery panels cover stale/offline/conflict.
- Doubt view: heading order verified live (H1 lesson → H2 Ask a doubt → H2 Saved learning); question is auto-saved to the account when the tutor is offline, with an honest "You can save your question while the tutor is offline." sentence instead of a dead send button.
- Conflict recovery: the "This lesson changed on another device" notice now waits for the reconnect check to finish (`!rechecking`), so it no longer appears with disabled Load/Keep buttons while the app is still verifying. The recovery remains server-owned.
- Layout: 320/390/768/1024/1440 audits via same-origin frames; no horizontal overflow; rail stays one row and scrolls; step 5 auto-reveal verified. Header heights after title split: 337/253/203/217/220; H1 heights 167/135/86/99/103.
- Accessibility: Lighthouse on the lesson page: Accessibility 1.0, Best Practices 1.0, SEO 0.8 (only the internal app's absent meta description).
- Targeted tests `kan217-student-journey.test.mjs` + `personal-curriculum.test.mjs`: 30 pass; ESLint clean on changed frontend files.

## Section pass: Student Practice (live-verified)
Practice answers one question: what should I practise next? The due queue leads; the tracks list is the longer-term record. On an empty account the page explains itself once instead of repeating the same absence in two stacked panels.

- Empty state: one illustrated panel (H2 "No practice due", one sentence) with a compact two-step explainer (`1 Finish a lesson check` → `2 Practice returns when a review is due`) and one primary "Continue learning". The second duplicate empty tracks panel is suppressed on the Practice route (`emptyFallback="none"`), while the Progress page keeps its own empty state.
- Tracks rows: state is a compact sentence chip with a semantic dot (not started / in progress / needs review / completed) plus the round count or next review date; title leads at 15/500, chevron closes the row.
- The saved-session utility on Practice is titled "Recent learning" (matching its inner "Saved learning" heading) and stays in the secondary details.
- Tokens: 22px state chips at 8px radius, 12px meta type; step marks are 22px circles on the soft surface; the how-it-works strip uses `.v-practice-how`.
- Responsive: 320/390/768/1024/1440 frames; no page or main overflow at any width; two-column layout above 768 with 128px illustration, one-column below with 88px art.
- Accessibility: Lighthouse Accessibility 1.0, Best Practices 1.0; SEO 0.8 (only the internal app's absent meta description).
- ESLint clean on the changed files; student journey tests 14 pass.

## Section pass: Teacher invite / student join (live-verified)
The invite sheet now carries both halves of the class-code loop in one sheet: the teacher chooses a class, shares the 8-digit code, and approves the students waiting to join; the learner requests with the same code, sees a pending card, and gets the class with an Approved mark once the teacher adds them.

- Teacher sheet: person-plus masthead; the selected-class view names its leading action `Classes` (aria-label "Back to classes"), centers `Invite students`, and uses `Done` when no requests are waiting or `Add` when they are. The chooser rows carry emblem, class name, subject and join code; the selected class shows its giant 8-digit code, independent 48px eye toggle, helper copy and Copy class code footer.
- Header navigation: the selected class steps back to the chooser with `Classes`; the chooser uses plain `Cancel` to close; the create form uses `Back` (or `Cancel` when the sheet auto-opens for a teacher with no classes). Focus returns to the `Invite` trigger on close, to the active class row when stepping back, and to the create row after leaving the naming form.
- Pending requests only: the sheet shows `New join requests` with full names, tinted portraits with device badges and "Waiting for approval"; joined learners do not appear in the sheet and stay on the class Roster tab. The title is `Invite {count} student(s)` from the pending count when requests are waiting; with none waiting the primary header action becomes `Done` instead of a disabled `Add`.
- Main class roster: the Roster tab repeats the sheet's large portrait formula as 64px tinted circles with the learner device pinned to the lower-right, plus the device name in the row meta and a learner count in the panel header. The 40px generic avatar row was replaced, while review/removal actions remain on the row.
- Create a class: a first-class row at the end of the populated chooser (plus emblem, title and "Create a class to get its join code.") and a companion action under Copy class code in the selected-class sheet. It opens the inline naming form without leaving the page; creating selects the new class and focuses Copy class code, and Back returns to the create row. The auto-opened empty sheet uses `Cancel` for the same form. No duplicate class API or local class record was added.
- Student flow: entering the code opens "Request sent" with "Your teacher will add you to {class}." After Done, the class directory shows a `Pending classes` group with the class subject, teacher and a "Waiting for approval" capsule plus "Your teacher will add you when they review the request." The directory polls every 8 s, and only while a pending entry exists.
- Approval: `Add` approves the waiting requests through the existing server command, dispatches `visionary:classroom-changed`, closes the sheet and refreshes the class page. On the learner's next class refresh the pending card moves into `Your classes` with a session-local `Approved` chip, and the learner appears in the teacher Roster with a 1 learner count.
- Pending is server-owned: the learner `GET /classes` response carries a `pending` array (`state: 'pending'`, `requestedAt` and class metadata) from the join request. The client validates it and rejects pending entries in teacher responses; there is no client-only guess and no persistent "approved" status field. The `Approved` chip is presentation after a pending → active transition.
- Copy code: clipboard first, exact-code textarea fallback when the clipboard is denied, then a labelled selection fallback. The eye toggle exposes hide/show labels and `aria-pressed`.
- States kept real: loading, paused/reconnect, list/dialog errors, no classes, multiple pages, no pending requests, joined roster and same-named classes with distinct codes.
- Localization: every new string is in `classroomCopy.js` for en/hi/bn, including `Add`, `Adding…`, `Back`, `Approved`, `Pending classes` and the pending helper copy; duplicate `Add`/`Adding…` keys were removed.
- Live checks: direct class-detail sheet and chooser→class→Back→chooser→Back, focus restored to Invite; no Cancel in the teacher header; pending-only list before and after approval; pending card on the student side; approval moving the class into `Your classes` with the `Approved` chip, the learner into the Roster, and the approved class opening as the student; keyboard Tab from Copy to Create; console clean; the copy confirmation does not duplicate.
- Verification: lint and typecheck clean; production build passes (client + SSR); 998/1001 tests pass, with the three existing unrelated failures in `kan217-student-journey` (Learn surface copy) and `product-surface` (inventory coverage).

## Refinement pass: class switching and type hierarchy (15 December 2026, live-verified)
The teacher and learner sheets were re-audited in the running product against the Apple HIG role scale. The goal was less effort: name the way out, make class choice a task rather than a hidden option, and let a teacher create a class without leaving the sheet.

- Teacher back/choose: the selected-class header is `‹ Classes` (17/500, aria-label "Back to classes") / `Invite students` (17/600) / `Done` or `Add`. The chooser uses plain `Cancel`; the create form uses `‹ Back`, or `Cancel` when the sheet auto-opens for a teacher with no classes. Focus is restored to the active class row, create row, copy action or Invite trigger according to the step.
- Class chooser: rows are 64px with 44px emblems, 16/600 class names and 14/400 subject plus join code. The current class carries `aria-current="true"`, a tinted row and a 28px check. Selection updates the sheet in place and reopens that class's code and request state without page navigation.
- Create a class: a 64px first-class row below the chooser (plus emblem, `Create a class` 16/600 and a 14/400 descriptor), in addition to the selected-class footer companion. The naming form stays in the sheet; creation selects the new class and focuses Copy class code.
- Type hierarchy: selected class 24/600 (21 on phones), subject 16/400, empty-state title 20/600, empty copy 16/400, dialog title 17/600, header and footer controls 17/500, helper 13/400, join code 44/400. The class name uses a `div role="heading" aria-level="3"` instead of `h3`, so the product type layer can no longer force it to 16/500.
- Classes page: Back to classes and Switch class (with chevron and open-state flip) are 15/500 at 44–48px; cards are 18/600 with 14/400 subject and muted 12px created meta. The create/join entry is one column inside its sidebar, so its 20/600 heading no longer wraps at 111px.
- Student sheet: 19rem body with a 144px intro, 17/500 header and footer actions, 24px code input, 13/400 helper. Entering eight digits enables Join and the code reads as a code, not body copy.
- Live checks: selected Request Flow → Classes → chooser with Request Flow marked current → Physics — Class 10 → selected Physics; focus returned to the create row after Back and to Invite after Escape; the student sheet accepted eight digits and enabled Join; console clean; no horizontal page overflow and no dialog overflow at the wide desktop viewport (2000×1250). Narrow widths were checked by CSS inspection; the browser toolset has no viewport emulation.
- Verification: ESLint clean on WorkspaceInvite.jsx and AccountClassroom.jsx; typecheck clean; focused tests 39/39 pass (CSS contract, product primitives, class token/text ladders, classroom scope, invitation entry, class-list dedupe and ownership); production build passes (client + SSR).



```
npm run lint
npm run typecheck
node --test --test-reporter=tap
npm run build
npm run scope:audit:write   # after any source change, from visionary-app/
```
Last run (invite pass): lint and typecheck clean, 998/1001 tests pass (the three known unrelated student-journey and surface-inventory failures), build passes.

## Refinement pass: calm invite sheet and profile photos (16 December 2026, live-verified)
The teacher invite sheet was reading as a wall of text. This pass removed explanation instead of adding it, and gave a person one face that follows them from the account into every classroom surface.

- Selected-class sheet: the decorative person-plus masthead is gone only for `.v-invite-roster-section`; the class name is the identity. Class name 26/600, subject 15/400, roster padding 28/30/24. The chooser and create form keep the glyph and their previous geometry.
- Empty state: 48px icon in a quiet grey disc, `No new join requests` at 18/600 in `var(--v-muted)` (measured `rgb(104, 104, 109)`), no supporting paragraph, `.is-quiet` min-height 9.5rem. Whitespace carries the state; the measured empty block is 174 x 84.
- Code block: 44px code in `var(--v-text)` rather than muted; one helper line, `Students join with this code.`, at 13px. `Create a class` in the selected footer is secondary (15/500, 44px) so `Copy class code` stays primary.
- Mobile: class name 22px, empty title 17px, roster padding 22/22/20.
- Measured live: teacher Request Flow sheet 512 x 609 (down from 753), no overflow, console clean.
- Profile photo model: one bounded inline data URL (`photo_url`, max 16,000 chars, JPEG/PNG/WebP base64). The client crops the largest centred square at 256/224/192/160 and falls back through quality 0.82/0.70/0.58/0.46 until it fits; the source ceiling is 25 MB. No media bucket or signed URL was added.
- Profile editor: Apple ID grammar without the extra confirmation. A centred 116px portrait (104px under 40rem) carries a translucent `Edit` / `Add photo` pill; the name sits at 20/600 and the email at 15 directly beneath. There is no visible heading, paragraph or format note; the section label is screen-reader only. Choosing a photo crops, compresses and saves it in one gesture, so `Save photo` is gone. A failed save keeps the prepared preview and offers an inline `Try again`; removal stays deliberate - a quiet red `Remove photo`, then inline `Remove photo` + `Cancel`. Success and failure are inline `status`/`alert` lines. Validation copy: `Choose a JPG, PNG or WebP photo.`, `That photo is larger than 25 MB. Choose a smaller one.`, `That photo could not be prepared. Choose another photo.`
- One face everywhere: `AvatarFace` fills existing classroom avatar circles; `ProfileAvatar` is the self-contained account face. Initials remain the fallback. Wired into the topbar trigger and account menu, profile page, learner class hero (teacher photo), teacher roster, learner directory, invite roster/requests, pending join-request class cards (`row.teacherPhoto`), review queue, gradebook and the classwork submission header (`view.learnerPhoto`).
- Classroom propagation: `classrooms.teacher_photo` and `classroom_enrollments.learner_photo` are denormalised and refreshed when the person next accesses the class. Migration `20261215000081_classroom_profile_photos` is registered and was applied to the local realm; migration runner allowlist now includes 81.
- Live photo checks (final editor): choosing a 512px JPEG saved immediately - the 116px portrait and the 36px topbar trigger both switched to the new photo in the same gesture, with `Profile photo saved to your account.` as a `status` line. `Remove photo` revealed inline `Remove photo` + `Cancel`; Cancel restored the quiet action without deleting. A `.txt` file produced the `alert` line `Choose a JPG, PNG or WebP photo.` while the saved portrait and topbar stayed intact. The original gradient portrait was restored afterward. Earlier checks: teacher (3002) and Student Demo (3001) portraits saved, a 25 MB + 1 byte file alerted, removal fell back to initials, re-add persisted across reload. The student class hero displayed the teacher portrait; teacher roster, learner directory, review queue and gradebook displayed Student Demo's portrait. After restarting API 3002 on the migration allowlist, the Physics gradebook submission header rendered Student Demo's 22px learner portrait.
- A pending join-request portrait could not be exercised live: the demo learner's old Approval Demo enrollment is still active while its workspace id is stale, so the join is refused before a request exists. The request row uses the same `row.photo` source as the verified roster row. Pending class cards use `row.teacherPhoto`; no pending class exists in the realm, so that surface is covered by the contract test.
- Verification: ESLint clean; focused suite 53/53 pass (including the updated `profile-photo.test.mjs` contract, which now locks the auto-saving portrait control, the grey empty title, the pending-card teacher photo and the submission learner photo); production build passes (client + SSR); backend `nest build` passes after adding `photo: ''` to the three synthetic classroom actors.

## Remaining pages
Student: Ask conversation layout, Build project collection, Progress evidence.
Teacher: Growth, Library, gradebook, review queue, roster detail, assignment draft/published views.
Then: a final role-by-role browser pass at wide and narrow widths (narrow checked by CSS inspection; the browser toolset has no viewport emulation).

## Environment
Frontends: student `http://localhost:5197`, teacher `http://teacher.localhost:5198`. Backends 3001-3005. Review accounts are not recorded in the repository; use the already signed-in local session or supply `QA_EMAIL` and `QA_PASSWORD` at run time. Sources are uncommitted in the current worktree.

## Resume rule
Open this file, pick the first remaining page, and repeat the loop. Do not mark a page done without a live verification record.
