# Hosted Enrollment Approvals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal** — Let a teacher approve exactly the students they selected and prove the difference between approved and pending access on the private service.

**Architecture** — Extend the existing teacher pending-list response with one capability field. Both teacher views share the same selection, confirmation and recovery logic. The authenticated service validates every requested enrollment inside one transaction.

**Tech stack** — Node 24, React, TanStack Query, Vite, Node test runner, NestJS, Prisma, existing hosted PostgreSQL and Cloud Run.

**Spec** — [Approved enrollment design](2026-12-27-hosted-enrollment-design.md) · [Release checks, rollback and later stages](2026-12-27-hosted-release-and-acceptance.md) · [Earlier live evidence](../../architecture/reviews/HOSTED_STUDENT_TEACHER_2026-12-27.md)

27 December 2026 · Design approved for planning. Implementation and rollout each need a separate decision. No task below has been executed.

## Global Constraints

- Reuse [Student 5197](http://student.localhost:5197/dashboard/home) and [Teacher 5198](http://teacher.localhost:5198/dashboard/home). No other listeners, local services, database, relay, emulator or preview, even for tests.
- Use the live private development service only. No production action, default traffic change, new infrastructure, schema change, grant change, migration or account creation. Keep existing sessions and records read-only outside the explicitly authorized test.
- Require explicit selection, then confirmation. Never send a command without IDs. Keep the older service read-only for pending requests. No fallback to class-wide approval.
- Reuse 20-row pages, 8-second refresh, the 500-ID maximum, the 24 KiB JSON limit and the existing version 1 command. Use the current retry delay when throttled.
- Preserve English, Hindi and Bengali, keyboard and screen reader access, 320 CSS pixel width, enlarged text, light and dark themes and reduced motion. Use existing components, tokens and focus behavior.
- Do not persist protected names, selection, session material or invitation codes in evidence, application storage or logs.
- Work from `visionary-app/`. Before editing, reconcile [KAN-93](https://visionary-team.atlassian.net/browse/KAN-93) and the execution record with the owner under `AGENTS.md`. The existing Testing branch and this design checkout differ. Preserve unrelated work and record the exact chosen starting commit. Apply only reviewed enrollment changes.

## Review Focus

1. A new request appears after Select shown. The original names alone reach confirmation and the server. Task 2.
2. Two students have the same name, or a selected row changes at the same count. Keep identities distinct and invalidate stale review. Tasks 2 and 5.
3. An older page is mixed into a current list. Keep authorized rows visible, block the action and send nothing. Tasks 2 and 4.
4. A receipt is lost after approval. Check both lists before offering another action. A missing request alone cannot prove membership. Tasks 3 and 4.
5. A student switches accounts or a teacher changes class during a read. Discard old state and ignore late responses. Tasks 4 and 7.

---

## File map

| Area | Files and responsibility |
| --- | --- |
| Hosted contract | In `backend/upstream/backend/src/classroom/`, extend `classroom.service.ts`. Retain the current `classroom-contract.ts` and `classroom.controller.ts` ID checks. Only these three files may differ in the private candidate. Keep `classroom-scope.ts` and `classroom-database.ts` unchanged. |
| Selection and recovery | In `frontend/src/components/dashboard/`, create `joinSelection.js` and `joinOutcome.js`. Wire them into `classJoinRequests.js`. Reuse `frontend/src/services/classroomClient.js` and `frontend/src/hooks/useClassroomCommand.js` without changing other commands. |
| Shared interface | Update `frontend/src/components/dashboard/ClassJoinApproval.jsx`, `frontend/src/components/dashboard/WorkspaceInvite.jsx`, `frontend/src/pages/dashboard/AccountClassroom.jsx`, `frontend/src/lib/classroomCopy.js`, `frontend/src/styles/classroom.css` and `frontend/src/components/dashboard/workspace-design.css`. |
| Verification | Add one service contract test and three frontend suites below. Extend the existing join-review and live-updates suites. Record exact source and acceptance in `docs/architecture/reviews/` using `docs/architecture/delivery/TASK_REVIEW_TEMPLATE.md`. |

## Commands for the approved build session

Use PowerShell in the application root. Use the paired portal’s Node 24 runtime. The shell default observed during planning was Node 26, outside the API package’s supported range. Check the runtime and installed dependencies again. Do not start anything to resolve a mismatch.

```powershell
$Node24 = Join-Path $env:USERPROFILE '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe'
if ((& $Node24 --version) -notmatch '^v24\.') { throw 'Expected Node 24' }
$Guard = (Resolve-Path ./scripts/test-without-listeners.mjs).Path
$GuardUri = ([uri]$Guard).AbsoluteUri
$Api = 'backend/upstream/backend'
$ApiTest = 'backend/tests/contracts/classroom/approval-without-database.test.mjs'
$Selection = 'frontend/tests/classroom-selection.test.mjs'
$Outcome = 'frontend/tests/classroom-join-outcome.test.mjs'
$Hook = 'frontend/tests/classroom-join-review.test.mjs'
$Live = 'frontend/tests/classroom-live-updates.test.mjs'
$Screen = 'frontend/tests/classroom-selection-screen.test.mjs'
function Invoke-EnrollmentChecks([string[]]$Cases) {
  & $Node24 --import $GuardUri --test --test-concurrency=1 @Cases
  if ($LASTEXITCODE -ne 0) { throw 'Enrollment checks failed' }
}
function Build-EnrollmentApi {
  & $Node24 --import $GuardUri "$Api/node_modules/typescript/bin/tsc" -p "$Api/tsconfig.product.json"
  if ($LASTEXITCODE -ne 0) { throw 'API compilation failed' }
}
```

Inspect helpers before use. The listener guard protects only its Node process. Never run a broad suite or a helper that spawns a service. In particular, `backend/tests/contracts/classroom/classroom.test.mjs` creates local database fixtures. Use it as reference only. Red means the named assertion failed for the intended reason. A missing dependency or accidental listener is a setup failure. Green means all named tests pass with no skips. For each commit, stage only that task’s named files, check the staged diff, run `git diff --cached --check` and record the resulting SHA. Keep unrelated changes out.

### Task 1 · Make the service declare exactly what it accepts

**Files** — Modify `backend/upstream/backend/src/classroom/classroom.service.ts`. Create `backend/tests/contracts/classroom/approval-without-database.test.mjs`.

**Interfaces** — Keep `joinApproval(value: unknown)` returning a command ID and frozen sorted enrollment IDs. Extend `ClassroomService.joinRequests(actor, classId, after)` with `approvalMode: 'reviewed_ids'` on every teacher page. Preserve `approveJoinRequests(actor, classId, input)` and its existing receipt.

- [ ] Import compiled modules with `createRequire(new URL('../../../upstream/backend/package.json', import.meta.url))`. Exercise the real parser, controller and service using a transaction double with a recorded update count and command store. Use a test-scoped mock of `scopedClassroom` only for the service cases. Keep actor checks and `classroomCommand` real. Use synthetic UUIDv4 IDs in ascending order. The snippets below specify test assertions. Each named scenario is a test fixture, never an additional product API.

```js
// teacher pages advertise selection, including empty and subsequent pages
assert.equal((await service.joinRequests(teacher, classId, null)).approvalMode, 'reviewed_ids')
assert.equal((await service.joinRequests(teacher, classId, a)).approvalMode, 'reviewed_ids')
assert.throws(() => service.joinRequests(learner, classId, null), e => e.getStatus() === 404)
// only the exact group can succeed
assert.deepEqual(joinApproval(command([b, a])).enrollmentIds, [a, b])
assert.equal(joinApproval(command(ids.slice(0, 500))).enrollmentIds.length, 500)
for (const list of [undefined, [], [a, a], ['bad'], ids.slice(0, 501)]) {
  assert.throws(() => joinApproval(command(list)), e => e.getStatus() === 400)
}
```

- [ ] Add controller cases for omitted IDs, extra fields and wrong version. Check that no service call occurs on rejection. Assert that a compact 500-ID request fits 24 KiB and a padded request larger than 24 KiB fails the existing JSON middleware with 413, using in-memory streams. Inspect the captured Prisma update with one selected ID and two pending students. Match the class parameter and the bound IDs in the IN clause. Exercise a count mismatch, a replay and reuse of the same command ID with different IDs.

```js
// a single decision cannot include another pending student
assert.equal(updateClassId, classId)
assert.deepEqual(boundEnrollmentIds, [a])
assert.match(updatePredicate, /status='pending'/)
assert.match(updatePredicate, /revoked_at IS NULL/)
// one eligible update for two IDs must reject and save no receipt
await assert.rejects(approvePair(), e => e.getStatus() === 409 && e.getResponse().code === 'join_requests_changed')
assert.equal(savedReceipts.length, 0)
// same decision replays once, a different decision cannot reuse the ID
assert.deepEqual(await replayOriginal(), originalReceipt)
assert.equal(successfulUpdates, 1)
await assert.rejects(reuseWithDifferentIds(), e => e.getStatus() === 409)
assert.ok(Buffer.byteLength(JSON.stringify(command(ids.slice(0, 500)))) <= 24 * 1024)
assert.equal(oversizeError.status, 413)
```

- [ ] Run `Build-EnrollmentApi` then `Invoke-EnrollmentChecks -Cases $ApiTest`. Expect the capability assertion to fail because the field is absent. Existing exact-ID protections should already pass on the design checkout.
- [ ] Add the field to the teacher pending-list return value only. Keep the scope, unrevoked pending status, enrollment eligibility, bound ID predicate and count check in the same transaction. If the chosen implementation branch lacks these protections, port only the corresponding parser, controller and approval method changes from `61323e836` and review those three files explicitly.
- [ ] Recompile and repeat the same check. Expect green. Record that transaction doubles cannot prove hosted permissions or database rollback.
- [ ] Commit **Advertise reviewed enrollment support on teacher request pages**.

### Task 2 · Make the displayed students the only selectable group

**Files** — Create `frontend/src/components/dashboard/joinSelection.js` and `frontend/tests/classroom-selection.test.mjs`.

**Interfaces** — Consume `scope`, `classId` and the existing infinite query. Export `joinList(scope, classId, requests)` returning `{ mode, rows, more, scopeKey }`. Modes are `unavailable`, `readOnly` and `selectable`. Export `reviewSelection(list, checkedIds)` returning a frozen `{ scopeKey, ids, rows }` or `null`, and `sameReview(review, list): boolean`. Use arrays of enrollment ID strings. A row contains the existing enrollment ID, name, photo, device and request time.

- [ ] Write the following cases using the existing valid page shape from `classroom-live-updates.test.mjs`. Generate 501 ordered UUIDv4 values and real page parameters starting at null. Use the same name for A and B.

```js
// explicit choices survive append without selecting new rows
assert.equal(reviewSelection(first20, []), null)
assert.deepEqual(reviewSelection(first20, [b]).ids, [b])
assert.equal(reviewSelection(first20, [ids[20]]), null)
assert.equal(sameReview(reviewSelection(first20, ids.slice(0, 20)), first21), true)
assert.equal(sameReview(reviewSelection(first20, [a]), renamedA), false)
assert.equal(sameReview(reviewSelection(first20, [a]), replacementA), false)
assert.equal(first20.more, true)
assert.equal(first500.more, false)
assert.equal(reviewSelection(first500, ids), null)
// pages are one continuous authorized list
for (const list of [legacy, unknownMode, mixedMode]) {
  assert.equal(list.mode, 'readOnly')
  assert.ok(list.rows.length > 0)
  assert.equal(reviewSelection(list, [a]), null)
}
for (const list of [foreignScope, wrongClass, duplicateId, brokenCursor, paused, denied]) {
  assert.deepEqual(list.rows, [])
}
```

- [ ] Run `Invoke-EnrollmentChecks -Cases $Selection`. Expect missing selection exports.
- [ ] Implement `joinList`. Require teacher, version 1, matching UID, workspace, role and class, strict ID order across pages, no repeats, at most 20 rows per page, matching page parameters, last-ID cursors and consistent `hasNextPage`. Hide all rows on invalid scope, data or read failure. Only consecutive pages all advertising `reviewed_ids` allow selection. Keep a valid read-only list pageable. Stop at 500 displayed rows. Disable actions while refreshing.
- [ ] Implement `reviewSelection` and `sameReview`. Derive the scope key from account, role, workspace and class. Reject empty, duplicate, excessive and absent IDs. Copy and freeze selected rows in sorted ID order. Compare the scope and those rows’ identity and visible details at confirmation. Unchecked additions leave the review untouched.
- [ ] Repeat `Invoke-EnrollmentChecks -Cases $Selection`. Expect green, including a valid 20-row page with an unloaded next page.
- [ ] Commit **Limit enrollment decisions to explicitly checked visible students**.

### Task 3 · Check what actually happened after a write

**Files** — Create `frontend/src/components/dashboard/joinOutcome.js` and `frontend/tests/classroom-join-outcome.test.mjs`.

**Interfaces** — Consume Task 2’s frozen review and `classroomClient` methods `joinRequests(classId, after, signal)` and `roster(classId, after, signal)`. Export `readJoinOutcome({ scope, classId, client, review, signal })` returning a promise of `'active' | 'pending' | 'changed'`. Unavailable, throttled, aborted or invalid reads reject with the underlying error. Never send a POST here.

- [ ] Write the cases below with an in-process client returning scripted pages. Include a selected ID on roster page two, a repeated cursor and a pending GET that loses authorization.

```js
// active and pending evidence must agree for every reviewed ID
assert.equal(await outcome([a], [b], [a]), 'active') // active, pending, reviewed
assert.equal(await outcome([], [a, b], [a]), 'pending')
assert.equal(await outcome([], [b], [a]), 'changed')
assert.equal(await outcome([a], [b], [a, b]), 'changed')
assert.equal(await outcome([a], [a], [a]), 'changed')
assert.equal(await outcomeWithRosterPageTwo(), 'active')
await assert.rejects(repeatedCursor())
await assert.rejects(deniedRead(), { status: 403 })
await assert.rejects(throttledRead(), { status: 429 })
assert.equal(writes, 0)
```

- [ ] Run `Invoke-EnrollmentChecks -Cases $Outcome`. Expect a missing reader.
- [ ] Read fresh pages from the start of both lists. Reuse the client envelope checks and require correct class, advancing ordered IDs, valid cursors and matching capability on pending pages. Stop at the end or once all target IDs have been passed. Abort on scope change. Collect just the target matches in memory. The display cap must never truncate the active roster check.
- [ ] Return active only when every reviewed ID is active and none are pending. Return pending only for every reviewed ID still pending with matching details and none active. Mixed, contradictory or missing evidence requires new review. On a failed read, offer a read retry only.
- [ ] Repeat `Invoke-EnrollmentChecks -Cases $Outcome`. Expect green with zero writes.
- [ ] Commit **Reconcile uncertain enrollment receipts against both membership lists**.

### Task 4 · Bind one teacher decision to one command

**Files** — Modify `frontend/src/components/dashboard/classJoinRequests.js`, `frontend/tests/classroom-join-review.test.mjs` and `frontend/tests/classroom-live-updates.test.mjs`.

**Interfaces** — Keep `useJoinApproval({ scope, classId, requests, client, queries, action, onApproved })`. Return `{ list, checkedIds, review, phase, notice, canSubmit, toggle, toggleShown, submit, back, cancel, check }`. Phases are `select`, `review`, `sending`, `checking`, `unconfirmed` and `retry`. `toggle(id)` changes one visible row. Other handlers take no arguments. `onApproved()` refreshes the parent after confirmed membership. Keep uncertain command state isolated from the parent’s unrelated operations. Never present a retry as safe if another command replaced its ID. Use `action.run(key, perform)` for locking and command IDs. Derive the React subtree key from the account, role, workspace and class.

- [ ] Migrate fixtures to real page parameters, capability, timestamps and explicit selection. Replace the old all-pages assertion with a valid partial selection. Carry forward the original wrong-class, wrong-account, stale, conflict, receipt and refresh assertions. Mount the real hook as in the existing React test. Exercise the following transitions inside `act`.

```js
// approve A only, including after B arrives, and ignore a duplicate click
assert.equal(approval.canSubmit, false)
assert.deepEqual(approval.checkedIds, [])
// select A, review, append B and press Confirm twice before the first reply
assert.deepEqual(approval.review.ids, [a])
assert.equal(sent.length, 1)
assert.deepEqual(sent[0].enrollmentIds, [a])
// lose the reply, check both lists, then explicitly retry while A is still pending
assert.equal(approval.phase, 'retry')
assert.equal(sent.length, 1)
assert.deepEqual(sent[1], sent[0])
// in independent cases, clear stale context and never submit to a legacy service
assert.equal(afterConflict.review, null)
assert.deepEqual(afterSwitch.checkedIds, [])
assert.equal(lateCompletionCount, 0)
assert.equal(legacyWrites, 0)
```

- [ ] Run `Invoke-EnrollmentChecks -Cases $Hook,$Live`. Expect failures for missing selection controls and the old whole-list behavior.
- [ ] Replace `reviewClassRequests` with Task 2’s explicit review. Keep polling during review, preserve the immutable in-flight decision during reconciliation and never revive an invalidated review. Change `approveClassRequests({ scope, client, classId, requests, queries, commandId, review })` to validate the frozen review against the current list immediately before posting its IDs. Retain receipt and count checks in the client. Reject stale, paused, fetching, busy and read-only states. Keep a synchronous duplicate-click lock.
- [ ] Generate one in-memory decision key on Review. Bind it to the scope and exact IDs. Back retains checks but drops confirmation. Cancel, Escape, class or account change and lost access clear protected state. A changed selected row cancels the review even if it later returns. A mixed capability or failed refresh blocks confirmation immediately. Never expand the selection on a poll. Unmount and scope changes must abort reads and suppress old callbacks.
- [ ] On a valid receipt, verify membership through Task 3 before showing success. During a lost response, keep the exact command and offer **Check status**. If already active, show the current membership without attributing it to a missing receipt. Only a still-pending, unchanged review with an uncertain write can offer an explicit retry using the same key. A failed read never triggers another POST. A valid receipt with contradictory evidence requires a fresh read and review. On reopening a dismissed sheet, load from the first page and never replay a command automatically.
- [ ] On 400 or 409 drop the decision and require a fresh list. On 401, 403 or 404 remove protected rows and stop. Clear only this account’s affected query, leaving unrelated work untouched. On 429 block manual and automatic retries for the affected request until `classroomBackoff` permits them. Test a wrong-count receipt, 503 after acceptance, 409 from another tab and a 429 with a future retry time.

```js
assert.equal(wrongCountSuccesses, 0)
assert.equal(postsAfterRecoveredMembership, 1)
assert.equal(conflictNeedsFreshReview, true)
assert.equal(requestsBeforeRetryTime, 0)
```

- [ ] Reset the scoped pending query to page one after a confirmed change. Preserve `refreshClassMembership` invalidation of roster, Home, class detail, insights and the classroom change event. Never reuse choices across views. Keep the action quiet on old services while Task 5 connects the rows.
- [ ] Run `Invoke-EnrollmentChecks -Cases $Selection,$Outcome,$Hook,$Live`. Expect green, no accidental broader command and a new command ID after a fresh decision.
- [ ] Commit **Keep teacher selection stable through polling, retries and account changes**.

### Task 5 · Use the same accessible review in both teacher views

**Files** — Modify the six shared interface files in the map. Create `frontend/tests/classroom-selection-screen.test.mjs` using `frontend/tests/helpers/reactScreen.mjs`.

**Interfaces** — `ClassJoinApproval({ scope, classId, classNameLabel, requests, client, queries, action, t, disabled, onApproved, surface })` renders the Task 4 state. Pass `classroom.name` or `selected.name` as `classNameLabel`. The surface is `'roster'` or `'invite'`. Each mounted view owns its selection. The query remains shared.

- [ ] Capture the actual controls in a mounted hook harness, render their markup with React server rendering and exercise the same handlers. Include host-level checks that each parent connects the right class and callback. Use two matching names with different request times and devices. Run the following assertions for both surfaces.

```js
// same interaction from Students and Invite
assert.equal(initial.checkedCount, 0)
assert.equal(initial.approveButton, null)
assert.equal(oneChecked.selectShown.indeterminate, true)
assert.equal(oneChecked.primaryLabel, 'Review 1 request')
assert.deepEqual(confirmation.names, [chosenName])
assert.equal(confirmation.className, selectedClassName)
assert.equal(confirmation.primaryLabel, 'Approve 1 request')
assert.equal(cancelled.writeCount, 0)
assert.equal(afterPartial.pendingCount, 1)
assert.equal(afterPartial.closed, false)
assert.equal(legacy.checkboxCount, 0)
assert.equal(legacy.approveButton, null)
```

- [ ] Run `Invoke-EnrollmentChecks -Cases $Screen`. Expect no checkboxes in the current view.
- [ ] Pass Task 2’s validated rows to the overview and both parent views. Replace the two pending-row renderers with the shared review. Keep the parent loading, empty and read-error treatment, independent active roster controls, invite code and overview link. Keep the hook mounted for the selected class during a refresh. Remove obsolete invitation-only row helpers and unused imports. Remove the `!requests.hasNextPage` auto-close rule. Leave the sheet open with remaining requests or the existing empty message. Reset additional roster pages on success.
- [ ] Check Select shown to snapshot all currently loaded IDs. Clear it to deselect them. New pages start unchecked. Use native checkboxes with the full name, local request time and device as accessible context. Set the master checkbox’s DOM `indeterminate` property for a partial choice. Offer Show more requests while `list.more` is true. At the 500-row cap, tell the teacher to finish a batch before loading more. Use **Select shown**, **{number} selected**, **Review 1 request** or **Review {number} requests** and the existing approval labels. Disable Review at zero and omit the approval control until review. Keep the existing avatar. Keep names readable without email, internal ID or color-dependent meaning.
- [ ] In review, show just the class, selected rows, count, Back, Cancel and one primary action. Focus the review heading, return focus on Back or Escape, and focus the first remaining row or empty message after approval. Never imply that dismissing a request in flight reverses it. On older services show **You can view requests here. Approvals are temporarily unavailable.** Keep navigation and read recovery available.
- [ ] Add the keys, recovery messages and Hindi and Bengali translations in `classroomCopy.js`. Use existing locale formatting for count and time. Scope spacing and wrapping to the two surfaces. Reuse the current dialog and focus trap. Test the master checkbox ref with a DOM-shaped target, including clearing mixed state. Confirm real keyboard behavior during Task 7.

```js
assert.deepEqual(checkedAfterLoadingPageTwo, firstTwentyIds)
assert.equal(masterAfterClearing.indeterminate, false)
assert.equal(escaped.writeCount, 0)
for (const locale of ['hi', 'bn']) {
  assert.notEqual(classroomCopy(locale)('Select shown'), 'Select shown')
  assert.doesNotMatch(classroomCopy(locale)('{number} selected', { number: 2 }), /\{number\}/)
}
```

- [ ] Run `Invoke-EnrollmentChecks -Cases $Screen,$Hook,$Live,$Selection,$Outcome`. Expect green for both views and all three languages.
- [ ] Commit **Let teachers review individual students in Students and Invite**.

### Task 6 · Qualify a narrow candidate without releasing it

**Files** — Read `infrastructure/gcp/Dockerfile`, `frontend/scripts/worktree-rendering.mjs`, `frontend/scripts/worktree-dev.mjs` and the three permitted API files. Create `docs/architecture/reviews/HOSTED_ENROLLMENT_CANDIDATE.md` for the reviewed source and evidence.

**Interfaces** — Input is the exact frontend and API change from Tasks 1–5. Output is a reviewed API-only source diff against the deployed archive, frontend commit, test record, explicitly open checks and rollback configuration. No upload or deployment.

- [ ] Run the following from `visionary-app/` after reviewing all helpers. Expect zero failures, skips, type errors, lint errors and listener attempts. Both builds must exit successfully. Record pre-existing warnings separately. The in-process examples use synthetic data only.

```powershell
Build-EnrollmentApi
Invoke-EnrollmentChecks -Cases @(
  $ApiTest, $Selection, $Outcome, $Hook, $Live, $Screen,
  'frontend/tests/classroom-scope.test.mjs',
  'frontend/tests/worktree-cloud.test.mjs',
  'infrastructure/gcp/tests/classroom-grants.test.mjs'
)
Push-Location frontend
try {
  & $Node24 --import $GuardUri node_modules/typescript/bin/tsc -p jsconfig.json
  if ($LASTEXITCODE -ne 0) { throw 'Frontend type check failed' }
  & $Node24 --import $GuardUri node_modules/typescript/bin/tsc -p tsconfig.domain.json
  if ($LASTEXITCODE -ne 0) { throw 'Domain type check failed' }
  $Dash = 'src/components/dashboard'
  $Targets = @(
    "$Dash/joinSelection.js", "$Dash/joinOutcome.js", "$Dash/classJoinRequests.js",
    "$Dash/ClassJoinApproval.jsx", "$Dash/WorkspaceInvite.jsx",
    'src/pages/dashboard/AccountClassroom.jsx', 'src/lib/classroomCopy.js',
    'tests/classroom-selection.test.mjs', 'tests/classroom-join-outcome.test.mjs',
    'tests/classroom-join-review.test.mjs', 'tests/classroom-live-updates.test.mjs',
    'tests/classroom-selection-screen.test.mjs'
  )
  & $Node24 --import $GuardUri node_modules/eslint/bin/eslint.js --quiet @Targets
  if ($LASTEXITCODE -ne 0) { throw 'Targeted lint failed' }
  & $Node24 --import $GuardUri node_modules/vite/bin/vite.js build
  if ($LASTEXITCODE -ne 0) { throw 'Client build failed' }
  & $Node24 --import $GuardUri node_modules/vite/bin/vite.js build --ssr src/entry-server.jsx --outDir build/server
  if ($LASTEXITCODE -ne 0) { throw 'Server build failed' }
} finally { Pop-Location }
```

- [ ] Recheck the deployed tag, image and immutable source generation against [release step 1.1](2026-12-27-hosted-release-and-acceptance.md#11-establish-the-release-baseline). Match all five original Classroom files again. Treat `78e4b87e1` as a comparison for those files only. Stop and reassess any drift.
- [ ] Prepare a source-only comparison against the verified archive. Restrict differences to the `joinApproval` parser, controller import and call, service type import, teacher list capability and targeted update with count guard. Exclude unrelated edits even in the same files. Verify the patch applies cleanly to the baseline. Confirm the original web source, lockfiles, SQL proxy, dependencies, identity and launch settings are retained. Never run the production release script.
- [ ] Compile and run Task 1’s checks again against the exact patched baseline with matching locked dependencies. Keep the test harness outside the shipping files. Compare the candidate tree to the original and record its digest. If the baseline cannot be verified or tested, leave readiness open. Keep the approved source, read-only archive reference and any locally prepared comparison distinct. Leave the checkout running the portals intact.
- [ ] Obtain independent review of the exact source commit and candidate diff, including authorization, same-command replay, all-or-nothing behavior and the absence of a legacy fallback. Record reviewer, decision, open database cases and the actual artifact boundaries. Any correction requires another review.
- [ ] Commit **Record the reviewed enrollment candidate and outstanding live checks**. Present the source references, cost, test identities available, prior traffic and recovery procedure to the owner. **Stop before any cloud build, publication, tag, restart or live write.**

### Task 7 · Verify the private candidate only after separate authorization

**Files** — Follow [release steps 1.3–1.5](2026-12-27-hosted-release-and-acceptance.md#13-ask-for-permission-at-the-actual-release-boundary). Record the actual result in `docs/architecture/reviews/HOSTED_ENROLLMENT_ACCEPTANCE.md`. No change to launcher defaults.

**Interfaces** — Input is the approved candidate identity, exact permitted actions and test window. Output is a redacted pass or failure record for the two portals, signed off independently. Keep any action outside the approval pending.

- [ ] Verify a dedicated teacher and two distinct adult test students privately. So far only one student session is evidenced. Use separate profiles or sequential sign-ins on the same Student origin. Do not replace a current user’s session. If a second student is missing, keep live acceptance open.
- [ ] After approval for the relevant cloud actions, use a unique private tag with zero default traffic on the existing service. Verify image contents, access restrictions and traffic. Preserve `worktree-v82`. Route only the existing portal pair through `VISIONARY_WORKTREE_REVISION_TAG` in one authorized window. Confirm both authenticated roles reach that specific revision.
- [ ] With live test writes authorized, start the six-step script on a fresh class. Pause after both learners request access.
- [ ] Inspect both surfaces at 320, 390, 768 and 1024 CSS pixels with keyboard, enlarged text, screen reader, themes, reduced motion and the three languages. Use the two actual pending requests before the first approval. Record failures and any conditions that could not be tested.
- [ ] Complete the remaining steps. Require pending/active counts of **2/0 → 1/1 → 0/2**. After A alone is approved the authenticated class detail must return **200 for A and 404 for B**. Verify the waiting entry on B, no cached class details and no permission change after a refresh. Approve B separately through Invite, then require **200 for both**.
- [ ] Check membership, prior work and role boundaries after the approved paired restart. Confirm default traffic is unchanged. Restore the previously agreed paired configuration at the end of the trial unless continued use was separately approved. If access is wrong, stop writes immediately and follow the incident process. A routing rollback cannot undo an enrollment.
- [ ] Record observed checks separately from isolated checks. Do not mark live enrollment complete without both students, an independently accepted revision and the recovery result. Keep failures, missing identities, unavailable assistive technology checks or unverified service behavior explicit. Obtain independent acceptance of the exact revision before calling enrollment complete. Commit **Record two-student hosted enrollment evidence and recovery** only with the actual results.

## After enrollment

Proceed in the approved order in the [hosted roadmap](2026-12-27-hosted-release-and-acceptance.md). Each stage needs its own design, proof and release decision. First qualify live Guide generation before recommendations. Next restore protected File upload, folders and recovery while retaining seven-editor search. Last verify hosted live 3D across instances with access revocation. Keep each unavailable feature off until its requirements are met.
