import base, { nodeGlobals } from '../../eslint.config.base.js';

/** @type {import('typescript-eslint').ConfigArray} */
export default [
  ...base,
  {
    // codegen / drift-check scripts are plain CommonJS Node CLIs.
    files: ['*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: nodeGlobals,
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      'no-console': 'off',
    },
  },
  {
    // Output of codegen.js; regenerate instead of hand-editing.
    ignores: ['generated/**'],
  },
];
