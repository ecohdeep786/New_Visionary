# Meetings (Google Meet) — shared integration requests (2026-12-24)

Meetings-owned code is in place and verified locally without shared-file edits. This file lists the exact shared/integrator actions needed for hosted parity. **No database migration is required** (existing `workspace_meetings`, `workspace_meeting_participants` and `workspace_meeting_messages` columns/cascades are sufficient; `denied`/`removed` use the existing participant `state` string).

## 1. Backend routes: adopt or register the Meetings-only endpoints

Implemented locally in:
- `backend/upstream/backend/src/workspace-apps/workspace-meetings.service.ts` (service methods)
- `backend/upstream/backend/src/workspace-apps/workspace-meetings.signaling.ts` (new helper)

`WorkspaceMeetingsService` now has `@Optional()` constructor injections of `HttpAdapterHost`, `FirebaseProductService`, and `ConfigService` and calls `installMeetingsSignaling(...)` from `onModuleInit()`. This auto-attaches the routes below to the Express instance, authenticated through a `ProductRequestAuthority` subclass (session cookie + `X-Visionary-Account`, CSRF on writes, `FirebaseProductService.rateLimit` scopes `meetings-signal-read` 600/min and `meetings-signal-write` 900/min). Direct unit construction `new WorkspaceMeetingsService(authority, admin)` in `backend/tests/contracts/workspace-apps/apps.test.mjs` is unchanged.

**Recommended integration:** either (a) keep the Meetings-only auto-attached routes and register them in the shared authority/limit inventories (using exposure `service-attached` or the repository’s equivalent), or (b) add the lifecycle routes to `WorkspaceAppsController` and remove the matching `app.post/patch/delete(base...)` registrations from `workspace-meetings.signaling.ts` so there is one declared route per operation. Keep the `GET/POST .../signal` registrations in `workspace-meetings.signaling.ts` (they need Express `req/res` long-poll control) unless the gateway is converted to a Nest provider/wired socket. Do **not** remove the optional DI constructor parameters while the signal routes remain auto-attached.

### Current route contracts (all under `/api/workspaces/:workspaceId/apps`)

All bodies are JSON; writes use the standard command envelope `{ "version": 1, "commandId": "<uuid>" }`. Current auto-attached handlers return `200`; Nest `@Post` decorators return `201` by default — the client accepts any 2xx.

| Route | Service method | Behaviour / response |
| --- | --- | --- |
| `POST /meetings/lookup` | `meetings.lookup(actor, body)` | Body `{ version, commandId, code }`; normalizes spaces/hyphens/case; returns `{ meetingId, joinCode, status, title, scheduledAt, waitingRoom }`; `400` invalid code, `404 { code: "meeting_not_found", message: "No meeting matches that code or link." }`. Works for meetings not yet in the actor's list so invitees/guests can resolve a code before joining. |
| `PATCH /meetings/:meetingId` | `meetings.update(actor, meetingId, body)` | Body command `{ title?, scheduledAt?, waitingRoom? }` (at least one); host only; `400` invalid, `404` missing/not host, `409 meeting_ended`; returns full meeting detail. |
| `DELETE /meetings/:meetingId` | `meetings.remove(actor, meetingId, body)` | Body command `{}`; host only; `409 meeting_active` ("End the meeting before deleting it.") for active meetings; host may delete scheduled/cancelled or ended meetings; cascades participants/messages; returns `{ meetingId, deleted: true }`. |
| `POST /meetings/:meetingId/participants` | `meetings.addParticipants(actor, meetingId, body)` | Body command `{ inviteeEmails: string[] }`; host only; resolves verified Firebase accounts (max 50); existing joined/waiting states preserved, others reset to `invited`; `404 recipient_unavailable` on unknown/unverified account; `409 meeting_ended`; returns full detail. |
| `POST /meetings/:meetingId/deny/:participantUid` | `meetings.deny(actor, meetingId, participantUid, body)` | Body command `{}`; host only; changes `waiting`/`invited` participant to `state='denied'`, clears hand; `404` if not waiting/invited; returns detail. |
| `POST /meetings/:meetingId/remove/:participantUid` | `meetings.removeParticipant(actor, meetingId, participantUid, body)` | Body command `{}`; host only; cannot remove self (`400`); changes a `joined` participant to `state='removed'`, clears hand; `404` if not joined; returns detail. |
| `POST /meetings/:meetingId/hands/:participantUid/lower` | `meetings.lowerHand(actor, meetingId, participantUid, body)` | Body command `{}`; host only; clears another participant’s raised hand; `404` if not raised; returns detail. |
| `GET /meetings/:meetingId/signal?client=<8-64 url chars>&since=<cursor>` | `MeetingsSignaling.read` | Authenticated joined participant only (`service.signalAccess`); long-polls up to 9s for events after `since` (first request without `since` returns immediately with `participants` and current cursor); response `{ cursor, events, participants }`; own events and targeted events for other clients are filtered out. |
| `POST /meetings/:meetingId/signal` | `MeetingsSignaling.write` | Body `{ client, type, ... }` (≤22 KB JSON; CSRF required). `type`: `signal` (to/from SDP offer/answer ≤18 KB or ICE candidate ≤2 KB), `reaction` (allowlist 💖 👍 🎉 👏 😂 😮 😢 🤔, 6/2s per client), `caption` (text ≤280, final, lang), `presence` (booleans muted/cameraOff/speaking/sharing), `control` (host only: `{action:"mute",targetUid}` or `{action:"mute-all"}`), `leave`. Returns `{ ok: true, cursor }`. Bounded in-memory room: 400 events, 32 clients, 40 waiters, 44s stale pruning. |

Also changed in the owned service without a migration:
- `list()` and each mapped meeting now include `features` flags (`mediaMesh, signaling, reactions, captions, meetingUpdate, meetingDelete, codeLookup, addParticipants, denyParticipant, removeParticipant, hostLowerHand, hostMute`) and `media.peerToPeer`:
  `{ available: true, transport: "webrtc-mesh", signaling: "meetings-signal-v1", turn: false, iceServers: [], maxPeers: 8, reason: "..." }`.
  Legacy `media.available: false` and the substring `"Audio and video transport is blocked"` remain for backwards compatibility with existing shared tests; the UI enables real browser P2P media only when `media.peerToPeer.available === true` (older servers stay on the honest blocked-media/prejoin-disabled fallback).
- `join()` now normalizes the submitted code (case/spaces/hyphens) before comparing to `join_code`.
- `WorkspaceMeetingsService` methods `signalAccess`, `update`, `remove`, `lookup`, `addParticipants`, `deny`, `removeParticipant`, `lowerHand` were added; `sendChat`/`setHand` workspace/participant/ended guards are unchanged. Cross-workspace guests intentionally remain read-only for server-persisted chat/hand (`meeting.workspace_id === actor.workspaceId`); reactions/voice/video/screen/captions/host media controls use the joined-participant signal room.

### Shared route/authority inventories to update

Add these exact route strings to the shared inventories (and regenerate any generated manifests/surface tracking):
- `integration/contracts/operation-authority.v1.json` (alongside existing `POST /api/workspaces/:workspaceId/apps/meetings/:meetingId/messages|hand` entries):
  - `POST /api/workspaces/:workspaceId/apps/meetings/lookup` — `workspaceAppsWrite`
  - `PATCH /api/workspaces/:workspaceId/apps/meetings/:meetingId` — `workspaceAppsWrite`
  - `DELETE /api/workspaces/:workspaceId/apps/meetings/:meetingId` — `workspaceAppsWrite`
  - `POST /api/workspaces/:workspaceId/apps/meetings/:meetingId/participants` — `workspaceAppsWrite`
  - `POST /api/workspaces/:workspaceId/apps/meetings/:meetingId/deny/:participantUid` — `workspaceAppsWrite`
  - `POST /api/workspaces/:workspaceId/apps/meetings/:meetingId/remove/:participantUid` — `workspaceAppsWrite`
  - `POST /api/workspaces/:workspaceId/apps/meetings/:meetingId/hands/:participantUid/lower` — `workspaceAppsWrite`
  - `GET /api/workspaces/:workspaceId/apps/meetings/:meetingId/signal` — `workspaceAppsRead`
  - `POST /api/workspaces/:workspaceId/apps/meetings/:meetingId/signal` — `workspaceAppsWrite`
  If the lifecycle routes are adopted into `WorkspaceAppsController`, set `controller: "WorkspaceAppsController"`, `sourceFile: "backend/upstream/backend/src/workspace-apps/workspace-apps.controller.ts"`, `exposure: "registered-controller"`; otherwise reference `workspace-meetings.signaling.ts` / `WorkspaceMeetingsService` with the repository’s service-attached exposure value.
- `integration/contracts/request-limits.v1.json`: add the same routes under their method maps (GET/POST/PATCH/DELETE) with the JSON body limit profile (`existing-json` or the repository’s equivalent; signal POST enforces ≤22 KB in-handler; long-poll GET holds the request up to 9s and should allow the normal read timeout ≥20s).
- `integration/contracts/v1/manifest.json` (and any operation tally/audit outputs): include the same route contracts. `scripts/authority-audit.mjs` / `docs/architecture/tracking/product-surface.json` / `docs/architecture/PRODUCT_SURFACE_AUDIT.md` only need updates if their generated checks count Meeting routes/features.

### Deployment caveat for signaling

The signal room/event log is in-process (same single-instance assumption as the existing `WorkspaceCollabHub`). If the backend is scaled across multiple Cloud Run instances without sticky routing, two peers may hit different instances and never exchange SDP/ICE; either keep Meetings signaling on a single/sticky instance or later add Redis pub/sub. TURN/STUN is not configured (`iceServers: []`, `turn: false`), so WebRTC works on the same machine/LAN/host-candidate routes and may fail across restrictive NATs; no relay provider is claimed.

## 2. Browser Permissions-Policy (required for real camera/mic/screen capture)

Real prejoin preview and in-call media call `navigator.mediaDevices.getUserMedia` / `getDisplayMedia`. The current shared headers block them:
- `backend/upstream/backend/src/platform/production-http.ts` line ~119 sets `Permissions-Policy: camera=(), geolocation=(), microphone=...` and only allows `microphone=(self)` when live voice is enabled. Request: allow `camera=(self)`, `microphone=(self)`, and `display-capture=(self)` on `/dashboard` workspace document responses (keep other pages/features conservative if desired), e.g. `camera=(self), geolocation=(), microphone=(self), display-capture=(self)` for workspace documents. CSP already has `media-src 'self' blob:` and `connect-src 'self'` (same-origin HTTP long-poll works; no `wss:` change needed).
- `frontend/vite.config.js`: dev/preview `securityHeaders`/`productionSecurityHeaders` currently set `camera=(), microphone=()`; `cspForRealm` only relaxes microphone for live voice. Request: set `camera=(self), microphone=(self), display-capture=(self)`, `geolocation=()` for local dev/preview and emulator realm documents so Meetings prejoin/call and the QA harness work in-browser. Preview proxy’s existing `/api` proxy handles the long-poll GET/POST without additional WebSocket proxy wiring.

## 3. Copy rows to add to `frontend/src/lib/workspaceAppsCopyData.js`

Add trilingual (English key / Hindi / Bengali) rows for every key in `artifacts/research/google-workspace-80/meetings-copy-keys.txt` (155 keys, one per line; placeholder-bearing keys: `{page}`, `{pages}`, `{name}`, `{count}`). Do not edit `workspaceAppsCopyData.js` from Meetings; the integrated copy scan and `frontend/tests/workspace-apps.test.mjs` placeholder check must stay green. No existing shared copy key was renamed/removed.

## 4. Shared tests / client

- `frontend/src/services/workspaceAppsClient.js` needs no change: Meetings added `frontend/src/services/meetingsClient.js` for the new lifecycle/signal calls using the same `createAuthTransport({ basePath: '/api' })`, CSRF, `X-Visionary-Account`, and abort behavior.
- Existing shared frontend test `frontend/tests/workspace-apps.test.mjs` Meeting assertions remain compatible (`sendMeetingMessage`, `setMeetingHand`, `Chat`, `Hand raise`, `Lower hand`, etc. are preserved); backend `apps.test.mjs` Meeting test remains compatible (`available: false`, `"Audio and video transport is blocked"` preserved, `new WorkspaceMeetingsService(authority, admin)` still valid). No shared test edits are required; primary may add inventory/route-limit coverage for the new endpoints.
- The QA evidence script creates its own isolated backend snapshot and BOM-cleaned migration copies under a temp directory (`artifacts/research/google-workspace-80/meetings-qa/realm.mjs`) so it is unaffected by unrelated shared migration/backend changes; it does not edit shared files.

## 5. Honest omits / non-goals

Not implemented and omitted from UI (no dead controls): Gemini, recording/live streaming provider, Workspace add-on activities, phone dial-in/Calls service, mobile companion mode, background replacement/filters, custom nicknames/personal meeting codes, chat message pinning/attachments, persistent reactions, configurable TURN/SFU or multi-instance signal bus, and host “turn off their video”/“allow chat” settings (existing schema/contract has no fields for those; a migration would be needed if desired later). Captions use browser `SpeechRecognition`/`webkitSpeechRecognition` where available and show engine/permission errors honestly; speaker selection uses `setSinkId` where supported and is disabled with a note otherwise.
