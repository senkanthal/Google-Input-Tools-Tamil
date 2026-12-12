import { globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier';
import sort from 'eslint-plugin-simple-import-sort';

const config = [
  globalIgnores([
    'GoogleInputTamil/**',
    'research/local/**',
    'resources/tamil-native-ml/**',
    'test-results/**',
    '**/.next/**',
    '**/.next-native-ml/**',
    '**/out/**',
    '**/next-env.d.ts',
  ]),
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    plugins: { 'simple-import-sort': sort },
    rules: {
      'simple-import-sort/imports': 'error',
      'simple-import-sort/exports': 'error',
    },
  },
  { settings: { next: { rootDir: 'apps/web' } } },
];

export default config;
