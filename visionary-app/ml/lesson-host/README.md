# Private dev lesson preparation

The Student Learn and Teacher Teach dialogs can use hosted MiniLM inference for Visionary's English examples. Each role has a separate, serial CPU process and a bounded in-memory cache. Teacher documents exclude the student solution row. This service cannot accept questions, audio, learner IDs, grades or classroom state. It does not drain the persisted Guide or Tutor queues.

## Data flow

1. Opening Live AI or Teacher AI starts local speech recognition preparation and local indexing. The browser does not request microphone access until a user selects the voice control.
2. The paired dev server checks the browser origin, device and session against the private dev revision. It calls the IAM-protected service with a separate identity and only version, example key and role.
3. The host embeds the role's authored documents. The browser verifies the version, role, lesson, digest and vector dimensions before using a response. It scores questions and speaks the selected explanation locally. A late response can affect only future turns in the same open session.
4. Unavailable or mismatched results leave local inference in place. The source indicator appears only for a model-selected answer. Direct lesson commands have no cloud indicator.

## Verify from visionary-app

Use the pinned assets from `frontend/scripts/prepare-lesson-ai.mjs` and install the locked dependencies in this directory with `npm ci --ignore-scripts`.

```powershell
node --import ./scripts/test-without-listeners.mjs frontend/scripts/prepare-lesson-ai.mjs --check
node --import ./scripts/test-without-listeners.mjs --test --test-concurrency=1 ml/lesson-host/lesson-host.test.mjs ml/lesson-host/benchmark.test.mjs frontend/tests/worktree-lesson-model.test.mjs frontend/tests/lesson-preparation.test.mjs
$staged = node --import ./scripts/test-without-listeners.mjs ml/lesson-host/stage.mjs
node --import ./scripts/test-without-listeners.mjs ml/lesson-host/check.mjs $staged
```

The optional live diagnostic requires an existing gcloud identity authorized to invoke the private dev service. It sends twelve fixed lesson requests. All synthetic questions and similarity scoring stay local.

```powershell
node --import ./scripts/test-without-listeners.mjs ml/lesson-host/benchmark.mjs --dev
```

## Deployment boundary

Only submit the allowlisted temporary directory printed by `stage.mjs` to regional Cloud Build using this folder's `cloudbuild.yaml`. Staging verifies the pinned MiniLM assets and generates both catalogs. The image build includes a native inference test.

The first dev deployment used project `visionary-product-dev-174851`, region `asia-south1`, service `visionary-dev-lesson-model`, build `bb8c18ec-5909-4914-bd3b-1f3c743fb48c` and revision `visionary-dev-lesson-model-00001-29n`. Its image digest is `sha256:188cd5a704c0149b6077b1bcc69c53eaf5c346baf3aac7e7bba23e892709e433`. Keep IAM invocation required, the dedicated runtime identity without data roles, scale to zero and a maximum of one instance. Never use the shared staging service or the production project as the deployment target for this worker.

To roll back a later deployment, restore the previous verified revision on this dedicated service. To disable the integration, remove the paired dev middleware registration in `frontend/scripts/worktree-rendering.mjs` and restart the paired server. Verify local fallback in both roles before retiring the dedicated service. Neither operation requires a database migration or a conversation-store change.
