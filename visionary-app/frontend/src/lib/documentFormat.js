const uid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const TEXT_BLOCKS = new Set(['paragraph', 'heading1', 'heading2', 'heading3']);

export function runsText(runs) { return (runs || []).map(run => run.text || '').join(''); }
export function textRuns(text) {
  return String(text || '').split('\n').flatMap((line, index) => index ? [{ text: '\n' }, { text: line }] : [{ text: line }]);
}
export function newBlock(type = 'paragraph', text = '') {
  if (type === 'table') return { id: uid(), type: 'table', rows: [['Task', 'Owner', 'Status'], ['', '', '']] };
  if (type === 'image') return { id: uid(), type: 'image', itemId: null, caption: '' };
  if (type === 'math') return { id: uid(), type: 'math', text: 'E = mc^2' };
  if (type === 'code') return { id: uid(), type: 'code', language: 'javascript', code: text || '// Write code here' };
  if (type === 'chips') return { id: uid(), type: 'chips', chips: [{ id: uid(), kind: 'date', label: text || new Date().toLocaleDateString(), detail: 'Date' }] };
  if (type === 'bookmark') return { id: uid(), type: 'bookmark', url: text || 'https://example.com', title: 'Bookmark title', description: 'Add a short description.' };
  if (type === 'signature') return { id: uid(), type: 'signature', signer: '', role: '', date: new Date().toISOString().slice(0, 10), note: '' };
  if (['bullets', 'numbers', 'checklist'].includes(type)) return { id: uid(), type, items: [{ text: text || '', done: false }] };
  return { id: uid(), type, runs: [{ text }], align: 'left' };
}
export function cloneBlock(block) {
  const copy = JSON.parse(JSON.stringify(block || {}));
  copy.id = uid();
  if (Array.isArray(copy.chips)) copy.chips = copy.chips.map(chip => ({ ...chip, id: uid() }));
  return copy;
}
export function blockPlainText(block) {
  if (!block || typeof block !== 'object') return '';
  if (block.type === 'code') return block.code || '';
  if (block.type === 'chips') return (block.chips || []).map(chip => chip.label || '').join(' · ');
  if (block.type === 'bookmark') return [block.title, block.url, block.description].filter(Boolean).join(' — ');
  if (block.type === 'signature') return [block.signer, block.role, block.date, block.note].filter(Boolean).join(' · ');
  if (block.type === 'table') return (block.rows || []).map(row => row.join(' ')).join(' ');
  if (block.type === 'image') return block.caption || 'Image';
  if (block.type === 'math') return `$$ ${block.text || ''} $$`;
  if (Array.isArray(block.items)) return (block.items || []).map(item => typeof item === 'string' ? item : item.text || '').join('\n');
  return runsText(block.runs || []);
}
// Search the same editable fields we can replace. Formatting runs may split
// a word, so replacements inherit the first character's marks and leave the
// rest of each run intact. Never modify URL targets, IDs, or date fields.
export function findDocumentText(content, term, replacement) {
  let count = 0;
  const matches = new Set();
  if (!term || !content?.tabs) return { content, count, matches };
  const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  const replacing = replacement !== undefined;

  function field(value) {
    if (!value) return value;
    return value.replace(pattern, match => {
      count += 1;
      return replacing ? replacement : match;
    });
  }
  function richText(runs) {
    const found = [...runsText(runs).matchAll(pattern)];
    count += found.length;
    if (!replacing || !found.length) return runs;
    let start = 0, index = 0;
    return runs.map(run => {
      const original = run.text || '';
      const end = start + original.length;
      let cursor = start, text = '';
      while (index < found.length && found[index].index < end) {
        const match = found[index];
        if (match.index >= start) text += original.slice(cursor - start, match.index - start) + replacement;
        cursor = match.index + match[0].length;
        if (cursor > end) break;
        index += 1;
      }
      text += original.slice(cursor - start);
      start = end;
      return text === original ? run : { ...run, text };
    });
  }
  function change(block) {
    if (block.runs) return { ...block, runs: richText(block.runs) };
    if (block.items) return { ...block, items: block.items.map(item => typeof item === 'string' ? field(item) : { ...item, text: field(item.text) }) };
    if (block.type === 'table') return { ...block, rows: block.rows.map(row => row.map(field)) };
    if (block.type === 'math') return { ...block, text: field(block.text) };
    if (block.type === 'code') return { ...block, code: field(block.code) };
    if (block.type === 'image') return { ...block, caption: field(block.caption) };
    if (block.type === 'bookmark') return { ...block, title: field(block.title), description: field(block.description) };
    if (block.type === 'signature') return { ...block, signer: field(block.signer), role: field(block.role), note: field(block.note) };
    if (block.type === 'chips') return { ...block, chips: block.chips.map(chip => ({ ...chip, label: field(chip.label) })) };
    return block;
  }
  const tabs = content.tabs.map(tab => ({ ...tab, blocks: tab.blocks.map(block => {
    const previous = count;
    const updated = change(block);
    if (count === previous) return block;
    matches.add(block.id);
    return updated;
  }) }));
  if (!replacing || !count) return { content, count, matches };
  const next = { ...content, tabs };
  return { content: { ...next, blocks: activeDocumentTab(next).blocks }, count, matches };
}

export function blockLabel(block, limit = 90) {
  const text = blockPlainText(block).replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
}
export function activeDocumentTab(content) {
  const tabs = Array.isArray(content?.tabs) && content.tabs.length ? content.tabs : null;
  if (!tabs) return { id: 'tab-1', title: 'Tab 1', blocks: Array.isArray(content?.blocks) ? content.blocks : [] };
  return tabs.find(tab => tab.id === content?.activeTabId) || tabs[0];
}
export function normalizeDocumentContent(input) {
  const content = input && typeof input === 'object' ? JSON.parse(JSON.stringify(input)) : {};
  const sourceBlocks = Array.isArray(content.blocks) ? content.blocks : [];
  let tabs = Array.isArray(content.tabs) ? content.tabs.filter(tab => tab && typeof tab === 'object').map(tab => ({
    id: String(tab.id || uid()),
    title: String(tab.title || 'Tab 1'),
    icon: typeof tab.icon === 'string' ? tab.icon : '',
    blocks: Array.isArray(tab.blocks) ? tab.blocks : [],
  })) : [];
  if (!tabs.length) tabs = [{ id: uid(), title: 'Tab 1', blocks: sourceBlocks }];
  let activeTabId = content.activeTabId && tabs.some(tab => tab.id === content.activeTabId) ? content.activeTabId : tabs[0].id;
  const active = tabs.find(tab => tab.id === activeTabId) || tabs[0];
  return {
    ...content,
    title: content.title || '',
    header: content.header || '',
    footer: content.footer || '',
    margins: ['narrow', 'normal', 'wide'].includes(content.margins) ? content.margins : 'normal',
    pageless: content.pageless === true,
    orientation: content.orientation === 'landscape' ? 'landscape' : 'portrait',
    paperSize: content.paperSize === 'Letter' ? 'Letter' : 'A4',
    tabs,
    activeTabId,
    blocks: active.blocks,
    reusableBlocks: Array.isArray(content.reusableBlocks) ? content.reusableBlocks.filter(row => row && row.id && Array.isArray(row.blocks)) : [],
  };
}
export function contentWithActiveBlocks(content, nextBlocks) {
  const current = content;
  const activeId = current.activeTabId || current.tabs?.[0]?.id;
  const tabs = (current.tabs || []).map(tab => tab.id === activeId ? { ...tab, blocks: nextBlocks } : tab);
  return { ...current, tabs, blocks: nextBlocks, activeTabId: activeId };
}
export function isDocumentBlank(content, tab = activeDocumentTab(content)) {
  const blocks = tab.blocks || [];
  if (!blocks.length) return true;
  return blocks.length === 1 && blocks[0].type === 'paragraph' && !blockPlainText(blocks[0]).trim();
}

function tableToMarkdown(rows) {
  if (!rows?.length) return '';
  const width = Math.max(...rows.map(row => row.length));
  const lines = rows.map(row => '| ' + Array.from({ length: width }, (_, i) => String(row[i] ?? '').replace(/\|/g, '\\|')).join(' | ') + ' |');
  lines.splice(1, 0, '| ' + Array.from({ length: width }, () => '---').join(' | ') + ' |');
  return lines.join('\n');
}
function blocksToMarkdown(blocks) {
  const chunks = [];
  for (const block of blocks || []) {
    if (!block) continue;
    if (block.type === 'heading1') chunks.push('# ' + runsText(block.runs));
    else if (block.type === 'heading2') chunks.push('## ' + runsText(block.runs));
    else if (block.type === 'heading3') chunks.push('### ' + runsText(block.runs));
    else if (block.type === 'paragraph') chunks.push(runsText(block.runs));
    else if (['bullets', 'numbers', 'checklist'].includes(block.type)) {
      chunks.push((block.items || []).map((item, index) => {
        const text = typeof item === 'string' ? item : item.text || '';
        if (block.type === 'numbers') return `${index + 1}. ${text}`;
        if (block.type === 'checklist') return `- [${item.done ? 'x' : ' '}] ${text}`;
        return `- ${text}`;
      }).join('\n'));
    } else if (block.type === 'table') chunks.push(tableToMarkdown(block.rows));
    else if (block.type === 'image') chunks.push(`![${block.caption || 'Image'}](${block.itemId ? 'files:' + block.itemId : block.src || ''})`);
    else if (block.type === 'math') chunks.push('$$ ' + (block.text || '') + ' $$');
    else if (block.type === 'divider') chunks.push('---');
    else if (block.type === 'pageBreak') chunks.push('\n---\n');
    else if (block.type === 'code') chunks.push('```' + (block.language || '') + '\n' + (block.code || '') + '\n```');
    else if (block.type === 'chips') chunks.push((block.chips || []).map(chip => `【${chip.detail || chip.kind}: ${chip.label || ''}】`).join(' '));
    else if (block.type === 'bookmark') chunks.push(`[${block.title || block.url}](${block.url})${block.description ? '\n> ' + block.description : ''}`);
    else if (block.type === 'signature') chunks.push(`Signed: ${block.signer || ''}${block.role ? ' (' + block.role + ')' : ''}${block.date ? ' · ' + block.date : ''}${block.note ? '\n' + block.note : ''}`);
  }
  return chunks.filter(chunk => chunk !== undefined && chunk !== null).join('\n\n');
}
export function documentToPlainText(content) {
  const tabs = content?.tabs?.length ? content.tabs : [{ title: 'Tab 1', blocks: content?.blocks || [] }];
  if (tabs.length === 1) return (tabs[0].blocks || []).map(block => blockPlainText(block)).filter(Boolean).join('\n');
  return tabs.map(tab => `# ${tab.title}\n\n${(tab.blocks || []).map(block => blockPlainText(block)).join('\n')}`).join('\n\n');
}
export function documentToMarkdown(content) {
  const tabs = content?.tabs?.length ? content.tabs : [{ title: 'Tab 1', blocks: content?.blocks || [] }];
  if (tabs.length === 1) return blocksToMarkdown(tabs[0].blocks) + '\n';
  return tabs.map(tab => `# ${tab.title}\n\n${blocksToMarkdown(tab.blocks)}`).join('\n\n') + '\n';
}
const escHtml = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function runsToHtml(runs) {
  return (runs || []).map(run => {
    let html = escHtml(run.text || '').replace(/\n/g, '<br>');
    if (run.underline) html = `<u>${html}</u>`;
    if (run.italic) html = `<em>${html}</em>`;
    if (run.bold) html = `<strong>${html}</strong>`;
    if (/^(https?:|mailto:)/i.test(run.href || '')) html = `<a href="${escHtml(run.href)}">${html}</a>`;
    return html;
  }).join('');
}
function blocksToHtml(blocks) {
  const out = [];
  for (const block of blocks || []) {
    if (!block) continue;
    if (block.type === 'heading1') out.push(`<h1>${runsToHtml(block.runs)}</h1>`);
    else if (block.type === 'heading2') out.push(`<h2>${runsToHtml(block.runs)}</h2>`);
    else if (block.type === 'heading3') out.push(`<h3>${runsToHtml(block.runs)}</h3>`);
    else if (block.type === 'paragraph') out.push(`<p>${runsToHtml(block.runs) || '<br>'}</p>`);
    else if (block.type === 'bullets' || block.type === 'numbers' || block.type === 'checklist') {
      const tag = block.type === 'numbers' ? 'ol' : 'ul';
      out.push(`<${tag}>${(block.items || []).map(item => `<li>${block.type === 'checklist' ? (item.done ? '☑ ' : '☐ ') : ''}${escHtml(typeof item === 'string' ? item : item.text || '')}</li>`).join('')}</${tag}>`);
    } else if (block.type === 'table') out.push(`<table>${(block.rows || []).map(row => `<tr>${row.map(cell => `<td>${escHtml(cell)}</td>`).join('')}</tr>`).join('')}</table>`);
    else if (block.type === 'image') out.push(`<figure>${block.itemId || block.src ? `<img alt="${escHtml(block.caption || 'Image')}" src="${escHtml(block.src || '')}" />` : ''}<figcaption>${escHtml(block.caption || '')}</figcaption></figure>`);
    else if (block.type === 'math') out.push(`<p class="math">$$ ${escHtml(block.text || '')} $$</p>`);
    else if (block.type === 'divider') out.push('<hr />');
    else if (block.type === 'pageBreak') out.push('<div class="page-break">Page break</div>');
    else if (block.type === 'code') out.push(`<pre><code>${escHtml(block.code || '')}</code></pre>`);
    else if (block.type === 'chips') out.push(`<p class="chips">${(block.chips || []).map(chip => `<span>${escHtml(chip.label || '')}</span>`).join(' ')}</p>`);
    else if (block.type === 'bookmark') out.push(`<p><a href="${escHtml(block.url || '')}">${escHtml(block.title || block.url || '')}</a><br />${escHtml(block.description || '')}</p>`);
    else if (block.type === 'signature') out.push(`<div class="signature"><strong>${escHtml(block.signer || '')}</strong> ${escHtml(block.role || '')} ${escHtml(block.date || '')}<br />${escHtml(block.note || '')}</div>`);
  }
  return out.join('\n');
}
export function documentToHtml(content, title = 'Document') {
  const tabs = content?.tabs?.length ? content.tabs : [{ title: 'Tab 1', blocks: content?.blocks || [] }];
  const body = tabs.length === 1 ? blocksToHtml(tabs[0].blocks) : tabs.map(tab => `<section><h1>${escHtml(tab.title)}</h1>${blocksToHtml(tab.blocks)}</section>`).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",sans-serif;max-width:760px;margin:48px auto;padding:0 24px;color:#1d1d1f;line-height:1.6}h1,h2,h3{line-height:1.2}table{border-collapse:collapse;width:100%}td{border:1px solid #d2d2d7;padding:8px}pre{background:#f5f5f7;padding:16px;border-radius:12px;overflow:auto}.chips span{display:inline-block;background:#f5f5f7;border-radius:999px;padding:4px 12px;margin:2px}.signature{border-left:3px solid #0071e3;padding-left:12px;margin:16px 0}.page-break{border-top:1px dashed #d2d2d7;margin:32px 0;text-align:center;color:#6e6e73;font-size:12px}@media print{body{margin:0}}</style></head><body>${body}</body></html>`;
}

const CODE_FENCE = /^```/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{3,}/;
export function parseImportedDocument(name, rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const blocks = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }
    if (CODE_FENCE.test(line.trim())) {
      const language = line.trim().slice(3).trim() || 'text';
      index += 1;
      const code = [];
      while (index < lines.length && !CODE_FENCE.test(lines[index].trim())) { code.push(lines[index]); index += 1; }
      index += 1;
      blocks.push({ id: uid(), type: 'code', language, code: code.join('\n') });
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) { blocks.push({ id: uid(), type: 'heading' + heading[1].length, runs: textRuns(heading[2]), align: 'left' }); index += 1; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { blocks.push({ id: uid(), type: 'divider' }); index += 1; continue; }
    if (/^\s*\|.*\|\s*$/.test(line) && index + 1 < lines.length && TABLE_SEPARATOR.test(lines[index + 1])) {
      const rows = [];
      const splitRow = row => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
      rows.push(splitRow(line));
      index += 2;
      while (index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index])) { rows.push(splitRow(lines[index])); index += 1; }
      blocks.push({ id: uid(), type: 'table', rows });
      continue;
    }
    if (/^[-*+]\s+\[[ xX]\]\s+/.test(line)) {
      const items = [];
      while (index < lines.length) {
        const match = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(lines[index]);
        if (!match) break;
        items.push({ text: match[2], done: match[1].toLowerCase() === 'x' }); index += 1;
      }
      blocks.push({ id: uid(), type: 'checklist', items });
      continue;
    }
    if (/^[-*+]\s+/.test(line)) {
      const items = [];
      while (index < lines.length && /^[-*+]\s+/.test(lines[index])) { items.push({ text: lines[index].replace(/^[-*+]\s+/, ''), done: false }); index += 1; }
      blocks.push({ id: uid(), type: 'bullets', items });
      continue;
    }
    if (/^\d+[.)]\s+/.test(line)) {
      const items = [];
      while (index < lines.length && /^\d+[.)]\s+/.test(lines[index])) { items.push({ text: lines[index].replace(/^\d+[.)]\s+/, ''), done: false }); index += 1; }
      blocks.push({ id: uid(), type: 'numbers', items });
      continue;
    }
    const paragraph = [line.trim()];
    index += 1;
    while (index < lines.length && lines[index].trim() && !/^(#{1,3})\s+/.test(lines[index]) && !/^[-*+]\s+/.test(lines[index]) && !/^\d+[.)]\s+/.test(lines[index]) && !CODE_FENCE.test(lines[index].trim()) && !/^\s*\|.*\|\s*$/.test(lines[index]) && !/^\s*(-{3,}|\*{3,})\s*$/.test(lines[index])) {
      paragraph.push(lines[index].trim()); index += 1;
    }
    blocks.push({ id: uid(), type: 'paragraph', runs: textRuns(paragraph.join(' ')), align: 'left' });
  }
  if (!blocks.length) blocks.push({ id: uid(), type: 'paragraph', runs: [{ text: '' }], align: 'left' });
  const title = (String(name || 'Imported document').replace(/\.[^.]+$/, '') || 'Imported document').slice(0, 180);
  const tab = { id: uid(), title: 'Tab 1', blocks };
  return normalizeDocumentContent({ title, blocks, tabs: [tab], activeTabId: tab.id });
}

export const documentBlockTypes = ['paragraph', 'heading1', 'heading2', 'heading3', 'bullets', 'numbers', 'checklist', 'table', 'image', 'math', 'divider', 'pageBreak', 'code', 'chips', 'bookmark', 'signature'];
export { TEXT_BLOCKS };
