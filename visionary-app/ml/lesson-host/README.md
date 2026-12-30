# Private dev lesson preparation and dialogue

Student Learn and Teacher Teach can use two private Cloud Run services for authored English examples on the paired dev hosts. Speech recognition, question matching and playback stay on the device. Microphone access requires a user action.

## Private Ask and Guide copies

On either paired English portal, open a lesson and select **Open private Ask**. Leave the classroom presentation first. **Ask about this example** opens a separate in-memory session when saved conversations have no reply worker. An empty, unlinked composer can also offer an example selector. The personal workspace, signed-in role and current history read must agree. An authorized lesson link supplies only the public example key. Closing or hiding the panel clears the temporary exchange. Private drafts use their original save path.

**Ask by voice** enables hands-free follow-ups for up to three minutes in private Ask. Capture pauses for playback. **Stop speaking** lets you interrupt and speak again. **Mic off** ends capture. Classroom presentation retains one-question capture. A missing microphone exposes recorded questions for testing the recognition and playback path.

**Save to Guide** copies the displayed question and reply into a separate, editable private draft. It uses the existing authenticated Guide create, draft, title and detail APIs. Another explicit save in the same session appends to the confirmed revision if it still matches. A full draft starts a new copy. The title and text are verified after writing. An interrupted save can leave a partial draft, and a concurrent rename can leave an unconfirmed write. Check Drafts before starting a new copy. **Continue this example** restores a matching public passage from the saved copy without speaking, uploading or trusting edited text. **Use saved question** fills the input from an eligible plain draft for review. An explicit Ask is still required. No action here creates a worker run or a server-generated message.

## Optional Kimi teaching cues

The paired server reads the latest version of `visionary-dev-kimi-api-key` from Secret Manager in `visionary-product-dev-174851` using the existing developer identity. Store a fresh [Kimi API key](https://platform.kimi.ai/docs/guide/kimi-k3-2-flash-quickstart) directly in Secret Manager. Keep it out of frontend variables, scripts and logs. Disable that version to stop new calls. An unavailable key suppresses further lookups for one minute. There is no other external provider fallback.

After a matching, non-sample question, `/__visionary/lesson/coach` asks `kimi-k3.2-flash` to pair **all** the authored passages for that role with alternative explanations. Only the dev relay contacts the provider. The browser chooses the matching alternative locally. Kimi receives no raw or embedded question, specific scene selection, microphone recording, draft, account or history. The initial answer and speech do not wait for Kimi. Any extra passage is captioned and available on replay. The relay validates the account again before returning a result. A new question, interruption, access denial or disposal invalidates late results.

| Per account | Per UTC day | Per UTC minute | Provider completion tokens | Extra passage character ceiling |
|---|---:|---:|---:|---:|
| Free or unverified plan | 10 | 2 | 512 | 600 |
| Verified live Personal or Family | 100 | 6 | 1024 | 1600 |

These are development ceilings. The authored catalog can impose shorter lengths. Each admitted provider request consumes one slot, including timeouts. Both portals share a local SQLite ledger under the OS user's private data directory. It stores hashed account and request identifiers and minute buckets through the following UTC day. It cannot enforce a global quota across independent servers. The limits cover Kimi calls. On-device practice, playback and the separate lesson preparation services remain available.

The provider contract returns only role-bound indices into the verified lesson. Keep that contract and the independent evaluation suite when changing models. Saving a private copy does not create a training dataset. Learner data use requires a separate permitted purpose, consent, retention and deletion controls. Review the [provider policy](https://platform.kimi.ai/docs/agreement/userprivacy) before considering any change to the public-only boundary.

## Request and privacy boundaries

For model requests, the browser posts only version, example key and role. The paired relay checks origin, device, session and role against the private product revision. It rechecks the same account before returning preparation vectors, dialogue plans or optional coaching cues. Model services receive no cookies, account IDs, learner questions, audio, transcripts, grades or classroom state.

- `/v1/prepare` runs MiniLM on the gateway in separate CPU workers per role. Teacher evidence excludes the student solution. The browser checks the role, lesson, adapter, SHA-256 digest of the title and evidence, and one normalized 384-dimensional vector per row.
- `/v1/dialogue` adds a relay-generated UUID, issue time and tutor audience. The private tutor uses SmolLM2-135M-Instruct Q8 to select up to two opening moves from authored passages. Students start with a scene. Teachers start with a hint or idea followed by a scene. Remaining scenes and cues follow without duplicates. The browser accepts only eligible indices for the matching role and digest. No free-form generated text reaches the lesson.

Dialogue runs expire after 12 seconds. The gateway and tutor each track up to 256 unexpired run IDs and four pending requests per process. A repeated ID returns 409 within that process and an expired request returns 400. Restarting or replacing a process loses its replay history. This path neither persists jobs nor consumes the durable Guide or Tutor queues.

## Verify from visionary-app

Use Node 24, the pinned assets from `frontend/scripts/prepare-lesson-ai.mjs` and the locked dependencies installed with `npm ci --ignore-scripts` in `ml/lesson-host`. Run the following from `visionary-app`.

```powershell
node --import ./scripts/test-without-listeners.mjs frontend/scripts/prepare-lesson-ai.mjs --check
node --import ./scripts/test-without-listeners.mjs --test --test-concurrency=1 ml/lesson-host/lesson-host.test.mjs ml/lesson-host/dialogue.test.mjs ml/lesson-host/benchmark.test.mjs ml/lesson-host/dialogue-benchmark.test.mjs frontend/tests/worktree-lesson-model.test.mjs frontend/tests/lesson-preparation.test.mjs
$staged = node --import ./scripts/test-without-listeners.mjs ml/lesson-host/stage.mjs
node --import ./scripts/test-without-listeners.mjs ml/lesson-host/check.mjs $staged
node --import ./scripts/test-without-listeners.mjs ml/lesson-host/check-tutor.mjs $staged
```

The optional live diagnostics need an existing gcloud identity authorized to invoke the dev gateway. They target only that gateway.

```powershell
node --import ./scripts/test-without-listeners.mjs ml/lesson-host/benchmark.mjs --dev
node --import ./scripts/test-without-listeners.mjs ml/lesson-host/dialogue-benchmark.mjs --dev
node --import ./scripts/test-without-listeners.mjs ml/lesson-host/continuity.mjs --dev
```

The continuity check combines both hosted adapters with the browser's follow-up selection. Its eight English development cases compare the prior scene with the next explanation or classroom cue. The expected choices stay local. This regression set has informed tuning and cannot serve as a held-out quality evaluation.

Preparation measures 12 first and repeat requests with synthetic questions scored locally. Dialogue verifies six role-specific plans across `current`, `plates` and `frog`, plus one duplicate and one expired run. Timings include transport and decoding and may include cached results. These checks cannot establish cold-start latency, durable replay protection, teaching quality or release readiness.

## Deployment and rollback

Use only `visionary-product-dev-174851` in `asia-south1`. Submit only the temporary directory printed by `stage.mjs` to regional Cloud Build with this folder's `cloudbuild.yaml`. Staging verifies both sets of pinned model files and generates both catalogs. The image build repeats both native inference checks.

| Dev deployment | Verified identifier |
| --- | --- |
| Build | `bb783c89-a7fc-49f1-8fab-0271098e2138` |
| Shared image | `sha256:fc6673bf854c7b6a6d743f997daafceb53d8a3205fe1a32b7af3cd8f7a88dfbd` |
| Gateway | `visionary-dev-lesson-model-00002-qem` |
| Private tutor | `visionary-dev-tutor-00002-8cm` |

Require IAM invocation on both services. Grant tutor invocation only to the gateway service account. Configure the tutor's custom audience to match the service ID token exactly, `https://visionary-dev-tutor-911732943361.asia-south1.run.app`. The dialogue payload audience is separately fixed to `visionary-dev-tutor`. Keep dedicated runtime identities without data roles, scale to zero and a maximum of one instance per service. Do not deploy to shared staging or production.

For rollback, route gateway traffic back to `visionary-dev-lesson-model-00001-29n`. That revision supports MiniLM preparation only. Verify local dialogue fallback for both roles. To disable both hosted paths, remove the dev middleware registration in `frontend/scripts/worktree-rendering.mjs`, restart the paired server and verify local lesson behavior on both portals before retiring the services. No database migration or conversation-store change is needed.
