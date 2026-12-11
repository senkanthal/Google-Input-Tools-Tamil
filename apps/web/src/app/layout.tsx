import '@/app/globals.css';

import type { Metadata } from 'next';
import { ThemeProvider } from 'next-themes';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Senkanthal | Tamil Transliteration',
  description: 'Offline Tamil transliteration and model research workbench.',
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="data-theme" storageKey="senkanthal-theme">
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
