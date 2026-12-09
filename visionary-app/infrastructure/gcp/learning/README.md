# Live Lesson Tutor

The product restores each published lesson's validated steps, scene and camera from Firestore. Starting a doubt saves the current lesson position and pauses changes to that position and its assessment. The learner can write a question while the model is offline. Returning to the lesson restores its step, camera and inspection point.

The worker leases requests from the owner-scoped lesson queue and rechecks personal membership and the current curriculum edition before dispatch and completion. The worker commits a validated sequence only while the lease remains current. An interrupted worker leaves the request available for retry. The product keeps the lesson explanation and current doubt in the authenticated document.

## Release

- Build the collection-group index for `lessonTutorJobs.dispatchAt` in the named Firebase database. Verify the index in the [Firestore manifest](../../firebase/firestore.indexes.json).
- Bind a separate Cloud SQL role using the [tutor worker grants](tutor-worker-grants.sql). Configure its private connection through `TUTOR_WORKER_DATABASE_URL` and `TUTOR_WORKER_DATABASE_ROLE`. Match the product Firebase realm and Cloud SQL target. Give the worker's service account the Firestore access it needs for the lesson queue and the permission to invoke the qualified model.
- Run the product image as a private Cloud Run job with `node dist/src/learning/main-tutor-worker.js`, using a one-minute schedule and a job timeout of at least 90 seconds. Set `TUTOR_MODEL_ORIGIN` to the exact HTTPS Cloud Run model service. Enable `DATA_LESSON_TUTOR_ENABLED=true` alongside personal curriculum after qualifying the worker and model. The product advertises the model version after the worker verifies the runtime and queue.
- The model implements `GET /ml/capabilities` with capability `tutor` and `POST /ml/tutor` with contract version 1. Requests include the server-assigned identity, locale, pinned source, step and optional typed doubt. Replies echo the request, source and adapter version and supply ordered text and bounded scenes. Camera waypoints and inspectable parts can refer to validated primitives. [Tutor wire contract](../../../backend/upstream/backend/src/learning/tutor.contract.ts).
- Run [the browser rehearsal](../../../frontend/scripts/qa-published-study.mjs) with `VISIONARY_STUDY_QA_TUTOR=true` to check offline drafts, a resumed question, the held lesson position and a saved model camera using the disposable adapter contract. Use the existing staging jobs to verify hosted data and worker grants.
