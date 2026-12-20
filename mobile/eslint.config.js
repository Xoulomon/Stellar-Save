import reactHooks from 'eslint-plugin-react-hooks';

import base, { nodeGlobals } from '../eslint.config.base.js';

/** @type {import('typescript-eslint').ConfigArray} */
export default [
  ...base,
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    languageOptions: {
      globals: {
        ...nodeGlobals,
        __DEV__: 'readonly',
      },
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    ignores: ['.expo/**', 'android/**', 'ios/**', 'coverage/**'],
  },
];
