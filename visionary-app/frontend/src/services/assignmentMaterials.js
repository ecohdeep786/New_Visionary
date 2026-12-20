export const materialLimit = 6;
const bytes = content => new TextEncoder().encode(content).length;

export function materialLink(content) {
  if (typeof content !== 'string' || !/^https:\/\//i.test(content.trim()) || /[\x00-\x20\x7f\\\p{Surrogate}]/u.test(content.trim())) return null;
  try {
    const url = new URL(content.trim());
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.') || url.href.length > 2048) return null;
    const site = url.hostname.toLowerCase().replace(/^www\./, '');
    const service = site === 'drive.google.com' ? 'Google Drive' : site === 'docs.google.com' ? 'Google Docs'
      : ['youtube.com', 'm.youtube.com', 'youtu.be'].includes(site) ? 'YouTube' : '';
    return { href: url.href, site: url.host, service };
  } catch { return null; }
}

export function validNote(content) {
  return typeof content === 'string' && !!content.trim() && bytes(content) <= 12000 &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\p{Surrogate}]/u.test(content);
}

export function validMaterials(values) {
  if (!Array.isArray(values) || values.length > materialLimit) return false;
  return values.every(item => item && Object.keys(item).sort().join(',') === 'content,kind,title' &&
    typeof item.title === 'string' && item.title === item.title.trim() && item.title.length > 0 && item.title.length <= 100 &&
    !/[\x00-\x1f\x7f\p{Surrogate}]/u.test(item.title) &&
    (item.kind === 'link' ? !!item.content && materialLink(item.content)?.href === item.content :
      item.kind === 'note' && validNote(item.content))) &&
    new Set(values.map(item => item.content)).size === values.length && bytes(JSON.stringify(values)) <= 24000;
}

// jsonb key order can differ from the submitted form. Compare a canonical shape.
export const materialValues = (rows = []) => rows.map(({ kind, title, content }) => ({ kind, title, content }));

export async function readMaterial(file) {
  if (!file || !/\.(txt|md|csv)$/i.test(file.name) || file.size > 12000) return null;
  try {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    return validNote(content) ? { kind: 'note', title: file.name.slice(0, 100).trim(), content } : null;
  } catch { return null; }
}
