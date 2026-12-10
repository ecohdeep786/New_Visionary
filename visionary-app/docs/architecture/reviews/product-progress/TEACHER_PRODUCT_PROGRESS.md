# Teacher product progress

10 December 2026 · [Role index and release handoff](../VISIONARY_PRODUCT_HANDOFF.md#role-progress-files) · [Teacher classes](http://127.0.0.1:54764/dashboard/classes) · [Teacher Growth preview](http://127.0.0.1:54764/dashboard/growth?direction=aec37cff-ada0-4410-828b-f2557d23c877)

The Teacher workspace covers preparation, classes, assignment publication, review and private growth. A teacher can start a private lesson or goal before a class exists. The worktree rehearsal verified the handoff to a learner with disposable accounts and published assignments.

## Internal screens

| Screen | What the teacher does | Implemented in the worktree | Pending |
| --- | --- | --- | --- |
| **Home** · `/dashboard/home` | Continue preparing, open a class or act on a submission. | The initial document can show authorized classes and pending reviews. A separate sign-in resumed a saved preparation or private review. | Verify hosted queue counts after a submission, return and withdrawal. Review how the next lesson or review appears on Home. |
| **Prepare** · `/dashboard/prepare` | Draft a lesson privately, write questions, attach a source and choose where to publish it. | Instructions, written checks and editor state save in PostgreSQL. Settings restores compatible earlier preparation. A reviewed copy can enter a class assignment. | Verify hosted source scope and exact copy readback. Review layout for long lesson outlines and multiple drafts. |
| **Classes and roster** · `/dashboard/classes`, `/dashboard/class/:classId` | Create a class, share the join reference, inspect the roster and open assignments. | The server owns classes and enrollment. Members see their permitted class state. Revocation closes the learner’s authorized class route. | Rehearse class creation, joining and roster changes in staging. Review empty and revoked states. |
| **Assignment editor** · `/dashboard/class/:classId?assignment=…` | Add instruction, questions, source, scores or due date, then review and publish. | Draft saves and publication use separate commands. Publication pins the exact version; a later version preserves earlier responses. Eligible learners can open it from Home. | Verify publish and source readback with an approved curriculum edition. Test confirmation on phone and handling of a version published from another session. |
| **Review queue and feedback** · `/dashboard/class/:classId?tab=review` | Open a submitted attempt, save private feedback, return it or release a grade. | The server saves the selected attempt and review draft. An independent sign-in restored the draft. The teacher returned revision 1 and finalized revision 2. Learners receive feedback after release. | Run the hosted return and resubmission sequence, including stale writes and access loss. Verify historical learner imports stay private unless a current authorized submission exists. |
| **Gradebook and Learners** · Classroom Gradebook, `/dashboard/learners` | Find students needing review, inspect submitted attempts and check released outcomes. | Gradebook saves class, assignment and status filters. The review queue uses server counts and scoped links. The released score appeared in Gradebook after resubmission. | Check hosted pagination and roster updates. Review sticky headers, keyboard access, long names and horizontal scroll. |
| **Library and Insights** · `/dashboard/library`, `/dashboard/insights` | Open permitted curriculum sources and check evidence for the active teaching scope. | The library reads published material. Classroom and Insights destinations follow the user’s current class or workspace access. | Verify institutional source assignments with a real approved school and scoped teacher. Review source labels and empty data. |
| **Teacher Growth** · `/dashboard/growth` | Set a teaching goal, save a reflection and link owned work as evidence. | Private goals and reflections use the account’s server state. Earlier goal drafts reopened in the first document. The latest rehearsal verified lost-receipt retry, protection of a newer edit and explicit goal creation. | Verify Career/Teacher Growth grants and the hosted evidence and mentoring journey. Review separation of Growth and Classroom navigation. |
| **Ask / Guide** · `/dashboard/ask` | Ask about authorized lesson work or resume private Growth mentoring. | Eligible connected Ask threads retain private question text and context. Growth opens the saved goal’s own conversation. | Qualify the hosted Ask and speech services. Check that learner drafts and unrelated records stay outside the supplied context. |
| **Notifications, Support and settings** · account tools | Open a class event, resume an eligible Support case and manage preferences or workspace selection. | A compiled five-role run reopened the exact submission from its notification. Support drafts and replies, account settings, consents and selected workspace persist. | Verify hosted notification delivery, read-state sync, case replay and the redacted request reference. Finish account navigation. |

## Connections to other roles

| Connection | Required for | What should happen |
| --- | --- | --- |
| [Student](STUDENT_PRODUCT_PROGRESS.md) | A class roster and work to review. | The learner joins and submits the fixed assignment. Review appears once an authorized submission exists. A learner’s pending draft stays private. |
| [Organization](ORGANIZATION_PRODUCT_PROGRESS.md) | Institution classes, cohorts or assigned curriculum. | The approved institution extends access through a verified role. Removing that access closes the institutional workspace. Personal preparation and Growth stay with the teacher’s account. |
| [Parent / Guardian](PARENT_PRODUCT_PROGRESS.md) | Sharing eligible classroom activity through a learner report. | Designated relationship review and learner consent govern the report. The guardian receives permitted aggregates. Teacher feedback reaches the learner through Classroom after release. |

## Sign-off checklist

- Pass **E2E-02** in hosted staging. Publish written questions, reopen a student draft, return the submission, accept revision 2 and check Gradebook.
- Demonstrate stale-write handling, exact retry, wrong-account denial and access loss during review.
- Close the eligible historical submission and Teacher Growth transfer cases under **E2E-08**.
- Complete the master file’s Teacher visual review in §10.3B. Prioritize Prepare, the review queue, the split-pane review and a keyboard-friendly Gradebook.

[Classroom assignments and review](../VISIONARY_LIVE_PRODUCT_PLAN.md#classroom-assignments-and-review) · [Published written questions](../VISIONARY_LIVE_PRODUCT_PLAN.md#written-questions-from-prepare-to-classroom) · [Teacher Growth recovery](../VISIONARY_LIVE_PRODUCT_PLAN.md#restore-earlier-career-and-teacher-growth-drafts)
