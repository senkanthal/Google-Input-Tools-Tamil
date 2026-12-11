import { Input as BaseInput } from '@base-ui/react/input';

import { cn } from '@/lib/utils';

export function Input({ className, ...props }: BaseInput.Props) {
  return (
    <BaseInput
      data-slot="input"
      className={(state) =>
        cn(
          'field w-full min-w-0 file:border-0 file:bg-transparent file:font-semibold file:text-foreground disabled:opacity-50',
          typeof className === 'function' ? className(state) : className
        )
      }
      {...props}
    />
  );
}
