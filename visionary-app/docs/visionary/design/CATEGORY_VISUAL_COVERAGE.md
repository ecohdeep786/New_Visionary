# Internal category visual coverage

The initial inventory follows the current route graph, query selectors, account guards and the earlier five-role browser walkthrough. Dashboard paths below start at `/dashboard/` unless the path begins with `/`. Shared templates also apply to authorized deep links outside a role’s primary navigation. An account can reach a permission or capability state on a valid URL. Each row includes desktop, phone, intermediate, landscape and enlarged-text review. Status advances only against the rendered state named in the evidence.

| Category | Route template | Subpage/tab | Sections | Dialogs/drawers | Visual states | Redesign status | Browser evidence |
|---|---|---|---|---|---|---|---|
| Student | `home` | Daily work | Continue, due classwork, subjects, recent learning | Getting started, Invite | Returning, first use, offline | Inventoried | Pending |
| Student | `home?journey` | Journey return | Journey catalogue, topic, saved session | Journey preview | Selected, unavailable | Inventoried | Pending |
| Student | `learn` | Subject browser | Subjects, books, chapters, topics | Learning options | Loading, preparing, populated, empty | Inventoried | Pending |
| Student | `learn?node` | Curriculum detail | Breadcrumb, subject, book, chapter, topic, start lesson | Chapter disclosure, source options | Selected, long names, missing node | Inventoried | Pending |
| Student | `learn/:topicId` | Topic deep link | Canonical topic and return | Source detail | Valid, unavailable | Inventoried | Pending |
| Student | `learn?session` | Lesson | Objective, explanation, representation, tutor, notes, milestone | Text and 3D, controls, contextual question | Reading, supported diagram, fallback, resume | Inventoried | Pending |
| Student | `learn?session&step=practice` | Lesson practice | Question, answer, feedback, results | Retry, continue | Selected, saved, answer error | Inventoried | Pending |
| Student | `learn?view=history` | Saved learning | Session list, attempt detail, return | Previous attempts | Populated, empty, partial | Inventoried | Pending |
| Student | `learn?view=earlier-outlines` | Saved curriculum transfer | Outline list, details, transfer | Confirmation | Restricted, stored, conflict | Inventoried | Pending |
| Student | `learn/sources` | Source library | Edition, chapter, saved reading position | Edition picker, paging | Available, partial, empty | Inventoried | Pending |
| Student | `explore` | Explore | Catalogue and source preview | Source selector | Selected, unavailable | Inventoried | Pending |
| Student | `ask` | Guide | Conversation, composer, learning context, history | Rename, history search, voice, clip and transcript | Empty, results, recording, permission denied, interrupted, retry | Inventoried | Pending |
| Student | `practice` | Practice queue | Due questions, tracks, saved answer, results | Track and attempt detail | Empty queue, selected, pending, feedback | Inventoried | Pending |
| Student | `build` | Projects | Project index, creation, next project | New project, source selection | Empty, populated, validation | Inventoried | Pending |
| Student | `build?project` | Project workspace | Files, editor, criteria, copilot, run, preview, delivery | File chooser, leave, replace, reviews | Edited, saving, saved, conflict, run failed | Inventoried | Pending |
| Student | `build/release` | Project release | Version, deployment state, output and return | Release detail | Available, unavailable | Inventoried | Pending |
| Student | `classes` | Classes | Joined classes, join by code | Join form | Empty, enrolled, joining, validation | Inventoried | Pending |
| Student | `class/:classId` | Assignments | Class identity, assignment rows and due states | Class sections | Assigned, submitted, returned, denied | Inventoried | Pending |
| Student | `class/:classId?tab=library` | Class library | Assigned sources and versions | Source detail | Populated, empty, restricted | Inventoried | Pending |
| Student | `class/:classId?assignment` | Assignment detail | Instructions, resources, assessment, start/resume | Source detail | Published, changed version, unavailable | Inventoried | Pending |
| Student | `class/:classId?assignment&submission` | My response | Response, review, submit, feedback, revision | Submit confirmation, revision history, leave | Draft, saving, saved, submitted, returned, graded, conflict | Inventoried | Pending |
| Student | `class/:classId?step=study` | Private rehearsal | Source, questions, attempts, return to response | Earlier study | Saved, interrupted, complete | Inventoried | Pending |
| Student | `classes?view=earlier-study` | Earlier work | Private study and submission archives | Record and transfer review | Available, denied, retry | Inventoried | Pending |
| Student | `progress` | Progress | Practice, participation, completed learning, saved work | Underlying attempt, pagination | Populated, partial, empty | Inventoried | Pending |
| Student | `connections?invite=guardian` | Guardian invitation | Create and copy private reference, sharing permissions | Invite, revoke confirmation | Waiting for guardian, active, closed | Inventoried | Pending |
| Teacher | `home` | Today | Pending reviews, class context, teaching tools | Getting started, Invite class code | Queue present, first use | Inventoried | Pending |
| Teacher | `prepare` | Private preparation | Draft list, create preparation, class handoff | Curriculum picker | Empty, populated, loading | Inventoried | Pending |
| Teacher | `prepare?lesson` | Preparation editor | Title, instructions, source, checks, copy to assignment | Source picker, leave editor | Dirty, saving, saved, conflict, copied | Inventoried | Pending |
| Teacher | `classes` | Classes | Class collection, create class | Create form | Empty, populated, error | Inventoried | Pending |
| Teacher | `class/:classId` | Class assignments | Class identity, scoped navigation, assignments | Switch class, new draft | Empty, published, unpublished changes | Inventoried | Pending |
| Teacher | `class/:classId?assignment` | Assignment editor | Content, questions, source, optional settings, publish | Curriculum, date, rubric, publish and leave confirmations | Draft, saving, conflict, published | Inventoried | Pending |
| Teacher | `class/:classId?tab=review` | Review queue | Learner and assignment filters, selection, pagination | Filters, prior revisions | Empty, filtered, selected, pending | Inventoried | Pending |
| Teacher | `class/:classId?tab=review&submission` | Submission review | Latest attempt, earlier revisions, feedback, rubric, next learner | Return, release, leave editor | Private draft, revision requested, graded, conflict | Inventoried | Pending |
| Teacher | `class/:classId?tab=gradebook` | Gradebook | Column and row headers, status, assignment/learner comparison | Filters, saved view, record detail | Empty, selected, saved, error | Inventoried | Pending |
| Teacher | `class/:classId?tab=roster` | Roster | Class members and join code | Remove confirmation | Empty, enrolled, busy | Inventoried | Pending |
| Teacher | `class/:classId?tab=library` | Class library | Source list, released copy, assignment link | Source picker | Empty, selected, restricted | Inventoried | Pending |
| Teacher | `learners` | Learners | Class selection, learner records, work history | Learner and work detail | Populated, empty, access lost | Inventoried | Pending |
| Teacher | `library` | Teaching library | Releases, lessons, curriculum sources | Picker, details, page controls | Selected, filtered, missing | Inventoried | Pending |
| Teacher | `insights` | Teaching insights | Class index, learning evidence, links to work | Class and submission selection | Empty, selected, suppressed | Inventoried | Pending |
| Teacher | `growth` | Teacher growth | Private goals, direction, evidence, review, portfolio | Source picker, previous direction, share/revoke | Empty, saved, conflict, shared | Inventoried | Pending |
| Parent | `home` | Home | Shared child context, family workspace, next step | Getting started | Empty, connected | Inventoried | Pending |
| Parent | `child` | Children | Child picker, permissions, open report | Child detail | No connection, pending, active | Inventoried | Pending |
| Parent | `connections` | Relationships | Linked children, invitation reference, consent | Review, accept, decline, withdraw | Pending, active, expired, closed | Inventoried | Pending |
| Parent | `reports` | Reports | Child and reporting period, shared snapshot | Period selector | Shared, no permission, unavailable | Inventoried | Pending |
| Parent | `reports?child&period` | Child report | Learning, practice, updates, saved position | Question, saved answer, history | Selected, saving, answered, conflict, revoked | Inventoried | Pending |
| Parent | `notifications` | Family updates | Shared reports and connection events | Read state, paging | Unread, empty, filtered | Inventoried | Pending |
| Professional | `home` | Home | Current work, professional goals and next steps | Getting started | New, returning | Inventoried | Pending |
| Professional | `learn` | Learning and practice | Curriculum, practice, learning history | Track, source detail | Populated, restricted, empty | Inventoried | Pending |
| Professional | `build` | Project work | Private files, editor, runs, portfolio handoff | New project, leave, preview | Saved, running, failed, conflict | Inventoried | Pending |
| Professional | `career` | Career goals | Goal index, create, direction | Goal picker, earlier direction | Empty, selected, validation | Inventoried | Pending |
| Professional | `career?goal&step=evidence` | Evidence | Source records, attached evidence, timestamps | Source picker, detail | Attached, empty, lost access | Inventoried | Pending |
| Professional | `career?goal&step=review` | Self-review | Goal context, reflection, saved state | Leave editor | Dirty, saving, saved, conflict | Inventoried | Pending |
| Professional | `career?goal&step=portfolio` | Portfolio | Version, recipients, sharing | Version detail, share and revoke | Private, shared, revoked | Inventoried | Pending |
| Professional | `portfolio/:shareId` | Received portfolio | Versioned evidence, source permissions | Evidence detail | Available, expired, denied | Inventoried | Pending |
| Professional | `growth` | Growth | Private goals, evidence and review | Goal/step navigation | Empty, populated | Inventoried | Pending |
| Organization | `home` | Overview | Current workspace, administration, approved data | Workspace switch | Owner, member, approval needed | Inventoried | Pending |
| Organization | `people` | People | Memberships, invitations, role filtering | Invite, permission selector, change or remove confirmation | Pending, active, expired, filtered | Inventoried | Pending |
| Organization | `cohorts` | Cohorts | Cohort index, members, search and assignment | Create, select cohort, membership changes | Owner/member, selected, empty, conflict | Inventoried | Pending |
| Organization | `curriculum` | Curriculum | Assignment list and detail, source release, cohort target | Editor, picker, publication confirmation | Draft, published, conflict, denied | Inventoried | Pending |
| Organization | `library` | Content library | Published sources, chapter and topic, assignment handoff | Edition/topic picker | Available, empty, restricted | Inventoried | Pending |
| Organization | `analytics` | Analytics | Period, cohort, source, summary, activity details | Filter and export | Suppressed, populated, filtered, busy | Inventoried | Pending |
| Organization | `insights` | Insights deep link | Organization analytics entry | Filters | Authorized, restricted | Inventoried | Pending |
| Organization | `audit` | Audit | Event stream, date/source filters and event detail | Detail and page navigation | Populated, filtered, empty | Inventoried | Pending |
| Organization | `subscription` | Seats and billing | Seat request editor, prior requests, plans, invoices | Submit or withdraw confirmation | Pending review, declined, withdrawn, unavailable | Inventoried | Pending |
| Organization | `notifications` | Organization updates | Membership and curriculum events | Status, filters | Unread, read, empty | Inventoried | Pending |
| Shared | `/login` | Sign in | Credentials, role return, recovery | Provider and error treatment | Initial, busy, validation, failed | Inventoried | Pending |
| Shared | `/signin` | Sign-in alias | Return-to destination | Redirect | Redirect | Inventoried | Pending |
| Shared | `/register` | Registration | Account and identity setup | Terms, errors | Initial, invalid, busy, success | Inventoried | Pending |
| Shared | `/forgot-password` | Recover password | Identifier, instructions | Recovery feedback | Empty, submitted, validation | Inventoried | Pending |
| Shared | `/forgot-user-id` | Recover ID | Recovery form, next step | Recovery feedback | Initial, unavailable | Inventoried | Pending |
| Shared | `/reset-password` | Reset password | New password confirmation | Visibility, error | Valid or invalid link, saved | Inventoried | Pending |
| Shared | `/auth/action` | Account action | Verification and reset link handling | Recovery | Checking, verified, expired | Inventoried | Pending |
| Shared | `/onboarding` | Role setup | Role and stage, category-specific details, finish | Role choices, dependent fields | Initial, selected, validation, saving | Inventoried | Pending |
| Shared | `/onboarding/verification` | Admission | Review request and status | Accept/decline and referral | Pending, verified, declined | Inventoried | Pending |
| Shared | `home` | Workspace shell | Sidebar/rail, top bar, mobile nav, back/focus | Account, search, Guide, notifications, Invite, mobile sheet | Current, hover, focus, no results, switching, offline, opening | Inventoried | Pending |
| Shared | `profile` | Profile | Account information, language, stage | Edit profile and learning stage | Viewing, editing, valid/invalid, saving | Inventoried | Pending |
| Shared | `settings` | Settings | Settings navigation, appearance, accessibility, account | Selects, save feedback | Light/dark/system, enlarged text, reduced motion | Inventoried | Pending |
| Shared | `personalization` | Preferences | Guide setup, language, earlier mentor settings | Earlier mentor transfer | Selected, saved, unavailable | Inventoried | Pending |
| Shared | `workspaces` | Workspaces | Workspace picker, current role, managed memberships | Invitation review, switch confirmation | Current, selected, changing, revoked | Inventoried | Pending |
| Shared | `connections` | Connections | Authorized account relationships and invitation review | Consent, join, withdraw | Active, pending, revoked, restricted | Inventoried | Pending |
| Shared | `notifications` | Inbox | Unread/all, activity links, pages | Filters, mark read | Empty, unread, read, error | Inventoried | Pending |
| Shared | `privacy` | Privacy | Consents, policy, requests and security | Revoke, account request confirmation | Pending, confirmed, unavailable | Inventoried | Pending |
| Shared | `support` | Support | Case index, selected conversation, messages | New request and reply editor | Open, closed, sending, retry | Inventoried | Pending |
| Shared | `subscription` | Subscription | Current plan, billing, receipts | Plan, invoice download, billing confirmation | Available, pending, unavailable | Inventoried | Pending |
| Shared | `portfolio/:shareId` | Portfolio link | Recipient identity, version, visible evidence | Evidence detail | Shared, denied, revoked | Inventoried | Pending |
| Shared | `progress` | Progress by workspace | Saved evidence, scoped destination | Records, role gate | Available, unavailable, parent handoff | Inventoried | Pending |
| Shared | `build/release` | Release viewer | Selected project and deployment | Release/return | Available, unavailable | Inventoried | Pending |
| Shared | `*` | Route recovery | Loading, request failure, denied or unknown route | Retry, Home, offline banner, toast | Failed, unavailable, rechecking | Inventoried | Pending |
