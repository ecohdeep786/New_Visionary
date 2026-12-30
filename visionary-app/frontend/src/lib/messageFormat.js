// Pure Messages helpers: timestamps, identity, markup formatting, composer
// operations, thread collection, search highlighting, mentions, shortcuts and
// capability detection for older staged services.

// Message timestamps use the viewer's local date. Keep the full instant
// available in the time element when hiding today's date in a conversation.
export function messageTime(value, locale = 'en', now = new Date()) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const options = { hour: 'numeric', minute: '2-digit' };
  if (date.toDateString() !== now.toDateString()) {
    options.day = 'numeric';
    options.month = 'short';
    if (date.getFullYear() !== now.getFullYear()) options.year = 'numeric';
  }
  return new Intl.DateTimeFormat(locale, options).format(date);
}

export function memberLabel(count, t, locale) {
  return t(count === 1 ? '{count} member' : '{count} members', { count: count.toLocaleString(locale) });
}

const INLINE_RULES = [
  { type: 'code', pattern: /^`([^`\n]+)`/ },
  { type: 'underline', pattern: /^__([^_\n]+)__/ },
  { type: 'bold', pattern: /^\*\*([^*\n]+)\*\*/ },
  { type: 'bold', pattern: /^\*([^*\n]+)\*/ },
  { type: 'strike', pattern: /^~~([^~\n]+)~~/ },
  { type: 'strike', pattern: /^~([^~\n]+)~/ },
  { type: 'italic', pattern: /^_([^_\n]+)_/ },
  { type: 'link', pattern: /^\[([^\]\n]+)\]\(([^)\s]+)\)/ },
  { type: 'mention', pattern: /^@[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ },
];
const AUTO_LINK = /^https?:\/\/[^\s<>"']+/i;
const MENTION_BOUNDARY = /[A-Za-z0-9._%+-]/;

// Allow only the link schemes the workspace server accepts.
export function safeMessageLink(value) {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (!url || url.length > 2000 || !/^(https?:|mailto:)/i.test(url)) return '';
  if (/^mailto:/i.test(url)) return /^mailto:[^\s]+$/i.test(url) ? url : '';
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

// Same-origin dashboard destinations that Chat opens with the app router
// instead of a new browser tab. Preview labels use existing copy keys.
const INTERNAL_APP_LINKS = [
  ['/dashboard/meetings', 'meetings', 'Meet'],
  ['/dashboard/calendar', 'calendar', 'Calendar'],
  ['/dashboard/messages', 'messages', 'Chat'],
  ['/dashboard/tasks', 'tasks', 'Tasks'],
  ['/dashboard/documents', 'documents', 'Documents'],
  ['/dashboard/sheets', 'sheets', 'Sheets'],
  ['/dashboard/slides', 'slides', 'Slides'],
  ['/dashboard/notes', 'notes', 'Notes'],
  ['/dashboard/forms', 'forms', 'Forms'],
  ['/dashboard/projects', 'projects', 'Projects'],
  ['/dashboard/canvas', 'canvas', 'Canvas'],
];

export function internalMessageRoute(href, origin) {
  if (typeof href !== 'string' || typeof origin !== 'string' || !href || !origin) return '';
  try {
    const target = new URL(href);
    const base = new URL(origin);
    if (!['http:', 'https:'].includes(target.protocol) || target.origin !== base.origin) return '';
    const match = INTERNAL_APP_LINKS.find(([path]) => target.pathname === path || target.pathname.startsWith(path + '/'));
    if (!match) return '';
    return `${target.pathname}${target.search}${target.hash}`;
  } catch { return ''; }
}

function internalAppForRoute(route) {
  const path = String(route || '').split(/[?#]/)[0];
  return INTERNAL_APP_LINKS.find(([base]) => path === base || path.startsWith(base + '/')) || null;
}

export function parseMessageInline(text) {
  const source = String(text ?? '');
  const tokens = [];
  let buffer = '';
  const flush = () => { if (buffer) { tokens.push({ type: 'text', text: buffer }); buffer = ''; } };
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index);
    let matched = false;
    for (const rule of INLINE_RULES) {
      if (rule.type === 'mention' && index > 0 && MENTION_BOUNDARY.test(source[index - 1])) continue;
      const match = rule.pattern.exec(rest);
      if (!match) continue;
      if (rule.type === 'link') {
        const href = safeMessageLink(match[2]);
        if (!href) continue;
        flush();
        tokens.push({ type: 'link', text: match[1], href });
        index += match[0].length;
        matched = true;
        break;
      }
      flush();
      if (rule.type === 'mention') tokens.push({ type: 'mention', text: match[0] });
      else tokens.push({ type: rule.type, text: match[1] });
      index += match[0].length;
      matched = true;
      break;
    }
    if (matched) continue;
    const auto = AUTO_LINK.exec(rest);
    if (auto) {
      let raw = auto[0];
      let trailing = '';
      const trimPunctuation = () => {
        while (raw.length && /[.,;:!?]$/.test(raw)) { trailing = raw.slice(-1) + trailing; raw = raw.slice(0, -1); }
      };
      trimPunctuation();
      while (raw.endsWith(')') && (raw.match(/\(/g) || []).length < (raw.match(/\)/g) || []).length) {
        trailing = ')' + trailing;
        raw = raw.slice(0, -1);
        trimPunctuation();
      }
      const href = safeMessageLink(raw);
      if (href) {
        flush();
        tokens.push({ type: 'link', text: raw, href });
        buffer += trailing;
        index += auto[0].length;
        continue;
      }
    }
    buffer += source[index];
    index += 1;
  }
  flush();
  return tokens;
}

export function parseMessageMarkup(text) {
  const source = String(text ?? '');
  if (!source) return [];
  const lines = source.split(/\r?\n/);
  const tokens = [];
  let paragraph = [];
  const flushParagraph = () => {
    if (!paragraph.length) return;
    const joined = paragraph.join('\n');
    if (joined) tokens.push(...parseMessageInline(joined));
    paragraph = [];
  };
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (/^\s*```/.test(line)) {
      flushParagraph();
      const language = line.replace(/^\s*```/, '').trim().slice(0, 24);
      const body = [];
      index += 1;
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) { body.push(lines[index]); index += 1; }
      if (index < lines.length) index += 1;
      tokens.push({ type: 'codeblock', text: body.join('\n'), language });
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      flushParagraph();
      const items = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) { items.push(lines[index].replace(/^\s*[-*]\s+/, '')); index += 1; }
      tokens.push({ type: 'list', ordered: false, items });
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      flushParagraph();
      const first = /^\s*(\d+)\.\s+/.exec(line);
      const start = first ? Number(first[1]) : 1;
      const items = [];
      while (index < lines.length && /^\s*\d+\.\s+/.test(lines[index])) { items.push(lines[index].replace(/^\s*\d+\.\s+/, '')); index += 1; }
      tokens.push({ type: 'list', ordered: true, start, items });
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushParagraph();
      const quoted = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) { quoted.push(lines[index].replace(/^\s*>\s?/, '')); index += 1; }
      tokens.push({ type: 'quote', text: quoted.join('\n') });
      continue;
    }
    paragraph.push(line);
    index += 1;
  }
  flushParagraph();
  return tokens;
}

function clampRange(length, start, end) {
  const rawStart = Number.isFinite(Number(start)) ? Math.trunc(Number(start)) : length;
  const rawEnd = Number.isFinite(Number(end)) ? Math.trunc(Number(end)) : length;
  const from = Math.max(0, Math.min(length, rawStart));
  const to = Math.max(from, Math.min(length, rawEnd));
  return { from, to };
}

export function wrapMessageSelection(text, start, end, marker) {
  const source = String(text ?? '');
  const wrap = String(marker || '**');
  const length = source.length;
  const rawStart = Number.isFinite(Number(start)) ? Math.trunc(Number(start)) : length;
  const rawEnd = Number.isFinite(Number(end)) ? Math.trunc(Number(end)) : length;
  const from = Math.max(0, Math.min(length, rawStart));
  const to = Math.max(from, Math.min(length, rawEnd));
  const selected = source.slice(from, to);
  const before = source.slice(0, from);
  const after = source.slice(to);
  if (selected.length > 0 && before.endsWith(wrap) && after.startsWith(wrap)) {
    const next = before.slice(0, -wrap.length) + selected + after.slice(wrap.length);
    return { text: next, selectionStart: from - wrap.length, selectionEnd: to - wrap.length };
  }
  if (selected.length >= wrap.length * 2 && selected.startsWith(wrap) && selected.endsWith(wrap)) {
    const inner = selected.slice(wrap.length, -wrap.length);
    return { text: before + inner + after, selectionStart: from, selectionEnd: from + inner.length };
  }
  const next = before + wrap + selected + wrap + after;
  return { text: next, selectionStart: from + wrap.length, selectionEnd: from + wrap.length + selected.length };
}

function lineBlockBounds(source, from, to) {
  const lineStart = source.lastIndexOf('\n', Math.max(0, from - 1)) + 1;
  const effectiveEnd = to > from && source[to - 1] === '\n' ? to - 1 : to;
  let lineEnd = source.indexOf('\n', effectiveEnd);
  if (lineEnd === -1) lineEnd = source.length;
  return { start: lineStart, end: Math.max(lineStart, lineEnd) };
}

function toggleLinePrefix(source, from, to, kind) {
  const bounds = lineBlockBounds(source, from, to);
  const block = source.slice(bounds.start, bounds.end);
  const lines = block.split('\n');
  const matcher = kind === 'bullet' ? /^\s*[-*]\s+/ : kind === 'number' ? /^\s*\d+\.\s+/ : /^\s*>\s?/;
  const nonEmpty = lines.filter(line => line.trim().length > 0);
  const allPrefixed = nonEmpty.length > 0 && nonEmpty.every(line => matcher.test(line));
  let counter = 0;
  const nextLines = lines.map(line => {
    if (!line.trim()) {
      if (allPrefixed) return line;
      if (nonEmpty.length === 0) return `${line}${kind === 'number' ? '1. ' : kind === 'quote' ? '> ' : '- '}`;
      return line;
    }
    if (allPrefixed) {
      if (kind === 'bullet') return line.replace(/^(\s*)[-*]\s+/, '$1');
      if (kind === 'number') return line.replace(/^(\s*)\d+\.\s+/, '$1');
      return line.replace(/^(\s*)>\s?/, '$1');
    }
    let cleaned = line;
    if (kind === 'bullet' || kind === 'number') cleaned = line.replace(/^(\s*)(?:[-*]|\d+\.)\s+/, '$1');
    if (kind === 'quote') return cleaned.replace(/^(\s*)/, '$1> ');
    counter += 1;
    const prefix = kind === 'number' ? `${counter}. ` : '- ';
    return cleaned.replace(/^(\s*)/, `$1${prefix}`);
  });
  const nextBlock = nextLines.join('\n');
  return {
    text: source.slice(0, bounds.start) + nextBlock + source.slice(bounds.end),
    selectionStart: bounds.start,
    selectionEnd: bounds.start + nextBlock.length,
  };
}

function toggleCodeBlock(source, from, to) {
  const selected = source.slice(from, to);
  const trimmed = selected.trim();
  const fenced = /^```[^\n]*\n?([\s\S]*?)\n?```$/.exec(trimmed);
  if (fenced) {
    const inner = fenced[1];
    return {
      text: source.slice(0, from) + inner + source.slice(to),
      selectionStart: from,
      selectionEnd: from + inner.length,
    };
  }
  const prefix = from > 0 && source[from - 1] !== '\n' ? '\n' : '';
  const suffix = to < source.length && source[to] !== '\n' ? '\n' : '';
  const open = prefix + '```\n';
  const close = '\n```' + suffix;
  return {
    text: source.slice(0, from) + open + selected + close + source.slice(to),
    selectionStart: from + open.length,
    selectionEnd: from + open.length + selected.length,
  };
}

export function applyMessageFormat(text, start, end, format) {
  const source = String(text ?? '');
  const { from, to } = clampRange(source.length, start, end);
  const kind = String(format || 'bold');
  const markers = { bold: '**', italic: '_', strike: '~~', code: '`', underline: '__' };
  if (markers[kind]) return wrapMessageSelection(source, from, to, markers[kind]);
  if (kind === 'codeblock') return toggleCodeBlock(source, from, to);
  if (kind === 'bullet' || kind === 'number' || kind === 'quote') return toggleLinePrefix(source, from, to, kind);
  return { text: source, selectionStart: from, selectionEnd: to };
}

export function formatMessageLink(text, start, end, url, label = '') {
  const source = String(text ?? '');
  const { from, to } = clampRange(source.length, start, end);
  const href = safeMessageLink(url);
  if (!href) return { text: source, selectionStart: from, selectionEnd: to, error: 'invalid_link' };
  const selected = source.slice(from, to);
  const rawLabel = String(label ?? '').trim() || selected.trim() || href;
  const display = rawLabel.replace(/[\[\]\n]+/g, ' ').replace(/\s+/g, ' ').trim() || href;
  const markdown = `[${display}](${href})`;
  return {
    text: source.slice(0, from) + markdown + source.slice(to),
    selectionStart: from + markdown.length,
    selectionEnd: from + markdown.length,
    error: '',
  };
}

export function collectThread(messages, rootId) {
  const list = Array.isArray(messages) ? messages : [];
  const root = list.find(message => message?.id === rootId) || null;
  if (!root) return { root: null, replies: [] };
  const ids = new Set([root.id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const message of list) {
      if (message && !ids.has(message.id) && message.replyToId && ids.has(message.replyToId)) { ids.add(message.id); changed = true; }
    }
  }
  return { root, replies: list.filter(message => message && message.id !== root.id && ids.has(message.id)) };
}

export function threadReplyCount(messages, rootId) {
  return collectThread(messages, rootId).replies.length;
}

export function threadReplyCounts(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const byId = new Map(list.filter(message => message?.id).map(message => [message.id, message]));
  const counts = new Map();
  for (const message of list) {
    if (!message?.replyToId || !byId.has(message.replyToId)) continue;
    let parentId = message.replyToId;
    const seen = new Set([message.id]);
    while (parentId && byId.has(parentId) && !seen.has(parentId)) {
      seen.add(parentId);
      counts.set(parentId, (counts.get(parentId) || 0) + 1);
      parentId = byId.get(parentId).replyToId;
    }
  }
  return counts;
}

// Pinned conversations stay above recent conversations, matching Chat's
// pinned conversation presentation. Conversation `starred` stays legacy data.
export function sortConversations(conversations) {
  const timestamp = row => {
    const value = row?.updatedAt || row?.lastMessage?.createdAt || row?.createdAt;
    const time = value ? new Date(value).getTime() : 0;
    return Number.isFinite(time) ? time : 0;
  };
  return [...(Array.isArray(conversations) ? conversations : [])]
    .sort((left, right) => {
      const pinned = Number(Boolean(right?.pinned)) - Number(Boolean(left?.pinned));
      return pinned || timestamp(right) - timestamp(left);
    });
}

// Home's Unread and Thread switches operate on real conversation data. Thread
// activity is known from the summary's last message or from conversations whose
// loaded pages contain a reply.
export function filterHomeConversations(conversations, options = {}) {
  const list = Array.isArray(conversations) ? conversations : [];
  const threadIds = options.threadIds instanceof Set ? options.threadIds : new Set(Array.isArray(options.threadIds) ? options.threadIds : []);
  return list.filter(conversation => {
    if (options.unreadOnly && !(Number(conversation?.unreadCount) > 0)) return false;
    if (options.threadsOnly && !threadIds.has(conversation.id) && !conversation.lastMessage?.replyToId && !conversation.lastMessage?.replyTo) return false;
    return true;
  });
}

export function emailDisplayName(email, fallback = '') {
  const address = String(email ?? '').trim();
  if (!address) return fallback;
  const local = address.includes('@') ? address.split('@')[0] : address;
  const words = local.split(/[._+-]+/).filter(Boolean).map(word => word.charAt(0).toUpperCase() + word.slice(1));
  return words.length ? words.join(' ') : address;
}

export function avatarLabel(value) {
  const parts = String(value ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

export function avatarTone(value) {
  const source = String(value ?? '');
  let hash = 0;
  for (let index = 0; index < source.length; index += 1) hash = (hash * 31 + source.charCodeAt(index)) >>> 0;
  return hash % 6;
}

export function safeAvatarUrl(value) {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (!url || url.length > 500 || !/^https?:\/\//i.test(url)) return '';
  return url;
}

// Resolve a person's display name from enriched member/author fields, falling
// back to the email local part for servers that do not return profiles yet.
export function personDisplayName(person, fallback = '') {
  const source = person && typeof person === 'object' ? person : {};
  const name = String(source.displayName || source.authorName || source.name || '').trim();
  if (name) return name;
  const email = source.email || source.authorEmail || '';
  return emailDisplayName(email, fallback);
}

export function conversationPeerProfile(conversation, accountId) {
  if (!conversation || conversation.kind !== 'direct') return { uid: '', email: '', displayName: '', photoURL: '' };
  const members = Array.isArray(conversation.members) ? conversation.members : [];
  const other = members.find(member => member && member.uid !== accountId && (member.email || member.displayName));
  if (other) {
    const email = String(other.email || '');
    return {
      uid: other.uid || '', email,
      displayName: personDisplayName(other, emailDisplayName(email)),
      photoURL: safeAvatarUrl(other.photoURL),
    };
  }
  const title = String(conversation.title || '');
  const email = title.includes('@') ? title : '';
  return {
    uid: '', email,
    displayName: email ? emailDisplayName(email) : title.trim(),
    photoURL: '',
  };
}

export function conversationPeerEmail(conversation, accountId) {
  if (!conversation || conversation.kind !== 'direct') return '';
  const members = Array.isArray(conversation.members) ? conversation.members : [];
  const other = members.find(member => member && member.uid !== accountId && member.email);
  if (other) return String(other.email);
  const title = String(conversation.title || '');
  return title.includes('@') ? title : '';
}

export function conversationName(conversation, accountId, fallback = '') {
  if (!conversation) return fallback;
  if (conversation.kind === 'direct') {
    const peer = conversationPeerProfile(conversation, accountId);
    if (peer.displayName) return peer.displayName;
    const title = String(conversation.title || '').trim();
    if (title && title.includes('@')) return emailDisplayName(title, fallback);
    if (title) return title;
  }
  return String(conversation.title || '').trim() || fallback;
}

export function messageAttachmentList(message) {
  if (!message || typeof message !== 'object') return [];
  if (Array.isArray(message.attachments) && message.attachments.length) {
    return message.attachments.filter(attachment => attachment && attachment.id);
  }
  return message.attachment?.id ? [message.attachment] : [];
}

export function topLevelMessages(messages) {
  return (Array.isArray(messages) ? messages : []).filter(message => message && !message.replyToId && !message.replyTo);
}

export function threadRootIdOf(messages, messageId) {
  const list = Array.isArray(messages) ? messages : [];
  const byId = new Map(list.filter(message => message?.id).map(message => [message.id, message]));
  let current = byId.get(messageId);
  if (!current) return null;
  const seen = new Set([current.id]);
  for (let depth = 0; depth < 40 && current?.replyToId && byId.has(current.replyToId) && !seen.has(current.replyToId); depth += 1) {
    current = byId.get(current.replyToId);
    seen.add(current.id);
  }
  return current?.id || null;
}

export function parseDrafts(raw) {
  const source = typeof raw === 'string' ? raw : '';
  if (!source) return {};
  try {
    const parsed = JSON.parse(source);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const drafts = {};
    for (const [key, value] of Object.entries(parsed).slice(0, 200)) {
      if (typeof value === 'string' && value.trim()) drafts[key] = value.slice(0, 4000);
    }
    return drafts;
  } catch { return {}; }
}

// Domain/label preview of the first safe web link in a message. No remote
// metadata is fetched, so previews cannot leak requests or misrepresent pages.
// Same-origin dashboard links include a route/app pair so the UI can render an
// in-app route link, and meeting links use the existing Meet copy label.
export function linkPreviewFromText(text, origin = '') {
  const tokens = parseMessageMarkup(text);
  const find = list => {
    for (const token of list) {
      if (token.type === 'link' && /^https?:\/\//i.test(token.href || '')) return token;
      if (token.type === 'list') {
        for (const item of token.items) {
          const inner = find(parseMessageInline(item));
          if (inner) return inner;
        }
      }
      if (token.type === 'quote') {
        const inner = find(parseMessageInline(token.text));
        if (inner) return inner;
      }
    }
    return null;
  };
  const token = find(tokens);
  if (!token) return null;
  try {
    const parsed = new URL(token.href);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    const route = internalMessageRoute(token.href, origin);
    if (route) {
      const match = internalAppForRoute(route);
      return {
        href: token.href,
        label: String(token.text || token.href),
        host: match ? match[2] : 'Link',
        route,
        app: match ? match[1] : 'app',
      };
    }
    return {
      href: token.href,
      label: String(token.text || token.href),
      host: parsed.hostname.replace(/^www\./i, ''),
    };
  } catch { return null; }
}

export function privateSpaceAvailable(query, contacts, selected, search, directoryTerm) {
  return query.isSuccess && !query.isPlaceholderData && !query.isFetching
    && !search.trim() && !directoryTerm && !selected.length && !contacts.length;
}

export function isPersonalSpace(row, uid, workspaceId) {
  return Boolean(uid && workspaceId && row?.id && row.kind === 'group'
    && row.workspaceId === workspaceId && row.createdBy === uid
    && row.members?.length === 1 && row.members[0]?.uid === uid && row.members[0].role === 'owner');
}

export async function openPersonalSpace(client, uid, workspaceId, title, knownTitles) {
  if (!uid || !workspaceId) return null;
  // Re-check membership on the server. A shared group can have the same name.
  const { conversations } = await client.conversations();
  if (!Array.isArray(conversations)) return null;
  const existing = conversations.find(row => isPersonalSpace(row, uid, workspaceId) && knownTitles.includes(row.title));
  if (existing) return existing.id;
  const { conversation } = await client.createConversation({ kind: 'group', title, memberEmails: [] });
  return isPersonalSpace(conversation, uid, workspaceId) ? conversation.id : null;
}

// Normalize workspace directory/contacts responses to one people shape. The
// directory client returns { people }; older services return { contacts }.
export function normalizeDirectoryPeople(data, { selfUid = '', selfEmail = '' } = {}) {
  const list = Array.isArray(data) ? data
    : Array.isArray(data?.people) ? data.people
      : Array.isArray(data?.contacts) ? data.contacts : [];
  const selfMail = String(selfEmail || '').trim().toLowerCase();
  const seen = new Set();
  const people = [];
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const email = String(row.email || '').trim();
    const uid = String(row.uid || row.id || email).trim();
    if (!uid && !email) continue;
    const key = (email || uid).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const displayName = personDisplayName(row, email ? emailDisplayName(email) : '');
    const self = row.self === true || Boolean(selfUid && uid === selfUid)
      || Boolean(selfMail && email && email.toLowerCase() === selfMail);
    people.push({
      uid: uid || email,
      email,
      displayName,
      photoURL: safeAvatarUrl(row.photoURL || row.photo),
      ...(row.role ? { role: String(row.role) } : {}),
      ...(self ? { self: true } : {}),
    });
    if (people.length >= 200) break;
  }
  return people;
}

// Fill missing names/photos from the shared directory while keeping the
// original people and order (mentions stay scoped to conversation members).
export function enrichPeopleWithDirectory(people, directory = []) {
  const list = Array.isArray(people) ? people : [];
  const rows = Array.isArray(directory) ? directory : [];
  if (!list.length || !rows.length) return list;
  const byUid = new Map();
  const byEmail = new Map();
  for (const person of rows) {
    if (!person || typeof person !== 'object') continue;
    if (person.uid) byUid.set(String(person.uid).toLowerCase(), person);
    if (person.email) byEmail.set(String(person.email).toLowerCase(), person);
  }
  return list.map(person => {
    if (!person || typeof person !== 'object') return person;
    const match = (person.uid && byUid.get(String(person.uid).toLowerCase()))
      || (person.email && byEmail.get(String(person.email).toLowerCase()));
    if (!match) return person;
    return {
      ...person,
      displayName: String(person.displayName || '').trim() || match.displayName || '',
      photoURL: safeAvatarUrl(person.photoURL) || match.photoURL || '',
    };
  });
}

export function parseMeetCommand(text) {
  return /^\/meet\s*$/i.test(String(text ?? '').trim());
}

export function meetingJoinPath(meeting) {
  const id = typeof meeting === 'string' ? meeting : meeting?.id;
  if (typeof id !== 'string' || !id.trim()) return '/dashboard/meetings';
  const params = new URLSearchParams({ meeting: id.trim() });
  const code = meeting && typeof meeting === 'object' ? meeting.joinCode || meeting.code : '';
  if (code) params.set('code', String(code).trim());
  return `/dashboard/meetings?${params.toString()}`;
}

// Sidebar list projection: only public-safe meeting fields, no participants or
// emails. Active meetings first, then scheduled by start time.
export function meetingSidebarItems(meetings, { limit = 5 } = {}) {
  const rows = (Array.isArray(meetings) ? meetings : [])
    .filter(row => row && typeof row.id === 'string' && row.id.trim() && row.status !== 'ended')
    .map(row => ({
      id: row.id.trim(),
      title: String(row.title || '').trim(),
      joinCode: typeof row.joinCode === 'string' ? row.joinCode : '',
      status: typeof row.status === 'string' ? row.status : 'scheduled',
      scheduledAt: typeof row.scheduledAt === 'string' && Number.isFinite(Date.parse(row.scheduledAt)) ? row.scheduledAt : null,
    }))
    .sort((left, right) => {
      const active = Number(right.status === 'active') - Number(left.status === 'active');
      if (active) return active;
      const leftAt = left.scheduledAt ? Date.parse(left.scheduledAt) : Number.POSITIVE_INFINITY;
      const rightAt = right.scheduledAt ? Date.parse(right.scheduledAt) : Number.POSITIVE_INFINITY;
      return leftAt - rightAt;
    });
  const max = Number.isFinite(Number(limit)) ? Math.max(0, Math.trunc(Number(limit))) : 5;
  return rows.slice(0, max);
}

export function nextHourRange(now = new Date()) {
  const base = now instanceof Date ? now : new Date(now);
  const safe = Number.isFinite(base.getTime()) ? base : new Date();
  const start = new Date(safe.getFullYear(), safe.getMonth(), safe.getDate(), safe.getHours(), 0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return { start, end };
}

export function dateTimeInputValue(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseDateTimeInputValue(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]); const month = Number(match[2]); const day = Number(match[3]);
  const hour = Number(match[4]); const minute = Number(match[5]); const second = Number(match[6] || 0);
  const date = new Date(year, month - 1, day, hour, minute, second, 0);
  if (!Number.isFinite(date.getTime()) || date.getFullYear() !== year || date.getMonth() !== month - 1
    || date.getDate() !== day || date.getHours() !== hour || date.getMinutes() !== minute || date.getSeconds() !== second) return null;
  return date;
}

export function parseGuestEmails(value) {
  const entries = String(value ?? '').split(/[\s,;]+/).map(item => item.trim().toLowerCase()).filter(Boolean);
  const emails = [];
  const invalid = [];
  for (const entry of entries) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(entry)) {
      if (!invalid.includes(entry)) invalid.push(entry);
      continue;
    }
    if (!emails.includes(entry)) emails.push(entry);
  }
  return { emails, invalid };
}

export function calendarEventPath(event, fallbackStart = '') {
  const id = event && typeof event === 'object' ? event.id : '';
  const startsAt = event && typeof event === 'object' && typeof event.startsAt === 'string' && event.startsAt
    ? event.startsAt : fallbackStart;
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id) || typeof startsAt !== 'string' || !Number.isFinite(Date.parse(startsAt))) {
    return '/dashboard/calendar';
  }
  const params = new URLSearchParams({ event: id, date: startsAt, view: 'day' });
  return `/dashboard/calendar?${params.toString()}`;
}

export function parseSearchQuery(query) {
  const text = String(query ?? '').trim();
  const tokens = text.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  const unquote = value => value.replace(/^"|"$/g, '').trim();
  const result = { text, terms: '', keywords: [], from: [], in: [], hasAttachment: false, before: '', after: '', invalid: '' };
  for (const token of tokens) {
    const match = /^([a-zA-Z]+):(.+)$/.exec(token);
    const operator = match ? match[1].toLowerCase() : '';
    if (operator === 'from' && match) { result.from.push(unquote(match[2])); continue; }
    if (operator === 'in' && match) { result.in.push(unquote(match[2])); continue; }
    if (operator === 'has' && match) {
      if (unquote(match[2]).toLowerCase() === 'attachment') { result.hasAttachment = true; continue; }
      result.invalid = 'Use has:attachment.';
      continue;
    }
    if (operator === 'before' && match) {
      const value = unquote(match[2]);
      const parsed = new Date(`${value}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) { result.invalid = 'Use YYYY-MM-DD for date filters.'; continue; }
      result.before = value;
      continue;
    }
    if (operator === 'after' && match) {
      const value = unquote(match[2]);
      const parsed = new Date(`${value}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) { result.invalid = 'Use YYYY-MM-DD for date filters.'; continue; }
      result.after = value;
      continue;
    }
    const keyword = unquote(token);
    if (keyword) result.keywords.push(keyword);
  }
  result.terms = result.keywords.join(' ');
  return result;
}

export function stepConversation(conversations, activeId, step = 1) {
  const list = Array.isArray(conversations) ? conversations : [];
  if (!list.length) return null;
  const index = list.findIndex(row => row?.id === activeId);
  if (index < 0) return list[0]?.id || null;
  const delta = Number(step) < 0 ? -1 : 1;
  const next = (index + delta + list.length) % list.length;
  return list[next]?.id || null;
}

// Newer services added conversation descriptions, per-member stars, paged
// history and reactions. Detect their response fields (and explicit feature
// flags) so an older staged service does not render controls it cannot honour.
export function messageCapabilities(conversations = [], messages = [], page = null) {
  const convList = Array.isArray(conversations) ? conversations.filter(Boolean) : [];
  const msgList = Array.isArray(messages) ? messages.filter(Boolean) : [];
  const lastList = convList.map(row => row.lastMessage).filter(Boolean);
  const samples = [...msgList, ...lastList];
  const hasAnyMessage = samples.length > 0;
  const convHas = key => convList.some(row => Object.prototype.hasOwnProperty.call(row, key));
  const msgHas = key => hasAnyMessage && samples.some(row => Object.prototype.hasOwnProperty.call(row, key));
  const pagedShape = Boolean(page && typeof page === 'object' && ('hasMore' in page || 'nextCursor' in page));
  const features = page && typeof page === 'object' && page.features && typeof page.features === 'object' ? page.features : {};
  const feature = key => features[key] === true;
  const enrichedMember = convList.some(row => Array.isArray(row.members) && row.members.some(member => member && (Object.prototype.hasOwnProperty.call(member, 'displayName') || Object.prototype.hasOwnProperty.call(member, 'photoURL'))));
  const enrichedAuthor = hasAnyMessage && samples.some(row => Object.prototype.hasOwnProperty.call(row, 'authorName') || Object.prototype.hasOwnProperty.call(row, 'authorPhotoURL'));
  return {
    conversationDetails: convHas('description') || convHas('starred') || convHas('pinned'),
    stars: convHas('starred'),
    members: convList.some(row => Array.isArray(row.members)),
    threads: msgHas('replyToId') || msgHas('replyTo') || pagedShape,
    reactions: msgHas('reactions') || pagedShape,
    attachments: msgHas('attachment') || pagedShape,
    edits: msgHas('editedAt') || pagedShape,
    people: feature('people') || enrichedMember || enrichedAuthor,
    messageStars: feature('messageStars') || msgHas('starred'),
    messagePins: feature('messagePins') || msgHas('pinned'),
    forward: feature('forward'),
    mentionsInbox: feature('mentionsInbox'),
    threadEndpoint: feature('threadEndpoint'),
    threadFollow: feature('threadFollow'),
    multiAttachments: feature('multiAttachments') || msgHas('attachments'),
    conversationPrefs: feature('conversationPrefs') || convHas('pinned') || convHas('hidden'),
    conversationNotifications: feature('conversationNotifications') || convHas('notificationLevel'),
    markUnread: feature('markUnread') || convHas('markedUnread'),
    searchFilters: feature('searchFilters'),
    pinnedMessages: feature('pinnedMessages'),
  };
}

export function messagePreview(text, maxLength = 140) {
  const limit = Number.isFinite(Number(maxLength)) ? Math.max(20, Math.trunc(Number(maxLength))) : 140;
  const plain = String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' [code] ')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/(^|\n)\s*>\s?/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1$2')
    .replace(/[*~`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return '';
  return plain.length > limit ? `${plain.slice(0, limit - 1).trimEnd()}…` : plain;
}

export function highlightMessageQuery(text, query) {
  const source = String(text ?? '');
  if (!source) return [];
  const term = String(query ?? '').trim();
  if (!term) return [{ text: source, match: false }];
  const lowerSource = source.toLowerCase();
  const lowerTerm = term.toLowerCase();
  const segments = [];
  let cursor = 0;
  while (cursor < source.length) {
    const found = lowerSource.indexOf(lowerTerm, cursor);
    if (found < 0) { segments.push({ text: source.slice(cursor), match: false }); break; }
    if (found > cursor) segments.push({ text: source.slice(cursor, found), match: false });
    segments.push({ text: source.slice(found, found + term.length), match: true });
    cursor = found + term.length;
  }
  return segments;
}

// Mentions are stored as @email tokens so the server can search them, while
// the Chat surface presents the member's display-name form.
export function mentionDisplayLabel(token, members = []) {
  const source = String(token ?? '');
  if (!source.startsWith('@')) return source;
  const email = source.slice(1).toLowerCase();
  const list = Array.isArray(members) ? members : [];
  const member = list.find(row => String(row?.email || '').toLowerCase() === email);
  if (!member) return source;
  const name = String(member.displayName || '').trim() || emailDisplayName(member.email);
  return name ? `@${name}` : source;
}

// Quote in reply is stored inside the message body as a block quote so it
// does not become a thread reply or change thread counts.
export function buildQuotedMessageBody(quote, body) {
  const source = String(body ?? '');
  if (!quote) return source;
  const preview = messagePreview(quote.body, 180);
  if (!preview) return source;
  const author = String(quote.authorName || '').trim().replace(/[*_~`>[\]()]/g, '').trim();
  const line = author ? `> **${author}:** ${preview}` : `> ${preview}`;
  return source ? `${line}\n\n${source}` : line;
}

export function mentionQueryAt(text, caret) {
  const source = String(text ?? '');
  const length = source.length;
  const raw = Number(caret);
  const position = Number.isFinite(raw) ? Math.max(0, Math.min(length, Math.trunc(raw))) : length;
  const match = /(?:^|[\s([{])@([^\s@]{0,80})$/.exec(source.slice(0, position));
  if (!match) return null;
  const query = match[1];
  return { start: position - query.length - 1, end: position, query: query.toLowerCase() };
}

export function mentionMatches(members, query, selfUid = null) {
  const list = Array.isArray(members) ? members : [];
  const term = String(query ?? '').trim().toLowerCase();
  const seen = new Set();
  const results = [];
  for (const member of list) {
    if (!member || !member.email) continue;
    if (selfUid && member.uid === selfUid) continue;
    const email = String(member.email).toLowerCase();
    const rawName = String(member.displayName || '').trim() || emailDisplayName(member.email);
    const display = rawName.toLowerCase();
    const key = member.uid || email;
    if (seen.has(key)) continue;
    if (term && !email.includes(term) && !display.includes(term)) continue;
    seen.add(key);
    results.push({ ...member, email: String(member.email), displayName: rawName, photoURL: safeAvatarUrl(member.photoURL) });
    if (results.length >= 8) break;
  }
  return results;
}

export function insertMention(text, range, email) {
  const source = String(text ?? '');
  const address = String(email ?? '').trim().replace(/^@+/, '');
  const length = source.length;
  const rawStart = Number(range?.start);
  const rawEnd = Number(range?.end);
  const start = Number.isFinite(rawStart) ? Math.max(0, Math.min(length, Math.trunc(rawStart))) : length;
  const end = Number.isFinite(rawEnd) ? Math.max(start, Math.min(length, Math.trunc(rawEnd))) : start;
  if (!address) return { text: source, caret: end };
  const token = `@${address} `;
  return { text: source.slice(0, start) + token + source.slice(end), caret: start + token.length };
}

// Keyboard map follows the documented Chat shortcuts. '?' still opens help
// when navigation shortcuts are disabled; '/' and letter shortcuts require the
// enable-shortcuts setting. 'h then c' / 'h then r' are resolved by the page
// using the returned prefix action.
export function messageShortcut(key, options = {}) {
  if (!key || options.typing || options.dialogOpen) return null;
  const value = String(key);
  const lower = value.toLowerCase();
  const ctrlKey = Boolean(options.ctrlKey || options.metaKey);
  const altKey = Boolean(options.altKey);
  const shiftKey = Boolean(options.shiftKey);
  if (value === '?') return 'help';
  if (options.enabled === false) return null;
  if (value === '/') return 'search';
  if (options.prefix === 'h' && !ctrlKey && !altKey) {
    if (lower === 'c') return 'focus-dms';
    if (lower === 'r') return 'focus-home';
  }
  if (!ctrlKey && !altKey) {
    if (lower === 'h' && !shiftKey) return 'prefix-h';
    if (lower === 'q' && !shiftKey) return 'new-chat';
    if (lower === 'r' && !shiftKey) return 'focus-reply';
    if (value === 'ArrowDown') return 'next-conversation';
    if (value === 'ArrowUp') return 'previous-conversation';
  }
  if (ctrlKey && !altKey) {
    if (shiftKey && lower === 'k') return 'new-chat';
    if (!shiftKey && lower === 'i') return 'create-space';
    if (!shiftKey && lower === 'o') return 'browse-spaces';
    if (!shiftKey && lower === 's') return 'focus-reply';
    if (!shiftKey && lower === 'g') return 'open-menu';
    if (!shiftKey && lower === 'j') return 'focus-last';
  }
  return null;
}

// A message URL may describe a row outside the newest 100 records. Page only
// through the signed-in conversation query. Stop after five older pages and
// leave the application's regular history control available for manual paging.
export function linkedMessageStep({ messageId, messages, threadId, lastPage, requested, waiting, failed }) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(messageId || '')) return { action: 'missing' };
  const row = messages.find(message => message.id === messageId);
  if (row?.replyToId) {
    const rootId = threadRootIdOf(messages, messageId);
    const root = messages.find(message => message.id === rootId);
    if (root && !root.replyToId && rootId !== threadId) return { action: 'thread', rootId };
  }
  if (failed) return { action: 'error' };
  if (waiting) return { action: 'wait' };
  if (lastPage?.hasMore && lastPage.nextCursor) {
    if (requested.has(lastPage.nextCursor)) return { action: 'error' };
    if (requested.size >= 5) return { action: 'limit' };
    return { action: 'fetch', cursor: lastPage.nextCursor };
  }
  return { action: 'missing' };
}
