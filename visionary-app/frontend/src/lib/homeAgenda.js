export function homeDate(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(value => String(value).padStart(2, '0')).join('-');
}

export const isDraft = item => item.version === null || item.draftChanged;

// Keep the nearest published deadline visible even with six unfinished drafts.
// Dates for assignments are calendar days, independent of the UTC offset.
export function assignmentPreview(items, today) {
  const sorted = [...items].sort((a, b) => Number(Boolean(isDraft(b))) - Number(Boolean(isDraft(a))) ||
    String(a.dueDate ?? '9999').localeCompare(String(b.dueDate ?? '9999')));
  // A published version retains its deadline while its author edits a draft.
  const next = sorted.reduce((best, item) => {
    if (item.version == null || !item.dueDate || item.dueDate < today) return best;
    return !best || item.dueDate < best.dueDate ? item : best;
  }, null);
  if (next) return [next, ...sorted.filter(item => item !== next).slice(0, 5)];
  return sorted.slice(0, 6);
}

// The API uses an ID cursor. Sort a copy of the loaded page without
// changing that cursor, or repeating the draft already featured on Home.
export function lessonDraftsOnPage(rows, featuredId) {
  return rows.filter(row => row.id !== featuredId)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
