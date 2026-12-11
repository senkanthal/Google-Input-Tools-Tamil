import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox';

import { cn } from '@/lib/utils';

export function Checkbox({ className, ...props }: BaseCheckbox.Root.Props) {
  return (
    <BaseCheckbox.Root
      data-slot="checkbox"
      className={(state) =>
        cn(
          'grid size-4 shrink-0 place-content-center rounded-sm border border-border bg-background disabled:opacity-50 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground',
          typeof className === 'function' ? className(state) : className
        )
      }
      {...props}
    >
      <BaseCheckbox.Indicator
        aria-hidden="true"
        className="text-xs leading-none"
      >
        ✓
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );
}
