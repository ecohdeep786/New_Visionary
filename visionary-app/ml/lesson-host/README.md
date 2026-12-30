# Private dev lesson preparation and dialogue

Student Learn and Teacher Teach can use two private Cloud Run services for authored English examples on the paired dev hosts. Speech recognition, question matching and playback stay on the device. Microphone access requires a user action.

## Request and privacy boundaries

The browser posts only version, example key and role in the body. The paired relay checks origin, device, session and role against the private product revision. For dialogue it rechecks the same account before returning the plan. Model services receive no cookies, account IDs, learner questions, audio, transcripts, grades or classroom state.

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
