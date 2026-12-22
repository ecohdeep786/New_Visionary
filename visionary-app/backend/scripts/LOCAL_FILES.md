# Development File storage

This adapter runs the compiled Visionary File services on the developer's computer. It starts no listener and makes no cloud connections. A trusted, server-side development middleware supplies the authenticated principal on each request. Enable it only on a private loopback development server. Use synthetic materials.

## Provision a new instance

1. Use Node 24 with the backend dependencies installed and its Prisma client generated. From `visionary-app`, run `node backend/upstream/backend/node_modules/typescript/bin/tsc -p backend/upstream/backend/tsconfig.json`. Rebuild after a server change.
2. Create a dedicated, empty PostgreSQL database named `visionary_data_test_file_local` on `127.0.0.1` with an explicit port and password authentication. Use a dedicated local provisioning role that can create roles and schemas owned by them. The setup URL must have no query string. Never pass a hosted connection or an existing project database.
3. Choose an empty, private directory outside the checkout and outside the web server's static files. Use an absolute path, with links and Windows short names resolved. Restrict the directory and runtime configuration to the developer's OS account. On Windows set an appropriate ACL on the parent. Keep the contents out of sync and backup services that have not been approved to hold test files.
4. Import `initializeLocalFiles` from `backend/scripts/local-files.mjs` in a server-only setup script. Call it **once** with `{ databaseUrl, storageRoot }`. Save only its returned `databaseUrl` and the original `storageRoot` in private server configuration outside the repo. Keep secrets out of logs, browser variables and shell history. The setup role is never used by the development middleware.

Setup creates an isolated schema, applies the canonical migration registry in dependency order and creates separate local runtime grants and row policies. A private marker binds the database to its directory. Setup rejects occupied databases and nonempty storage. If interrupted, inspect the dedicated local instance before proceeding. The script has no reset or automatic repair operation.

## Two-port Windows development

The installed Student and Teacher checkouts use the same server-side product path. Build the backend from the product root with `npm run build --prefix backend/upstream/backend`. A new Windows development installation can be configured once with `node backend/scripts/computer-file-database.mjs configure "<absolute frontend directory>"`. Do not run configuration again on an existing installation. Normal requests open the bound installation and start its loopback PostgreSQL cluster if needed.

The private data directory under LocalAppData contains the originals, database and credentials. Keep all of it outside the web root and Git. Never copy the credential files into frontend configuration. The ignored frontend marker `.visionary-file-computer.local` contains only a storage choice. It prevents a lost configuration or compiled preview from forwarding File traffic to the hosted service. Keep the marker in place. An older configured checkout must have the same marker containing `{"storage":"computer"}` before switching servers.

The development server loads the current File build when its middleware starts. Restart the development process after changing standalone helpers, once the ordinary development readiness check passes. Keep protected-version command records for the lifetime of their files. Every writer must enforce the same rules. A hosted rollout would need the reviewed database permissions, private buckets and inspection path.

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

The adapter serves `/api/workspaces/{workspaceId}/files`, its File operations, `/files/usage` and `/files/activity`. The optional `/apps/activity` alias is **File only**. Use the hosted endpoint separately for other apps. Lists and activity include `storageLocation: 'computer'` and `canShareLocally`.

## Limits

- Bytes and metadata stay in the selected directory and local database. There is no remote sync, classroom roster, hosted native editor storage, or sharing across different installations.
- Sharing depends on both accounts' last verified local status. A participant must have opened File here with verified adult status and email. Subsequent local verification can suspend access. Remote account changes are not pushed to this directory. Personal files remain usable without an email.
- The File service checks upload offsets, lengths, SHA-256 and allowed file signatures or UTF-8. Every read verifies the stored length and digest. A ZIP signature is the upload check for ZIP and Office containers. **No malware scanner or quarantine service runs here.** Use trusted test content only. The normal limits are 25 MiB per item and 500 MiB per workspace.
- For integration tests, set `DATA_TEST_DATABASE_URL` to a disposable loopback PostgreSQL cluster's `visionary_data_test_kan42` database with rights to create a sibling database and roles. Run `node --test backend/tests/local-files/local-files.test.mjs`. The suite creates and removes its own randomly named database, roles and temporary directory.
