# Private Build worker

The first Build runtime profile executes saved JavaScript modules and renders static HTML with local CSS. The application pins the committed revision and its source digest when it admits a run. The worker verifies both digests before opening source and commits its output with the current SQL lease. Project owners can reopen the preview and logs from a second signed-in device.

The worker runs one project at a time. Its separate guest process starts with an empty credential environment, a restricted filesystem and a fixed WebAssembly JavaScript interpreter. Guest code has no host filesystem, process, or network API. The guest has a 12 MiB interpreter heap limit, a 1.4 second execution budget and a six second process deadline. Logs and rendered HTML have independent size limits. The preview uses a sandboxed frame with restricted content and network policy.

## Release requirements

- Apply migration 31 after migration 30 in the target database. Apply the existing project source grants and the two roles in [grants.sql](./grants.sql). Give the worker a distinct SQL identity. Its read access covers project ownership, current scope and immutable revisions. Its writes cover leases, results, events and its heartbeat.
- Build the worker image from [Dockerfile](./Dockerfile) using the same reviewed source SHA as the app and migration image. Run it as a private Cloud Run job, with one task per execution and a one-minute schedule. A worker invocation admits work for 54 seconds and lets its current attempt finish. The queue allows at most two attempts and uses an 18-second lease. Verify the worker has the reviewed private SQL route and an egress policy appropriate for the runner.
- Configure `BUILD_WORKER_REALM` as `staging` or `production` and supply `BUILD_WORKER_DATABASE_URL` through the runtime secret binding. The URL uses the target Cloud SQL socket, schema `product`, and the distinct `visionary_staging_build_worker` or `visionary_prod_build_worker` role. For production, `BUILD_WORKER_SQL_INSTANCE` and `BUILD_WORKER_DATABASE_NAME` select the reviewed instance and database in the production project.
- Set the API capability `DATA_BUILD_RUNS_ENABLED=true` after the grants, worker and heartbeat are verified. The source editor must be enabled. An unavailable worker yields an explicit retry state. The app continues to serve saved run history to the project owner.
- Verify account and workspace isolation, start and replay, running cancellation, cursor recovery and an authenticated SSR reopen against the approved cloud environment before enabling the capability for customers.

Hosted verification, interactive app runtimes, reviewed deployment and Copilot integration have separate acceptance requirements.
