'use client';

import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';

import { cn } from '@/lib/utils';

export const Tabs = TabsPrimitive.Root;
export const TabsContent = TabsPrimitive.Panel;

export function TabsList({ className, ...props }: TabsPrimitive.List.Props) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={(state) =>
        cn(
          'flex min-w-0 gap-1',
          typeof className === 'function' ? className(state) : className
        )
      }
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={(state) =>
        cn(
          'min-h-10 shrink-0 border-b-2 border-transparent px-3 text-sm font-medium whitespace-nowrap hover:bg-muted focus-visible:-outline-offset-2 data-active:border-primary data-active:text-primary',
          typeof className === 'function' ? className(state) : className
        )
      }
      {...props}
    />
  );
}
