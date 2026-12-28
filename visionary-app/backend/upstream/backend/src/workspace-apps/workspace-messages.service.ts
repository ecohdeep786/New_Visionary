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
type MemberRow = {
  conversation_id: string; uid: string; email: string; role: string; muted: boolean; starred: boolean;
  pinned?: boolean; hidden_at?: Date | null; notification_level?: string; muted_until?: Date | null;
  marked_unread_at?: Date | null; last_read_at: Date | null; joined_at: Date; left_at: Date | null;
};
type MessageRow = {
  id: string; conversation_id: string; author_uid: string; body: string; reply_to_id: string | null;
  attachment_item_id: string | null; edited_at: Date | null; deleted_at: Date | null; created_at: Date;
  forwarded_from_id?: string | null;
};
type Profile = { displayName: string; photoURL: string; email: string };
type ProfileMap = Map<string, Profile>;
type AttachmentMeta = { id: string; name: string; kind: string; mimeType: string; sizeBytes: number };
type ReactionSummary = { emoji: string; count: number; mine: boolean };

const EMOJIS = ['👍', '❤️', '😂', '🎉', '👀', '✅'];
const REPORT_REASONS = ['spam', 'harassment', 'unsafe', 'other'];
const NOTIFICATION_LEVELS = ['all', 'mentions', 'off'] as const;
const MAX_ATTACHMENTS = 5;
const MESSAGE_FEATURES = {
  people: true, messageStars: true, messagePins: true, forward: true, mentionsInbox: true,
  threadEndpoint: true, threadFollow: true, multiAttachments: true, conversationPrefs: true,
  conversationNotifications: true, markUnread: true, searchFilters: true, pinnedMessages: true,
} as const;

function uuid(value: unknown, label = 'item') {
  const id = String(value || '');
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw resourceMissing();
  return id;
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function safePhotoURL(value: unknown) {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (!url || url.length > 500 || !/^https?:\/\//i.test(url)) return '';
  return url;
}

function safeDisplayName(value: unknown) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\x00-\x1f\x7f]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

type MessageExtras = {
  authorEmail?: string;
  authorName?: string;
  authorPhotoURL?: string;
  reactions?: ReactionSummary[];
  attachment?: AttachmentMeta | null;
  attachments?: AttachmentMeta[];
  replyTo?: any;
  starred?: boolean;
  pinned?: boolean;
  pinnedBy?: string | null;
  replyCount?: number;
  unreadReplyCount?: number;
};

function mapMessage(row: MessageRow, extras: MessageExtras = {}) {
  const attachments = Array.isArray(extras.attachments) ? extras.attachments : (extras.attachment ? [extras.attachment] : []);
  return {
    id: row.id, conversationId: row.conversation_id, authorUid: row.author_uid,
    authorEmail: extras.authorEmail || '', authorName: extras.authorName || '', authorPhotoURL: extras.authorPhotoURL || '',
    body: row.deleted_at ? '' : row.body, deleted: Boolean(row.deleted_at), replyToId: row.reply_to_id || null,
    replyTo: extras.replyTo || null, attachment: extras.attachment || attachments[0] || null, attachments,
    reactions: extras.reactions || [], starred: Boolean(extras.starred), pinned: Boolean(extras.pinned),
    pinnedBy: extras.pinnedBy || null, replyCount: Number(extras.replyCount) || 0,
    unreadReplyCount: Number(extras.unreadReplyCount) || 0, forwardedFromId: row.forwarded_from_id || null,
    editedAt: iso(row.edited_at), createdAt: isoRequired(row.created_at),
  };
}

function parseSearchQuery(raw: unknown) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) throw invalidAppRequest('Enter a search phrase.');
  if (text.length > 300) throw invalidAppRequest('Enter a search phrase.');
  const tokens = text.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  const keywords: string[] = [];
  const from: string[] = [];
  const inFilters: string[] = [];
  const before: Date[] = [];
  const after: Date[] = [];
  let hasAttachment = false;
  const unquote = (value: string) => value.replace(/^"|"$/g, '').trim();
  const parseDate = (value: string) => {
    const trimmed = unquote(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) throw invalidAppRequest('Use YYYY-MM-DD for date filters.');
    const parsed = new Date(`${trimmed}T00:00:00.000Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) throw invalidAppRequest('Use YYYY-MM-DD for date filters.');
    return parsed;
  };
  for (const token of tokens) {
    const match = /^([a-zA-Z]+):(.+)$/.exec(token);
    const operator = match ? match[1].toLowerCase() : '';
    if (operator === 'from' && match) {
      const value = unquote(match[2]).toLowerCase();
      if (!value || value.length > 120) throw invalidAppRequest('Enter a person after from:.');
      from.push(value);
    } else if (operator === 'in' && match) {
      const value = unquote(match[2]).toLowerCase();
      if (!value || value.length > 120) throw invalidAppRequest('Enter a conversation after in:.');
      inFilters.push(value);
    } else if (operator === 'has' && match) {
      const value = unquote(match[2]).toLowerCase();
      if (value !== 'attachment') throw invalidAppRequest('Use has:attachment.');
      hasAttachment = true;
    } else if (operator === 'before' && match) {
      before.push(parseDate(match[2]));
    } else if (operator === 'after' && match) {
      after.push(parseDate(match[2]));
    } else {
      const keyword = unquote(token);
      if (keyword) keywords.push(keyword);
    }
  }
  if (!keywords.length && !from.length && !inFilters.length && !hasAttachment && !before.length && !after.length) {
    throw invalidAppRequest('Enter a search phrase.');
  }
  return { text, keywords, from, in: inFilters, hasAttachment, before, after };
}

@Injectable()
export class WorkspaceMessagesService {
  constructor(private readonly authority: WorkspaceAppsAuthority, private readonly admin: FirebaseAdminService) {}

  private async userEmail(uid: string) {
    try { const user = await this.admin.getAuth().getUser(uid); return user?.email?.toLowerCase() || ''; }
    catch { return ''; }
  }

  private async loadProfiles(uids: string[], cache?: ProfileMap): Promise<ProfileMap> {
    const map = cache || new Map<string, Profile>();
    const missing = [...new Set((Array.isArray(uids) ? uids : []).filter(uid => typeof uid === 'string' && uid && !map.has(uid)))];
    if (!missing.length) return map;
    const auth: any = this.admin.getAuth();
    if (typeof auth?.getUsers === 'function') {
      for (let index = 0; index < missing.length; index += 100) {
        const chunk = missing.slice(index, index + 100);
        try {
          const result = await auth.getUsers(chunk.map(uid => ({ uid })));
          for (const user of result?.users || []) {
            if (!user?.uid) continue;
            map.set(user.uid, {
              displayName: safeDisplayName(user.displayName),
              photoURL: safePhotoURL(user.photoURL),
              email: String(user.email || '').toLowerCase(),
            });
          }
          for (const row of result?.notFound || []) {
            const uid = typeof row === 'string' ? row : row?.uid;
            if (uid && !map.has(uid)) map.set(uid, { displayName: '', photoURL: '', email: '' });
          }
        } catch { /* fall back to per-user lookups below */ }
      }
    }
    for (const uid of missing) {
      if (map.has(uid)) continue;
      try {
        const user = await auth.getUser(uid);
        map.set(uid, {
          displayName: safeDisplayName(user?.displayName),
          photoURL: safePhotoURL(user?.photoURL),
          email: String(user?.email || '').toLowerCase(),
        });
      } catch {
        map.set(uid, { displayName: '', photoURL: '', email: '' });
      }
    }
    return map;
  }

  private profileFor(uid: string, profiles: ProfileMap): Profile {
    return profiles.get(uid) || { displayName: '', photoURL: '', email: '' };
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

  private async getMessageRow(tx: Tx, messageId: string) {
    const [row] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_messages WHERE id = ${messageId}::uuid`;
    if (!row) throw resourceMissing();
    return row;
  }

  private async rootMessageId(tx: Tx, message: MessageRow) {
    let current = message;
    const seen = new Set<string>([current.id]);
    for (let depth = 0; depth < 20 && current.reply_to_id; depth += 1) {
      if (seen.has(current.reply_to_id)) break;
      let parent: MessageRow | undefined;
      try { parent = await this.getMessageRow(tx, current.reply_to_id); } catch { parent = undefined; }
      if (!parent) break;
      seen.add(parent.id);
      current = parent;
    }
    return current;
  }

  private async summary(tx: Tx, row: ConversationRow, actor: Actor, cache?: ProfileMap) {
    const members = await tx.$queryRaw<MemberRow[]>`
      SELECT * FROM workspace_conversation_members WHERE conversation_id = ${row.id}::uuid AND left_at IS NULL ORDER BY joined_at ASC`;
    const profiles = await this.loadProfiles(members.map(member => member.uid), cache);
    const me = members.find(member => member.uid === actor.uid);
    const [last] = await tx.$queryRaw<MessageRow[]>`
      SELECT * FROM workspace_messages WHERE conversation_id = ${row.id}::uuid ORDER BY created_at DESC LIMIT 1`;
    const unreadRows = await tx.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM workspace_messages
      WHERE conversation_id = ${row.id}::uuid AND author_uid <> ${actor.uid} AND deleted_at IS NULL
        AND created_at > COALESCE(${me?.last_read_at || me?.joined_at || row.created_at}, ${new Date(0)})`;
    const now = Date.now();
    const snoozed = Boolean(me?.muted_until && new Date(me.muted_until).getTime() > now);
    const rawUnread = Number(unreadRows[0]?.count) || 0;
    const markedUnread = Boolean(me?.marked_unread_at);
    const lastProfile = last ? this.profileFor(last.author_uid, profiles) : null;
    const lastMember = last ? members.find(member => member.uid === last.author_uid) : undefined;
    return {
      id: row.id, kind: row.kind, title: row.title || (row.kind === 'direct' ? 'Direct message' : 'Group'),
      description: row.description || '',
      workspaceId: row.workspace_id, createdBy: row.created_by, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
      muted: Boolean(me?.muted) || snoozed, mutedUntil: iso(me?.muted_until),
      notificationLevel: NOTIFICATION_LEVELS.includes((me?.notification_level || 'all') as any) ? (me?.notification_level || 'all') : 'all',
      starred: Boolean(me?.starred), pinned: Boolean(me?.pinned), hidden: Boolean(me?.hidden_at), markedUnread,
      lastReadAt: iso(me?.last_read_at), unreadCount: Math.max(rawUnread, markedUnread ? 1 : 0),
      members: members.map(member => {
        const profile = this.profileFor(member.uid, profiles);
        return {
          uid: member.uid, email: member.email || profile.email || '', role: member.role,
          displayName: profile.displayName, photoURL: profile.photoURL,
        };
      }),
      lastMessage: last ? mapMessage(last, {
        authorEmail: lastMember?.email || lastProfile?.email || '',
        authorName: lastProfile?.displayName || '',
        authorPhotoURL: lastProfile?.photoURL || '',
      }) : null,
    };
  }

  async contacts(actor: Actor) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const members = await this.authority.workspaceMembers(tx, actor.workspaceId);
      const profiles = await this.loadProfiles(members.map(member => member.uid));
      const contacts = [];
      for (const member of members.slice(0, 100)) {
        const profile = this.profileFor(member.uid, profiles);
        const email = profile.email || await this.userEmail(member.uid);
        if (email) contacts.push({
          uid: member.uid, email, self: member.uid === actor.uid, role: member.role,
          displayName: profile.displayName, photoURL: profile.photoURL,
        });
      }
      return { contacts, features: { ...MESSAGE_FEATURES } };
    });
  }

  async conversations(actor: Actor) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const rows = await tx.$queryRaw<ConversationRow[]>`
        SELECT c.* FROM workspace_conversations c
        JOIN workspace_conversation_members m ON m.conversation_id = c.id AND m.uid = ${actor.uid} AND m.left_at IS NULL
        WHERE c.workspace_id = ${actor.workspaceId}
          AND (m.hidden_at IS NULL OR c.updated_at > m.hidden_at)
        ORDER BY m.pinned DESC, c.updated_at DESC LIMIT 100`;
      const cache: ProfileMap = new Map();
      const conversations = [];
      for (const row of rows) conversations.push(await this.summary(tx, row, actor, cache));
      return { conversations, features: { ...MESSAGE_FEATURES } };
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
          await tx.$executeRaw`UPDATE workspace_conversation_members SET hidden_at = NULL WHERE conversation_id = ${existing.id}::uuid AND uid = ${actor.uid}`;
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
    const conversationId = uuid(conversationIdValue);
    const command = parseCommandFlexible(input, ['title', 'description', 'starred', 'pinned', 'hidden', 'notificationLevel', 'mutedUntil'] as const);
    const hasTitle = command.title !== undefined;
    const hasDescription = command.description !== undefined;
    const hasStarred = command.starred !== undefined;
    const hasPinned = command.pinned !== undefined;
    const hasHidden = command.hidden !== undefined;
    const hasLevel = command.notificationLevel !== undefined;
    const hasMutedUntil = command.mutedUntil !== undefined;
    if (!hasTitle && !hasDescription && !hasStarred && !hasPinned && !hasHidden && !hasLevel && !hasMutedUntil) throw invalidAppRequest('Choose something to update.');
    const title = hasTitle ? appName(command.title, 120) : null;
    const description = hasDescription ? appText(command.description, 500, true) : null;
    if (hasStarred && typeof command.starred !== 'boolean') throw invalidAppRequest('Check the conversation star.');
    if (hasPinned && typeof command.pinned !== 'boolean') throw invalidAppRequest('Check the pinned conversation setting.');
    if (hasHidden && typeof command.hidden !== 'boolean') throw invalidAppRequest('Check the hidden conversation setting.');
    const level = hasLevel ? String(command.notificationLevel || '') : null;
    if (hasLevel && !NOTIFICATION_LEVELS.includes(level as any)) throw invalidAppRequest('Choose a notification level.');
    let mutedUntil: Date | null = null;
    if (hasMutedUntil && command.mutedUntil !== null && command.mutedUntil !== '') {
      const parsed = new Date(String(command.mutedUntil));
      if (!Number.isFinite(parsed.getTime())) throw invalidAppRequest('Choose when notifications should resume.');
      if (parsed.getTime() <= Date.now()) throw invalidAppRequest('Choose a future time.');
      if (parsed.getTime() > Date.now() + 7 * 86400000) throw invalidAppRequest('Choose a time within the next 7 days.');
      mutedUntil = parsed;
    }
    const payloadDigest = sha([
      'messages.conversation.update', conversationId, hasTitle ? title : null, hasDescription ? description : null,
      hasStarred ? command.starred : null, hasPinned ? command.pinned : null, hasHidden ? command.hidden : null,
      hasLevel ? level : null, hasMutedUntil ? (mutedUntil ? mutedUntil.toISOString() : null) : undefined,
    ]);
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
      if (hasPinned) await tx.$executeRaw`UPDATE workspace_conversation_members SET pinned = ${command.pinned} WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      if (hasHidden) await tx.$executeRaw`UPDATE workspace_conversation_members SET hidden_at = CASE WHEN ${command.hidden} THEN clock_timestamp() ELSE NULL END WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      if (hasLevel) {
        await tx.$executeRaw`
          UPDATE workspace_conversation_members SET notification_level = ${level}, muted = ${level === 'off'}, muted_until = NULL
          WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      }
      if (hasMutedUntil) {
        await tx.$executeRaw`
          UPDATE workspace_conversation_members SET muted_until = ${mutedUntil}
          WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      }
      const [row] = await tx.$queryRaw<ConversationRow[]>`SELECT * FROM workspace_conversations WHERE id = ${conversationId}::uuid`;
      const result = { conversation: await this.summary(tx, row, actor) };
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.messages.conversation.update', payloadDigest, result);
      return result;
    });
  }

  private async hydrateMessages(tx: Tx, actor: Actor, rows: MessageRow[], members: MemberRow[], cache?: ProfileMap, me?: MemberRow) {
    if (!rows.length) return [];
    const profiles = await this.loadProfiles(rows.map(row => row.author_uid), cache);
    const emailMap = new Map(members.map(member => [member.uid, member.email]));
    const ids = rows.map(row => row.id);
    const idParams = Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`));
    const reactionRows = await tx.$queryRaw<{ message_id: string; emoji: string; count: number; mine: boolean }[]>`
      SELECT message_id, emoji, count(*)::int AS count, bool_or(uid = ${actor.uid}) AS mine FROM workspace_message_reactions
      WHERE message_id IN (${idParams}) GROUP BY message_id, emoji`;
    const starRows = await tx.$queryRaw<{ message_id: string }[]>`
      SELECT message_id FROM workspace_message_stars WHERE uid = ${actor.uid} AND message_id IN (${idParams})`;
    const pinRows = await tx.$queryRaw<{ message_id: string; pinned_by: string }[]>`
      SELECT message_id, pinned_by FROM workspace_message_pins WHERE message_id IN (${idParams})`;
    const linkRows = await tx.$queryRaw<{ message_id: string; item_id: string; position: number }[]>`
      SELECT message_id, item_id, position FROM workspace_message_attachments
      WHERE message_id IN (${idParams}) ORDER BY position ASC, item_id ASC`;
    const legacyOnly = rows.filter(row => row.attachment_item_id && !linkRows.some(link => link.message_id === row.id));
    const attachmentPairs = [
      ...linkRows.map(link => ({ messageId: link.message_id, itemId: link.item_id, position: Number(link.position) || 0 })),
      ...legacyOnly.map(row => ({ messageId: row.id, itemId: row.attachment_item_id!, position: 0 })),
    ];
    const attachmentIds = [...new Set(attachmentPairs.map(pair => pair.itemId))];
    const attachmentRows = attachmentIds.length ? await tx.$queryRaw<any[]>`
      WITH incoming AS (${incomingWorkspaceFiles(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}`)})
      SELECT i.id, i.name, i.kind, i.mime_type, i.size_bytes FROM workspace_items i
      LEFT JOIN incoming g ON g.item_id = i.id
      WHERE i.id IN (${Prisma.join(attachmentIds.map(id => Prisma.sql`${id}::uuid`))}) AND i.trashed_at IS NULL
        AND i.kind NOT IN ('shortcut', 'folder') AND (i.workspace_id = ${actor.workspaceId} OR g.item_id IS NOT NULL)` : [];
    const attachmentMap = new Map<string, AttachmentMeta>(attachmentRows.map(row => [row.id, {
      id: row.id, name: row.name, kind: row.kind, mimeType: row.mime_type, sizeBytes: row.size_bytes,
    }]));
    const attachmentsByMessage = new Map<string, AttachmentMeta[]>();
    for (const pair of attachmentPairs.slice().sort((left, right) => left.position - right.position)) {
      const meta = attachmentMap.get(pair.itemId);
      if (!meta) continue;
      const list = attachmentsByMessage.get(pair.messageId) || [];
      if (!list.some(item => item.id === meta.id)) list.push(meta);
      attachmentsByMessage.set(pair.messageId, list);
    }
    const replyIds = [...new Set(rows.map(row => row.reply_to_id).filter((value): value is string => Boolean(value)))];
    const replyRows = replyIds.length ? await tx.$queryRaw<MessageRow[]>`
      SELECT * FROM workspace_messages WHERE id IN (${Prisma.join(replyIds.map(id => Prisma.sql`${id}::uuid`))})` : [];
    const replyProfiles = await this.loadProfiles(replyRows.map(row => row.author_uid), cache);
    const replyMap = new Map(replyRows.map(row => [row.id, row]));
    const rootIds = rows.filter(row => !row.reply_to_id).map(row => row.id);
    const replyCounts = new Map<string, number>();
    const unreadReplyCounts = new Map<string, number>();
    if (rootIds.length) {
      const rootParams = Prisma.join(rootIds.map(id => Prisma.sql`${id}::uuid`));
      const counts = await tx.$queryRaw<{ root_id: string; count: number }[]>`
        WITH RECURSIVE tree AS (
          SELECT id, reply_to_id, id AS root_id, 0 AS depth FROM workspace_messages WHERE id IN (${rootParams})
          UNION ALL
          SELECT m.id, m.reply_to_id, t.root_id, t.depth + 1 FROM workspace_messages m
          JOIN tree t ON m.reply_to_id = t.id WHERE t.depth < 20
        )
        SELECT root_id, greatest(count(*)::int - 1, 0) AS count FROM tree GROUP BY root_id`;
      for (const row of counts) replyCounts.set(row.root_id, Number(row.count) || 0);
      const lastRead = me?.last_read_at || me?.joined_at || new Date(0);
      const unread = await tx.$queryRaw<{ root_id: string; count: number }[]>`
        WITH RECURSIVE tree AS (
          SELECT id, reply_to_id, id AS root_id, 0 AS depth, false AS is_reply FROM workspace_messages WHERE id IN (${rootParams})
          UNION ALL
          SELECT m.id, m.reply_to_id, t.root_id, t.depth + 1, true FROM workspace_messages m
          JOIN tree t ON m.reply_to_id = t.id WHERE t.depth < 20
        )
        SELECT t.root_id, count(*)::int AS count
        FROM tree t JOIN workspace_messages m ON m.id = t.id
        LEFT JOIN workspace_thread_follows f ON f.message_id = t.root_id AND f.uid = ${actor.uid}
        WHERE t.is_reply AND m.deleted_at IS NULL AND m.author_uid <> ${actor.uid}
          AND COALESCE(f.following, true) = true
          AND m.created_at > COALESCE(f.last_read_at, ${lastRead})
        GROUP BY t.root_id`;
      for (const row of unread) unreadReplyCounts.set(row.root_id, Number(row.count) || 0);
    }
    return rows.map(row => {
      const profile = this.profileFor(row.author_uid, profiles);
      const attachments = row.deleted_at ? [] : (attachmentsByMessage.get(row.id) || []);
      const replyRow = row.reply_to_id ? replyMap.get(row.reply_to_id) : null;
      const replyProfile = replyRow ? this.profileFor(replyRow.author_uid, replyProfiles) : null;
      const pinned = pinRows.find(pin => pin.message_id === row.id);
      return mapMessage(row, {
        authorEmail: emailMap.get(row.author_uid) || profile.email || '',
        authorName: profile.displayName || '',
        authorPhotoURL: profile.photoURL || '',
        reactions: reactionRows.filter(reaction => reaction.message_id === row.id).map(({ emoji, count, mine }) => ({ emoji, count: Number(count), mine })),
        attachment: attachments[0] || null,
        attachments,
        replyTo: replyRow ? {
          id: replyRow.id, body: replyRow.deleted_at ? '' : replyRow.body.slice(0, 180),
          authorEmail: emailMap.get(replyRow.author_uid) || replyProfile?.email || '',
          authorName: replyProfile?.displayName || '',
          authorPhotoURL: replyProfile?.photoURL || '',
        } : null,
        starred: starRows.some(star => star.message_id === row.id),
        pinned: row.deleted_at ? false : Boolean(pinned),
        pinnedBy: row.deleted_at ? null : (pinned?.pinned_by || null),
        replyCount: replyCounts.get(row.id) || 0,
        unreadReplyCount: unreadReplyCounts.get(row.id) || 0,
      });
    });
  }

  async messages(actor: Actor, conversationIdValue: string, rawQuery: Record<string, unknown>) {
    const conversationId = uuid(conversationIdValue);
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
      const me = members.find(member => member.uid === actor.uid);
      const mapped = await this.hydrateMessages(tx, actor, page, members, undefined, me);
      const lastCursor = hasMore && page.length ? page[0].created_at : null;
      return {
        conversation: await this.summary(tx, conversation, actor),
        messages: mapped, hasMore, nextCursor: lastCursor ? isoRequired(lastCursor) : null,
        features: { ...MESSAGE_FEATURES },
      };
    });
  }

  async sendMessage(actor: Actor, conversationIdValue: string, input: unknown) {
    const conversationId = uuid(conversationIdValue);
    const command = parseCommandFlexible(input, ['body', 'replyToId', 'attachmentItemId', 'attachmentItemIds'] as const);
    const body = appText(command.body, 4000, true);
    const rawIds = Array.isArray(command.attachmentItemIds) ? command.attachmentItemIds : [];
    if (rawIds.length > MAX_ATTACHMENTS) throw invalidAppRequest('Attach up to 5 files.');
    const attachmentIds: string[] = [];
    for (const value of [command.attachmentItemId, ...rawIds]) {
      if (value === undefined || value === null || value === '') continue;
      const id = String(value);
      if (!/^[a-f0-9-]{36}$/i.test(id)) throw invalidAppRequest('Choose a file to attach.');
      if (!attachmentIds.includes(id)) attachmentIds.push(id);
    }
    if (attachmentIds.length > MAX_ATTACHMENTS) throw invalidAppRequest('Attach up to 5 files.');
    const primaryAttachmentId = attachmentIds[0] || null;
    if (!body && !primaryAttachmentId) throw invalidAppRequest('Write a message or attach a file.');
    if (command.replyToId !== undefined && command.replyToId !== null && !/^[a-f0-9-]{36}$/i.test(String(command.replyToId))) throw invalidAppRequest('Choose a message in this conversation to reply to.');
    const payloadDigest = sha(['messages.send', conversationId, body, command.replyToId || null, attachmentIds]);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.requireConversationMember(tx, actor, conversationId);
      const member = await this.member(tx, actor.uid, conversationId);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.messages.send', payloadDigest);
      if (replay && !attachmentIds.length) return replay;
      if (!replay && command.replyToId) {
        const [reply] = await tx.$queryRaw<{ conversation_id: string }[]>`SELECT conversation_id FROM workspace_messages WHERE id = ${String(command.replyToId)}::uuid`;
        if (!reply || reply.conversation_id !== conversationId) throw invalidAppRequest('Choose a message in this conversation to reply to.');
      }
      const attachments: AttachmentMeta[] = [];
      if (attachmentIds.length) {
        for (const attachmentId of attachmentIds) {
          const access = await this.authority.accessToItem(tx, actor, attachmentId);
          if (!access || access.item.trashed_at || access.item.kind === 'folder') throw resourceMissing();
          attachments.push({ id: access.item.id, name: access.item.name, kind: access.item.kind, mimeType: access.item.mime_type, sizeBytes: access.item.size_bytes });
        }
        if (replay) return { ...replay, attachment: attachments[0] || null, attachments };
      }
      const id = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_messages(id, conversation_id, author_uid, body, reply_to_id, attachment_item_id)
        VALUES (${id}::uuid, ${conversationId}::uuid, ${actor.uid}, ${body}, ${command.replyToId || null}::uuid, ${primaryAttachmentId}::uuid)`;
      for (let index = 0; index < attachments.length; index += 1) {
        const attachment = attachments[index];
        await tx.$executeRaw`
          INSERT INTO workspace_message_attachments(message_id, item_id, position)
          VALUES (${id}::uuid, ${attachment.id}::uuid, ${index}) ON CONFLICT DO NOTHING`;
      }
      await tx.$executeRaw`UPDATE workspace_conversations SET updated_at = clock_timestamp() WHERE id = ${conversationId}::uuid`;
      await tx.$executeRaw`UPDATE workspace_conversation_members SET last_read_at = clock_timestamp(), marked_unread_at = NULL, hidden_at = NULL WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      const [row] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_messages WHERE id = ${id}::uuid`;
      const profiles = await this.loadProfiles([actor.uid]);
      const profile = this.profileFor(actor.uid, profiles);
      const result = mapMessage(row, {
        authorEmail: member.email || profile.email || '',
        authorName: profile.displayName || '',
        authorPhotoURL: profile.photoURL || '',
        attachment: attachments[0] || null, attachments,
      });
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.messages.send', payloadDigest, result);
      return result;
    });
  }

  async editMessage(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = uuid(messageIdValue);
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
      const profiles = await this.loadProfiles([actor.uid]);
      const profile = this.profileFor(actor.uid, profiles);
      return mapMessage(row, { authorEmail: (await this.userEmail(actor.uid)) || profile.email, authorName: profile.displayName, authorPhotoURL: profile.photoURL });
    });
  }

  async deleteMessage(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = uuid(messageIdValue);
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [existing] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_messages WHERE id = ${messageId}::uuid FOR UPDATE`;
      if (!existing || existing.author_uid !== actor.uid) throw resourceMissing();
      await this.requireConversationMember(tx, actor, existing.conversation_id);
      await tx.$executeRaw`UPDATE workspace_messages SET deleted_at = clock_timestamp(), body = '' WHERE id = ${messageId}::uuid`;
      await tx.$executeRaw`DELETE FROM workspace_message_pins WHERE message_id = ${messageId}::uuid`;
      return { id: messageId, deleted: true };
    });
  }

  async toggleReaction(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = uuid(messageIdValue);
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
    const messageId = uuid(messageIdValue);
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
    const conversationId = uuid(conversationIdValue);
    const command = parseCommandFlexible(input, ['muted'] as const, ['muted']);
    if (typeof command.muted !== 'boolean') throw invalidAppRequest();
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.requireConversationMember(tx, actor, conversationId);
      await tx.$executeRaw`
        UPDATE workspace_conversation_members
        SET muted = ${command.muted}, notification_level = ${command.muted ? 'off' : 'all'}, muted_until = NULL
        WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      return { conversationId, muted: command.muted };
    });
  }

  async markRead(actor: Actor, conversationIdValue: string, input: unknown) {
    const conversationId = uuid(conversationIdValue);
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.requireConversationMember(tx, actor, conversationId);
      await tx.$executeRaw`
        UPDATE workspace_conversation_members SET last_read_at = clock_timestamp(), marked_unread_at = NULL
        WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      return { conversationId, read: true };
    });
  }

  async markUnread(actor: Actor, conversationIdValue: string, input: unknown) {
    const conversationId = uuid(conversationIdValue);
    const command = parseCommandFlexible(input, ['messageId'] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.requireConversationMember(tx, actor, conversationId);
      const me = await this.member(tx, actor.uid, conversationId);
      let floor: Date | null = null;
      if (command.messageId !== undefined && command.messageId !== null && command.messageId !== '') {
        const messageId = uuid(command.messageId);
        const [message] = await tx.$queryRaw<MessageRow[]>`
          SELECT * FROM workspace_messages WHERE id = ${messageId}::uuid AND conversation_id = ${conversationId}::uuid`;
        if (!message) throw resourceMissing();
        floor = new Date(new Date(message.created_at).getTime() - 1);
      }
      const existing = me.last_read_at || me.joined_at || new Date();
      if (floor && floor.getTime() < existing.getTime()) {
        await tx.$executeRaw`
          UPDATE workspace_conversation_members SET last_read_at = ${floor}, marked_unread_at = clock_timestamp()
          WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      } else {
        await tx.$executeRaw`
          UPDATE workspace_conversation_members SET marked_unread_at = clock_timestamp()
          WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      }
      return { conversationId, unread: true };
    });
  }

  async leaveConversation(actor: Actor, conversationIdValue: string, input: unknown) {
    const conversationId = uuid(conversationIdValue);
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.requireConversationMember(tx, actor, conversationId);
      await tx.$executeRaw`UPDATE workspace_conversation_members SET left_at = clock_timestamp() WHERE conversation_id = ${conversationId}::uuid AND uid = ${actor.uid}`;
      return { conversationId, left: true };
    });
  }

  async toggleMessageStar(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = uuid(messageIdValue);
    const command = parseCommandFlexible(input, ['starred'] as const);
    if (command.starred !== undefined && typeof command.starred !== 'boolean') throw invalidAppRequest('Check the star setting.');
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [message] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_messages WHERE id = ${messageId}::uuid AND deleted_at IS NULL`;
      if (!message) throw resourceMissing();
      await this.requireConversationMember(tx, actor, message.conversation_id);
      const [existing] = await tx.$queryRaw<{ present: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM workspace_message_stars WHERE message_id = ${messageId}::uuid AND uid = ${actor.uid}) AS present`;
      const next = typeof command.starred === 'boolean' ? command.starred : !existing?.present;
      if (next) await tx.$executeRaw`INSERT INTO workspace_message_stars(message_id, uid) VALUES (${messageId}::uuid, ${actor.uid}) ON CONFLICT DO NOTHING`;
      else await tx.$executeRaw`DELETE FROM workspace_message_stars WHERE message_id = ${messageId}::uuid AND uid = ${actor.uid}`;
      return { messageId, starred: next };
    });
  }

  async toggleMessagePin(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = uuid(messageIdValue);
    const command = parseCommandFlexible(input, ['pinned'] as const);
    if (command.pinned !== undefined && typeof command.pinned !== 'boolean') throw invalidAppRequest('Check the pin setting.');
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [message] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_messages WHERE id = ${messageId}::uuid AND deleted_at IS NULL`;
      if (!message) throw resourceMissing();
      await this.requireConversationMember(tx, actor, message.conversation_id);
      const [existing] = await tx.$queryRaw<{ present: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM workspace_message_pins WHERE message_id = ${messageId}::uuid) AS present`;
      const next = typeof command.pinned === 'boolean' ? command.pinned : !existing?.present;
      if (next) await tx.$executeRaw`
        INSERT INTO workspace_message_pins(message_id, pinned_by) VALUES (${messageId}::uuid, ${actor.uid})
        ON CONFLICT (message_id) DO UPDATE SET pinned_by = ${actor.uid}, created_at = clock_timestamp()`;
      else await tx.$executeRaw`DELETE FROM workspace_message_pins WHERE message_id = ${messageId}::uuid`;
      return { messageId, pinned: next };
    });
  }

  async forwardMessage(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = uuid(messageIdValue);
    const command = parseCommandFlexible(input, ['conversationId'] as const, ['conversationId']);
    const targetId = uuid(command.conversationId);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const source = await this.getMessageRow(tx, messageId);
      if (source.deleted_at) throw resourceMissing();
      await this.requireConversationMember(tx, actor, source.conversation_id);
      await this.requireConversationMember(tx, actor, targetId);
      const member = await this.member(tx, actor.uid, targetId);
      const linkRows = await tx.$queryRaw<{ item_id: string }[]>`
        SELECT item_id FROM workspace_message_attachments WHERE message_id = ${messageId}::uuid ORDER BY position ASC`;
      const attachmentIds = linkRows.length ? linkRows.map(row => row.item_id) : (source.attachment_item_id ? [source.attachment_item_id] : []);
      const attachments: AttachmentMeta[] = [];
      for (const attachmentId of attachmentIds) {
        const access = await this.authority.accessToItem(tx, actor, attachmentId);
        if (!access || access.item.trashed_at || access.item.kind === 'folder') continue;
        attachments.push({ id: access.item.id, name: access.item.name, kind: access.item.kind, mimeType: access.item.mime_type, sizeBytes: access.item.size_bytes });
      }
      const id = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_messages(id, conversation_id, author_uid, body, reply_to_id, attachment_item_id, forwarded_from_id)
        VALUES (${id}::uuid, ${targetId}::uuid, ${actor.uid}, ${source.body}, NULL, ${attachments[0]?.id || null}::uuid, ${source.id}::uuid)`;
      for (let index = 0; index < attachments.length; index += 1) {
        await tx.$executeRaw`
          INSERT INTO workspace_message_attachments(message_id, item_id, position)
          VALUES (${id}::uuid, ${attachments[index].id}::uuid, ${index}) ON CONFLICT DO NOTHING`;
      }
      await tx.$executeRaw`UPDATE workspace_conversations SET updated_at = clock_timestamp() WHERE id = ${targetId}::uuid`;
      await tx.$executeRaw`
        UPDATE workspace_conversation_members SET last_read_at = clock_timestamp(), marked_unread_at = NULL, hidden_at = NULL
        WHERE conversation_id = ${targetId}::uuid AND uid = ${actor.uid}`;
      const row = await this.getMessageRow(tx, id);
      const profiles = await this.loadProfiles([actor.uid]);
      const profile = this.profileFor(actor.uid, profiles);
      return mapMessage(row, {
        authorEmail: member.email || profile.email || '',
        authorName: profile.displayName || '', authorPhotoURL: profile.photoURL || '',
        attachment: attachments[0] || null, attachments,
      });
    });
  }

  async thread(actor: Actor, messageIdValue: string, input: unknown) {
    void input;
    const messageId = uuid(messageIdValue);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const message = await this.getMessageRow(tx, messageId);
      await this.requireConversationMember(tx, actor, message.conversation_id);
      const root = await this.rootMessageId(tx, message);
      const members = await tx.$queryRaw<MemberRow[]>`
        SELECT * FROM workspace_conversation_members WHERE conversation_id = ${root.conversation_id}::uuid ORDER BY joined_at ASC`;
      const me = members.find(member => member.uid === actor.uid);
      const replyRows = await tx.$queryRaw<MessageRow[]>`
        WITH RECURSIVE tree AS (
          SELECT m.*, 1 AS depth FROM workspace_messages m WHERE m.reply_to_id = ${root.id}::uuid
          UNION ALL
          SELECT m.*, t.depth + 1 FROM workspace_messages m JOIN tree t ON m.reply_to_id = t.id WHERE t.depth < 20
        )
        SELECT id, conversation_id, author_uid, body, reply_to_id, attachment_item_id, edited_at, deleted_at, created_at, forwarded_from_id
        FROM tree ORDER BY created_at ASC`;
      const rootRows = [root];
      const [mappedRoot] = await this.hydrateMessages(tx, actor, rootRows, members, undefined, me);
      const mappedReplies = await this.hydrateMessages(tx, actor, replyRows, members, undefined, me);
      const [follow] = await tx.$queryRaw<{ following: boolean; last_read_at: Date | null }[]>`
        SELECT following, last_read_at FROM workspace_thread_follows WHERE message_id = ${root.id}::uuid AND uid = ${actor.uid}`;
      const participant = root.author_uid === actor.uid || replyRows.some(row => row.author_uid === actor.uid);
      const following = follow ? Boolean(follow.following) : participant;
      const lastRead = follow?.last_read_at || me?.last_read_at || me?.joined_at || new Date(0);
      const unreadCount = following ? replyRows.filter(row => !row.deleted_at && row.author_uid !== actor.uid && new Date(row.created_at).getTime() > new Date(lastRead).getTime()).length : 0;
      return {
        root: { ...mappedRoot, replyCount: mappedReplies.length, unreadReplyCount: unreadCount },
        replies: mappedReplies, replyCount: mappedReplies.length, following, unreadCount,
        features: { ...MESSAGE_FEATURES },
      };
    });
  }

  async setThreadFollow(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = uuid(messageIdValue);
    const command = parseCommandFlexible(input, ['following'] as const, ['following']);
    if (typeof command.following !== 'boolean') throw invalidAppRequest('Check the thread follow setting.');
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const message = await this.getMessageRow(tx, messageId);
      await this.requireConversationMember(tx, actor, message.conversation_id);
      const root = await this.rootMessageId(tx, message);
      await tx.$executeRaw`
        INSERT INTO workspace_thread_follows(message_id, uid, following, last_read_at, updated_at)
        VALUES (${root.id}::uuid, ${actor.uid}, ${command.following}, ${command.following ? new Date() : null}, clock_timestamp())
        ON CONFLICT (message_id, uid) DO UPDATE SET
          following = ${command.following},
          last_read_at = CASE WHEN ${command.following} THEN COALESCE(workspace_thread_follows.last_read_at, clock_timestamp()) ELSE workspace_thread_follows.last_read_at END,
          updated_at = clock_timestamp()`;
      return { messageId: root.id, following: command.following };
    });
  }

  async markThreadRead(actor: Actor, messageIdValue: string, input: unknown) {
    const messageId = uuid(messageIdValue);
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const message = await this.getMessageRow(tx, messageId);
      await this.requireConversationMember(tx, actor, message.conversation_id);
      const root = await this.rootMessageId(tx, message);
      const [counts] = await tx.$queryRaw<{ participant: boolean }[]>`
        WITH RECURSIVE tree AS (
          SELECT m.* FROM workspace_messages m WHERE m.id = ${root.id}::uuid
          UNION ALL
          SELECT m.* FROM workspace_messages m JOIN tree t ON m.reply_to_id = t.id
        )
        SELECT EXISTS (SELECT 1 FROM tree WHERE author_uid = ${actor.uid}) AS participant`;
      const participant = Boolean(counts?.participant);
      await tx.$executeRaw`
        INSERT INTO workspace_thread_follows(message_id, uid, following, last_read_at, updated_at)
        VALUES (${root.id}::uuid, ${actor.uid}, ${participant}, clock_timestamp(), clock_timestamp())
        ON CONFLICT (message_id, uid) DO UPDATE SET last_read_at = clock_timestamp(), updated_at = clock_timestamp()`;
      return { messageId: root.id, read: true };
    });
  }

  async pinnedMessages(actor: Actor, conversationIdValue: string) {
    const conversationId = uuid(conversationIdValue);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.requireConversationMember(tx, actor, conversationId);
      const rows = await tx.$queryRaw<MessageRow[]>`
        SELECT m.* FROM workspace_messages m
        JOIN workspace_message_pins p ON p.message_id = m.id
        WHERE m.conversation_id = ${conversationId}::uuid AND m.deleted_at IS NULL
        ORDER BY p.created_at DESC LIMIT 50`;
      const members = await tx.$queryRaw<MemberRow[]>`
        SELECT * FROM workspace_conversation_members WHERE conversation_id = ${conversationId}::uuid ORDER BY joined_at ASC`;
      const me = members.find(member => member.uid === actor.uid);
      const messages = await this.hydrateMessages(tx, actor, rows, members, undefined, me);
      return { messages, features: { ...MESSAGE_FEATURES } };
    });
  }

  private async resolveThreadRoots(tx: Tx, rows: { id: string; reply_to_id: string | null }[]) {
    const parentMap = new Map<string, string | null>();
    const queue = new Set<string>();
    for (const row of rows) {
      parentMap.set(row.id, row.reply_to_id || null);
      if (row.reply_to_id) queue.add(row.reply_to_id);
    }
    for (let depth = 0; depth < 20 && queue.size; depth += 1) {
      const missing = [...queue].filter(id => !parentMap.has(id));
      if (!missing.length) break;
      const fetched = await tx.$queryRaw<{ id: string; reply_to_id: string | null }[]>`
        SELECT id, reply_to_id FROM workspace_messages WHERE id IN (${Prisma.join(missing.map(id => Prisma.sql`${id}::uuid`))})`;
      for (const row of fetched) {
        parentMap.set(row.id, row.reply_to_id || null);
        if (row.reply_to_id && !parentMap.has(row.reply_to_id)) queue.add(row.reply_to_id);
      }
      for (const id of missing) {
        if (!parentMap.has(id)) parentMap.set(id, null);
      }
      queue.clear();
      for (const row of fetched) if (row.reply_to_id && !parentMap.has(row.reply_to_id)) queue.add(row.reply_to_id);
    }
    return (row: { id: string; reply_to_id: string | null }) => {
      if (!row.reply_to_id) return null;
      let current = row.reply_to_id;
      const seen = new Set<string>([row.id]);
      for (let depth = 0; depth < 20 && current && parentMap.has(current) && !seen.has(current); depth += 1) {
        seen.add(current);
        const parent = parentMap.get(current);
        if (!parent) return current;
        current = parent;
      }
      return current || row.reply_to_id;
    };
  }

  private async searchRows(tx: Tx, actor: Actor, parsed: ReturnType<typeof parseSearchQuery>) {
    const conditions: Prisma.Sql[] = [];
    for (const keyword of parsed.keywords) {
      const pattern = `%${escapeLike(keyword)}%`;
      conditions.push(Prisma.sql`(lower(m.body) LIKE lower(${pattern}) ESCAPE '\\' OR EXISTS (
        SELECT 1 FROM workspace_message_attachments sma JOIN workspace_items si ON si.id = sma.item_id
        WHERE sma.message_id = m.id AND lower(si.name) LIKE lower(${pattern}) ESCAPE '\\'))`);
    }
    if (parsed.hasAttachment) {
      conditions.push(Prisma.sql`(m.attachment_item_id IS NOT NULL OR EXISTS (
        SELECT 1 FROM workspace_message_attachments sma WHERE sma.message_id = m.id))`);
    }
    for (const before of parsed.before) conditions.push(Prisma.sql`m.created_at < ${before}`);
    for (const after of parsed.after) conditions.push(Prisma.sql`m.created_at >= ${after}`);
    const filter = conditions.length ? Prisma.sql`AND ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;
    const rows = await tx.$queryRaw<any[]>`
      SELECT m.id, m.conversation_id, c.title AS conversation_title, c.kind AS conversation_kind,
        m.author_uid, m.body, m.created_at, m.reply_to_id, m.attachment_item_id,
        (m.attachment_item_id IS NOT NULL OR EXISTS (SELECT 1 FROM workspace_message_attachments sma WHERE sma.message_id = m.id)) AS has_attachment
      FROM workspace_messages m
      JOIN workspace_conversations c ON c.id = m.conversation_id
      JOIN workspace_conversation_members cm ON cm.conversation_id = c.id AND cm.uid = ${actor.uid} AND cm.left_at IS NULL
      WHERE c.workspace_id = ${actor.workspaceId} AND m.deleted_at IS NULL
        ${filter}
      ORDER BY m.created_at DESC LIMIT 200`;
    if (!rows.length) return [];
    const conversationIds = [...new Set(rows.map(row => row.conversation_id))];
    const memberRows = conversationIds.length ? await tx.$queryRaw<MemberRow[]>`
      SELECT * FROM workspace_conversation_members WHERE conversation_id IN (${Prisma.join(conversationIds.map(id => Prisma.sql`${id}::uuid`))}) AND left_at IS NULL ORDER BY joined_at ASC` : [];
    const profiles = await this.loadProfiles([...rows.map(row => row.author_uid), ...memberRows.map(member => member.uid)]);
    const emailMap = new Map(memberRows.map(member => [`${member.conversation_id}:${member.uid}`, member.email]));
    const membersByConversation = new Map<string, MemberRow[]>();
    for (const member of memberRows) {
      const list = membersByConversation.get(member.conversation_id) || [];
      list.push(member);
      membersByConversation.set(member.conversation_id, list);
    }
    const conversationMap = new Map<string, { id: string; kind: string; title: string }>();
    const conversationRows = conversationIds.length ? await tx.$queryRaw<{ id: string; kind: string; title: string }[]>`
      SELECT id, kind, title FROM workspace_conversations WHERE id IN (${Prisma.join(conversationIds.map(id => Prisma.sql`${id}::uuid`))})` : [];
    for (const row of conversationRows) conversationMap.set(row.id, row);
    const displayName = (conversationId: string, kind: string, title: string) => {
      if (kind !== 'direct') return title || 'Group';
      const members = membersByConversation.get(conversationId) || [];
      const other = members.find(member => member.uid !== actor.uid);
      if (other) return this.profileFor(other.uid, profiles).displayName || other.email || title;
      return title;
    };
    const filtered = rows.filter(row => {
      const authorMember = memberRows.find(member => member.conversation_id === row.conversation_id && member.uid === row.author_uid);
      const authorProfile = this.profileFor(row.author_uid, profiles);
      const authorEmail = (authorMember?.email || emailMap.get(`${row.conversation_id}:${row.author_uid}`) || authorProfile.email || '').toLowerCase();
      const authorName = authorProfile.displayName.toLowerCase();
      for (const value of parsed.from) {
        if (!authorEmail.includes(value) && !authorName.includes(value)) return false;
      }
      const conversation = conversationMap.get(row.conversation_id);
      const title = conversation ? displayName(row.conversation_id, conversation.kind, conversation.title) : row.conversation_title || '';
      const members = membersByConversation.get(row.conversation_id) || [];
      for (const value of parsed.in) {
        const matches = title.toLowerCase().includes(value)
          || String(row.conversation_title || '').toLowerCase().includes(value)
          || members.some(member => String(member.email || '').toLowerCase().includes(value)
            || this.profileFor(member.uid, profiles).displayName.toLowerCase().includes(value));
        if (!matches) return false;
      }
      return true;
    }).slice(0, 50);
    const rootFor = await this.resolveThreadRoots(tx, rows.map(row => ({ id: row.id, reply_to_id: row.reply_to_id || null })));
    return filtered.map(row => {
      const authorProfile = this.profileFor(row.author_uid, profiles);
      const authorEmail = memberRows.find(member => member.conversation_id === row.conversation_id && member.uid === row.author_uid)?.email || authorProfile.email || '';
      const conversation = conversationMap.get(row.conversation_id);
      return {
        id: row.id, conversationId: row.conversation_id,
        conversationTitle: conversation ? displayName(row.conversation_id, conversation.kind, conversation.title) : (row.conversation_title || ''),
        conversationKind: row.conversation_kind || conversation?.kind || 'group',
        authorUid: row.author_uid, authorEmail, authorName: authorProfile.displayName, authorPhotoURL: authorProfile.photoURL,
        snippet: row.body.slice(0, 240), createdAt: iso(row.created_at),
        replyToId: row.reply_to_id || null, threadRootId: rootFor({ id: row.id, reply_to_id: row.reply_to_id || null }),
        hasAttachment: Boolean(row.has_attachment),
      };
    });
  }

  async search(actor: Actor, rawQuery: Record<string, unknown>) {
    const parsed = parseSearchQuery(rawQuery.q);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const results = await this.searchRows(tx, actor, parsed);
      return { query: parsed.text, terms: parsed.keywords, results, features: { ...MESSAGE_FEATURES } };
    });
  }

  async starred(actor: Actor) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const rows = await tx.$queryRaw<any[]>`
        SELECT m.id, m.conversation_id, c.title AS conversation_title, c.kind AS conversation_kind,
          m.author_uid, m.body, m.created_at, m.reply_to_id, m.attachment_item_id,
          (m.attachment_item_id IS NOT NULL OR EXISTS (SELECT 1 FROM workspace_message_attachments sma WHERE sma.message_id = m.id)) AS has_attachment
        FROM workspace_message_stars s
        JOIN workspace_messages m ON m.id = s.message_id
        JOIN workspace_conversations c ON c.id = m.conversation_id
        JOIN workspace_conversation_members cm ON cm.conversation_id = c.id AND cm.uid = ${actor.uid} AND cm.left_at IS NULL
        WHERE s.uid = ${actor.uid} AND c.workspace_id = ${actor.workspaceId} AND m.deleted_at IS NULL
        ORDER BY s.created_at DESC LIMIT 100`;
      if (!rows.length) return { results: [], features: { ...MESSAGE_FEATURES } };
      const conversationIds = [...new Set(rows.map(row => row.conversation_id))];
      const memberRows = conversationIds.length ? await tx.$queryRaw<MemberRow[]>`
        SELECT * FROM workspace_conversation_members WHERE conversation_id IN (${Prisma.join(conversationIds.map(id => Prisma.sql`${id}::uuid`))}) AND left_at IS NULL ORDER BY joined_at ASC` : [];
      const profiles = await this.loadProfiles([...rows.map(row => row.author_uid), ...memberRows.map(member => member.uid)]);
      const conversationRows = conversationIds.length ? await tx.$queryRaw<{ id: string; kind: string; title: string }[]>`
        SELECT id, kind, title FROM workspace_conversations WHERE id IN (${Prisma.join(conversationIds.map(id => Prisma.sql`${id}::uuid`))})` : [];
      const conversationMap = new Map(conversationRows.map(row => [row.id, row]));
      const displayName = (conversationId: string, kind: string, title: string) => {
        if (kind !== 'direct') return title || 'Group';
        const other = memberRows.find(member => member.conversation_id === conversationId && member.uid !== actor.uid);
        if (other) return this.profileFor(other.uid, profiles).displayName || other.email || title;
        return title;
      };
      const rootFor = await this.resolveThreadRoots(tx, rows.map(row => ({ id: row.id, reply_to_id: row.reply_to_id || null })));
      const results = rows.map(row => {
        const authorProfile = this.profileFor(row.author_uid, profiles);
        const authorEmail = memberRows.find(member => member.conversation_id === row.conversation_id && member.uid === row.author_uid)?.email || authorProfile.email || '';
        const conversation = conversationMap.get(row.conversation_id);
        return {
          id: row.id, conversationId: row.conversation_id,
          conversationTitle: conversation ? displayName(row.conversation_id, conversation.kind, conversation.title) : (row.conversation_title || ''),
          conversationKind: row.conversation_kind || conversation?.kind || 'group',
          authorUid: row.author_uid, authorEmail, authorName: authorProfile.displayName, authorPhotoURL: authorProfile.photoURL,
          snippet: row.body.slice(0, 240), createdAt: iso(row.created_at),
          replyToId: row.reply_to_id || null, threadRootId: rootFor({ id: row.id, reply_to_id: row.reply_to_id || null }),
          hasAttachment: Boolean(row.has_attachment), starred: true,
        };
      });
      return { results, features: { ...MESSAGE_FEATURES } };
    });
  }

  async mentions(actor: Actor, rawQuery: Record<string, unknown>) {
    void rawQuery;
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const actorProfile = this.profileFor(actor.uid, await this.loadProfiles([actor.uid]));
      const email = (actorProfile.email || await this.userEmail(actor.uid)).toLowerCase();
      if (!email) return { query: '', results: [], unreadCount: 0, features: { ...MESSAGE_FEATURES } };
      const pattern = `%${escapeLike('@' + email)}%`;
      const rows = await tx.$queryRaw<any[]>`
        SELECT m.id, m.conversation_id, c.title AS conversation_title, c.kind AS conversation_kind,
          m.author_uid, m.body, m.created_at, m.reply_to_id, m.attachment_item_id,
          (m.created_at > COALESCE(cm.last_read_at, cm.joined_at)) AS unread,
          (m.attachment_item_id IS NOT NULL OR EXISTS (SELECT 1 FROM workspace_message_attachments sma WHERE sma.message_id = m.id)) AS has_attachment
        FROM workspace_messages m
        JOIN workspace_conversations c ON c.id = m.conversation_id
        JOIN workspace_conversation_members cm ON cm.conversation_id = c.id AND cm.uid = ${actor.uid} AND cm.left_at IS NULL
        WHERE c.workspace_id = ${actor.workspaceId} AND m.deleted_at IS NULL AND m.author_uid <> ${actor.uid}
          AND lower(m.body) LIKE lower(${pattern}) ESCAPE '\\'
        ORDER BY m.created_at DESC LIMIT 50`;
      const conversationIds = [...new Set(rows.map(row => row.conversation_id))];
      const memberRows = conversationIds.length ? await tx.$queryRaw<MemberRow[]>`
        SELECT * FROM workspace_conversation_members WHERE conversation_id IN (${Prisma.join(conversationIds.map(id => Prisma.sql`${id}::uuid`))}) AND left_at IS NULL ORDER BY joined_at ASC` : [];
      const profiles = await this.loadProfiles([...rows.map(row => row.author_uid), ...memberRows.map(member => member.uid)]);
      const rootFor = await this.resolveThreadRoots(tx, rows.map(row => ({ id: row.id, reply_to_id: row.reply_to_id || null })));
      const results = rows.map(row => {
        const authorProfile = this.profileFor(row.author_uid, profiles);
        const authorEmail = memberRows.find(member => member.conversation_id === row.conversation_id && member.uid === row.author_uid)?.email || authorProfile.email || '';
        return {
          id: row.id, conversationId: row.conversation_id,
          conversationTitle: row.conversation_title || '',
          conversationKind: row.conversation_kind || 'group',
          authorUid: row.author_uid, authorEmail, authorName: authorProfile.displayName, authorPhotoURL: authorProfile.photoURL,
          snippet: row.body.slice(0, 240), createdAt: iso(row.created_at),
          replyToId: row.reply_to_id || null, threadRootId: rootFor({ id: row.id, reply_to_id: row.reply_to_id || null }),
          hasAttachment: Boolean(row.has_attachment), unread: Boolean(row.unread),
        };
      });
      const unreadCount = await tx.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS count
        FROM workspace_messages m
        JOIN workspace_conversations c ON c.id = m.conversation_id
        JOIN workspace_conversation_members cm ON cm.conversation_id = c.id AND cm.uid = ${actor.uid} AND cm.left_at IS NULL
        WHERE c.workspace_id = ${actor.workspaceId} AND m.deleted_at IS NULL AND m.author_uid <> ${actor.uid}
          AND lower(m.body) LIKE lower(${pattern}) ESCAPE '\\'
          AND (m.created_at > COALESCE(cm.last_read_at, cm.joined_at) OR cm.marked_unread_at IS NOT NULL)`;
      return {
        query: '@' + email, results, unreadCount: Number(unreadCount[0]?.count) || 0,
        totalCount: results.length, features: { ...MESSAGE_FEATURES },
      };
    });
  }
}
