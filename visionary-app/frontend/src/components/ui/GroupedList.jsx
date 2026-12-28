import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/* Reference basis: Apple HIG /lists-and-tables — one grouped inset surface,
 * inset hairlines, succinct text and a trailing disclosure indicator. */
export default function GroupedList({ className, children, ...props }) {
  return <ul className={cn('v-grouped-list', className)} {...props}>{children}</ul>;
}

export function GroupedRow({ to, leading, title, meta, trailing, className, ...props }) {
  const interactive = Boolean(to);
  return <li className="v-grouped-row-item">
    {interactive ? <Link to={to} className={cn('v-grouped-row', className)}
      data-leading={leading ? 'true' : 'false'} data-two-line={meta ? 'true' : undefined} {...props}>
      {leading}
      <span className="v-grouped-row-main">
        <span className="v-grouped-row-title">{title}</span>
        {meta ? <span className="v-grouped-row-meta">{meta}</span> : null}
      </span>
      {trailing ? <span className="v-grouped-row-trailing">{trailing}</span> : null}
      <ChevronRight className="v-grouped-row-chevron" size={16} strokeWidth={1.75} aria-hidden="true" />
    </Link> : <div className={cn('v-grouped-row', className)}
      data-leading={leading ? 'true' : 'false'} data-two-line={meta ? 'true' : undefined} {...props}>
      {leading}
      <span className="v-grouped-row-main">
        <span className="v-grouped-row-title">{title}</span>
        {meta ? <span className="v-grouped-row-meta">{meta}</span> : null}
      </span>
      {trailing ? <span className="v-grouped-row-trailing">{trailing}</span> : null}
    </div>}
  </li>;
}
