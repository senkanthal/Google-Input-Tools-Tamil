import { Button as BaseButton } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const variants = cva(
  'inline-flex min-h-9 items-center justify-center gap-2 rounded-md border px-3 py-1.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'border-transparent bg-primary text-primary-foreground hover:opacity-90',
        outline: 'border-border bg-background text-foreground hover:bg-muted',
        ghost: 'border-transparent text-foreground hover:bg-muted',
      },
    },
    defaultVariants: { variant: 'default' },
  }
);

export function Button({
  className,
  variant,
  ...props
}: BaseButton.Props & VariantProps<typeof variants>) {
  return (
    <BaseButton
      data-slot="button"
      className={(state) =>
        cn(
          variants({ variant }),
          typeof className === 'function' ? className(state) : className
        )
      }
      {...props}
    />
  );
}
