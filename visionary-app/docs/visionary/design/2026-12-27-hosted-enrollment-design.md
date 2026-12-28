# Hosted enrollment approvals

27 December 2026 · Approved for planning only · [Implementation plan](2026-12-27-hosted-enrollment-plan.md) · [Release checks and later work](2026-12-27-hosted-release-and-acceptance.md)

A teacher should know exactly who will enter the class before pressing Approve. A student who is still waiting should never see that class’s materials. The first release is limited to this promise.

## Decisions

- Keep [Student on 5197](http://student.localhost:5197/dashboard/home) and [Teacher on 5198](http://teacher.localhost:5198/dashboard/home). Use the live private development service only. No local backend, emulators, database, relay, extra listener or preview, including tests.
- Teachers select individual pending students or everyone currently shown. Show the selected count. Later arrivals and requests on other pages stay unchecked.
- Require a fresh test class, a verified adult test teacher and two distinct verified adult test students for live acceptance. The earlier [class exchange](../../architecture/reviews/HOSTED_STUDENT_TEACHER_2026-12-27.md) cannot substitute for this test.
- Plan the smallest change to the existing private service. Default traffic and production stay untouched. Design approval, implementation approval and rollout approval are separate. No new services, storage, migrations, provisioned accounts or cloud changes are authorized by this document.
- After enrollment passes, tackle live AI and recommendations, then File, then live 3D. Review each independently before building it.

## Approaches

| Approach | Consequence | Decision |
| --- | --- | --- |
| Apply only the reviewed enrollment changes to the verified deployed source | Keeps unrelated product changes outside the release. Needs a separately approved private revision. | Founder’s choice |
| Prepare tests and wait for another hosted release | Leaves ordinary teacher approval unavailable until that release. | Fallback if rollout is deferred |
| Upgrade the whole private backend | Also brings in unrelated File, live classroom and database dependencies. | Deferred |

A class-wide approval can enroll a student who arrived after review. Never omit the enrollment IDs, retry with a broader audience or reuse the previous one-class workaround.

## What is running

On 27 December the paired launcher pointed to `worktree-v82` on the existing `visionary-staging` service in `visionary-product-dev-174851`, region `asia-south1`. Its revision `visionary-staging-workspace-apps-20261221` received no default traffic. The default revision was `visionary-staging-g6ec1ae168123` at 100%. Recheck both before any later action.

We matched the full product image digest to Cloud Build `8f9d97be-cb11-48cf-afaa-4b454e2b954a` and read source generation `1797837474285016` in memory. The five Classroom files checked matched repository revision `78e4b87e1` after line-ending normalization. That comparison establishes the baseline for those files only.

The deployed controller accepts only a command ID and version. Its transaction updates every pending, unrevoked request in the class. The latest portal submits an explicit list, so the old controller returned HTTP 400. The repository already contains list validation, access checks and the narrower transaction. Use just those changes. Keep the deployed database schema, grants, task workers and SQL proxy unchanged.

## Proposed interaction

Both the Students screen and the invitation sheet should use the same controls. The overview leads to that review. Use native checkboxes, readable names and the existing avatar. For similar names, show the already available request time and device. Avoid email addresses and internal IDs. Where names remain ambiguous a teacher can leave them pending.

> **Join requests** &nbsp; 2 shown\
> ☐ Select shown\
> ☑ Mira &nbsp; · &nbsp; Laptop\
> ☐ Sam &nbsp; · &nbsp; Phone\
> **1 selected** &nbsp;&nbsp; Review 1 request

Start with none selected. “Select shown” applies to all loaded rows represented in that list at that moment. It excludes pages that have not loaded. A mixed selection is visibly indeterminate. “Show more requests” adds unchecked students. Teachers can act on a partial list. Review shows only selected names, the exact class and the count. **Approve 1 request** is the only action that grants access. Back returns to selection and Cancel or Escape exits without writing. Keep any remaining requests visible after partial success.

Support keyboard and screen reader use, phone widths from 320 CSS pixels, enlarged text, light and dark themes, reduced motion, English, Hindi and Bengali. Keep a single primary action in the visible step. Use existing product components and focus behavior.

## Proposed safety and recovery rules

1. A teacher’s pending-list response advertises support with `approvalMode: 'reviewed_ids'`. Older or unknown responses show requests read-only with an explanation. This field is a proposed interface. Authorization remains on the server. Require matching capability, account, workspace, class and cursor chain on every loaded page.
2. Reuse 20-row pages and the 500-ID command limit. Retain only explicitly checked enrollment IDs that are still visible in the same scope. Stop loading at 500, allow partial decisions, then refresh from the first page after approval. A changed or missing selected row invalidates confirmation. Loading a new page, reordering, or a new arrival cannot extend a prior selection. Close or change class, identity or workspace to discard the selection.
3. A precise confirmation freezes sorted unique IDs and one command ID. Disable duplicate submission. The teacher-only server transaction rechecks ownership, eligibility, class and pending status. A mismatch rolls back the whole batch. Return one receipt for the exact command and count. Repeat delivery of identical work must not add a learner twice. Reject command reuse with different data.
4. Confirm against fresh membership and pending reads. Preserve the exact command in memory during an uncertain response. Reconcile before offering a retry and never infer success from a missing row. A conflict requires fresh review. Clear protected names on access loss. Honor retry delays. The existing roster, invitation view, Home and student membership must converge without manual sign-out.

## Live proof and release boundary

Before rollout, review a source diff, tests, exact candidate identity, traffic snapshot, rollback procedure, any costs and whether the proposed revision shares existing infrastructure without additional requirements. Ask for separate authorization before cloud builds, publishing or tagging. Use a private candidate with zero default traffic, then route just the paired portals through the existing revision override during an approved maintenance window. Keep the original tag available for rollback.

Use only a new restricted class and the three verified test identities. Use existing isolated browser profiles for the two students on the same student origin, or verify one session at a time with private sign-in. Never copy session material. Confirm both learners are pending. Approve one from Students. Verify that only this student has access, including after refreshing. Approve the remaining learner through the invitation sheet. Verify exactly two active memberships, no outstanding requests, correct counts after reopening, and preserved earlier classwork. Exercise an arrival during review, stale decisions and uncertain responses in deterministic tests. Record whether each result was observed live or in isolation.

If the candidate fails, restore the prior paired configuration. Show the older service’s pending list read-only. Do not reverse legitimate memberships, delete test data, change default traffic or use a bulk command. The release stays open until all required live checks pass.

## Later stages

| Stage | What the user should experience | Condition for enabling |
| --- | --- | --- |
| Live AI and recommendations | A real answer grounded in allowed work, with private study protected. Advice can be absent without hiding factual feedback. | Verified generation and permissions, measured answer quality, approved cost controls and the required adaptive capability for each suggestion. Keep advice paused until then. |
| File | Existing search continues. Authorized owners can upload, organize, reopen and recover work. | Private storage, inspection, safe quotas, folder permissions and restore proven on hosted services. Keep the short availability note until ready. |
| Live 3D | A teacher and authorized student can share the same lesson state and reconnect. | Hosted session routing, independent membership checks, state recovery and immediate revocation proven through the two portals. Leave local relays off. |

Each later stage needs its own design and release decision. A separate-device exercise remains a later milestone.
