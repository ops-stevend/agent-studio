import type { ComponentProps } from 'react';
import { cn } from '../../lib/utils';

export function Badge({
  variant = 'default',
  className,
  ...props
}: ComponentProps<'span'> & {
  variant?: 'default' | 'success' | 'warning' | 'danger' | 'info' | 'muted';
}) {
  return <span className={cn('ui-badge', `ui-badge-${variant}`, className)} {...props} />;
}

export const StatusBadge = Badge;
