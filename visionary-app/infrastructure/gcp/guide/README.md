# Guide history and reading position

Ask saves conversation titles, the history filter, selected conversation, message page and reading anchor for the signed-in account and workspace. The initial Ask document restores the saved view. A specific conversation link opens that conversation after the current access check. A search uses the account's saved title query, so the address contains a search marker. The authenticated save request carries the search text.

The Guide service checks the current workspace role and conversation owner before reading or saving a view. A linked Classroom conversation also requires active enrollment. The title and saved view have their own revisions. A stale save offers a recovery action while the current view stays open. Existing questions, published curriculum links, and earlier archived messages use the same owning records.

## Release checks

- Apply migration 52 through the existing data job after the Guide and device history migrations. It adds a saved-view table and an independent title revision.
- Apply [Guide grants](grants.sql) to the workspace runtime role. The optional device importer uses the [separate device insert grant](device-transfer-grants.sql).
- Use the existing staging jobs to verify the scoped grants. Then sign in twice with the disposable account, save a title filter, open an earlier message page and scroll to a specific message. Confirm that opening Ask on the second sign-in restores the filter, thread, page and reading anchor. Check that a different account receives its own view and that revoking enrollment removes the saved Classroom conversation.
- The [browser rehearsal](../../../frontend/scripts/qa-guide-continuity.mjs) uses independent signed-in browser contexts, disposable PostgreSQL and Firebase emulators, and the compiled SSR application. It also checks replay, draft conflict recovery and the unavailable model state.

## Sending questions to a connected Ask model

The product submits the confirmed draft revision and stores one run for the conversation. The worker leases the run in PostgreSQL. It checks current workspace and Classroom access before dispatch and before saving a reply. A validated response commits both turns and clears the matching draft in one transaction. Failure and cancellation keep the draft. A failed run can be retried from that same draft and source with its original run ID.

The worker uses a Cloud Run service identity token whose audience is the exact HTTPS origin in `GUIDE_MODEL_ORIGIN`. The model serves `GET /ml/capabilities` and `POST /ml/ask` with protocol version 1. Capabilities report the Ask adapter version. The request carries the run and request IDs, validated account and workspace scope, role, language, source revision, authorized source references, earlier turns and the confirmed question. The provider uses the run ID as its idempotency key. The reply echoes the pinned identity and version and supplies bounded text cards and citation IDs. Returned citations resolve to the original authorized sources. The worker discards responses that fail this contract. [Contract implementation](../../../backend/upstream/backend/src/guide/ask-adapter.contract.ts).

An Ask card can include an equation attachment with `kind: "equation"` and `text`, a code attachment with `kind: "code"`, `language` and `text`, or a scene attachment with `kind: "scene"` and the same bounded geometry used in Learn. A reply can include one scene. The thread stores the explanation and the current workspace view stores the open model, camera and selected part against the owning run. Qualify the worker with these optional fields before the model emits them in the hosted realm.

- Apply migration 56 with the existing data job. It adds the lease, worker health, request digest and structured reply fields alongside the existing Guide tables.
- Apply the [product grants](ask-product-grants.sql) and the [separate worker grants](ask-worker-grants.sql). Grant the worker [Classroom source reads](ask-worker-classroom-grants.sql) in realms with Classroom enabled. Verify that the product role cannot insert live turns or read queued request contents.
- Before rolling out lesson or curriculum processing, review the worker's column access to `workspaces."isPersonal"`. Both Ask and voice check this flag at claim and delivery. Verify under the restricted worker role that a personal owner succeeds and that the same owner's shared workspace is refused. Keep the column grant while any worker still uses these checks, including Career.
- Run the reviewed product image as a private Cloud Run job with command `node dist/src/guide/main-ask-worker.js`. Configure a one-minute scheduler and a 90-second job timeout. Use the same Firebase realm and Cloud SQL target as the product. Bind `GUIDE_WORKER_DATABASE_URL` from Secret Manager and set `GUIDE_WORKER_DATABASE_ROLE` to the separate worker role. Grant the worker identity permission to invoke only the reviewed model service. The worker records the model version after a successful capability read.
- Set `DATA_GUIDE_RUNS_ENABLED=true` for the product after qualifying the worker and model. Ask can submit a saved draft when the worker heartbeat is current. Existing conversations and drafts remain available when the model is disconnected.

## Voice clips

Ask records up to 15 seconds of mono PCM in the foreground. **Transcribe clip** uploads the recording under the selected conversation and explicit clip consent. Cloud SQL stores the temporary recording and a leased job. The worker retries with one pinned provider request ID and clears audio and model profile data when the result is ready, the owner discards it, or the worker processes a terminal deadline. Clips awaiting a worker have a five-minute processing window. The owner can reopen a saved transcript on another device and add it to the current draft after a revision check.

- Apply migration 60 and the [clip grants](clip-grants.sql). Set `GUIDE_CLIP_WORKER_ENABLED=true` and `VOICE_MODEL_ORIGIN` on the existing private Guide worker after verifying its database role and the voice service invocation grant. Enable `DATA_GUIDE_CLIPS_ENABLED=true` on the product after confirming the worker heartbeat.
- The reviewed voice service exposes `GET /ml/voice/transcriptions` with `version`, `capability` set to `voice_clip`, `state` and `adapterVersion`. Requests to `POST` on that path include the existing voice model context and base64 `pcm`. The reply binds the request, account, workspace, conversation, source and adapter version to the transcript. Use the exact private Cloud Run origin and the adapter's no-retention inference policy.
- Add [the clip export read grant](../privacy/guide-clip-export-grants.sql) to the dedicated saved-work export role and enable `DATA_GUIDE_CLIPS_ENABLED` on that existing job when clips are active. The archive includes personal conversation transcripts awaiting review.
- Check a queued clip across independent sign-ins, recording replay, provider disconnect, discard, source permissions and the revision-checked draft change in the approved hosted realm.
- Run the Guide browser rehearsal with `VISIONARY_GUIDE_QA_RUNS=true` for the disposable adapter contract and cross-device flow. Use the existing staging jobs for hosted SQL and readiness verification.

## Career mentoring

Migration 65 adds the saved-goal direction fingerprint and one active Ask thread per owning account, workspace and goal direction. The fingerprint updates with the goal details and stays stable while the account changes its saved step or evidence. A new direction opens a new thread. Earlier messages and questions remain readable by the owner.

The product uses the existing Career and Guide grants when both features are enabled. Apply the [Career worker grants](ask-worker-career-grants.sql) to the existing Guide worker role and set `DATA_CAREER_ENABLED=true` on that worker. Its role can read the current goal fingerprint, owner and workspace. The scoped model request carries the saved goal title, professional category, skill and outcome through the existing Guide adapter. Text and voice requests use the same conversation and check the current goal direction before committing a response.
