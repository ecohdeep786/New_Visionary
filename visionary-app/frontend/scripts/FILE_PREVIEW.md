# Visionary File on one Windows computer

Use this preview for **synthetic work only**. It runs the real File interface, Nest API, PostgreSQL migrations, private filesystem storage and Firebase Auth and Firestore emulators. Both browser tabs can stay signed in. They have separate host cookies, exact request origins and separate server processes. The two accounts share data only through normal application permissions.

## Before starting

Use an isolated checkout with the matching frontend and backend dependencies installed from their lockfiles. Keep the ordinary development environment and its signed-in tabs unchanged. The runner refuses local environment files in the relevant directories. It never starts the staging worktree server or a Windows service.

- Windows PowerShell 5.1, Node.js compatible with both package manifests, and an installed PostgreSQL 16 distribution in `%ProgramFiles%\PostgreSQL\16\bin` are required. The runner uses those binaries to create a private cluster and never connects to the installed database service.
- Set `JAVA_HOME` to a JDK 21 or newer. The existing integration test tool cache must contain Firebase CLI 15.33.0 under `%LOCALAPPDATA%\npm-cache\_npx` and `cloud-firestore-emulator-v1.22.0.jar` under `%USERPROFILE%\.cache\firebase\emulators`. The runner uses the cached tool directly.
- Leave TCP ports 4617, 4618, 3617, 3618, 55483, 59361, 58361, 44361 and 45361 free. All application and service listeners bind to IPv4 loopback. Leave room for two copies of the local database and uploaded samples during a restart.

From `visionary-app`, generate the Prisma client if needed, build the current backend and start the foreground runner.

```powershell
npm run prisma:generate --prefix backend/upstream/backend
npm run build --prefix backend/upstream/backend
node frontend/scripts/serve-file-preview.mjs start
```

## Open File

Wait for `Preview ready`. Open [Student](http://127.0.0.1:4617/login) and [Teacher](http://localhost:4618/login) in separate tabs of one browser profile. Use the addresses exactly as written. The runner rejects the wrong hostname.

Choose **Continue with Email**. Open `%LOCALAPPDATA%\VisionaryFilePreview-v1\sign-in.json` privately and use the entry matching the tab. The directory grants access to the current Windows account only. Keep these generated sign-in details out of chat, screenshots, shell output and source control. Never enter real identity or school data. Other software on this computer may be able to reach local emulator ports.

On the first visit, choose **I am a Learner** for Student and **I am a Teacher** for Teacher. Complete onboarding with fictional details. Open **Connect → File**. A useful check is to upload a small sample on the teacher side, share with the student address and open it under **Shared with me** on the student side.

## Stop and resume

Keep the first terminal running. Use a second terminal in `visionary-app`.

```powershell
node frontend/scripts/serve-file-preview.mjs status
node frontend/scripts/serve-file-preview.mjs stop
```

Wait for the successful checkpoint message before closing either terminal. The stop command closes both app servers, exports the emulators, stops the private database and records a matching checkpoint. The next start uses a copy of that checkpoint and verifies both synthetic identities and Firestore markers before publishing the sign-in file. The current checkpoint includes local account data and private sample objects. Removing the temporary sign-in file on shutdown does not erase that data.

An interrupted run can lose changes since the last clean stop. If an active marker remains, check that the runner has stopped and all preview ports are free. Preserve the entire private directory before troubleshooting. Never mix a database or uploaded objects with a different emulator snapshot. Avoid stopping unrelated services.

For tests, append `--verification` to **each** command to use a separate private directory ending in `-verification`. Both modes reserve the same ports, so run only one at a time.

## Scope

This runner follows the [local delivery boundary](../../docs/architecture/delivery/LOCAL_FIRST_DELIVERY.md), [existing emulator harness](./curriculum-realm.mjs), [synthetic workspace checks](../../backend/upstream/backend/src/overview/workspace-runtime-connection.ts), [request authority](../../backend/upstream/backend/src/auth/firebase-product/request-authority.ts) and [private object adapter](../../backend/upstream/backend/src/workspace-files/workspace-files.storage.ts). It does not provide hosted storage, real email delivery, provider sign-in verification or release acceptance.
