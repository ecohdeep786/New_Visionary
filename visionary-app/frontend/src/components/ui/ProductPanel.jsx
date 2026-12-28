import { forwardRef } from 'react';
import { cn } from '@/lib/utils';

/* Reference basis: Apple HIG /layout — grouping, alignment and progressive
 * disclosure without unnecessary nested chrome. Principles only. */
const ProductPanel = forwardRef(function ProductPanel({
  as: Component = 'section',
  variant = 'panel',
  className,
  ...props
}, ref) {
  return <Component
    {...props}
    ref={ref}
    className={cn('v-product-panel', variant !== 'plain' && 'v-card', `v-product-panel-${variant}`, className)}
    data-surface={variant}
  />;
});

export default ProductPanel;
