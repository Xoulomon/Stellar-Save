/**
 * Shared ESLint flat-config base for every workspace (frontend, backend, mobile,
 * packages/sdk, packages/shared-utils, packages/types, packages/design-tokens,
 * packages/events-schema).
 *
 * This is the single source of truth for the recommended presets, shared
 * rules, Node runtime globals, and common ignores. Workspace configs spread it
 * first and add only genuine overrides (runtime globals, framework plugins,
 * workspace-specific import restrictions):
 *
 *   import base from '../eslint.config.base.js';
 *   export default [...base, { ... workspace-specific overrides ... }];
 *
 * The full rule list is documented in CONTRIBUTING.md ("ESLint configuration").
 * Keep the two in sync when changing a rule here.
 *
 * Do not re-apply `js.configs.recommended` / `tseslint.configs.recommended`
 * in a workspace: doing so resets the tuned rule options below to their
 * preset defaults.
 */
import js from '@eslint/js';
import importPlugin from 'eslint-plugin-import';
import tseslint from 'typescript-eslint';

/** Shared Node.js runtime globals for backend, CLI scripts, and test runners. */
export const nodeGlobals = {
  AbortController: 'readonly',
  AbortSignal: 'readonly',
  Buffer: 'readonly',
  Headers: 'readonly',
  Request: 'readonly',
  Response: 'readonly',
  TextDecoder: 'readonly',
  TextEncoder: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  __dirname: 'readonly',
  __filename: 'readonly',
  clearImmediate: 'readonly',
  clearInterval: 'readonly',
  clearTimeout: 'readonly',
  console: 'readonly',
  crypto: 'readonly',
  exports: 'writable',
  fetch: 'readonly',
  global: 'readonly',
  globalThis: 'readonly',
  module: 'writable',
  process: 'readonly',
  queueMicrotask: 'readonly',
  require: 'readonly',
  setImmediate: 'readonly',
  setInterval: 'readonly',
  setTimeout: 'readonly',
  structuredClone: 'readonly',
};

/** Canonical test-file glob patterns shared across all workspaces. */
export const TEST_FILE_GLOBS = [
  '**/*.test.{ts,tsx,js,mjs,cjs}',
  '**/*.spec.{ts,tsx,js,mjs,cjs}',
  '**/*.e2e.{ts,tsx}',
  '**/test/**',
  '**/tests/**',
  '**/tests-e2e/**',
  '**/e2e/**',
  '**/__tests__/**',
  '**/__mocks__/**',
];

/** @type {import('typescript-eslint').ConfigArray} */
const base = tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: {
      import: importPlugin,
    },
    rules: {
      // `fixToUnknown` makes `eslint --fix` rewrite `any` to `unknown`.
      '@typescript-eslint/no-explicit-any': ['error', { fixToUnknown: true }],
      // Prefix deliberately unused bindings with `_` to opt out.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      // Use the workspace logger (frontend/src/utils/logger.ts,
      // backend/src/lib/logger.ts) or process.stdout/stderr in CLI scripts.
      // Only logger modules may disable this rule inline.
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'import/no-cycle': ['error'],
      // Import grouping convention (external → internal → parent/sibling → index → type):
      //  1. builtin      Node built-ins (fs, path, ...)
      //  2. external     third-party packages (react, @mui, ...)
      //  3. internal     workspace packages (@stellar-save/*, @repo/*)
      //                  and TS path aliases (@/*,  ~/*,  #/*)
      //  4. parent       relative imports going up   (../)
      //     sibling      relative imports at the same level (./)
      //  5. index        index files (./index)
      //  6. object       import() expressions
      //  7. type         import type …
      // Each group is separated by a blank line; within a group imports are
      // alphabetized ascending, case-insensitively.
      'import/order': [
        'error',
        {
          groups: [
            'builtin',
            'external',
            'internal',
            ['parent', 'sibling'],
            'index',
            'object',
            'type',
          ],
          pathGroups: [
            {
              pattern: '@stellar-save/**',
              group: 'internal',
              position: 'before',
            },
            {
              pattern: '@repo/**',
              group: 'internal',
              position: 'before',
            },
            {
              pattern: '@/**',
              group: 'internal',
              position: 'after',
            },
            {
              pattern: '~/**',
              group: 'internal',
              position: 'after',
            },
            {
              pattern: '#/**',
              group: 'internal',
              position: 'after',
            },
          ],
          pathGroupsExcludedImportTypes: ['builtin'],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true },
        },
      ],
    },
  },
  {
    // Test files and test runners report progress on stdout and stub mocks by design.
    files: TEST_FILE_GLOBS,
    rules: {
      'no-console': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', '*.d.ts'],
  }
);

export default base;
