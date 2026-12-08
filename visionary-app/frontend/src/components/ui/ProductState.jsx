import { cn } from '@/lib/utils';

/* Reference basis: Apple HIG /feedback and /writing — useful, timely status
 * language with a clear next action and no unnecessary interruption. */
export default function ProductState({
  icon: Icon,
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
  return <div className={cn('v-product-state', `v-product-state-${tone}`, className)}>
    {Icon && <span className="v-product-state-icon" aria-hidden="true"><Icon size={24} strokeWidth={1.6} /></span>}
    <div className="v-product-state-copy">
      <Heading id={titleId}>{title}</Heading>
      {description && <p className="v-muted" role={live}>{description}</p>}
      {children}
      {actions && <div className="v-product-state-actions">{actions}</div>}
    </div>
  </div>;
}
