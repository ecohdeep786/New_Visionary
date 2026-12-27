# Hosted individual enrollment approvals

27 December 2026 · Private development · Two-student verification passed

The test teacher approved one learner while the other remained pending and could not read the class. Both memberships survived the portal restart. Only [Student on 5197](http://student.localhost:5197/dashboard/home) and [Teacher on 5198](http://teacher.localhost:5198/dashboard/classes) used this route. Default traffic stayed on its original revision.

## Scope and review

The owner authorized deploying the reviewed enrollment change on the existing private service and testing one new class with dedicated accounts. Codex carried out the rollout and observed the signed-in browser sessions. The independent reviewer `enrollment_source_review` accepted the exact source, deployed revision and hosted two-student trial after checking the artifact, routing, readiness and request sequence. The reviewer used redacted server logs to corroborate the browser observations. Those logs alone do not identify which learner made a request.

The [candidate review](HOSTED_ENROLLMENT_CANDIDATE.md) covers the implementation on `codex/phase-a-file-classroom` from `cd39479ac` through `5dd98274204c54560adeb57ad0cd02ac94e1f341`. Published dev was `dda51dfc5303470feef2c68ec5ba344057d004d6`. This result covers [Task 7](../../visionary/design/2026-12-27-hosted-enrollment-plan.md). [KAN-93](https://visionary-team.atlassian.net/browse/KAN-93) remains open for broader requirements, including teacher verification and invitation lifecycle. No code from its older branch was incorporated.

## What shipped

| Check | Result |
| --- | --- |
| Private service | `visionary-staging` in `visionary-product-dev-174851`, `asia-south1`, generation 36 → 37 |
| [Cloud Build](https://console.cloud.google.com/cloud-build/builds/ca2c19f7-bd7a-4b51-8ab3-1c04b45d7e84?project=visionary-product-dev-174851) | Succeeded using source generation `1798356766045417` |
| Candidate manifest SHA-256 | `9ef013de06314f96ba59bb1a31e4548b684d04ef6fe12d9de47b97d29f5c476c` |
| Product image | `sha256:a82f35e84656a1eaa4293f7cf57a7b042ecab7744f0b234eb144b145c78c0fee` |
| Private tag | `enroll-5dd982742-1227` → `visionary-staging-enroll-5dd982742-1227` with 0% of default traffic |
| Default routing | `visionary-staging-g6ec1ae168123` retained 100% throughout. All six prior tag routes were preserved. |
| Readiness | At rollout and after recovery, anonymous access returned 403 and the authorized invoker received 200 with the reviewed release ID. |

The image retained all 12 original layers. Its only added layer contained `classroom-contract.js`, `classroom.controller.js` and `classroom.service.js`. The files matched the isolated candidate compilation after line-ending normalization. The existing web assets, dependencies, proxy, service identity and access policy were preserved. No schema migration, new service, local backend, background job, ML change or production rollout was involved.

## Observed on both portals

All times are UTC on 27 December. The existing test teacher and learner A kept their signed-in sessions. Learner B used a separate browser profile on the same Student origin. For B, the operator registered one synthetic adult test identity. The signup screen included the product's Terms and Privacy Policy notice. The email-link flow was rate limited and the reserved test address had no mailbox. The operator marked only this new identity's email verified via Firebase Admin. No existing account, role, custom claim or sign-in policy was changed. Email delivery remains untested.

| Time | Teacher action and pending / active counts | Observed outcome |
| --- | --- | --- |
| 07:35–07:37 | Verified the tagged revision and connected both portals. | Teacher received `approvalMode=reviewed_ids`. Earlier class and work were readable. |
| By 08:00:23 | Created one fresh class. Closed the code after both learners requested access. **2 / 0** | Both learners saw a waiting state. Students started with nobody selected. Reviewing A showed exactly one name. Cancel cleared the selection and returned focus without a write. |
| 08:01:42 | Confirmed only A in Students. **1 / 1** | The server acknowledged one approval with HTTP 200. A appeared once in the roster. B remained the only pending learner. |
| 08:02:40 | Checked the same class link from both signed-in profiles. **1 / 1** | A received HTTP 200. B still saw a waiting entry after refresh. Opening the link as B returned HTTP 404 with no protected details. |
| 08:04:30 | In Invite, Select shown included only B. Escape returned focus without submitting. Reselected B and confirmed. **0 / 2** | One further approval returned HTTP 200. Both learners could open the class with HTTP 200. Both were limited to learner views. The new Gradebook was empty. |
| 08:06:09 onward | Restarted the portal pair together and reopened the class. **0 / 2** | All three sessions survived. Each learner reopened the class, and the teacher saw two distinct members, no pending requests and a closed code. The previous class still contained its original member and two reviewed assignments. |

The hosted request sequence contained one class creation, two join requests and exactly two successful approvals. The test class remains closed to new code entries. The earlier class was read-only.

## Interface and limits

- Both populated approval surfaces and their confirmation dialogs fit the 320, 390, 768 and 1024 CSS pixel targets, allowing for browser rounding. No overlap or horizontal clipping was observed. At the narrowest width both surfaces also passed the dark appearance and reduced motion checks. Keyboard checks included Space, Enter, Cancel, Escape and focus return.
- After B's approval, an already-open Home page briefly continued to show the waiting state. Visiting Classes and returning refreshed it. The class access checks and membership counts were correct. No additional product change was made for this observation.
- The [guarded source checks](HOSTED_ENROLLMENT_CANDIDATE.md) passed 55 of 55 cases, including six also run against the isolated patched archive. Command replay, conflicts, later arrivals, mixed server capabilities and alternate language copy have isolated coverage. They were not forced against the hosted service. Live enlarged text, assistive technology, alternate locales and a routing rollback remain unverified.

## Recovery and current route

The running pair retained the deployed private tag through the restart using `VISIONARY_WORKTREE_REVISION_TAG`. The launcher default remains `worktree-v82`. A fresh launch without the override returns to the prior revision, `visionary-staging-workspace-apps-20261221`. To recover from a routing problem, stop new approvals, restore that prior tag for both portals, then check readiness, authenticated access for both roles and unchanged default traffic. Routing changes cannot reverse an enrollment. Follow the [release and recovery procedure](../../visionary/design/2026-12-27-hosted-release-and-acceptance.md) for any incorrect access.
