import { cn } from '@/lib/utils';

/* Reference basis: Apple HIG /feedback and /writing — useful, timely status
 * language with a clear next action and no unnecessary interruption. */
export default function ProductState({
  icon: Icon,
  artwork,
  title,
  titleId,
  headingLevel = 2,
  description,
  live,
  tone = 'neutral',
  actions,
  children,
  className,
}) {
  const Heading = `h${headingLevel}`;
  return <div className={cn('v-product-state', `v-product-state-${tone}`, className)}
    role={live === 'alert' ? 'alert' : undefined}>
    {artwork}
    {Icon && <span className="v-product-state-icon" aria-hidden="true"><Icon size={24} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /></span>}
    <div className="v-product-state-copy">
      <Heading id={titleId}>{title}</Heading>
      {description && <p className="v-muted" role={live === 'status' ? 'status' : undefined}>{description}</p>}
      {children}
      {actions && <div className="v-product-state-actions">{actions}</div>}
    </div>
  </div>;
}
