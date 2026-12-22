// Pure Messages helpers: inline markup tokens, composer selection wrapping, thread collection and starred ordering.
const INLINE_RULES = [
  { type: 'code', pattern: /^`([^`\n]+)`/ },
  { type: 'bold', pattern: /^\*\*([^*\n]+)\*\*/ },
  { type: 'strike', pattern: /^~~([^~\n]+)~~/ },
  { type: 'italic', pattern: /^_([^_\n]+)_/ },
];

export function parseMessageMarkup(text) {
  const source = String(text ?? '');
  const tokens = [];
  let buffer = '';
  const flush = () => { if (buffer) { tokens.push({ type: 'text', text: buffer }); buffer = ''; } };
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index);
    let matched = false;
    for (const rule of INLINE_RULES) {
      const match = rule.pattern.exec(rest);
      if (match) { flush(); tokens.push({ type: rule.type, text: match[1] }); index += match[0].length; matched = true; break; }
    }
    if (matched) continue;
    buffer += source[index]; index += 1;
  }
  flush();
  return tokens;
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

export function sortConversations(conversations) {
  return [...(Array.isArray(conversations) ? conversations : [])]
    .sort((left, right) => Number(Boolean(right?.starred)) - Number(Boolean(left?.starred)));
}
