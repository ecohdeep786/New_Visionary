# Product journey repairs implementation plan

> For agentic workers, use superpowers:subagent-driven-development to execute and review the independent tasks.

## Goal
Fix the reproducible failures from the [product check](../../architecture/reviews/PRODUCT_JOURNEY_CHECK_2026-12-27.md) and verify the student and teacher journeys on the two local portals.

## Architecture
Keep release and membership decisions on the server. Use the current classroom submission and assignment to open private practice. Restore reviewed versions with optimistic concurrency and stable command identities. Store only an explicitly saved public model and controls for later review on this device.

## Tech stack
React, Vite, NestJS, Prisma, PostgreSQL 16, Node 24, node:test and browser checks.

## Global constraints

Work from the existing product branch at the verified dev base 6941a25f7. Preserve English, Hindi and Bengali labels. Avoid changes to real grades, eligibility policy, consent, payments or external services. Keep private text out of links, logs and model bookmarks. Use synthetic fixtures for writes. Integrate into dev only.

See the [verification record](../../architecture/reviews/PRODUCT_JOURNEY_REPAIRS_2026-12-27.md) for tested scope and open release checks.

## Work and verification

- [x] **Recovery** — reproduce dirty and stale restores in WorkspaceDocuments, WorkspaceFiles and their contracts. Guard pending work, bind restores to reviewed state and exercise retries, long history and local date boundaries.
- [x] **Class access** — reproduce approval races and class duplication in classroom.test.mjs. Update the Classroom client and service to approve reviewed requests only and omit live grants from copies. Verify stale and repeated actions.
- [x] **Setup** — test incomplete open boards, corrected retries and switching teacher context. Repair useClassroomDraft and ProductSetupFields. Check public eligibility, preview labels and supportCopy in all three languages.
- [x] **Student continuity** — exercise both rehearsal cases from ClassroomWorkPanels. Keep feedback with its reviewed assignment. Test ExploreStage on short screens and expose the current explanation and optional question draft. Verify return, progress and keyboard access.
- [x] **Live review** — test ClassroomLive3d after a control change, end, reload and removal. Scope saved public scenes to the current account and classroom. Recheck the live relay including late joins and private exploration.
- [x] **Access and layout** — exercise real role components and services for family notifications, revocation and invitations. Reproduce the Meetings layout at 320 px and retest larger sizes and languages.
- [x] **Local verification** — run focused failing regressions before repairs and rerun after. Refresh inventories, run npm run check and isolated backend suites, exercise both portals and record limits.

## Integration gate

Stage owned paths only, commit and push. Obtain independent review of that exact commit, integrate into dev and verify the remote result. Record the decision and commit IDs with the merge.

## Review focus

Check concurrent edits and retries, late enrollment, server access at every return, private data across role changes, and phone controls with translated text. Document remaining service and physical-device checks separately.
