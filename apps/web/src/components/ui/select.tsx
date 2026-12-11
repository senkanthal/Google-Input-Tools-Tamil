'use client';

import { Select } from '@base-ui/react/select';

import { cn } from '@/lib/utils';

export function Choice<Value extends string | number>({
  label,
  items,
  value,
  onChange,
  className,
  disabled,
  hideLabel,
}: {
  label: string;
  items: { label: string; value: Value }[];
  value: Value;
  onChange: (value: Value) => void;
  className?: string;
  disabled?: boolean;
  hideLabel?: boolean;
}) {
  return (
    <div className={cn('grid w-fit min-w-0 gap-1 text-sm', className)}>
      <Select.Root
        items={items}
        disabled={disabled}
        value={value}
        onValueChange={(next) => {
          if (next !== null) onChange(next);
        }}
      >
        <Select.Label className={hideLabel ? 'sr-only' : 'font-semibold'}>
          {label}
        </Select.Label>
        <Select.Trigger
          data-slot="select-trigger"
          className="flex min-h-9 min-w-26 items-center justify-between gap-3 rounded-md border border-border bg-background px-3 py-1.5 text-left hover:bg-muted disabled:opacity-50"
        >
          <Select.Value className="truncate" />
          <Select.Icon aria-hidden="true">▾</Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner
            alignItemWithTrigger={false}
            sideOffset={4}
            className="z-10"
          >
            <Select.Popup className="max-h-(--available-height) min-w-(--anchor-width) overflow-auto rounded-md border border-border bg-background p-1 text-sm text-foreground shadow-md">
              <Select.List>
                {items.map((item) => (
                  <Select.Item
                    key={item.value}
                    value={item.value}
                    className="grid cursor-default grid-cols-[1em_1fr] items-center gap-1 rounded px-2 py-1.5 data-highlighted:bg-muted"
                  >
                    <Select.ItemIndicator
                      className="col-start-1 row-start-1"
                      aria-hidden="true"
                    >
                      ✓
                    </Select.ItemIndicator>
                    <Select.ItemText className="col-start-2 row-start-1">
                      {item.label}
                    </Select.ItemText>
                  </Select.Item>
                ))}
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
