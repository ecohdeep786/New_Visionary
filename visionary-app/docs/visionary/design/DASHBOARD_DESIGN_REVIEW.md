# Dashboard design review

This local review covers the signed-in workspace and associated Home, lesson and app components. It records design decisions and verification limits. Hosted release acceptance remains separate.

## Follow-up review of density and interaction

This follow-up covers 24 surfaces. Its decisions take precedence over the initial inventory where the same page appears in both. Learn, the interactive 3D teaching stage and Calendar remain design references.

**One destination per item** — A chapter or assignment is the link. Use the title and illustration to identify it. Give distinct actions, such as marking an event as read, their own target.

**Prioritize what changed** — Keep due work, active sessions, error recovery and permissions visible. Group earlier events and ended sessions. Hide progress indicators when there is no underlying measure.

**Preserve hierarchy** — Use the existing page title scale, 20 px section headings in account and progress views, 16–17 px list titles, and quieter dates. Keep lesson titles prominent. Let long names wrap.

**Adapt to the available space** — Give the 3D lesson room to teach. Fit Home search in a single bar on narrow layouts. Use a shared list for settings, an assignment group for notifications and responsive rows for a roster.

**Preserve orientation** — Keep the class, route, read state and saved place attached to the right item. Return keyboard focus after leaving compact search. Keep the full assignment name accessible from every earlier event.

### Screen decisions

| Surface | Decision | Design and interaction | Verification |
| --- | --- | --- | --- |
| Student Home | Refine | The saved lesson stays first. On phones, one search button replaces the second toolbar. At 390 px all four subjects and the feedback count now fit below the lesson. Full chapter counts remain in Learn. | Signed in + sample data |
| Notifications | Rework | Eleven consecutive changes to one assignment filled the inbox. One title now leads to the latest event, with earlier updates directly below it. Each event keeps its own destination, time and read control. | Signed in + sample data |
| Progress | Refine | The top panel repeated the chapter and its action. It now summarizes confirmed counts. Each saved reading has one link, with Continue learning on the current chapter. The same two readings now fit on screen together. | Signed in |
| Search | Refine | Phone and tablet search expands into the top bar. Escape and the back button return focus to Search. Desktop keeps the full field, and the slash shortcut still works. | Signed in + sample data |
| Class detail | Keep | The class banner, assignment tabs and short review rows already give the student a clear destination and status. This was the reference for organizing updates without repeating the assignment name. | Signed in |
| Personalization | Rework | Four preferences share one list. The current and other active sessions stay visible. Nineteen ended sessions in the signed-in example now sit under Previous sessions. | Signed in + sample data |
| Privacy | Refine | Sharing boundaries, consents and account controls stay visible. Detailed data uses open on request. Keeping approved policy wording in English avoids changing its meaning. | Signed in + sample data |
| Plans and usage | Refine | Shorter headings separate the active plan from payment availability. Plan selection now uses the existing error state. No payment was attempted. | Signed in + sample data |
| Support | Refine | Shorter introductory copy keeps support choices and the next action visible. The existing reporting and consent options remain. | Sample data |
| Teacher preparation | Refine | An empty draft shelf repeated the message below the title field. First use now keeps the draft action and its privacy note together. Saved drafts still have their own list. | Sample data |
| Career | Refine | An empty list led to a second copy of the new-goal action. First use now opens the form. The list returns when the professional has saved goals. | Sample data |
| Children | Refine | The consent explanation appeared twice. One notice and Manage sharing remain. Verified status and shared reports remain available with an active connection. | Sample data |
| People | Rework | On the original phone layout long names pushed member roles and join dates past the right edge. Each narrow row now keeps member, role, date and permitted actions together. | Sample data |
| Files | Rework | Phone rows left as little as four letters for the file name. Previews now sit above two-line names, with separate menu and selection controls. | Sample data |
| Chat | Rework | Meeting times overlapped the next row. Each meeting now has room for both lines, and compact dates leave more space for names. | Sample data |
| Projects | Rework | A project with zero milestones could show an empty progress bar and On track. Progress and health now appear only when there are milestones. | Sample data |
| Forms | Refine | Saved forms now show a single name. Only shared forms carry the people icon. Date labels respect the available space. | Sample data |
| Documents | Refine | Short localized dates leave more room for saved titles and sharing status. The complete timestamp remains in the accessible label and desktop tooltip. | Sample data |
| Sheets | Refine | Short localized dates leave more room for saved titles and sharing status. The complete timestamp remains in the accessible label and desktop tooltip. | Sample data |
| Canvas | Refine | Short localized dates leave more room for saved titles and sharing status. The complete timestamp remains in the accessible label and desktop tooltip. | Sample data |
| Slides | Refine | Short localized dates leave more room for saved titles and sharing status. The complete timestamp remains in the accessible label and desktop tooltip. | Sample data |
| Meetings | Keep | The full week and in-flow reminders remain legible with a populated schedule. | Sample data |
| Tasks | Keep | The task name, completion control and star remain distinct. Completed work opens on request. | Sample data |
| Notes | Keep | Quick capture and pinned work remain easy to reach on a phone. | Sample data |

### Implementation notes

- [HomeWorkspace](../../../frontend/src/components/dashboard/HomeWorkspace.jsx) mounts one search field. The narrow layout uses a launch control in the Home heading. Escape and Back return to the same control. A compact toolbar still needs space for the focus ring at 200% text size.

- [AccountNotificationInbox](../../../frontend/src/components/dashboard/AccountNotificationInbox.jsx) groups adjacent events only when workspace, class and assignment destination, displayed names and UTC day match. A group never crosses the server page boundary. Each submission retains the original destination and read action. The [inbox styles](../../../frontend/src/components/dashboard/notification-center.css) replace older role-specific overrides.

- [ProgressStory](../../../frontend/src/components/dashboard/ProgressStory.jsx) owns the confirmed metrics. [ConnectedLearningHistory](../../../frontend/src/components/dashboard/ConnectedLearningHistory.jsx) owns the reading actions. The current chapter appears as one link.

- [WorkspaceSettingsPage](../../../frontend/src/components/dashboard/WorkspaceSettingsPage.jsx) groups the four preferences. [AccountPrivacy](../../../frontend/src/components/dashboard/AccountPrivacy.jsx) preserves the approved policy copy. Detailed data uses are available on demand.

### Follow-up verification

**Signed-in walkthrough** — Student Home, compact and desktop search, an active class, Progress, Notifications, Personalization, Privacy and Plans. I checked 320, 390, 820 and 1,366 px layouts, expanded earlier events by keyboard and verified focus return. The review left all real notification read states unchanged.

**Sample records** — Thirteen student Home layouts and ten additional search and inbox cases included long names, first use, stale and empty data, Hindi, Bengali, keyboard navigation and 200% root text size for two English cases. A simulated inbox exercised filters, individual reads, mark all and opening the assignment.

**Roles and apps** — Isolated checks included 32 role layouts and 40 app interaction and language checks. Settings, policy disclosure, previous sessions, deletion cancellation and plan review used sample accounts. The workspace app comparisons show the content pane.

**Engineering** — All 728 tests in 95 selected files passed. Source lint, both type checks, client and server builds and a 281-chunk production graph check passed. The initial CSS regression assumed the old stacked search bar. Its replacement checks the compact layout and zoom behavior.

**Limits** — This is a local implementation. The signed-in walkthrough used Student. Other roles and write interactions used isolated sample data. Real account changes, payments, calls, uploads and messages were excluded. Public pages, detailed editors, every permission and language combination, and screen-reader testing remain outside this pass.

## Initial review

The following inventory records the starting decisions and scope of the earlier review.

## Starting points

The existing 3D lesson provides the reference for navigation, working space and playback controls. Learn supplies the cover illustrations and subject library. Calendar supplies the date grid and relationship between the selected day and its events. Sheets contributes keyboard selection and search clearing. Documents and Slides show how to identify saved work through recognizable previews.

A returning student can identify the current chapter and resume it with one action. Before choosing a different subject, they can see what is due. The four expandable groups keep less urgent activity nearby. The equivalent first task depends on the role, including reviewing a submission, continuing a goal, opening a report or returning to a workspace draft.

## Shared rules

### Typography

Use Visionary’s page title at 32 px or 28 px on small screens, 20 px section headings, 16 px text and inputs, 14 px controls and 13 px secondary labels. The saved chapter is the task title and scales from 24 to 40 px. Hindi and Bengali keep natural tracking and extra line height.

### Layout

Align the heading, main task and supporting sections to the same inset. Leave more space between groups than within one. Use the available pane for lessons, calendars and workspaces. Change columns when the content needs room. Keep deadlines ahead of subjects on Home.

### Surfaces

Reserve a soft fill for the current task. Use the shared 20–28 px feature radius and a low-contrast divider between related rows. Keep the background quiet. Give menus and dialogs enough separation to show which surface accepts input.

### Controls

Give the next task one clearly labeled primary action. A lesson preview is a single native link with a focus outline around the whole area. Keep filters close to results, preserve the selected view and return focus to the trigger after dismissing a dialog.

### Illustration and 3D

Use the chapter’s own model and saved step only after the account, workspace, edition and chapter match. Keep the cover available during loading and when a scene cannot render. Reserve rotation, inspection and playback for the lesson. Keep recognizable covers, class banners and file previews.

### Navigation and Live

Give Student and Teacher a compact labeled rail with all secondary tools under More. Keep the mobile bottom bar and the independent lesson rail setting. Preserve the selected category, saved destination and focus on navigation. Keep Live in the existing header position with an explicit voice action and visible microphone state.

### Feedback

Keep loading, genuinely empty results and failed reads distinct. Surface errors and pending approvals without an extra click. A completed assignment leaves the due list. Count only released, non-excused feedback. Display confirmed study measures with their time period and keep explanations available.

## Where changes belong

- [Workspace typography](../../../frontend/src/styles/workspace-typography.css) and [spacing](../../../frontend/src/styles/product-spacing.css) set the base scale. [Workspace layout](../../../frontend/src/styles/workspace-layout.css) supplies the shared feature radius and divider. Keep app-specific spacing inside the app when a grid or editor needs the room.

- [ConnectedWorkspaceLayout](../../../frontend/src/components/dashboard/ConnectedWorkspaceLayout.jsx) owns rail state, access to More and navigation focus. The lesson retains its own expansion preference.

- [LessonFeature](../../../frontend/src/components/dashboard/LessonFeature.jsx) and [its styles](../../../frontend/src/components/dashboard/lesson-feature.css) own the preview, single native link and focus area. [StudentHome](../../../frontend/src/components/student/StudentHome.jsx) verifies the saved reading and scene. [ConnectedPracticeQueue](../../../frontend/src/components/dashboard/ConnectedPracticeQueue.jsx) chooses a practice action.

- [HomeCollection](../../../frontend/src/components/dashboard/HomeCollection.jsx) owns disclosure markup. The calling section decides whether a problem requires opening and what counts as released feedback.

- [AccountRoleHome](../../../frontend/src/components/dashboard/AccountRoleHome.jsx), [ConnectedTeacherHome](../../../frontend/src/components/dashboard/ConnectedTeacherHome.jsx) and [role styles](../../../frontend/src/components/dashboard/role-home.css) own the role-specific continuation and first-use states.

- [WorkspaceAppsShared](../../../frontend/src/components/dashboard/WorkspaceAppsShared.jsx) keeps starter and library controls consistent. [Calendar](../../../frontend/src/pages/dashboard/WorkspaceCalendar.jsx) owns dates, day selection, events and its separate agenda. The month grid and 3D stage intentionally occupy more width than a reading form.

## Decisions by surface

Keep retains an existing pattern. Refine adjusts a control or layout. Rework changes hierarchy, navigation or interaction. Coverage refers to the evidence for each decision. Sample data uses actual components in isolated browser renders.

### Student

| Screen or control | Decision | Reason | Coverage |
| --- | --- | --- | --- |
| Student Home | Rework | The saved chapter competed with the subject gallery and a long feed. The lesson now leads with one Continue action, the subject and the saved step. Due work stays visible. Compact subject links keep the full library within reach. | Signed in + sample data |
| Learn library | Keep | The subject artwork, chapter counts and search already make browsing easy. Keep the library grid and its saved reading treatment. The surrounding navigation now uses the same compact rail as the lesson. | Signed in |
| 3D lesson | Keep | The model, step controls, captions and transcript have distinct places. This is the reference for giving the teaching content room. Continue reopened the capacitor model at step 1 of 5. | Signed in |
| Practice | Refine | A small cover left the suggested question disconnected from its lesson. The matching model now introduces Try a question. The response workspace stays focused on the question. An unavailable saved place still allows recovery. | Signed in |
| Classes | Rework | An empty deadline column occupied the best space and pushed active classes into a single narrow list. Classes now span the wider side, with a compact deadline column. Phones put time-sensitive work first. | Signed in |
| Progress | Refine | Two headings described the same week and two actions competed. One overview separates saved readings, weekly checks and ready practice. Continue returns to a saved chapter when applicable. Explanations stay available under How to read progress. | Signed in |
| Ask | Keep | The model stays beside the question so a learner can refer to what they see. The input and lesson controls keep separate jobs. | Signed in |
| Build | Keep | One prompt starts the project and examples remain secondary. Preserve the space for the working preview after creation. | Signed in |
| Connections | Keep | The unavailable state explains the sharing restriction and points to help. It does not suggest that a private report has been shared. | Signed in |

### Shared controls

| Screen or control | Decision | Reason | Coverage |
| --- | --- | --- | --- |
| Home sections | Rework | Long lists made the next activity hard to find. Feedback, classes, recent learning and updates now open individually. Counts remain visible and problems open the affected section automatically. | Signed in + sample data |
| Navigation | Refine | The full directory took room from daily work. Student and Teacher now start on the labeled lesson rail. More reveals the complete directory including Question drafts. Expanding it moves focus to newly available tools. Other roles retain the directory. | Signed in |
| Lesson preview | Refine | The same feature now serves two different actions. Continue resumes a saved lesson and Try a question starts practice. A single focus target covers the feature. An ordinary reading or unavailable renderer keeps its original cover. | Signed in + sample data |
| Workspace search | Keep | The existing search ranks results by context and retains a visible active row for keyboard use. Physics returned class, subject and saved chapter destinations. Escape dismissed the list. | Signed in |
| Live | Keep | The compact control beside the date on desktop and in the phone header stays available without competing with Continue. Opening the panel leaves the lesson in place and shows voice and text choices. | Signed in |
| Account destinations | Keep | The same navigation reaches preferences, privacy and plan information. The reviewed pages fit the viewport with the compact rail. This check covered navigation and width only. | Signed in · layout only |

### Other roles

| Screen or control | Decision | Reason | Coverage |
| --- | --- | --- | --- |
| Teacher Home | Rework | Pending submissions competed with a generic preparation prompt. One review total now leads when a queue exists. Each class keeps its own count. When there is no queue, the dashboard can surface a saved draft or a first class. | Signed in + sample data |
| Teacher preparation | Keep | Private drafts and illustrated examples are distinct. An expanded subject list and direct draft links preserve teaching context. | Signed in + sample data |
| Teaching insights | Keep | A compact summary and class-by-class links already support quick review. The cleared queue has its own message. | Signed in |
| Students and teacher classes | Keep | The directory keeps roster and classroom destinations distinct. The signed-in check covered entry and navigation, including the opening state of Classes. Individual records and submissions remain unverified. | Signed in · entry only |
| Professional Home | Refine | Career context sat too far from the active goal and could repeat the same link. Wide layouts now place supporting information beside the goal. Phones put it below the main action. | Sample data |
| Career | Keep | Saved goals, the privacy note and a new goal follow a clear order. Required fields stay visible with a disabled submit control until the form is ready. | Sample data |
| Parent Home | Refine | A centered phone heading and split date interrupted the report. The title, access explanation, unbroken date and report action now share one alignment. | Sample data |
| Children and sharing | Keep | The existing permission illustration, invitation and privacy explanation clarify what needs approval. The children view identifies when there are no verified reports. | Sample data |
| Organization Home | Refine | The saved date and workspace destination were separated from the draft. They now sit in the same group, with the specific cohort editor link intact. | Sample data |
| People | Keep | The role selector, workspace identity and member result remain distinct. The personal workspace explains approval before access. | Sample data |

### Workspace apps

| Screen or control | Decision | Reason | Coverage |
| --- | --- | --- | --- |
| Calendar | Rework | On phones the month appeared twice, pushing the selected day out of view. A single period heading leads the toolbar. A red marker identifies today, a separate selection identifies the chosen day and event dots lead to its agenda. The desktop calendar list and full grid remain. | Signed in + sample data |
| Documents | Refine | Repeated creation choices took up a second phone screen. Show each starter once, keep folder actions and allow two lines for long names. | Signed in + sample data |
| Sheets | Refine | Starters already offer Blank and templates. Remove the duplicate New control in this state. Keep search clearing, keyboard focus return and the template dialog. | Sample data |
| Canvas | Refine | The same duplicate starter was present in the board library. Use the shared creation behavior and retain board-specific templates. | Sample data |
| Slides | Refine | Search lacked the shared clear action. Keep landscape previews and import. Defer sorting and view controls until there is work to organize. | Sample data |
| Forms | Rework | Saved forms scrolled sideways, hiding titles and actions. Saved work now flows vertically on phones. Only the template strip scrolls across. Search, view controls and retry use shared patterns. | Signed in + sample data |
| Files | Refine | The phone empty state pointed to a hidden New control. A visible upload action now respects creation permission. Load failures show recovery instructions. | Sample data |
| Messages | Rework | Two empty panes asked users to pick a nonexistent conversation. One New chat action now starts the flow. The split view remains for usable conversations and direct links. | Sample data |
| Meetings | Rework | Both ends of the week were clipped on phones. Moving the arrows beside the date keeps all seven days visible. The optional reminder now sits below the schedule. | Signed in + sample data |
| Notes | Refine | The empty state had a heavy shadow and little visual context. The existing Notes artwork and quieter capture area retain quick entry and the warm selection marker. | Sample data |
| Tasks | Keep | The current list, completion mark and Add a task action are already obvious. The existing compact task layout remains. | Sample data |
| Projects | Refine | Four empty filters and a clipped sort label crowded first use. Defer those controls until there are projects and keep them available for a filtered zero-result view. | Sample data |

## Verification and boundaries

### Signed-in walkthrough

Student Home at widths from 320 to 1,920 px, including 390, 820 and 1,366 px. Checked search with the arrow keys and Escape, opening Live with the microphone off, each Home section by keyboard, More, Continue into the capacitor lesson and back, and the matching Practice entry. Reviewed Learn, Ask, Build, Progress, Classes, Connections and access to the 12 app destinations. Teacher checks included Home, preparation, students, insights, Classes entry and the path to Question drafts.

### Home and Calendar states

Thirteen isolated Home renders used production styles and sample data. Checked long English, Hindi and Bengali names, one heading, first use, loading, empty, retry, stale reads, a deadline, approval and completed work. Space followed by Tab reached the single released feedback item. Calendar checks included keyboard day selection, event details, quick add, search, year, no events and read failure. The signed-in phone view showed two events on the selected date.

### Other role states

Fifty final component renders in Edge covered Teacher, Professional, Parent and Organization. The four populated phone Homes were exercised with Enter. Other checks included long text, first use, loading, failures, cleared reviews, a portfolio step, a report and an approved workspace. These sample accounts rendered outside the signed-in shell.

### Shared app states

Eleven apps besides Calendar were checked in 1,200, 820 and 390 px content panes with 58 before and 58 after captures. Another 43 checks covered touch, keyboard selection, focus return, templates, view switches, empty searches, permission prompts, error recovery and localized text. These used sample data with intercepted requests.

### Engineering checks

All 626 tests in 81 selected files passed. Both TypeScript checks, source ESLint, client and server builds and the 281-chunk production graph passed. The initial lint attempt ran out of memory with generated files included. The passing run excludes build and artifacts. A temporary local dashboard delay recovered on reload.

### Coverage limits

This is a local review. Parent, Professional and Organization account sessions were simulated. No real work was submitted, published, uploaded or sent. There was no call, microphone recording, permission grant, billing action or account switch. The review does not certify screen readers, high zoom, every theme, browser, language or permission combination.

### Outside the walkthrough

Public, sign-in and onboarding screens, advanced editors, course sources, release, portfolio detail, reports, admin and audit tools, analytics, cohorts, curriculum management, notification detail, billing flows and deep links without a usable record remain outside this visual review.

## Repeat the Home check

After a client build, run the following from the frontend directory with an installed browser. The script uses the local Edge installation or CHROME_PATH. It intercepts requests and starts no server.

```powershell
node --import ../scripts/test-without-listeners.mjs scripts/student-home-layout-review.mjs
```

The [layout check](../../../frontend/scripts/student-home-layout-review.mjs) writes screenshots and measurements to artifacts/student-home-layout by default. [Home regression tests](../../../frontend/tests/student-home-continuity.test.mjs) also exercise account and edition matching. Signed-in screenshots stay outside the source tree.
