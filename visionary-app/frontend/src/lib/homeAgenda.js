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
  const next = sorted.findIndex(item => !isDraft(item) && item.dueDate && item.dueDate >= today);
  if (next > 0) sorted.unshift(...sorted.splice(next, 1));
  return sorted.slice(0, 6);
}
