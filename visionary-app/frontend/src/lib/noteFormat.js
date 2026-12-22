// Pure note helpers: normalization, plain text/Markdown export, word count, checklist progress and reminders.
export function noteBodyText(content) {
  return (content?.blocks || []).map(block => (block.runs || [{ text: block.text || '' }]).map(run => run.text || '').join('')).filter(Boolean).join('\n');
}
export function noteRunsToMarkdown(runs) {
  return (runs || []).map(run => {
    let text = String(run.text || '');
    if (!text) return '';
    if (run.bold && run.italic) text = `***${text}***`;
    else if (run.bold) text = `**${text}**`;
    else if (run.italic) text = `*${text}*`;
    if (run.underline) text = `<u>${text}</u>`;
    return text;
  }).join('');
}
export function notePlainText(content) {
  const parts = [noteBodyText(content)];
  const checklist = (content?.checklist || []).map(item => `${item.done ? '[x]' : '[ ]'} ${item.text || ''}`.trim()).filter(Boolean);
  if (checklist.length) parts.push(checklist.join('\n'));
  return parts.filter(Boolean).join('\n\n');
}
export function noteMarkdown(content) {
  const lines = [];
  const title = String(content?.title || 'Untitled note').trim() || 'Untitled note';
  lines.push(`# ${title}`, '');
  const body = (content?.blocks || []).map(block => noteRunsToMarkdown(block.runs || [{ text: block.text || '' }])).filter(Boolean).join('\n\n');
  if (body) lines.push(body, '');
  if ((content?.checklist || []).length) {
    lines.push('## Checklist', '');
    for (const item of content.checklist) lines.push(`- [${item.done ? 'x' : ' '}] ${item.text || ''}`.trimEnd());
    lines.push('');
  }
  const meta = [];
  if (content?.notebook) meta.push(`Notebook: ${content.notebook}`);
  if (Array.isArray(content?.tags) && content.tags.length) meta.push(`Tags: ${content.tags.join(', ')}`);
  if (content?.reminderAt) meta.push(`Reminder: ${content.reminderAt}`);
  if (Array.isArray(content?.linkedNotes) && content.linkedNotes.length) meta.push(`Linked notes: ${content.linkedNotes.map(link => link.title || link.id).join(', ')}`);
  if (Array.isArray(content?.attachments) && content.attachments.length) meta.push(`Attachments: ${content.attachments.map(file => file.name || file.itemId).join(', ')}`);
  if (meta.length) lines.push('---', '', ...meta.map(line => `- ${line}`));
  return lines.join('\n').trimEnd() + '\n';
}
export function noteWordCount(content) {
  const text = `${noteBodyText(content)} ${(content?.checklist || []).map(item => item.text || '').join(' ')}`.trim();
  return text ? text.split(/\s+/).filter(Boolean).length : 0;
}
export function checklistProgress(content) {
  const items = content?.checklist || [];
  return { done: items.filter(item => item.done).length, total: items.length };
}
export function normalizeNote(content, fallbackTitle = 'Untitled note') {
  const source = content && typeof content === 'object' ? JSON.parse(JSON.stringify(content)) : {};
  const { attachment: legacyAttachment, ...rest } = source;
  const blocks = Array.isArray(source.blocks) && source.blocks.length
    ? source.blocks.map(block => ({ ...block, id: String(block?.id || crypto.randomUUID()), runs: Array.isArray(block?.runs) && block.runs.length ? block.runs : [{ text: String(block?.text || '') }] }))
    : [{ id: crypto.randomUUID(), type: 'paragraph', runs: [{ text: '' }], align: 'left' }];
  const tags = Array.isArray(source.tags) ? source.tags.filter(tag => typeof tag === 'string' && tag.trim()).map(tag => tag.trim().slice(0, 40)).slice(0, 30) : [];
  const checklist = Array.isArray(source.checklist) ? source.checklist.filter(item => item && typeof item === 'object').map(item => ({ id: String(item.id || crypto.randomUUID()), text: String(item.text || '').slice(0, 1000), done: Boolean(item.done) })).slice(0, 300) : [];
  const attachments = [];
  const seen = new Set();
  const pushAttachment = file => {
    if (!file || !file.itemId || seen.has(file.itemId)) return;
    const text = String(file.itemId);
    if (!/^[a-f0-9-]{36}$/i.test(text)) return;
    seen.add(text);
    attachments.push({ itemId: text, name: String(file.name || 'Attachment').slice(0, 200), mimeType: String(file.mimeType || 'application/octet-stream').slice(0, 120) });
  };
  if (Array.isArray(source.attachments)) source.attachments.forEach(pushAttachment);
  if (legacyAttachment?.itemId) pushAttachment(legacyAttachment);
  const linkedNotes = Array.isArray(source.linkedNotes)
    ? source.linkedNotes.filter(link => link && typeof link === 'object' && typeof link.id === 'string' && link.id).map(link => ({ id: link.id, title: String(link.title || 'Note').slice(0, 180) })).slice(0, 30)
    : [];
  const reminderAt = typeof source.reminderAt === 'string' && source.reminderAt && !Number.isNaN(Date.parse(source.reminderAt)) ? source.reminderAt : null;
  return {
    ...rest,
    title: typeof source.title === 'string' && source.title ? source.title : fallbackTitle || 'Untitled note',
    blocks, checklist, tags, attachments, linkedNotes, reminderAt,
    pinned: source.pinned === true,
    notebook: typeof source.notebook === 'string' && source.notebook ? source.notebook : 'Inbox',
  };
}
export function toDateTimeLocal(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function fromDateTimeLocal(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
