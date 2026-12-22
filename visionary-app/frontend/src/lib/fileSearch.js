// Operators apply only to complete tokens. Preserve unfamiliar or quoted tokens
// as search text so a filename like "owner:me.txt" remains discoverable.
export function fileSearch(value, supportedTypes) {
  const filters = {};
  const terms = [];
  const source = value.trim();
  if (!source) return { q: null };
  const tokens = source.match(/"[^"]*"|\S+/gu) || [];
  const dates = {};
  for (const token of tokens) {
    const match = /^(type|owner|is|in|after|before):([^:\s]+)$/i.exec(token);
    if (!match) {
      terms.push(token.length > 2 && token.startsWith('"') && token.endsWith('"') ? token.slice(1, -1) : token);
      continue;
    }
    const key = match[1].toLowerCase(), arg = match[2].toLowerCase();
    if (key === 'type' && supportedTypes.includes(arg)) filters.type = arg;
    else if (key === 'owner' && ['me', 'others'].includes(arg)) filters.owner = arg;
    else if (key === 'is' && arg === 'starred') Object.assign(filters, { view: 'starred', folder: null });
    else if (key === 'in' && ['trash', 'shared', 'my'].includes(arg)) Object.assign(filters, { view: arg, folder: null });
    else if (['after', 'before'].includes(key) && /^20\d\d-\d\d-\d\d$/.test(arg) &&
      !Number.isNaN(Date.parse(arg)) && new Date(arg).toISOString().startsWith(arg)) {
      const field = key === 'after' ? 'from' : 'to';
      dates[field] = key === 'after' ? arg : new Date(Date.parse(arg) - 86400000).toISOString().slice(0, 10);
    } else terms.push(token);
  }
  if (dates.from || dates.to) {
    if (dates.from && dates.to && dates.from > dates.to) return { q: source };
    Object.assign(filters, { date: 'custom', from: dates.from || null, to: dates.to || null });
  }
  return { ...filters, q: terms.join(' ') || null };
}
