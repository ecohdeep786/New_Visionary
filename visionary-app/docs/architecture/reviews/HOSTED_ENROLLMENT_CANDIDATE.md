# Individual enrollment approvals

27 December 2026 · Source accepted for a private trial · Live verification pending

## Scope and decision

Teachers can select individual requests or everyone currently shown in Students and Invite. The confirmation lists the chosen names and count. Later arrivals stay pending. Students continue to enter the existing eight-digit code. Older or mixed server responses allow teachers to read valid requests and prevent all approvals.

The owner limited this work to new controls after a review of 309 Jira issues and 150 GitHub branches. Of 129 issues in Testing, 106 had a branch with the issue key in its name. The other 23 need a separate trace. History and file matches alone do not establish acceptance.

- [KAN-93](https://visionary-team.atlassian.net/browse/KAN-93) remains in Testing. Its [original branch](https://github.com/ecohdeep786/New_Visionary/tree/codex/principal-kan-93-classroom-roles) at `22d421e01791bad693df38facf7cf533276a8840` was 1,212 commits behind dev and 38 ahead. It contributes no code here. Separate teacher verification and expiring invitations for a named student remain outside this change. [KAN-39](https://visionary-team.atlassian.net/browse/KAN-39) remains in progress.
- Codex implemented the [approved design](../../visionary/design/2026-12-27-hosted-enrollment-design.md) on the existing portal branch `codex/phase-a-file-classroom` from `cd39479ace41462b43777416b3f872e69f5e3ce7` through **`5dd98274204c54560adeb57ad0cd02ac94e1f341`**. Published dev was `dda51dfc5303470feef2c68ec5ba344057d004d6`. The portal branch includes work before this range that is outside the review.
- The scoped changes cover Classroom request capability, selection, reconciliation, both teacher views, translated copy, styles and tests. No migration, ML, worker, storage or authentication change. No branch retirement, dev integration, Jira transition or release.

## Independent review

On 27 December the independent agent `enrollment_source_review` accepted the three-file API comparison and requested changes to the interface at `db9e6896e4e76634109dec5e1bbb2febc679eb03`. Regression tests reproduced the findings. The corrected source keeps Invite mounted as a class fills, discards stale roster pages, shows authorized requests after a server downgrade, shares the retry deadline, cancels reads and clears both views on denial, and handles Escape at the dialog.

The same verifier **accepted the limited source at `5dd98274204c54560adeb57ad0cd02ac94e1f341`** after independently running the hook and screen suites with the listener guard. All 16 passed with no skips. Two TanStack observers lost their cached rows on denial and a late response could not restore them. The verifier checked that the tested files matched the commit. The decision covers source and isolated tests only.

## Existing service and proposed API change

The private `worktree-v82` tag on `visionary-staging` in `asia-south1` pointed to `visionary-staging-workspace-apps-20261221` with no default traffic. Revision `visionary-staging-g6ec1ae168123` retained 100% of default traffic. Read-only inspection identified the following inputs.

| Evidence | Value |
| --- | --- |
| Global build in `visionary-product-dev-174851` | `8f9d97be-cb11-48cf-afaa-4b454e2b954a` |
| Source object | `gs://visionary-product-dev-174851-build-source/source/1797837464.328282-8a03e80ba15d4af5a88358183135dbf7.tgz#1797837474285016` |
| Product image | `sha256:fd3d18039abe4312e6080f06c1503e2ad445e9e6116796a4a498698b8f43d1e8` |
| SQL proxy | `sha256:d3e789e2d9fab9a3fdcb7c177dec9d42f76ccab97dd488e252290f3f3010a116` |
| Original manifest | `eab9bb6ff21a520a5d1ac82d1b9122fb56f6d9e0c53eaea377627a06ab91545b` |
| Proposed manifest | `9ef013de06314f96ba59bb1a31e4548b684d04ef6fe12d9de47b97d29f5c476c` |
| Reviewed comparison `enrollment-only.patch` | `15729b0f325024a654ca2759052157abc4a8ead4deeb322972c2e8040aa15b62` |

The manifests hash 1,257 regular file entries with SHA-256. Sort the application-relative paths, append a space, the lowercase SHA-256 of each file's original bytes and LF, then hash the concatenation. For the proposed tree, substitute only the three changed files with original line endings. The separate test harness is excluded.

The archive's five Classroom files matched `78e4b87e1` after normalizing line endings. That comparison is limited to those files. The service keeps the original scope and database helpers. The proposed edits to `classroom-contract.ts`, `classroom.controller.ts` and `classroom.service.ts` require 1–500 unique IDs, advertise `reviewed_ids`, enforce teacher ownership, target only the requested pending rows and throw on a count mismatch inside the command transaction. The independent reviewer reproduced all five resulting files from the patch. The final interface correction changed no API files.

Keep the original web assets, dependency lock, schema, runtime, proxy, service identity, grants and launch configuration. The portal worktree's schema and lock differ from the deployed archive. The isolated compile used archived inputs. No image was built or published and no private tag was changed.

## Verification record

Codex ran the [Task 6 commands](../../visionary/design/2026-12-27-hosted-enrollment-plan.md) on Windows with Node 24.24.0 and `scripts/test-without-listeners.mjs`. Times below are local on 27 December 2026, UTC+05:30. Each command exited 0.

| Time | Verification | Observed result |
| --- | --- | --- |
| 12:34 | Patched archive API, generated Prisma client 5.22, product TypeScript compile and isolated contract suite | 6/6 passed using the archive schema and lock. No database connected. |
| 12:39–12:40 | Targeted ESLint, frontend `jsconfig.json`, `tsconfig.domain.json` and API `tsconfig.product.json` | No diagnostics |
| 12:40 | Guarded Node test runner with concurrency 1, nine enrollment, scope, cloud and grant suites | 55/55 passed, zero failures or skips. Includes the six contract cases. |
| 12:41–12:42 | Vite client and server builds | Both passed. Existing warning about static and dynamic imports of `StudentPage.jsx` remains. |
| 12:42–12:43 | Authenticated [Student](http://student.localhost:5197/dashboard/home) and [Teacher](http://teacher.localhost:5198/dashboard/classes) | Both dialogs opened without horizontal overflow and returned focus on Escape. Student described the teacher review step. No submission or class change. |

The isolated checks covered duplicate names, pagination, a later arrival, explicit confirmation, command replay, conflicts, uncertain receipts, stale or invalid data, active and pending reads, language coverage and shared cache behavior. In the existing live class there were no pending requests. The join and empty invitation sheets also fit the earlier 320, 390, 768 and 1024 target widths. No populated hosted review, real rollback or assistive technology pass is claimed.

## Before any live trial

Follow [release and recovery](../../visionary/design/2026-12-27-hosted-release-and-acceptance.md#13-ask-for-permission-at-the-actual-release-boundary). Obtain owner approval before any potentially billable build, publication, private revision, tag, paired restart or test writes. Reconfirm the baseline, credentials, restrictions and image contents before routing the pair. Only one dedicated student session was evidenced. Verify a dedicated teacher and two distinct test students privately, preserving existing accounts.

Use a fresh class and require pending/active counts of **2/0 → 1/1 → 0/2**. After approving A, prove access for A and no access for B, then approve B separately through Invite. Verify database authority, all-or-nothing rollback, keyboard and assistive technology, translated layouts, enlarged text, themes, reduced motion, and recovery after restart.

Keep default traffic unchanged. Route only the two existing portals through the approved private tag using `VISIONARY_WORKTREE_REVISION_TAG`. To recover, stop writes, restore the previous paired setting for `worktree-v82`, restart the pair during the authorized window and verify both roles. Routing cannot undo membership changes. Hosted acceptance stays open until independently verified.
