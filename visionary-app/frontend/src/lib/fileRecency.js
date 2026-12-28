// Day boundaries are local calendar midnights. Subtracting 24 hours would
// mislabel part of yesterday on the first day after a daylight saving change.
export function openedPeriod(value, now = new Date()) {
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp)) return null;
  const midnight = ago => new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago).getTime();
  return stamp >= midnight(0) ? 'Today' : stamp >= midnight(1) ? 'Yesterday'
    : stamp >= midnight(6) ? 'Last 7 days' : 'Older';
}

export function suggestionReason(item) {
  if (item.openedAt && Date.parse(item.openedAt) >= Date.parse(item.updatedAt)) return 'You opened this';
  if (item.shared) return 'Shared with you';
  if (item.starred) return 'You starred this';
  return 'Last modified';
}
