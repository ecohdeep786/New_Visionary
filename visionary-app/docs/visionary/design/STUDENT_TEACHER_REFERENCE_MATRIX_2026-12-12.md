# Student & Teacher Reference Matrix, Design Thesis, and Page Mapping

Date: 2026-12-12
Scope: Student and Teacher dashboards only. Visionary brand system stays.
Method: independent reading of official Apple, Google, and W3C sources; no third-party summaries.

## 1. Sources read (evidence classes)

Legend: **D** = documented guidance read in the official source; **V** = visual observation from an official screenshot/description; **P** = our proposal, not a documented rule.

| Source | Status | Evidence |
| --- | --- | --- |
| Apple HIG: Layout | Read (`developer.apple.com/design/human-interface-guidelines/layout.md`) | D |
| Apple HIG: Typography | Read (`.md`) | D |
| Apple HIG: Buttons | Read (`.md`) | D |
| Apple HIG: Icons | Read (`.md`) | D |
| Apple HIG: Toolbars | Read (`.md`) | D |
| Apple HIG: Sidebars | Read (`.md`) | D |
| Apple HIG: Searching | Read (`.md`) | D |
| Apple HIG: Accessibility | Read (`.md`) | D |
| Apple Classroom User Guide | Read (`support.apple.com/.../classroom/cla6d39b9338`) | D |
| Apple Schoolwork teacher guide | Read (`support.apple.com/.../schoolwork-teacher/welcome/ios`) | D |
| Apple Schoolwork student guide | Read (`support.apple.com/.../schoolwork-student/welcome/ios`) | D |
| Apple Schoolwork "About classes, tasks and students" | HTTP 429, unread | none |
| Google Classroom: get started (students) | Read (`support.google.com/edu/classroom/answer/9582544`) | D |
| Google Classroom: navigate homepage | Read (`answer/17231999`) | D |
| Google Classroom: create an assignment | Read (`answer/6020265`) | D |
| Google Classroom: turn in an assignment | Read (`answer/6020285`) | D |
| Google Classroom: gradebook | Read (`answer/9199710`) | D |
| Material 3 (m3.material.io) | Read live in the in-app browser on 2026-12-12: breakpoints, typography, buttons, text fields, lists, cards, navigation drawer/rail, tabs, search, switch, dialogs, color roles, shape, motion, interaction states | D |
| WCAG 2.2 | Fetched; header only was readable via fetch. Contrast limits below are the values Apple HIG quotes for WCAG AA | partial |

Material 3 is deliberately marked unread instead of being paraphrased from memory.

## 2. Reference matrix

| Dimension | Apple (documented) | Google (documented) | WCAG / accessibility | Visionary decision |
| --- | --- | --- | --- | --- |
| Navigation | Sidebar on leading side, max two hierarchy levels, hideable, familiar symbols (HIG Sidebars) | Home / Stream / Classwork / People per class; homepage modules (Google) | Keyboard reachable, visible focus | Keep the existing Visionary sidebar shell; class pages get tabs: Stream, Classwork, People, Grades |
| Hierarchy | Toolbar title + navigation + actions grouped leading/center/trailing, max three groups (HIG Toolbars) | Class card -> class -> post | One h1 per page | Each page: eyebrow, one h1, one-line context, then content |
| Typography | Default 17 pt, minimum 11 pt on iPadOS; weight affects legibility (HIG Typography/Accessibility) | Google font stack | Support ~200% enlargement; 4.5:1 normal text, 3:1 large/bold (HIG quoting WCAG AA) | Brand font stack with genuine 600; minimum body 14px, metadata 12px; fluid clamp headings |
| Controls | 44x44 pt default, 28x28 pt minimum touch target; spacing matters (HIG Accessibility) | Material target norms | Target size (WCAG 2.5.8) | All interactive rows >= 44px tall on touch; icon buttons >= 40px in dense desktop tables |
| Color | Prefer system colors with accessible variants; never color alone (HIG Accessibility) | Classroom uses status chips | Non-text contrast 3:1 | Status always has label + icon/shape, not only color |
| Lists | Sidebar rows, grouped sections | Due soon module, class cards, classwork by topic | Semantic list markup | Classwork grouped by topic; assignment rows show title, due, status, points |
| Assignment detail | Due date/time, hand-in tab, Add/Replace, progress per activity, late marker, submit once then resubmit until locked (Schoolwork student guide) | Turn in, unsubmit, see grade/feedback, rubric (Google) | Redundant entry avoided; error text tied to field | One assignment page: instructions, my work, submission state, feedback, grade |
| Assessment | Splash with details/instructions, Start / Start Timer, countdown, single submit (Schoolwork) | Quiz assignment (Google) | No time-boxed UI without need (HIG cognitive) | Timer only when the assessment truly has a limit; always show remaining time as text |
| Teacher prep | Classes, tasks, students; assessment results, review, insights (Schoolwork) | Create assignment, gradebook, return work (Google) | Confirm destructive actions | Prepare: class picker, draft composer, assign flow; Review queue separately |
| Progress | Overall progress, per activity, time and word count (Schoolwork) | Overall grade per class (Google) | Progress not by color alone | Progress uses bar + numeric label + state text |
| Insights | Class/assignment/student insights (Schoolwork) | Class insights (Google, teaching view) | Charts need text alternatives | Insights cards lead with the finding sentence, then the number |
| Messaging | Message teachers from assignment (Schoolwork) | Comment/email (Google) | Accessible names | Keep existing Ask/Guide surface; no new messaging channel |
| Monitoring | Classroom shows device control; Schoolwork shows progress reporting | not applicable | Privacy by default | Do not add remote monitoring or device control (product decision, recorded earlier) |

## 3. Design thesis

1. **The class is the object.** Everything a Student or Teacher does hangs off a class, a piece of work, or a person. Pages are organized around those three nouns, not around features.
2. **One primary action per view.** Apple's toolbar guidance (prominent trailing action) and Google's assignment flow agree: each screen answers "what do I do next?" in exactly one emphasized control.
3. **Status is a sentence, not a hue.** Every chip reads like "Due Dec 20", "Submitted late", "Graded 18/20", with color only reinforcing.
4. **Quiet chrome, loud content.** Sidebar and topbar stay neutral; class banners, work cards, and people rows carry the identity.
5. **Motion and size serve reading.** Fluid type, generous line height, and one transition per state change. Nothing bounces.
6. **Never fake data.** Empty, unavailable, and permission-limited states are explicit; no demo values in production surfaces.

## 4. Student page mapping

| Route / surface | Today | Redesign target | Reference |
| --- | --- | --- | --- |
| `/dashboard/home` | ConnectedStudentHome (redesigned) | Due-soon module, classes module, stats (Classes, Assignments, Saved sessions) | Google homepage "Due soon" + "Classes"; Schoolwork Due Next |
| `/classes`, `/class/:classId` | AccountClassroom | Class hub: banner, tabs (Stream, Classwork, People, Grades), classwork by topic, people list | Google Stream/Classwork/People; Schoolwork class sidebar |
| assignment detail (inside class) | ClassroomWorkPanels | Assignment page: instructions, my work, submit state, feedback, grade | Schoolwork assignment/activity; Google turn-in |
| `/learn`, `/learn/:topicId`, `/learn/sources` | AccountLearning, LearningLibrary | Learn: continue card, subjects, source shelf | Schoolwork progress; Google Classwork topics |
| `/practice` | AccountLearning practice | Practice queue grouped by subject with mastery state | Schoolwork assessment results |
| `/ask` | AccountGuide | Ask: conversation list, composer, context chip | unchanged brand surface |
| `/build`, `/build/release` | AccountProjects | Build: project list, status, files, release | unchanged brand surface |
| `/progress` | ServiceRoom | Progress: per class and per assignment, bar + number + state | Schoolwork overall progress |
| `/career`, `/portfolio/:shareId` | AccountCareer, AccountPortfolio | Growth and portfolio, Student wording | unchanged |
| `/settings`, `/profile`, `/connections`, `/privacy` | existing | Keep; align headers and spacing only | HIG settings conventions |

## 5. Teacher page mapping

| Route / surface | Today | Redesign target | Reference |
| --- | --- | --- | --- |
| `/dashboard/home` | ConnectedTeacherHome (redesigned) | Recently due / to review, class cards, teaching stats | Google teaching view "Recently Due", "Class insights" |
| `/prepare` | TeacherPreparation | Prepare: class picker, draft composer, assign flow, scheduled state | Google create assignment; Schoolwork send tasks |
| `/class/:classId` | AccountClassroom | Class hub with teacher actions: new post, classwork, people, grades | Google teacher class |
| `/learners` | AccountLearners | Learners: roster by class, per-student progress, support flags | Schoolwork student progress |
| `/insights` | TeacherInsights | Insights: finding-first cards, class/assignment/student scopes | Google class insights; Schoolwork insights |
| `/curriculum` | OrganizationRooms | Curriculum library and drafts | Schoolwork curriculum |
| gradebook (class tab) | ClassroomGradebook | Gradebook: student x assignment grid, grade states, return action | Google gradebook |
| review queue | ClassroomReviewQueue | Review: submitted work queue with one primary "Return" action | Schoolwork review |
| `/growth` | ServiceRoom (growth) | Teacher growth and portfolio | unchanged |

## 6. Page anatomy (shared)

1. **Banner**: class name, section/period, teacher or student count, one primary action.
2. **Tabs**: max four, text labels, keyboard operable, current tab marked with weight and an underline (not color alone).
3. **Module**: title row (h2 + optional "See all"), then content.
4. **Work row**: title, class/subject, due date, status chip, points/grade, trailing chevron.
5. **People row**: avatar, name, role or email, optional action.
6. **Empty state**: one sentence naming the reason and one action to resolve it.

## 7. Open items

- Apple Schoolwork "About classes, tasks and students" remains unread; the current teacher and student guide welcome pages were read instead.
- WCAG 2.2 full text was truncated on fetch; only AA contrast values quoted by Apple HIG are treated as read.

## 8. Second live reference pass — Student implementation decisions

Rendered pages were opened in the in-app browser on 2026-12-12. Statements below are directly read or visually observed; native point/dp values are not treated as CSS requirements.

- **Apple design principles:** Purpose, Agency, Responsibility, Familiarity, Flexibility, Simplicity, Craft and Delight were read individually. Student screens therefore begin with a real learning task, keep recovery available, preserve familiar navigation, and remove elements that do not help the task.
- **Apple HIG Color, Dark Mode, Materials, Motion, Icons, Writing and Inclusion:** color keeps one meaning and never carries state alone; light/dark/increased-contrast variants remain semantic; motion is purposeful, brief and optional; icons share size, detail, stroke and perspective; action labels lead with verbs; copy stays plain and inclusive. Visionary keeps its own Google Sans/Google Sans Flex tokens and does not import Apple materials, glyphs, spring physics or branding.
- **Apple HIG Accessibility:** the accessible interface is intuitive, perceivable and adaptable. The page explicitly asks for larger text support, ideally at least 200 percent. Existing rem sizing, enlarged-text preferences, forced-colors handling and reduced-motion rules remain mandatory review conditions.
- **Apple HIG Split views, Lists and tables, Search fields, Text fields and Labels:** the current selection stays highlighted in list-detail navigation; rows stay succinct and consistently structured; search scope is clear and filtering is close to results; text fields retain persistent labels and brief actionable errors; primary, secondary and unavailable text remain distinct. These rules guide the Ask conversation list, history filters and lesson reading surfaces.
- **Apple HIG Loading, Feedback, Alerts, Progress indicators and Modality:** show useful content immediately, keep ordinary status inline near its subject, reserve interruption for consequential decisions, prefer determinate progress when known, and never claim success before the service confirms it.
- **Material 3:** buttons use concise sentence-case labels and optional leading icons; fields make state visible at a glance; lists help people find and act on an item; cards contain related content rather than becoming the default page shape; tabs are peers and may scroll; navigation stays in a stable location; interaction states remain consistent. Apply these through Visionary's existing tokens and components, not as a second visual theme.
- **Apple Schoolwork student guide:** Due Next and Done span classes, while class views scope tasks to one class; assigned work, submission and progress stay connected. This supports Student Home leading with resumable/due work and class pages retaining assignment detail, response and returned feedback.
- **Apple Classroom teacher guide:** class creation, opening content and viewing screens are documented. Visionary adopts only the class/content grouping; device monitoring and control are deliberately not imported.
- **Apple AirPods:** each product carries one short benefit sentence, one price/action pair, and comparison cells say "unavailable" explicitly instead of leaving meaning blank. Student evidence and capability states likewise remain explicit.
- **Google Classroom student turn-in and teacher gradebook guides:** submitted, late, returned and graded states are distinct; students receive grades when work is returned. Visionary preserves those separate states rather than collapsing them into one success label.
- **Google Classroom homepage and skills.google:** empty modules can hide, while the remaining page leads with one statement, one supporting line and one useful next action. Practice should not repeat two empty modules and two buttons to the same Learn destination.
