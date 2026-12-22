import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { incomingWorkspaceFiles } from '../workspace-files/workspace-files.access';
import { WorkspaceAppsAuthority, sha, type Actor, type Tx } from './workspace-apps.authority';
import {
  appConflict, appName, appText, invalidAppRequest, iso, isoRequired, parseCommandFlexible, resourceMissing,
} from './workspace-apps.contract';

type ConversationRow = { id: string; workspace_id: string; kind: string; title: string; description: string; created_by: string; created_at: Date; updated_at: Date };
type MemberRow = { conversation_id: string; uid: string; email: string; role: string; muted: boolean; starred: boolean; last_read_at: Date | null; joined_at: Date; left_at: Date | null };
type MessageRow = { id: string; conversation_id: string; author_uid: string; body: string; reply_to_id: string | null; attachment_item_id: string | null; edited_at: Date | null; deleted_at: Date | null; created_at: Date };
const EMOJIS = ['👍', '❤️', '😂', '🎉', '👀', '✅'];
const REPORT_REASONS = ['spam', 'harassment', 'unsafe', 'other'];

function mapMessage(row: MessageRow, extras: { authorEmail?: string; reactions?: { emoji: string; count: number; mine: boolean }[]; attachment?: any; replyTo?: any } = {}) {
  return {
    id: row.id, conversationId: row.conversation_id, authorUid: row.author_uid, authorEmail: extras.authorEmail || '',
    body: row.deleted_at ? '' : row.body, deleted: Boolean(row.deleted_at), replyToId: row.reply_to_id || null,
    replyTo: extras.replyTo || null, attachment: extras.attachment || null, reactions: extras.reactions || [],
    editedAt: iso(row.edited_at), createdAt: isoRequired(row.created_at),
  };
}

@Injectable()
export class WorkspaceMessagesService {
  constructor(private readonly authority: WorkspaceAppsAuthority, private readonly admin: FirebaseAdminService) {}

  private async userEmail(uid: string) {
    try { const user = await this.admin.getAuth().getUser(uid); return user?.email?.toLowerCase() || ''; }
    catch { return ''; }
  }
  private async resolveEmail(emailValue: unknown) {
    const email = String(emailValue || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw invalidAppRequest('Enter a valid email address.');
    try {
      const user = await this.admin.getAuth().getUserByEmail(email);
      if (!user?.uid || !user.email || !user.emailVerified) throw Error();
      return { uid: user.uid, email: user.email.toLowerCase() };
    } catch { throw new NotFoundException({ code: 'recipient_unavailable', message: 'No verified Visionary account matches that email.' }); }
  }

  private async member(tx: Tx, uid: string, conversationId: string) {
    const [row] = await tx.$queryRaw<MemberRow[]>`
      SELECT * FROM workspace_conversation_members WHERE conversation_id = ${conversationId}::uuid AND uid = ${uid} AND left_at IS NULL`;
    if (!row) throw resourceMissing();
    return row;
  }
  private async requireConversationMember(tx: Tx, actor: Actor, conversationId: string) {
    const [conversation] = await tx.$queryRaw<ConversationRow[]>`
      SELECT * FROM workspace_conversations WHERE id = ${conversationId}::uuid`;
    if (!conversation || conversation.workspace_id !== actor.workspaceId) throw resourceMissing();
    await this.member(tx, actor.uid, conversationId);
    return conversation;
  }

  private async summary(tx: Tx, row: ConversationRow, actor: Actor) {
    const members = await tx.$queryRaw<MemberRow[]>`
      SELECT * FROM workspace_conversation_members WHERE conversation_id = ${row.id}::uuid AND left_at IS NULL ORDER BY joined_at ASC`;
    const me = members.find(member => member.uid === actor.uid);
    const [last] = await tx.$queryRaw<MessageRow[]>`
      SELECT * FROM workspace_messages WHERE conversation_id = ${row.id}::uuid ORDER BY created_at DESC LIMIT 1`;
    const unreadRows = await tx.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM workspace_messages
      WHERE conversation_id = ${row.id}::uuid AND author_uid <> ${actor.uid} AND deleted_at IS NULL
        AND created_at > COALESCE(${me?.last_read_at || me?.joined_at || row.created_at}, ${new Date(0)})`;
    return {
      id: row.id, kind: row.kind, title: row.title || (row.kind === 'direct' ? 'Direct message' : 'Group'),
      description: row.description || '',
      workspaceId: row.workspace_id, createdBy: row.created_by, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
      muted: Boolean(me?.muted), starred: Boolean(me?.starred), lastReadAt: iso(me?.last_read_at), unreadCount: unreadRows[0]?.count || 0,
      members: members.map(member => ({ uid: member.uid, email: member.email, role: member.role })),
      lastMessage: last ? mapMessage(last, { authorEmail: members.find(m => m.uid === last.author_uid)?.email || '' }) : null,
    };
  }

  async contacts(actor: Actor) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const members = await this.authority.workspaceMembers(tx, actor.workspaceId);
      const contacts = [];
      for (const member of members.slice(0, 30)) {
        const email = await this.userEmail(member.uid);
        if (email) contacts.push({ uid: member.uid, email, self: member.uid === actor.uid, role: member.role });
      }
      return { contacts };
    });
  }

  async conversations(actor: Actor) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const rows = await tx.$queryRaw<ConversationRow[]>`
        SELECT c.* FROM workspace_conversations c
        JOIN workspace_conversation_members m ON m.conversation_id = c.id AND m.uid = ${actor.uid} AND m.left_at IS NULL
        WHERE c.workspace_id = ${actor.workspaceId}
        ORDER BY m.starred DESC, c.updated_at DESC LIMIT 100`;
      const conversations = [];
      for (const row of rows) conversations.push(await this.summary(tx, row, actor));
      return { conversations };
    });
  }

  async createConversation(actor: Actor, input: unknown) {
    const command = parseCommandFlexible(input, ['kind', 'title', 'memberEmails'] as const, ['kind', 'memberEmails']);
    const kind = command.kind === 'direct' ? 'direct' : command.kind === 'group' ? 'group' : null;
    if (!kind || !Array.isArray(command.memberEmails) || command.memberEmails.length > 20) throw invalidAppRequest('Choose people for this conversation.');
    const actorEmail = await this.userEmail(actor.uid);
    const resolved = [];
    for (const email of [...new Set(command.memberEmails.map((value: any) => String(value || '').trim().toLowerCase()).filter(Boolean))]) {
      if (email === actorEmail) continue;
      resolved.push(await this.resolveEmail(email));
    }
    if (kind === 'direct' && resolved.length !== 1) throw invalidAppRequest('A direct message needs one other person.');
    const others = resolved.filter(person => person.uid !== actor.uid);
    const payloadDigest = sha(['messages.conversation.create', kind, command.title || '', actor.uid, others]);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.messages.conversation.create', payloadDigest);
      if (replay) return replay;
      for (const person of others) {
        const [row] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM persons WHERE uid = ${person.uid} FOR SHARE`;
        if (!row) throw new NotFoundException({ code: 'recipient_unavailable', message: 'One of those accounts is not available.' });
        if (!(await this.authority.isWorkspaceMember(tx, person.uid, actor.workspaceId))) {
          throw appConflict('recipient_unavailable', 'Only current workspace members can join this conversation.');
        }
      }
      if (kind === 'direct' && others.length === 1) {
        const [existing] = await tx.$queryRaw<ConversationRow[]>`
          SELECT c.* FROM workspace_conversations c
          WHERE c.workspace_id = ${actor.workspaceId} AND c.kind = 'direct'
            AND EXISTS (SELECT 1 FROM workspace_conversation_members m1 WHERE m1.conversation_id = c.id AND m1.uid = ${actor.uid} AND m1.left_at IS NULL)
            AND EXISTS (SELECT 1 FROM workspace_conversation_members m2 WHERE m2.conversation_id = c.id AND m2.uid = ${others[0].uid} AND m2.left_at IS NULL)
          LIMIT 1`;
        if (existing) {
          const result = { conversation: await this.summary(tx, existing, actor) };
          await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.messages.conversation.create', payloadDigest, result);
          return result;
        }
      }
      const id = randomUUID();
      const title = kind === 'direct' ? others[0].email : appText(command.title, 120, true) || (others.length ? 'Group conversation' : 'Notes to self');
      await tx.$executeRaw`
        INSERT INTO workspace_conversations(id, workspace_id, kind, title, created_by)
        VALUES (${id}::uuid, ${actor.workspaceId}, ${kind}, ${title}, ${actor.uid})`;
      await tx.$executeRaw`
        INSERT INTO workspace_conversation_members(conversation_id, uid, email, role, last_read_at)
        VALUES (${id}::uuid, ${actor.uid}, ${actorEmail}, 'owner', clock_timestamp())`;
      for (const person of others) {
        await tx.$executeRaw`
          INSERT INTO workspace_conversation_members(conversation_id, uid, email, role)
          VALUES (${id}::uuid, ${person.uid}, ${person.email}, 'member')`;
      }
      const [row] = await tx.$queryRaw<ConversationRow[]>`SELECT * FROM workspace_conversations WHERE id = ${id}::uuid`;
      const result = { conversation: await this.summary(tx, row, actor) };
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.messages.conversation.create', payloadDigest, result);
      return result;
    });
  }

  async updateConversation(actor: Actor, conversationIdValue: string, input: unknown) {
    const conversationId = String(conversationIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(conversationId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['title', 'description', 'starred'] as const);
    const hasTitle = command.title !== undefined;
    const hasDescription = command.description !== undefined;
    const hasStarred = command.starred !== undefined;
    if (!hasTitle && !hasDescription && !hasStarred) throw invalidAppRequest('Choose something to update.');
    const title = hasTitle ? appName(command.title, 120) : null;
    const description = hasDescription ? appText(command.description, 500, true) : null;
    if (hasStarred && typeof command.starred !== 'boolean') throw invalidAppRequest('Check the conversation star.');
    const payloadDigest = sha(['messages.conversation.update', conversationId, hasTitle ? title : null, hasDescription ? description : null, hasStarred ? command.starred : null]);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const conversation = await this.requireConversationMember(tx, actor, conversationId);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.messages.conversation.update', payloadDigest);
      if (replay) return replay;
      const me = await this.member(tx, actor.uid, conversationId);
      if (hasTitle || hasDescription) {
        if (conversation.kind === 'direct') throw invalidAppRequest('Direct messages do not have a name or description.');
        if (me.role !== 'owner' && conversation.created_by !== actor.uid) {
          throw new ForbiddenException({ code: 'conversation_owner_required', message: 'Only the conversation owner can change its name or description.' });
        }
      }
      if (hasTitle) await tx.$executeRaw`UPDATE workspace_conversations SET title = ${title} WHERE id = ${conversationId}::uuid`;
      if (hasDescription) await tx.$executeRaw`UPDATE workspace_conversations SET description = ${description} WHERE id = ${conversationId}::uuid`;
      if (hasStarred) await tx.$executeRaw`UPDATE workspace_conversation_members SET starred = ${command.starred} WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      const [row] = await tx.$queryRaw<ConversationRow[]>`SELECT * FROM workspace_conversations WHERE id = ${conversationId}::uuid`;
      const result = { conversation: await this.summary(tx, row, actor) };
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.messages.conversation.update', payloadDigest, result);
      return result;
    });
  }

  async messages(actor: Actor, conversationIdValue: string, rawQuery: Record<string, unknown>) {
    const conversationId = String(conversationIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(conversationId)) throw resourceMissing();
    const before = typeof rawQuery.before === 'string' && rawQuery.before ? new Date(rawQuery.before) : null;
    if (before && !Number.isFinite(before.getTime())) throw invalidAppRequest('Invalid message cursor.');
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const conversation = await this.requireConversationMember(tx, actor, conversationId);
      const rows = await tx.$queryRaw<MessageRow[]>`
        SELECT * FROM workspace_messages WHERE conversation_id = ${conversationId}::uuid
          ${before ? Prisma.sql`AND created_at < ${before}` : Prisma.empty}
        ORDER BY created_at DESC LIMIT 101`;
      const hasMore = rows.length > 100;
      const page = rows.slice(0, 100).reverse();
      const members = await tx.$queryRaw<MemberRow[]>`SELECT * FROM workspace_conversation_members WHERE conversation_id = ${conversationId}::uuid ORDER BY joined_at ASC`;
      const emailMap = new Map(members.map(member => [member.uid, member.email]));
      const ids = page.map(row => row.id);
      const reactions = ids.length ? await tx.$queryRaw<{ message_id: string; emoji: string; count: number; mine: boolean }[]>`
        SELECT message_id, emoji, count(*)::int AS count, bool_or(uid = ${actor.uid}) AS mine FROM workspace_message_reactions
        WHERE message_id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))}) GROUP BY message_id, emoji` : [];
      const attachments = page.filter(row => row.attachment_item_id).map(row => row.attachment_item_id!) as string[];
      const attachmentRows = attachments.length ? await tx.$queryRaw<any[]>`
        WITH incoming AS (${incomingWorkspaceFiles(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}`)})
        SELECT i.id, i.name, i.kind, i.mime_type, i.size_bytes FROM workspace_items i
        LEFT JOIN incoming g ON g.item_id = i.id
        WHERE i.id IN (${Prisma.join(attachments.map(id => Prisma.sql`${id}::uuid`))}) AND i.trashed_at IS NULL
          AND i.kind NOT IN ('shortcut', 'folder') AND (i.workspace_id = ${actor.workspaceId} OR g.item_id IS NOT NULL)` : [];
      const attachmentMap = new Map(attachmentRows.map(row => [row.id, { id: row.id, name: row.name, kind: row.kind, mimeType: row.mime_type, sizeBytes: row.size_bytes }]));
      const replyMap = new Map(page.map(row => [row.id, row]));
      const mapped = page.map(row => mapMessage(row, {
        authorEmail: emailMap.get(row.author_uid) || '',
        reactions: reactions.filter(reaction => reaction.message_id === row.id).map(({ emoji, count, mine }) => ({ emoji, count: Number(count), mine })),
        attachment: !row.deleted_at && row.attachment_item_id ? attachmentMap.get(row.attachment_item_id) || null : null,
        replyTo: row.reply_to_id && replyMap.has(row.reply_to_id) ? { id: row.reply_to_id, body: replyMap.get(row.reply_to_id)!.deleted_at ? '' : replyMap.get(row.reply_to_id)!.body.slice(0, 180), authorEmail: emailMap.get(replyMap.get(row.reply_to_id)!.author_uid) || '' } : null,
      }));
      return { conversation: await this.summary(tx, conversation, actor), messages: mapped, hasMore, nextCursor: hasMore && page.length ? isoRequired(page[0].created_at) : null };
    });
  }

  async sendMessage(actor: Actor, conversationIdValue: string, input: unknown) {
    const conversationId = String(conversationIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(conversationId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['body', 'replyToId', 'attachmentItemId'] as const);
    const body = appText(command.body, 4000, true);
    const attachmentId = command.attachmentItemId || null;
    if (!body && !attachmentId) throw invalidAppRequest('Write a message or attach a file.');
    const payloadDigest = sha(['messages.send', conversationId, body, command.replyToId || null, attachmentId]);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.requireConversationMember(tx, actor, conversationId);
      const member = await this.member(tx, actor.uid, conversationId);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.messages.send', payloadDigest);
      if (replay && !attachmentId) return replay;
      if (!replay && command.replyToId) {
        const [reply] = await tx.$queryRaw<{ conversation_id: string }[]>`SELECT conversation_id FROM workspace_messages WHERE id = ${String(command.replyToId)}::uuid`;
        if (!reply || reply.conversation_id !== conversationId) throw invalidAppRequest('Choose a message in this conversation to reply to.');
      }
      let attachment: any = null;
      if (attachmentId) {
        const access = await this.authority.accessToItem(tx, actor, String(attachmentId));
        if (!access || access.item.trashed_at || access.item.kind === 'folder') throw resourceMissing();
        attachment = { id: access.item.id, name: access.item.name, kind: access.item.kind, mimeType: access.item.mime_type, sizeBytes: access.item.size_bytes };
        if (replay) return { ...replay, attachment };
      }
      const id = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_messages(id, conversation_id, author_uid, body, reply_to_id, attachment_item_id)
        VALUES (${id}::uuid, ${conversationId}::uuid, ${actor.uid}, ${body}, ${command.replyToId || null}::uuid, ${attachmentId}::uuid)`;
      await tx.$executeRaw`UPDATE workspace_conversations SET updated_at = clock_timestamp() WHERE id = ${conversationId}::uuid`;
      await tx.$executeRaw`UPDATE workspace_conversation_members SET last_read_at = clock_timestamp() WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      const [row] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_messages WHERE id = ${id}::uuid`;
      const result = mapMessage(row, { authorEmail: member.email, attachment });
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.messages.send', payloadDigest, result);
      return result;
    });
  }

  async editMessage(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = String(messageIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(messageId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['body'] as const, ['body']);
    const body = appText(command.body, 4000);
    if (!body) throw invalidAppRequest('Write a message.');
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [existing] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_messages WHERE id = ${messageId}::uuid FOR UPDATE`;
      if (!existing || existing.author_uid !== actor.uid || existing.deleted_at) throw resourceMissing();
      await this.requireConversationMember(tx, actor, existing.conversation_id);
      await tx.$executeRaw`UPDATE workspace_messages SET body = ${body}, edited_at = clock_timestamp() WHERE id = ${messageId}::uuid`;
      const [row] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_messages WHERE id = ${messageId}::uuid`;
      return mapMessage(row, { authorEmail: await this.userEmail(actor.uid) });
    });
  }

  async deleteMessage(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = String(messageIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(messageId)) throw resourceMissing();
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [existing] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_messages WHERE id = ${messageId}::uuid FOR UPDATE`;
      if (!existing || existing.author_uid !== actor.uid) throw resourceMissing();
      await this.requireConversationMember(tx, actor, existing.conversation_id);
      await tx.$executeRaw`UPDATE workspace_messages SET deleted_at = clock_timestamp(), body = '' WHERE id = ${messageId}::uuid`;
      return { id: messageId, deleted: true };
    });
  }

  async toggleReaction(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = String(messageIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(messageId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['emoji'] as const, ['emoji']);
    if (!EMOJIS.includes(command.emoji)) throw invalidAppRequest('Choose a supported reaction.');
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [message] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_messages WHERE id = ${messageId}::uuid AND deleted_at IS NULL`;
      if (!message) throw resourceMissing();
      await this.requireConversationMember(tx, actor, message.conversation_id);
      const [existing] = await tx.$queryRaw<{ present: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM workspace_message_reactions WHERE message_id = ${messageId}::uuid AND uid = ${actor.uid} AND emoji = ${command.emoji}) AS present`;
      if (existing?.present) await tx.$executeRaw`DELETE FROM workspace_message_reactions WHERE message_id = ${messageId}::uuid AND uid = ${actor.uid} AND emoji = ${command.emoji}`;
      else await tx.$executeRaw`INSERT INTO workspace_message_reactions(message_id, uid, emoji) VALUES (${messageId}::uuid, ${actor.uid}, ${command.emoji}) ON CONFLICT DO NOTHING`;
      const reactions = await tx.$queryRaw<{ emoji: string; count: number; mine: boolean }[]>`
        SELECT emoji, count(*)::int AS count, bool_or(uid = ${actor.uid}) AS mine FROM workspace_message_reactions
        WHERE message_id = ${messageId}::uuid GROUP BY emoji ORDER BY emoji`;
      return { messageId, reactions: reactions.map(({ emoji, count, mine }) => ({ emoji, count: Number(count), mine })) };
    });
  }

  async reportMessage(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = String(messageIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(messageId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['reason', 'note'] as const, ['reason']);
    if (!REPORT_REASONS.includes(command.reason)) throw invalidAppRequest('Choose a reason.');
    const note = appText(command.note, 1000, true);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [message] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_messages WHERE id = ${messageId}::uuid`;
      if (!message) throw resourceMissing();
      await this.requireConversationMember(tx, actor, message.conversation_id);
      const [existing] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM workspace_message_reports WHERE message_id = ${messageId}::uuid AND reporter_uid = ${actor.uid} LIMIT 1`;
      if (!existing) await tx.$executeRaw`
        INSERT INTO workspace_message_reports(id, message_id, reporter_uid, reason, note)
        VALUES (${randomUUID()}::uuid, ${messageId}::uuid, ${actor.uid}, ${command.reason}, ${note})`;
      return { reported: true, messageId };
    });
  }

  async muteConversation(actor: Actor, conversationIdValue: string, input: unknown) {
    const conversationId = String(conversationIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(conversationId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['muted'] as const, ['muted']);
    if (typeof command.muted !== 'boolean') throw invalidAppRequest();
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.requireConversationMember(tx, actor, conversationId);
      await tx.$executeRaw`UPDATE workspace_conversation_members SET muted = ${command.muted} WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      return { conversationId, muted: command.muted };
    });
  }

  async markRead(actor: Actor, conversationIdValue: string, input: unknown) {
    const conversationId = String(conversationIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(conversationId)) throw resourceMissing();
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.requireConversationMember(tx, actor, conversationId);
      await tx.$executeRaw`UPDATE workspace_conversation_members SET last_read_at = clock_timestamp() WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      return { conversationId, read: true };
    });
  }

  async leaveConversation(actor: Actor, conversationIdValue: string, input: unknown) {
    const conversationId = String(conversationIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(conversationId)) throw resourceMissing();
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.requireConversationMember(tx, actor, conversationId);
      await tx.$executeRaw`UPDATE workspace_conversation_members SET left_at = clock_timestamp() WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      return { conversationId, left: true };
    });
  }

  async search(actor: Actor, rawQuery: Record<string, unknown>) {
    const q = typeof rawQuery.q === 'string' ? rawQuery.q.trim().slice(0, 100) : '';
    if (!q) throw invalidAppRequest('Enter a search phrase.');
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const pattern = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
      const rows = await tx.$queryRaw<any[]>`
        SELECT m.id, m.conversation_id, c.title AS conversation_title, m.author_uid, m.body, m.created_at
        FROM workspace_messages m
        JOIN workspace_conversations c ON c.id = m.conversation_id
        JOIN workspace_conversation_members cm ON cm.conversation_id = c.id AND cm.uid = ${actor.uid} AND cm.left_at IS NULL
        WHERE c.workspace_id = ${actor.workspaceId} AND m.deleted_at IS NULL AND lower(m.body) LIKE lower(${pattern}) ESCAPE '\\'
        ORDER BY m.created_at DESC LIMIT 50`;
      return { query: q, results: rows.map(row => ({
        id: row.id, conversationId: row.conversation_id, conversationTitle: row.conversation_title,
        authorUid: row.author_uid, snippet: row.body.slice(0, 240), createdAt: iso(row.created_at),
      })) };
    });
  }
}
