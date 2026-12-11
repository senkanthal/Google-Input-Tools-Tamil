import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'min-h-24 w-full min-w-0 rounded-md border border-border bg-background px-3 py-2 text-base text-foreground disabled:opacity-50',
        className
      )}
      {...props}
    />
  );
}
