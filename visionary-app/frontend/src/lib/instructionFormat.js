const markers = { bold: '**', italic: '_', underline: '++' };

// Keep the existing plain-text contract. Only complete, paired marks are
// interpreted, never HTML, URLs or embedded media.
export function inlineInstructions(text) {
  const tokens = [];
  const pattern = /(^|[\s([{])(?:\*\*([^*\n]+?)\*\*|_([^_\n]+?)_|\+\+([^+\n]+?)\+\+)(?=$|[\s.,!?;:)\]}।])/gu;
  let offset = 0;
  for (const match of text.matchAll(pattern)) {
    const [, spacer, bold, italic, underline] = match;
    tokens.push({ value: text.slice(offset, match.index) + spacer });
    tokens.push({ type: bold ? 'strong' : italic ? 'em' : 'u', value: bold || italic || underline });
    offset = match.index + match[0].length;
  }
  tokens.push({ value: text.slice(offset) });
  return tokens;
}

export function formatInstructions(text, start, end, type) {
  if (start === end || !text.slice(start, end).trim()) return null;
  if (type === 'bullets') {
    start = text.lastIndexOf('\n', start - 1) + 1;
    const stop = text.indexOf('\n', end - 1);
    end = stop < 0 ? text.length : stop;
    const lines = text.slice(start, end).split('\n');
    const remove = lines.every(line => !line.trim() || line.startsWith('• '));
    const list = lines.map(line => remove ? line.replace(/^• /, '') :
      line.trim() && !line.startsWith('• ') ? '• ' + line : line).join('\n');
    return { text: text.slice(0, start) + list + text.slice(end), start, end: start + list.length };
  }
  const marker = markers[type];
  const selected = text.slice(start, end);
  const updated = selected.split('\n').map(line => {
    const trimmed = line.trim().replace(/^• /, '');
    if (!trimmed) return line;
    const plain = inlineInstructions(trimmed).map(token => token.value).join('');
    const formatted = type === 'clear' || trimmed === marker + plain + marker ? plain : marker + plain + marker;
    return line.replace(trimmed, () => formatted);
  }).join('\n');
  return { text: text.slice(0, start) + updated + text.slice(end), start, end: start + updated.length };
}
