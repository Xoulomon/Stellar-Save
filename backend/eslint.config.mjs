import tseslint from 'typescript-eslint';

import base, { nodeGlobals } from '../eslint.config.base.js';

export default tseslint.config(
  ...base,
  {
    files: ['**/*.{ts,js,cjs,mjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: nodeGlobals,
    },
  },
  {
    // Production code under src/ must not import test fixtures.
    files: ['src/**/*.ts'],
    ignores: ['src/**/*.test.ts', 'src/**/*.spec.ts', 'src/tests/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/fixtures/**',
                '**/tests/fixtures/**',
                '../tests/fixtures/*',
                '../../tests/fixtures/*',
              ],
              message:
                'Production code under src/ must not import test fixtures. Use real data paths or inject a repository instead.',
            },
          ],
        },
      ],
    },
  },
  {
    ignores: ['src/generated/**'],
  }
);
