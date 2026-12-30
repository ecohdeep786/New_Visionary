// Only order the current account's server-authorized collection. Never sort the
// query cache itself. Keep titles with numbers in natural reading order.
export function libraryItems(items, { search = '', sort = 'modified', locale = 'en' } = {}) {
  const term = search.trim().toLocaleLowerCase(locale);
  const rows = (items ?? []).filter(item => !term || item.name.toLocaleLowerCase(locale).includes(term));
  const byName = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const modified = item => Date.parse(item.updatedAt) || 0;
  return rows.sort((a, b) => (sort === 'name' ? 0 : modified(b) - modified(a)) || byName.compare(a.name, b.name));
}
