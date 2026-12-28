# Messages (Google Chat) — shared integration requests (2026-12-24)

Owned work already implemented locally:
- `backend/upstream/backend/src/workspace-apps/workspace-messages.service.ts`
- `frontend/src/pages/dashboard/WorkspaceMessages.jsx`
- `frontend/src/lib/messageFormat.js`
- `frontend/src/styles/messages-google-material3.css`
- `frontend/tests/messages-google-parity.test.mjs`, `frontend/tests/message-format.test.mjs`

The frontend gates every new control on both a server capability flag (`features` object returned by Messages endpoints / enriched response fields) **and** the presence of the matching client method, so older deployed servers/clients stay honest. Apply all sections below together for the full Chat depth pass.

---

## 1. Migration (shared; next version after 103)

Create `backend/upstream/backend/prisma/migrations/20261224000104_message_depth/migration.sql` (renumber if another workstream claims version 104):

```sql
BEGIN;
-- Conversation/member preferences, unread markers and notification levels.
ALTER TABLE "workspace_conversation_members"
  ADD COLUMN "pinned" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "hidden_at" TIMESTAMPTZ(6),
  ADD COLUMN "notification_level" TEXT NOT NULL DEFAULT 'all',
  ADD COLUMN "muted_until" TIMESTAMPTZ(6),
  ADD COLUMN "marked_unread_at" TIMESTAMPTZ(6);
ALTER TABLE "workspace_conversation_members"
  ADD CONSTRAINT "workspace_conversation_members_notification_level_check"
  CHECK ("notification_level" IN ('all', 'mentions', 'off'));

-- Forward provenance for "Forwarded" presentation.
ALTER TABLE "workspace_messages" ADD COLUMN "forwarded_from_id" UUID;
ALTER TABLE "workspace_messages"
  ADD CONSTRAINT "workspace_messages_forwarded_from_fkey"
  FOREIGN KEY ("forwarded_from_id") REFERENCES "workspace_messages"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- Multi-file message attachments. `workspace_messages.attachment_item_id` stays as the first/legacy attachment.
CREATE TABLE "workspace_message_attachments" (
  "message_id" UUID NOT NULL,
  "item_id" UUID NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "workspace_message_attachments_pkey" PRIMARY KEY ("message_id", "item_id"),
  CONSTRAINT "workspace_message_attachments_message_fkey" FOREIGN KEY ("message_id") REFERENCES "workspace_messages"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "workspace_message_attachments_message_idx" ON "workspace_message_attachments"("message_id");

-- Per-user message stars (Starred shortcut).
CREATE TABLE "workspace_message_stars" (
  "message_id" UUID NOT NULL,
  "uid" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "workspace_message_stars_pkey" PRIMARY KEY ("message_id", "uid"),
  CONSTRAINT "workspace_message_stars_message_fkey" FOREIGN KEY ("message_id") REFERENCES "workspace_messages"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "workspace_message_stars_uid_idx" ON "workspace_message_stars"("uid");

-- Conversation-wide pinned messages.
CREATE TABLE "workspace_message_pins" (
  "message_id" UUID NOT NULL,
  "pinned_by" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "workspace_message_pins_pkey" PRIMARY KEY ("message_id"),
  CONSTRAINT "workspace_message_pins_message_fkey" FOREIGN KEY ("message_id") REFERENCES "workspace_messages"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- Thread follow + per-user read cursor for unread thread counts.
CREATE TABLE "workspace_thread_follows" (
  "message_id" UUID NOT NULL,
  "uid" TEXT NOT NULL,
  "following" BOOLEAN NOT NULL DEFAULT true,
  "last_read_at" TIMESTAMPTZ(6),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "workspace_thread_follows_pkey" PRIMARY KEY ("message_id", "uid"),
  CONSTRAINT "workspace_thread_follows_message_fkey" FOREIGN KEY ("message_id") REFERENCES "workspace_messages"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
COMMIT;
```

Schema updates in `backend/upstream/backend/prisma/schema.prisma` (keep relation names consistent with existing models; run `npx prisma generate` in `backend/upstream/backend`):

```prisma
model WorkspaceConversationMember {
  // existing fields...
  pinned            Boolean   @default(false)
  hiddenAt          DateTime? @map("hidden_at") @db.Timestamptz(6)
  notificationLevel String    @default("all") @map("notification_level")
  mutedUntil        DateTime? @map("muted_until") @db.Timestamptz(6)
  markedUnreadAt    DateTime? @map("marked_unread_at") @db.Timestamptz(6)
}

model WorkspaceMessage {
  // existing fields...
  forwardedFromId String?                     @map("forwarded_from_id") @db.Uuid
  attachments     WorkspaceMessageAttachment[]
  stars           WorkspaceMessageStar[]
  pin             WorkspaceMessagePin?
  threadFollows   WorkspaceThreadFollow[]
}

model WorkspaceMessageAttachment {
  messageId String         @map("message_id") @db.Uuid
  itemId    String         @map("item_id") @db.Uuid
  position  Int            @default(0)
  message   WorkspaceMessage @relation(fields: [messageId], references: [id], onDelete: Cascade, onUpdate: NoAction)

  @@id([messageId, itemId])
  @@index([messageId], map: "workspace_message_attachments_message_idx")
  @@map("workspace_message_attachments")
}

model WorkspaceMessageStar {
  messageId String           @map("message_id") @db.Uuid
  uid       String
  createdAt DateTime         @default(dbgenerated("clock_timestamp()")) @map("created_at") @db.Timestamptz(6)
  message   WorkspaceMessage @relation(fields: [messageId], references: [id], onDelete: Cascade, onUpdate: NoAction)

  @@id([messageId, uid])
  @@index([uid], map: "workspace_message_stars_uid_idx")
  @@map("workspace_message_stars")
}

model WorkspaceMessagePin {
  messageId String           @id @map("message_id") @db.Uuid
  pinnedBy  String           @map("pinned_by")
  createdAt DateTime         @default(dbgenerated("clock_timestamp()")) @map("created_at") @db.Timestamptz(6)
  message   WorkspaceMessage @relation(fields: [messageId], references: [id], onDelete: Cascade, onUpdate: NoAction)

  @@map("workspace_message_pins")
}

model WorkspaceThreadFollow {
  messageId  String           @map("message_id") @db.Uuid
  uid        String
  following  Boolean          @default(true)
  lastReadAt DateTime?        @map("last_read_at") @db.Timestamptz(6)
  updatedAt  DateTime         @default(dbgenerated("clock_timestamp()")) @map("updated_at") @db.Timestamptz(6)
  message    WorkspaceMessage @relation(fields: [messageId], references: [id], onDelete: Cascade, onUpdate: NoAction)

  @@id([messageId, uid])
  @@map("workspace_thread_follows")
}
```

`backend/upstream/backend/src/data/migration-registry.ts`: append (after version 103):
```ts
{ version: 104, name: 'message-depth', directory: '20261224000104_message_depth' },
```
No `workspace-apps.contract.ts`, `workspace-apps.authority.ts` or module wiring changes are required: `parseCommandFlexible` lives in `workspace-messages.service.ts` calls with the new allowed field lists, and the controller already injects `WorkspaceMessagesService`.

---

## 2. Controller routes (shared `workspace-apps.controller.ts`)

Add in the `// ---------- Messages ----------` block (each with `@Header('Cache-Control', 'no-store')`, matching existing style):

```ts
@Get('messages/mentions')
async messageMentions(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
  return this.messages.mentions(await this.actor(req, workspace), query);
}

@Get('messages/starred')
async starredMessages(@Req() req: Request, @Param('workspaceId') workspace: string) {
  return this.messages.starred(await this.actor(req, workspace));
}

@Get('messages/conversations/:conversationId/pinned')
async pinnedMessages(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('conversationId') conversationId: string) {
  return this.messages.pinnedMessages(await this.actor(req, workspace), conversationId);
}

@Post('messages/conversations/:conversationId/unread')
async unreadConversation(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('conversationId') conversationId: string, @Body() input: unknown) {
  return this.messages.markUnread(await this.actor(req, workspace, true), conversationId, input);
}

@Get('messages/messages/:messageId/thread')
async messageThread(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Query() query: Record<string, unknown>) {
  return this.messages.thread(await this.actor(req, workspace), messageId, query);
}

@Post('messages/messages/:messageId/thread/read')
async readMessageThread(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
  return this.messages.markThreadRead(await this.actor(req, workspace, true), messageId, input);
}

@Post('messages/messages/:messageId/follow')
async followMessageThread(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
  return this.messages.setThreadFollow(await this.actor(req, workspace, true), messageId, input);
}

@Post('messages/messages/:messageId/star')
async starMessage(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
  return this.messages.toggleMessageStar(await this.actor(req, workspace, true), messageId, input);
}

@Post('messages/messages/:messageId/pin')
async pinMessage(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
  return this.messages.toggleMessagePin(await this.actor(req, workspace, true), messageId, input);
}

@Post('messages/messages/:messageId/forward')
async forwardMessage(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
  return this.messages.forwardMessage(await this.actor(req, workspace, true), messageId, input);
}
```

Existing routes remain unchanged; the new `PATCH messages/conversations/:conversationId` fields (`pinned`, `hidden`, `notificationLevel`, `mutedUntil`) and `POST messages/conversations/:conversationId/messages` field (`attachmentItemIds`) are already routed through existing controller methods and parsed/validated in the owned service. `POST messages/messages/:messageId/report` already accepts `note` (max 1000 chars) — frontend now sends it.

---

## 3. Client methods (shared `frontend/src/services/workspaceAppsClient.js`)

Replace `sendMessage` and add the helpers below next to the existing message helpers (all use the existing `call`, `root`, `command`, `checkedId`):

```js
sendMessage(conversationId, { body = '', replyToId = null, attachmentItemId = null, attachmentItemIds = [] }, signal) {
  const payload = { body, replyToId, attachmentItemId };
  if (Array.isArray(attachmentItemIds) && attachmentItemIds.length) payload.attachmentItemIds = attachmentItemIds.map(id => checkedId(id));
  return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)) + '/messages', {
    method: 'POST', body: command(payload), signal,
  });
},
messageMentions(signal) { return call(root + '/messages/mentions', { signal }); },
starredMessages(signal) { return call(root + '/messages/starred', { signal }); },
pinnedMessages(conversationId, signal) {
  return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)) + '/pinned', { signal });
},
markConversationUnread(conversationId, messageId = null, signal) {
  return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)) + '/unread', {
    method: 'POST', body: command(messageId ? { messageId: checkedId(messageId) } : {}), signal,
  });
},
messageThread(messageId, signal) {
  return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/thread', { signal });
},
followMessageThread(messageId, following, signal) {
  return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/follow', {
    method: 'POST', body: command({ following }), signal,
  });
},
markMessageThreadRead(messageId, signal) {
  return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/thread/read', {
    method: 'POST', body: command({}), signal,
  });
},
starMessage(messageId, starred, signal) {
  return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/star', {
    method: 'POST', body: command({ starred: Boolean(starred) }), signal,
  });
},
pinMessage(messageId, pinned, signal) {
  return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/pin', {
    method: 'POST', body: command({ pinned: Boolean(pinned) }), signal,
  });
},
forwardMessage(messageId, conversationId, signal) {
  return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/forward', {
    method: 'POST', body: command({ conversationId: checkedId(conversationId) }), signal,
  });
},
```

The client feature gate checks `typeof client.starMessage === 'function'`, `typeof client.forwardMessage === 'function'`, `String(client.sendMessage).includes('attachmentItemIds')`, etc., so partial integration never shows a dead/ineffective control.

---

## 4. Validation / contract notes

All validation is already implemented in the owned service:
- `updateConversation` accepts `pinned`/`hidden` booleans, `notificationLevel` in `all|mentions|off`, and `mutedUntil` as `null` or a future ISO timestamp within 7 days; owner-only title/description rules unchanged; direct chats reject name/description changes.
- `sendMessage` accepts `attachmentItemIds` (array of ≤5 distinct file item ids); every attachment is re-authorized through `authority.accessToItem` (trashed/folders rejected); legacy `attachmentItemId` still works and is stored as primary.
- `toggleMessageStar`/`toggleMessagePin` accept optional explicit boolean; otherwise toggle; require active conversation membership and non-deleted message.
- `forwardMessage` requires `conversationId` of a conversation the actor belongs to; copies body/attachments and records `forwarded_from_id`; source deleted/missing messages are rejected.
- `markUnread` accepts optional `messageId` within the conversation; sets unread marker and rewinds read cursor to just before that message.
- `thread`/`setThreadFollow`/`markThreadRead` normalize reply ids to the thread root, verify active membership, and return `{ root, replies, replyCount, following, unreadCount, features }`.
- `search` parses `from:`, `in:`, `has:attachment`, `before:YYYY-MM-DD`, `after:YYYY-MM-DD` with keyword terms (max query 300 chars; invalid date/operator returns 400). Date semantics: `after:` inclusive start of day UTC; `before:` exclusive start of day UTC.
- `mentions` requires the actor email from Firebase Auth profile (or `userEmail` fallback) and returns unread mention count based on each conversation member's `last_read_at`/`marked_unread_at`.
- Response payloads include `features` flags: `people, messageStars, messagePins, forward, mentionsInbox, threadEndpoint, threadFollow, multiAttachments, conversationPrefs, conversationNotifications, markUnread, searchFilters, pinnedMessages`.
- People enrichment resolves Firebase Auth `displayName`/`photoURL` via bulk `getUsers` (chunked) with per-user `getUser` fallback; `photoURL` is restricted to http(s) URLs. No persons-table name/photo columns exist in the current schema.

## 5. Copy data (shared `workspaceAppsCopyData.js`)

Add trilingual rows for every key listed in `visionary-app/artifacts/research/google-workspace-80/messages-copy-keys.txt`.

## 6. Local verification notes

- Backend `npm run build` and the full `apps.test.mjs` require the migration above to be present in the registry/schema first; local migration transaction timeout / single-member workspace limitations should be recorded honestly if the local runner cannot complete.
- Frontend controls for new actions intentionally appear only when both the server `features` flags and the client methods above exist; older staging servers keep the previous read/send/react surface.
