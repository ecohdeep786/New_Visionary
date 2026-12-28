# Build Copilot

Build saves the prompt and model progress in the owning Cloud SQL project. The authenticated page reopens the latest run and accepts a direct link to an older one. The user can inspect each proposed file before choosing Apply. Apply advances the working source draft by one revision and verifies the displayed proposal digest and the current project and draft. Saving a project version uses the normal Build command.

## Model contract

- The qualified model serves `GET /ml/capabilities` with a versioned `build` entry. Its private `POST /ml/build` responds with `application/x-ndjson`. The worker authenticates with a Cloud Run identity token for the exact model origin.
- Each request includes the owner and workspace, profile and locale, project revision, manifest digest, saved prompt and normalized text files. The run ID binds request identity and model idempotency. Each newline-terminated frame echoes the protocol version, request ID, source revision and adapter version.
- The stream begins with one `plan` frame containing a summary and ordered steps. Up to eight `change` frames supply a portable file path, its original digest or null for an addition, and the replacement text or null for a removal. A final `done` closes the stream. The worker checks limits, the claimed original files and the complete resulting tree. [Server contract](../../../backend/upstream/backend/src/projects/build-copilot.contract.ts).
- The worker persists each validated frame under a lease. Progress readback uses the run revision cursor. A completed response produces an immutable proposal. Cancelling a run removes its request and fences any late frames.

## Release

- Apply migration 58 after the existing project source and draft grants. Bind the product role and private worker role as shown in the grant file. The worker can read the scoped model request and record progress and proposals. The product role applies a reviewed proposal through the normal project authority. [Scoped grants](grants.sql).
- Run the reviewed product image with command `node dist/src/projects/main-copilot-worker.js` from the backend directory in a private Cloud Run job. Use a one-minute schedule and a job timeout of at least 90 seconds. Give the worker a dedicated approved service account with invoker access to the model and a separate SQL role. Bind `BUILD_COPILOT_WORKER_DATABASE_URL` through Secret Manager for `visionary_staging_copilot_worker` or `visionary_prod_copilot_worker`. Set `BUILD_MODEL_ORIGIN` to the exact HTTPS origin. Use the same approved Cloud SQL target as the product.
- After qualification, enable `DATA_BUILD_COPILOT_ENABLED=true` with the project source editor. The capability endpoint reports the worker heartbeat and model version. Saved prompts and proposals remain available during a model outage.
- Rehearse with the compiled browser, disposable PostgreSQL and Firebase, and the provider contract. The existing staging jobs can verify Cloud SQL migration and grants before hosted model and worker acceptance. [Browser rehearsal](../../../frontend/scripts/qa-build-copilot.mjs).
