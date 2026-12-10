# Student product progress

10 December 2026 · [Role index and release handoff](../VISIONARY_PRODUCT_HANDOFF.md#role-progress-files) · [Student preview](http://127.0.0.1:54763/dashboard/home)

The Student workspace is where a learner chooses a subject, studies and practises, asks questions, builds projects and completes classwork. Personal work belongs to the learner’s account. Classroom access follows current enrollment. The preview uses disposable accounts and data. Hosted acceptance is open.

## Internal screens

| Screen | What the learner does | Implemented in the worktree | Pending |
| --- | --- | --- | --- |
| **Sign-in, setup and Profile** · `/dashboard/profile` | Finish category and language setup and return to the saved learning profile. | Setup resumes by account. Admission review, withdrawal and renewal are connected. Profile saves draft changes and restores eligible earlier stage history. Class-linked historical promotions check current enrollment before showing a class link. | Verify hosted sign-in and admission with approved accounts. Review incomplete setup, returning users and withdrawn access. |
| **Home** · `/dashboard/home` | See subjects and recent work, continue an activity, or check due practice and assignments. | Initial HTML includes the published subjects and saved reading place. Continue opens the authorized lesson, question, project or classwork. A returned assignment opens at Revise with released feedback. Plan deferrals persist. | Check priority, first render and recovery with hosted curriculum and accounts. Make one primary action clear on each screen size. |
| **Explore, syllabus and Sources** · `/dashboard/explore`, `/dashboard/learn`, `/dashboard/learn/sources` | Choose a subject, follow its book and chapter to a topic, and see the approved source. | The catalogue follows the verified learner profile and current published edition. Reading position and recently saved studies can reopen from the syllabus. Eligible authored outlines restore as private drafts. | Qualify the hosted catalogue and index-backed reads. Check missing editions, long subject names, language wrapping and large type. |
| **Learn and Saved learning** · `/dashboard/learn`, `/dashboard/learn/:topicId` | Study in 3D or text, pause for a doubt, answer a check and revisit completed learning. | The server saves the lesson, step, choices and resumable position. Independent sign-ins reopened a Check draft, selected model part and camera. A paused Ask question returned to the same step. Eligible earlier lessons reopen in saved history. | Verify the whole hosted lesson against the correct curriculum edition, Firestore indexes and speech runtime. Complete phone, keyboard, reduced-motion and 3D performance checks. |
| **Ask / Guide** · `/dashboard/ask` | Ask by text or voice, keep an unsent question and return to linked work. | The server owns private conversations, unsent text, replies and run state. A fresh sign-in reopened the pending question. Eligible earlier conversations restore through Settings. | Qualify hosted Ask, speech and workers. Check cancellation, reconnect, unavailable providers and the return to the same lesson. |
| **Practice and Progress** · `/dashboard/practice`, `/dashboard/progress` | Review due concepts, answer published questions and see recorded activity. | The published queue, attempts and progress evidence use server records. Confirmed attempts and relevant position survive a fresh sign-in. | Run hosted due-review and replay cases. Verify empty queues and use clear language for what each progress measure represents. |
| **Build** · `/dashboard/build`, `/dashboard/build/release` | Start from a lesson or a personal project, edit files, save a version, run it and review a private release. | Server drafts preserve source and editor position. Saved revisions pin source. Worktree runs restored the log cursor, preview, reviewed private release and rollback. Copilot proposals require explicit Apply. | Qualify the hosted runner, project storage, Copilot provider and deployment readback. Confirm the supported release types. Review editor, logs and preview on phone and desktop. |
| **Classes and classwork** · `/dashboard/classes`, `/dashboard/class/:classId` | Join, open a fixed assignment, save a response, submit it and revise returned work. | The API verifies enrollment and the published version. Written drafts retain the selected question, text selection and scroll. Earlier drafts and private study can restore. Submitted attempts stay immutable and feedback appears after release. | Earlier submitted-work recovery is in implementation. Migration 79, scoped grants, exact cleanup and browser readback need verification. Run the hosted Teacher–Student journey. |
| **Connections and Notifications** · `/dashboard/connections`, `/dashboard/notifications` | Review sharing, create a guardian reference and open classroom updates. | Account-scoped records and deep links use current authorization. The learner can choose and consent to a reviewed report period. | Verify hosted guardian review and one classroom notification across two sign-ins. Review pending, expired and withdrawn access states. |
| **Settings, Privacy and Workspaces** · account tools | Change locale or appearance, move eligible earlier work, review privacy and switch authorized workspaces. | Settings and last workspace are server-owned. The transfer checks the exact reviewed copies before cleanup. Approved policy and account request state have signed-in views. | Verify export and deletion workflows, account switching and the consolidated legacy matrix. Keep Help accessible alongside the learning journey. |

## Connections to other roles

| Connection | Required for | What should happen |
| --- | --- | --- |
| [Teacher](TEACHER_PRODUCT_PROGRESS.md) | Class enrollment, assigned work and review. | Use the class reference. Published work appears after enrollment is active. Released feedback opens at Revise. Withdrawal closes class access. |
| [Parent / Guardian](PARENT_PRODUCT_PROGRESS.md) | Sharing a progress report. | The learner provides a private reference. A designated reviewer verifies the relationship. The learner then chooses dates and consents to the report. |
| [Organization](ORGANIZATION_PRODUCT_PROGRESS.md) | Institution-assigned curriculum or cohort placement. | Membership and cohort scope determine the assigned content. Personal study remains available under its own account scope. |

Personal Learn, Practice, Ask and Build can open without a Teacher or Parent link. A reconnect notice refers to the network or the relevant service. Voice and Build runs have separate runtime requirements.

## Sign-off checklist

- Pass **E2E-01** in the hosted environment, from entry to Learn, Ask, Practice and private Build release. Reopen the same account and compare the saved step, draft, camera and run.
- Pass **E2E-02** for return, resubmission and final review. Close historical submissions under **E2E-08**.
- Verify that the guardian sees the selected period and loses access on withdrawal under **E2E-03**.
- Finish the master file’s Student design review in §10.3B, with the subject-to-topic path, 3D study stage and exact return from Ask.

[Published curriculum evidence](../VISIONARY_LIVE_PRODUCT_PLAN.md#published-curriculum-continuity-and-release-verification) · [Written response continuity](../VISIONARY_LIVE_PRODUCT_PLAN.md#resume-the-selected-written-classroom-response) · [Classroom-linked lessons](../VISIONARY_LIVE_PRODUCT_PLAN.md#restore-a-personal-lesson-linked-to-classroom)
