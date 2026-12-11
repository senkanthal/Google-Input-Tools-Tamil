'use client';

import { Select } from '@base-ui/react/select';

export function Choice<Value extends string | number>({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: { label: string; value: Value }[];
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <div className="grid w-fit gap-1 text-sm">
      <Select.Root
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next !== null) onChange(next);
        }}
      >
        <Select.Label className="font-semibold">{label}</Select.Label>
        <Select.Trigger className="field flex min-w-26 items-center justify-between gap-3 text-left hover:bg-muted">
          <Select.Value />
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
