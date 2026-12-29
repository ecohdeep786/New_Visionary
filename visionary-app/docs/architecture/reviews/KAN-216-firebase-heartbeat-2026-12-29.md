# KAN-216 Firebase heartbeat storage

29 December 2026 · Codex · codex/codex-kan-216-auth-telemetry
on ccccdfc75d45431cafaf4932c5a31b2f566c460c.
Exact independent review, dev integration and CI belong in Jira.

## Scope and rationale

The installed Firebase 13.0.0 client uses @firebase/app 0.16.3. The app
heartbeat component probes IndexedDB independently from Auth persistence.
With inMemoryPersistence and a synthetic application in Edge it wrote one
heartbeat on first identity use and retained it across a reload. Disabling
automatic collection also left this record in the earlier isolated test.

The browser build and Vite dependency optimizer both select the SDK's
existing memory fallback for HeartbeatStorageImpl. This version-specific
build adaptation changes a single assignment. It leaves the package files,
server renderer, authentication providers and in-memory Auth persistence
alone. Review this adapter and repeat the browser checks before upgrading
Firebase. Source changes to the pinned version, assignment or class fail
the transform. The focused test also checks the installed module path.

For earlier installations, start best-effort cleanup on identity client
initialization and signed-in profile restoration. The only deletion key is
the SDK's named app and configured app ID in version 1 of the heartbeat
store. An absent database is skipped or its creation aborted. Denied
storage cannot prevent sign-in. A blocked or denied cleanup can leave
previous telemetry until the browser permits a later retry. No session,
credential or learner record is read from IndexedDB.

## Checks and scope limits

- Node 24, listener guard, 138 focused checks passed. Targeted lint and
  the regenerated surface audit passed. The inventory retains 84 routes,
  424 endpoints, 5,183 control declarations and 5,122 reachable controls.
- Isolated Edge with real Firebase packages. All external requests were
  blocked, service workers allowed. The control retained one owned record.
  A dev esbuild bundle and a Vite production probe each had zero heartbeat
  records on clean visits and after reload. With three synthetic records,
  both removed only the matching key, preserving two other keys across
  a second load. Local and session storage, Cache Storage and worker
  registrations stayed empty. No real user credentials were involved.
- The probes initialized Auth, constructed a Google provider, checked
  network-denial paths for email sign-in, recovery code and action code,
  and signed out. They cannot establish successful hosted sign-in, provider
  redirects, mail delivery or successful verification and recovery.
  Keep the issue in Testing pending that authorized isolated journey.
- Revert this commit and rebuild to remove the adapter. The unmodified
  SDK can start storing new heartbeat records again. This does not undo
  removal of prior telemetry. No data model or API migration is required.
