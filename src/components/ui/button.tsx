import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex min-h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-transparent text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-brand-gradient text-primary-foreground shadow-[0_6px_18px_-6px_rgb(62_106_225/0.7),inset_0_1px_0_rgb(255_255_255/0.3)] hover:brightness-110',
        primary: 'bg-brand-gradient text-primary-foreground shadow-[0_6px_18px_-6px_rgb(62_106_225/0.7),inset_0_1px_0_rgb(255_255_255/0.3)] hover:brightness-110',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/85',
        outline: 'border-input bg-background text-foreground hover:border-primary hover:bg-muted',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-primary/20',
        ghost: 'bg-transparent text-foreground hover:bg-muted',
        link: 'h-auto min-h-0 border-0 bg-transparent p-0 text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'px-5 py-2',
        sm: 'min-h-8 rounded-lg px-3 text-xs',
        lg: 'min-h-12 rounded-lg px-8 text-sm',
        icon: 'size-10 p-0',
      },
    },
    defaultVariants: {
      variant: 'ghost',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Component = asChild ? Slot : 'button';

  return <Component className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { Button, buttonVariants };
