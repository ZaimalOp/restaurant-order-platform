import next from 'eslint-config-next';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier';

const config = [
  {
    ignores: ['.scratch/**',
      '.next/**',
      '.next-e2e/**',
      'node_modules/**',
      'drizzle/**',
      'coverage/**',
      'test-results/**',
      'playwright-report/**',
      'next-env.d.ts',
      '.data/**',
      'tests/fixtures/boundary-violation/**',
    ],
  },
  ...next,
  ...nextTs,
  prettier,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      '@next/next/no-img-element': 'off',
      eqeqeq: ['error', 'smart'],
    },
  },
  {
    // Hard rule 12: no hardcoded user-facing strings in UI.
    files: ['src/app/**/*.tsx', 'src/surfaces/**/*.tsx', 'src/components/**/*.tsx'],
    rules: {
      'react/jsx-no-literals': ['error', { noStrings: false, ignoreProps: true, allowedStrings: ['·', '×', '–', '—', '/', '%', '+', '-', ':', '#', '(', ')', '…', '−', '.', ',', '•', '٪'] }],
    },
  },
  { files: ['scripts/**', 'tests/**', '*.config.ts'], rules: { 'no-console': 'off' } },
];
export default config;
