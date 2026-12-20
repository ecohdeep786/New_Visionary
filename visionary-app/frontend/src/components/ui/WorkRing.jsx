// Each use keeps the localized numeric value next to this decorative chart.
export default function WorkRing({ value, total }) {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) return null;
  const fraction = Math.min(1, Math.max(0, value / total));
  return <svg className="work-ring" width="36" height="36" viewBox="0 0 40 40" fill="none" strokeWidth="4" aria-hidden="true">
    <circle cx="20" cy="20" r="17" stroke="currentColor" opacity=".12" />
    <circle cx="20" cy="20" r="17" stroke="var(--v-action)" pathLength="1"
      strokeDasharray={fraction + ' 1'} transform="rotate(-90 20 20)" />
  </svg>;
}
