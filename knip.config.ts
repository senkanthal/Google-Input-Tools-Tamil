import type { KnipConfig } from 'knip';

export default {
  workspaces: {
    '.': {
      entry: ['tests/**/*.test.ts'],
      project: ['scripts/**/*.{ts,mts}', 'tests/**/*.ts', '*.{mts,ts}'],
    },
    'apps/web': {
      entry: ['src/app/{page,layout}.tsx', 'src/lib/research.worker.ts'],
      project: ['src/**/*.{ts,tsx,css}'],
    },
    'packages/*': { project: ['**/*.ts'] },
  },
} satisfies KnipConfig;
