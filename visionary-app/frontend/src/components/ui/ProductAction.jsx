import { forwardRef } from 'react';
import { useIsRestoring } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

/* Reference basis: Apple HIG /buttons and /accessibility — native controls,
 * clear hierarchy, visible focus and generous targets. Principles only. */
const ProductAction = forwardRef(function ProductAction({
  to,
  href,
  variant = 'secondary',
  busy = false,
  disabled = false,
  className,
  children,
  onClick,
  type = 'button',
  tabIndex,
  'aria-disabled': ariaDisabled,
  'aria-busy': ariaBusy,
  ...props
}, ref) {
  const Component = to ? Link : href ? 'a' : 'button';
  const isButton = Component === 'button';
  const restoring = useIsRestoring();
  const unavailable = disabled || busy || (isButton && restoring);
  const destination = to ? { to } : href ? { href } : {};

  function handleClick(event) {
    if (unavailable) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }

  return <Component
    {...destination}
    {...props}
    ref={ref}
    type={isButton ? type : undefined}
    className={cn('v-button v-product-action', variant === 'primary' && 'primary', `v-product-action-${variant}`, className)}
    disabled={isButton ? unavailable : undefined}
    aria-disabled={!isButton && unavailable ? true : ariaDisabled}
    aria-busy={busy || ariaBusy || undefined}
    tabIndex={!isButton && unavailable ? -1 : tabIndex}
    onClick={handleClick}
  >{children}</Component>;
});

export default ProductAction;
