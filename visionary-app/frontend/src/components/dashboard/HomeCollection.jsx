import { ChevronRight } from 'lucide-react';

// Keep the full list mounted for keyboard navigation, search and in-progress
// actions. Failed reads open their recovery controls without an extra click.
export default function HomeCollection({ title, icon: Icon, count, reveal, children }) {
  return <details className="home-collection" open={reveal || undefined}>
    <summary>
      <Icon size={21} strokeWidth={1.7} aria-hidden="true" />
      <span>{title}</span>
      {count != null && <span className="home-collection-count">{count}</span>}
      <ChevronRight className="home-collection-chevron" size={17} strokeWidth={2} aria-hidden="true" />
    </summary>
    <div className="home-collection-body">{children}</div>
  </details>;
}
