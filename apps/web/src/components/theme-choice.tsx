'use client';

import { useTheme } from 'next-themes';
import { useSyncExternalStore } from 'react';

import { Choice } from '@/components/ui/select';

const items = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const subscribe = () => () => {};

export function ThemeChoice() {
  const { theme, setTheme } = useTheme();
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );

  return (
    <Choice
      label="Theme"
      className="w-28"
      hideLabel
      disabled={!hydrated}
      items={items}
      value={
        hydrated && (theme === 'light' || theme === 'dark') ? theme : 'system'
      }
      onChange={setTheme}
    />
  );
}
