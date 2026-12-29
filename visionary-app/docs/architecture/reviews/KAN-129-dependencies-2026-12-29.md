# KAN-129 · RELEASE-06 dependency corrections

29 December 2026 · [Jira](https://visionary-team.atlassian.net/browse/KAN-129) · Codex implementation on `codex/codex-kan-129-dependency-updates` · Base `a3eca5d4e89c3cb28f3fac4b87b5a4720e0c1f3f`

## Scope

This is a new dependency correction on current dev. The previous release review and fixes remain in history. The Git revision containing this note is the submitted candidate. The exact QA decision, publication and integration checks belong on Jira.

- The Build worker now uses parse5 8.1.1. The Node 24 image can load the parser from the existing CommonJS sandbox. The preview policy and interpreter are unchanged.
- The frontend updates the router, browser tooling and their supporting libraries within declared ranges. It removes an unused direct Zod 3 dependency and limits the gRPC override to Firestore. The Firebase and Auth entry points and the pinned SDK heartbeat adapter remain unchanged. The Firestore Node client is outside the browser's authentication path.
- The upstream backend uses bcrypt 6 to avoid the legacy native installer and its tar dependency. Nodemailer and Firestore align with the isolated API runtime. The overrides for configuration and Express middleware keep the existing Nest major. The original import manifest is intact. The new two-file patch is recorded in `integration/upstream-patches.json`.

## Checks

Windows, Node 24.24.0, 29 December 2026. Each changed package installed from its lock with lifecycle scripts disabled. The system npm launcher used Node 26 for installation and warned about the upstream backend's supported range. Node 24 repeated all three offline npm ci dry runs and ran the checks below. The full clean Linux integration run is required for acceptance.

| Package | Earlier critical / high / moderate | Candidate critical / high / moderate |
| --- | --- | --- |
| Frontend | 1 / 12 / 2 | 0 / 0 / 0 |
| Build worker | 0 / 1 / 0 | 0 / 0 / 0 |
| Upstream backend | 3 / 8 / 13 | 0 / 0 / 12 |
| Isolated API runtime, data job and v1 contracts | 0 / 0 / 0 each | 0 / 0 / 0 each |

The npm audit used `--omit=dev --package-lock-only --ignore-scripts`. Counts include dependent packages. They describe the registry response at review time. Twelve moderate findings remain in the upstream development tree, including Nest, queue and parser dependencies. Review their update paths with the owners of those services. No forced framework upgrade was applied.

- Layout, import verification and reverse patch checks passed. Import verification covered 3,842 files and 89 patches.
- Frontend lint, both type checks, 95 focused tests, browser build, server build and production graph checks passed. All 258 JavaScript chunks passed the existing budget. Entry code was 607,266 bytes, 181,074 bytes compressed.
- Prisma generation, product TypeScript checking and 9 service identity tests passed. Six isolated compatibility probes exercised the parser, native binding, buffer-only mail rendering, Nest middleware, Firebase and both websocket transports. No message was delivered.
- Seven Build worker tests passed with a listener guard. The eighth normally opens an ephemeral port. Its health, matching manifest and rejected manifest assertions passed using the real server's in-memory request handler. The transport was not exercised locally.

## Remaining gates and recovery

No product data, permissions, model, deployment or database migration changed. Revert this scoped commit including its patch and ledger entry together, reinstall from the reverted locks, and rerun the component checks. A rollback restores the earlier dependency findings. Keep the release gate open for independent review, the remaining dependency findings, image and IAM review, controlled rotation and named incident coverage. This evidence does not authorize release.
