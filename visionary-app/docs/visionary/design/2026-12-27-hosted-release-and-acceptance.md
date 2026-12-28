# Hosted limitations · Release and acceptance plan

27 December 2026 · Planning only · [Enrollment design](2026-12-27-hosted-enrollment-design.md) · [Earlier evidence](../../architecture/reviews/HOSTED_STUDENT_TEACHER_2026-12-27.md)

**First outcome** — A teacher can approve one of two people asking to join the same class. The other person stays pending and cannot see the work. The teacher can later approve that person in a separate decision. No class-wide command is an acceptable substitute.

## Order and boundaries

| Order | Deliverable | Evidence needed to move on |
| --- | --- | --- |
| 1 | Individually reviewed enrollment, including a count and Select shown | Actual private service, new restricted class, two verified learners, independent review and paired recovery |
| 2 | Live Guide answers followed by eligible recommendations | Verified generation and permissions, checked failure modes and recommendation quality |
| 3 | Private File uploads, folders, quota and recovery | Inspected content, permission boundaries, confirmed saved versions and recovery |
| 4 | Live 3D between teacher and learner | Shared lesson state, reconnection, isolation and loss of access on the hosted transport |

Keep every interactive check on [Student 5197](http://student.localhost:5197/dashboard/home) and [Teacher 5198](http://teacher.localhost:5198/dashboard/home). The private backend stays remote. Do not create a local database, service, emulator, callback listener, preview port or relay. Keep all existing classes, grades and drafts intact. No implementation, deployment, provisioning, service changes or new test records are authorized by this plan.

## 1 · Enrollment

### 1.1 Establish the release baseline

- [ ] Record the working revision and the existing task state. [KAN-93](https://visionary-team.atlassian.net/browse/KAN-93) covers the broader role and enrollment lifecycle and was in Testing on inspection. This exercise cannot close all of it. The existing task branch differs from this checkout. Reconcile its evidence with the owner before integration. Never merge it wholesale into the private release.
- [ ] Re-read the private tag, both container digests, identity, service configuration and traffic split without copying secret values. Check the candidate against the deployed source. Compare defaults again after every traffic-sensitive step.
- [ ] Confirm the source archive is the one that built the product image. On inspection the product digest was `sha256:fd3d18039abe4312e6080f06c1503e2ad445e9e6116796a4a498698b8f43d1e8`. The [design](2026-12-27-hosted-enrollment-design.md) records the build ID and source generation. A changed digest requires a fresh comparison.
- [ ] Review the limited difference in `backend/upstream/backend/src/classroom/`. The deployed contract, controller and service need the reviewed-list behavior. The deployed scope and database helpers match the current versions. Existing enrollment updates use the existing status and joined-time fields. Expect no schema or permission change. Stop the release if that assumption fails.
- [ ] Keep the candidate free of unrelated changes to materials, live lessons, migrations, authentication, workers and the SQL proxy. The product image also packages web assets. Compare both the API diff and the packaged web assets against the baseline. Keep the frontend worktree and hosted candidate identities separately traceable.

### Contract to verify

| Checkpoint | Evidence |
| --- | --- |
| Teacher reads the pending list | A valid role, account, workspace, class and cursor chain on every page. Never act on an old or inconsistent capability response. Use the read-only explanation proposed in the design. |
| Teacher explicitly confirms | One version 1 command with one new command ID and 1–500 unique enrollment IDs. Compare the sorted requested IDs with the checked rows. The normal JSON limit is 24 KiB. |
| Service processes the request | Use `joinApproval` in `classroom-contract.ts` and the controller, then `approveJoinRequests` in `classroom.service.ts`. Require teacher authority and an eligible pending row in this class for each ID. A count mismatch must abort the transaction with HTTP 409 and `join_requests_changed`. |
| Service acknowledges | Require the same command and class, `state: 'joined'` and the exact count. An identical retry can return the same receipt. Reusing the command ID for other work must fail. |
| Teacher sees the result | Check fresh pending and active lists by enrollment ID across pages. A missing pending row by itself proves nothing. Show remaining requests, including any new arrivals, without silently selecting them. |

### 1.2 Verify behavior before requesting a rollout

These are acceptance criteria for the selected behavior. No approval has been sent as part of planning.

| Situation | Expected result |
| --- | --- |
| No selection, one selection, all shown | Start at zero. Approval requires a selection. The visible number, names at confirmation, transmitted IDs and receipt count agree. |
| Two learners with the same name | Independent selections by enrollment ID. The teacher can inspect request time and device. No email or account identifier in the interface. |
| Twenty requests and a twenty-first on the next page | Select shown affects twenty. Loading the next page adds one unchecked row. A teacher can approve one without loading every page. |
| Late arrival or equal-count replacement | No new person is selected implicitly. A changed selected request cancels the prior confirmation. |
| One stale, revoked, foreign or ineligible ID in a group | No partial membership changes. The teacher must see the current requests before deciding again. |
| Missing, empty, duplicate, malformed or oversized ID list | Reject before mutation. Verify the exact 500-ID limit and HTTP body limit. Never silently truncate. |
| Double click, duplicate tab, delayed response or lost receipt | One membership effect. Only an identical command may replay its receipt. A changed selection requires a new decision. |
| Wrong class, account, role or workspace | No protected names or class access. Return to the correct context without restoring old choices. |
| Server unavailable, old version or throttling | Keep legitimate records. Never broaden approval. Respect retry timing and provide an accurate recovery action. |
| Cancel, Escape, switched class, network loss, cleared session | No accidental write. Restore appropriate focus. Discard obsolete confirmation and protected selection. |
| Phone and keyboard use | Verify 320, 390, 768 and 1024 CSS pixels, enlarged text, keyboard-only navigation, screen reader names, focus, contrast and translated counts in English, Hindi and Bengali. |

**Permitted checks after build approval.** Run in process with the existing `scripts/test-without-listeners.mjs` guard. Start with `frontend/tests/classroom-join-review.test.mjs`, `frontend/tests/classroom-live-updates.test.mjs`, `frontend/tests/classroom-scope.test.mjs`, `frontend/tests/worktree-cloud.test.mjs` and `infrastructure/gcp/tests/classroom-grants.test.mjs`. Add coverage for selection and the hosted contract. Check both frontend types, targeted lint, and client, server and product API compilation without serving a build.

**Excluded checks.** The main `backend/tests/contracts/classroom/classroom.test.mjs` fixture requires a local PostgreSQL database and creates roles and schemas. Do not run that fixture or point it at the private service. Use its rejection, atomicity, paging and replay cases as a reference. Keep real transactional behavior explicitly unverified until observed on an authorized hosted environment. Never infer it from a simulated transaction.

### 1.3 Ask for permission at the actual release boundary

- [ ] Present exact reviewed source, candidate contents, expected cost, known unexercised cases, verified login arrangement and a rollback record. Ask separately before any cloud build, artifact publication, private revision, tag change, portal restart or live write. A new revision counts as a deployment even with zero default traffic.
- [ ] If authorized, use the existing private service and a unique private candidate tag with zero default traffic. Preserve the old tag. Avoid the production workflow and any automatic promotion. Verify that the current default revision retains its full share. Check authenticated readiness before routing either portal to the candidate.
- [ ] Use the existing `VISIONARY_WORKTREE_REVISION_TAG` override for the pair, leaving the repository default alone during the trial. Confirm both ports belong to the expected paired process, both accounts have saved work and no requests are in flight. Do not interrupt an unrelated listener. Check fresh authenticated pages on both sides and verify both reach the same candidate. HTTP 200 on readiness alone is insufficient.
- [ ] If any authorization or resource is missing, leave the pair on the existing service. Record the precise untested outcome. A private candidate passing its checks does not authorize changing default traffic.

### 1.4 Live acceptance script

Use synthetic data only. Verify one adult test teacher and two separate adult test student accounts. There is evidence for one student session so far. Confirm the second privately before starting. Use separate existing browser profiles on 5197 or sequential private sign-ins there. Keep Teacher on 5198. Never copy cookies, request passwords in chat or sign out someone else’s active session.

| Step | Teacher on 5198 | Students on 5197 | Pass condition |
| --- | --- | --- | --- |
| 1 | Create a fresh restricted class with no members. | A and B each request access once. | Two distinct pending rows and zero active members. |
| 2 | Close the test join code. Select only A. Review and cancel. | Both check Classes. | No write. Both still waiting. |
| 3 | Review A again and approve once from Students. | A opens the class. B refreshes, then tries the same student class link. | Only A is active. A gets class detail. B stays pending and receives no protected content. |
| 4 | Open the invitation sheet. Check B is the sole pending person. | A reopens the class. B remains pending. | Home, roster, invitation sheet and student access agree. |
| 5 | Use Select shown. Review B and approve once. | Both reopen the class independently. | Exactly two distinct active memberships, no pending rows or duplicate events. |
| 6 | Reopen Gradebook and the roster. Check prior test class counts read-only. | Both reopen after an approved restart of the paired UI. | Membership persists. Prior classwork is intact. Neither student acquires teacher privileges. |

In step 3, compare the authenticated class detail request on 5197 for each account. Expect HTTP 200 for A and HTTP 404 for B. The page shell alone can return 200 for both. B may see a waiting entry with the class name. B must never see A’s cached detail, even during the switch. After step 5 both detail requests must return 200. This exercises the real access check on an empty class without publishing an assignment.

Record only synthetic labels, build and revision references, counts, status codes, role-specific results, time and the reviewer’s decision. Avoid join codes, names, tokens, answer text and protected screenshots. A single student, local simulation, previous exception, or successful class creation alone cannot pass this check.

### 1.5 Stop and recover safely

If a student gets unexpected access, stop all further test writes and use the existing incident and access-remediation process immediately. Reverting a UI or service revision does not undo membership. Do not silently delete, revoke or recreate accounts. For broken routing, failed authentication, nonmatching receipts, incorrect counts or degraded readiness, restore the recorded paired configuration and verify both pages and default traffic. Keep all pending requests intact. Document the failure and obtain a fresh review of any proposed correction.

## 2 · Live AI, then recommendations

1. Inventory the existing authenticated intelligence status, approved providers, worker readiness, rate and spend limits, source access and retention. The inspected revision had Guide history enabled and Guide runs and adaptive practice disabled. History alone does not demonstrate generation.
2. Qualify a real Guide response with an allowed test lesson. Check private study stays private, unavailable material is excluded and revocation blocks later access. Exercise timeout, cancellation, an unavailable worker and a duplicate retry. Record the provider version and outcome without retaining learner text.
3. Keep recommendations off until the relevant live capability is proven. Require an approved evaluation set, acceptable latency and spending limits before enabling anything. For adaptive practice, verify that each answer references a permitted candidate in the current published source. For teacher actions, preserve explicit human review. Never generate or release a grade automatically.
4. Verify matching eligibility on server render and client navigation. Check old cached results, account switches and errors. On loss of capability, hide suggestions and keep assigned work, released feedback and private drafts usable. Restore the paused settings on failure.

**Relevant source** — `backend/upstream/backend/src/guide/intelligence-gateway.ts`, `guide/ask-run-worker.ts` and `learning/practice-guidance.ts` under the same source root. In the frontend check `src/lib/workspaceProvider.js`, `src/hooks/useContinuityNext.js`, `src/entry-server.jsx` and `tests/home-hosted.test.mjs`. Unavailable hosted dependencies require a new decision.

## 3 · File uploads, folders and recovery

1. Verify approved private quarantine and original-object storage, inspection, service identity, grants and schema compatibility. The inspected project has an inspection service. Neither expected workspace bucket was present. No bucket creation is included in enrollment.
2. Preserve search across the seven editors. Leave the short upload notice until the real service is ready. Never substitute a general Firebase bucket, original editor content or computer storage.
3. With authorized synthetic content, verify upload intent, resumable chunks, size and digest checks, inspection, one immutable ready version and an accurate quota charge. A rejected or interrupted transfer must never publish an unsafe file. Repeat completion without duplicates.
4. Prove folder creation, move, title search, My files scope, download equality, access revocation and recovery after reload. Test conflicting edits, interrupted restores and quota exhaustion. An unavailable or forbidden link must never broaden the result list. Record recovery and retention behavior without deleting earlier work.

**Relevant source** — `backend/upstream/backend/src/workspace-files/`, `frontend/src/services/workspaceFilesClient.js`, `frontend/src/components/dashboard/SavedAppLibrary.jsx` and `frontend/tests/file-hosted-library.test.mjs`. Review inspection and object access independently before allowing writes.

## 4 · Hosted live 3D

1. Check whether existing infrastructure supports authenticated shared rooms across instances. The repository hub holds room state in process. Demonstrate cross-instance delivery or keep the feature disabled. Do not rely on a single successful connection.
2. Plan the hosted connection through the same origins. Require teacher control, active enrollment, origin checks, authorized scene values and session-bound messages. Send only public scene state. Keep private questions, choices and rehearsal results outside the channel.
3. Verify join in progress, teacher reconnect, stale frame rejection, network interruption, class change, end of lesson and revoked membership with the approved test identities. Verify that other classes cannot receive events.
4. On failure, remove access to the live action and retain normal classwork. Keep the machine-only relay off.

**Relevant source** — `backend/upstream/backend/src/classroom/classroom-live.hub.ts`, `classroom-live.socket.ts` in that directory, `frontend/src/services/classroomLive3d.js`, `frontend/src/pages/dashboard/AccountClassroom.jsx` and `frontend/tests/classroom-live-3d.test.mjs`. A new transport or cloud resource needs separate approval.
