# Development File storage

This adapter runs the compiled Visionary File services on the developer's computer. It starts no listener and makes no cloud connections. A trusted, server-side development middleware supplies the authenticated principal on each request. Enable it only on a private loopback development server. Use synthetic materials.

## Provision a new instance

1. Use Node 24 with the backend dependencies installed and its Prisma client generated. From `visionary-app`, run `node backend/upstream/backend/node_modules/typescript/bin/tsc -p backend/upstream/backend/tsconfig.json`. Rebuild after a server change.
2. Create a dedicated, empty PostgreSQL database named `visionary_data_test_file_local` on `127.0.0.1` with an explicit port and password authentication. Use a dedicated local provisioning role that can create roles and schemas owned by them. The setup URL must have no query string. Never pass a hosted connection or an existing project database.
3. Choose an empty, private directory outside the checkout and outside the web server's static files. Use an absolute path, with links and Windows short names resolved. Restrict the directory and runtime configuration to the developer's OS account. On Windows set an appropriate ACL on the parent. Keep the contents out of sync and backup services that have not been approved to hold test files.
4. Import `initializeLocalFiles` from `backend/scripts/local-files.mjs` in a server-only setup script. Call it **once** with `{ databaseUrl, storageRoot }`. Save only its returned `databaseUrl` and the original `storageRoot` in private server configuration outside the repo. Keep secrets out of logs, browser variables and shell history. The setup role is never used by the development middleware.

Setup creates an isolated schema, applies the canonical migration registry in dependency order and creates separate local runtime grants and row policies. A private marker binds the database to its directory. Setup rejects occupied databases and nonempty storage. If interrupted, inspect the dedicated local instance before proceeding. The script has no reset or automatic repair operation.

## Two-port Windows development

Use the paired launcher for Student on `student.localhost:5197` and Teacher on `teacher.localhost:5198`. Build the backend from the product root with `npm run build --prefix backend/upstream/backend`. Ordinary File requests require the existing private database to be running. Opening File, refreshing or retrying cannot start PostgreSQL. Keep explicit provisioning commands off an existing installation.

Run `node backend/scripts/computer-file-status.mjs` from the candidate product directory before maintenance. The check reads local metadata and, if a database PID file exists, queries process status. It does not connect to the database or start a listener. A nonzero result lists the missing or inconsistent prerequisites. Compare the expected frontend and product, pin, backend build, object marker and database with the operator’s records. Do not change the binding or initialize a new store to clear an error. A successful status check still requires independent backup, restore and owner verification.

The setup, disposable database and recovery commands in this guide require additional listeners. Do not run them in a two-port session. Keep a blocked recovery marked unverified and leave the source installation intact.

The private data directory under LocalAppData contains the originals, database and credentials. Keep all of it outside the web root and Git. Never copy the credential files into frontend configuration. The ignored frontend marker `.visionary-file-computer.local` contains only a storage choice. It prevents a lost configuration or compiled preview from forwarding File traffic to the hosted service. Keep the marker in place. An older configured checkout must have the same marker containing `{"storage":"computer"}` before switching servers.

The development server loads the current File build when its middleware starts. Restart the development process after changing standalone helpers, once the ordinary development readiness check passes. Keep protected-version command records for the lifetime of their files. Every writer must enforce the same rules. A hosted rollout would need the reviewed database permissions, private buckets and inspection path.

### Enable the workspace apps

On a configured installation, stop the development server, take a matched snapshot as described below, then run the following command from `visionary-app`. Substitute the absolute path to the configured frontend.

```powershell
node backend/scripts/computer-file-database.mjs workspace "<absolute-frontend-path>"
```

Run this command again after updating a workspace installation to add the private Classroom reference table. It checks the schema and permissions and keeps existing references. Restart the development server and select **Apps on this computer** on each development host. The File service still requires the signed-in owner of a personal workspace. Live Classroom documents require verified adults on both sides. Teachers attach a view of one reviewed tab. Each read checks the signed-in account's current assignment on the development Classroom service and the local reference. The service returns eligible text from the current tab revision. An assignment marker alone grants no access. Removing the reference or losing assignment access stops that view. File permissions and copies remain independent. This feature cannot share originals across separate installations.

### Capture and verify a matched local snapshot

The Windows command is opt-in. It covers the bound PostgreSQL 16 schema and the matching local objects, retained revisions, active uploads and storage marker. The archive contains private test data, including any local Classroom reference mappings. It excludes installation credentials, cluster role passwords and online Classroom records. Keep it in restricted local storage outside Git and web roots. The archive is unencrypted.

1. Save open work and stop the development server on both ports. Close other database clients and local workers. Leave the existing loopback PostgreSQL cluster running. Confirm the private Windows account has enough free space for another complete copy.
2. From `visionary-app`, run `node backend/scripts/computer-file-backup.mjs capture --writers-stopped`. The command checks the storage binding and open sessions, locks the schema tables against writes, exports the database snapshot and compares stored files with the database and copied bytes. A partial upload can include a tail after its last acknowledged offset. The service checks the final content digest when the upload finishes.
3. A successful run prints a snapshot name followed by its SHA-256 manifest digest. Keep that receipt separately in private storage. The snapshot is under `%LOCALAPPDATA%\Visionary\FileDevelopment\snapshots`. Each run creates a new directory. A folder beginning with `pending-` is incomplete and may contain private data. Never restore it.
4. Run `node backend/scripts/computer-file-backup.mjs verify <snapshot-name> <manifest-digest>` using the two printed values. Verification reads the archive and checks the complete file inventory, lengths and digests. It needs no database connection. Restart the development server after capture. If capture fails, inspect the reported stage, check for active writers, storage damage or unexpected files, then retry. Preserve the source and the last verified snapshot.

The command neither restores over an installation nor manages retention. A local snapshot on the same disk cannot protect against loss of that disk. Test restoration on disposable clusters before relying on any recovery plan. In a private shell, set `DATA_TEST_DATABASE_URL` and `DATA_RESTORE_TEST_DATABASE_URL` to distinct password-authenticated PostgreSQL 16 test clusters on separate loopback ports. Both must use the fixture role `visionary_file_setup` and database `visionary_data_test_kan42`. Put the matching PostgreSQL tools on PATH. Run `node --test backend/tests/local-files/local-file-recovery.mjs` to simulate capture, interruption, corruption and recovery into a fresh cluster with recreated roles and a new runtime password. The drill uses synthetic records and leaves its test databases and files on those disposable systems.

## Serve requests

`createLocalFiles({ databaseUrl, storageRoot })` takes the generated runtime connection and the same directory on every start. Both exports accept only development, test or unset `NODE_ENV`. No database environment variables are read by the adapter. Resolve this module on the server, using a file URL if the host dynamically imports it. The compiled backend is resolved relative to this module.

Call `await files.handle(req, res, principal)` on the original Node request and response before consuming the body. Mount only on `localhost`, `127.0.0.1`, `[::1]`, `student.localhost` or `teacher.localhost`. Verify the signed-in account, admission, personal workspace ownership and CSRF on the host for every applicable request. Pass this plain object as an **in-process argument**, never from headers or request data.

| Field | Required source |
| --- | --- |
| `uid`, `workspaceId` | Verified account ID and its personal workspace ID |
| `isPersonal` | `true` after the host verifies personal ownership |
| `role` | Verified `student` or `teacher` |
| `ageBand` | `adult` only after unambiguous verification, otherwise `minor` |
| `email`, `emailVerified` | Verified email and `true`, otherwise `null` and `false` |
| `csrfVerified` | `true` only after validating CSRF for a write |

Require `X-Visionary-Account` matching the principal. Writes also require the same browser origin. Fail closed if verification or the local service fails. Never forward local uploads, user credentials or File requests to another service as a fallback. Stop accepting requests before calling `await files.close()`.

The adapter serves `/api/workspaces/{workspaceId}/files`, its File operations, `/files/usage` and `/files/activity`. The File-only adapter exposes File activity at `/apps/activity`. When configured with `workspaceApps: true`, use `handleApps` for workspace app requests and combined activity. Lists and activity include `storageLocation: 'computer'` and `canShareLocally`.

## Limits

- Bytes and metadata stay in the selected directory and local database. There is no remote sync, classroom roster, hosted native editor storage, or sharing across different installations.
- Sharing depends on both accounts' last verified local status. A participant must have opened File here with verified adult status and email. Subsequent local verification can suspend access. Remote account changes are not pushed to this directory. Personal files remain usable without an email.
- The File service checks upload offsets, lengths, SHA-256 and allowed file signatures or UTF-8. Every read verifies the stored length and digest. A ZIP signature is the upload check for ZIP and Office containers. **No malware scanner or quarantine service runs here.** Use trusted test content only. The normal limits are 25 MiB per item and 500 MiB per workspace.
- For integration tests, set `DATA_TEST_DATABASE_URL` to a disposable loopback PostgreSQL cluster's `visionary_data_test_kan42` database with rights to create a sibling database and roles. Run `node --test backend/tests/local-files/local-files.test.mjs`. The suite creates and removes its own randomly named database, roles and temporary directory.
