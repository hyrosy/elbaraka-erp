import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex min-h-6 items-center justify-center whitespace-nowrap rounded-sm px-2 text-caption font-medium',
  {
    variants: {
      variant: {
        default: 'bg-brand-gradient text-primary-foreground',
        secondary: 'bg-muted text-muted-foreground',
        success: 'bg-success/12 text-success',
        warning: 'bg-accent text-accent-foreground',
        destructive: 'bg-destructive-soft text-destructive',
        outline: 'border border-input text-foreground',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

type BadgeProps = React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>;

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
