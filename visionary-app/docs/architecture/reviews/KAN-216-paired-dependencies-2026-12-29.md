# Paired dependency discovery after the KAN-216 browser change

29 December 2026 · Codex · codex/codex-kan-216-auth-telemetry
on d093dd5afaec9a727086f71c0cd7b9deacbd8508. Exact independent review and CI
are recorded in Jira.

## Observation and correction

A cold paired launch under full CPU load delayed the first import from
saxes for over 80 seconds while Vite discovered the entire application.
Updating the Firebase dependency transform invalidates Vite's dependency
cache and triggers this path again. Both role servers independently found
the same 20 direct browser dependency entries, including Firebase App and
Auth. Keep separate writable caches. Supply these entries to the optimizer
and remove only the ordinary index scan in the two development servers.
Keep on-demand discovery enabled for future imports. The browser still
loads identity code on demand. Neither the product build nor the server
renderer is configured with these paired settings.

## Evidence

Measured in Node 24, Vite middleware, no listeners, no browser or network
requests. An isolated fresh-cache run covers server creation, four client
transforms and waiting for the actual optimized modules. Two runs per mode
on a heavily loaded Windows machine gave the following measurements.

| Mode | Node CPU (s) | Elapsed (s) | Slide-import transform (s) |
| --- | --- | --- | --- |
| Default entry scan | 6.468 / 6.297 | 102.77 / 55.44 | 13.25 / 26.02 |
| Known entries and background optimization | 3.452 / 2.922 | 97.89 / 39.87 | 0.61 / 0.26 |

These are individual observations under varying contention. Node CPU
excludes the separate bundler process. The optimization reduces duplicate
scanning. A cold bundle, cloud checks and competing desktop applications
can still delay readiness. Synchronous prebundling was rejected because
it delayed listening until compilation finished.

The actual paired configuration produced all 20 dependencies with none
pending after optimization. During a simultaneous 112-test run the cold
probe took 166.27 s elapsed with 3.95 s of Node CPU, including 126.87 s
waiting for the background bundle. The cached repeat took 1.10 s with
0.19 s of Node CPU. These timings do not imply a cold time guarantee.
All 112 checks and targeted lint passed.

Regression checks verify both role configurations preserve the heartbeat
adapter, ordinary discovery and separate server dependencies. Revert only
this change and restart the two roles to restore the default entry scan
without removing the KAN-216 storage correction.
