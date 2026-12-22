import * as path from 'path';

import { defineConfig } from 'vitest/config';

const mocksDir = path.resolve(__dirname, 'src/__mocks__');

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      'expo-secure-store': path.join(mocksDir, 'expo-secure-store.ts'),
      'expo-local-authentication': path.join(mocksDir, 'expo-local-authentication.ts'),
      'expo-linking': path.join(mocksDir, 'expo-linking.ts'),
      '@sentry/react-native': path.join(mocksDir, 'sentry-react-native.ts'),
      '@stellar/stellar-sdk': path.join(mocksDir, 'stellar-sdk.ts'),
      'stellar-sdk': path.join(mocksDir, 'stellar-sdk.ts'),
    },
  },
  test: {
    include: ['src/**/__tests__/**/*.test.ts'],
    globals: true,
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: [
        'src/services/**/*.ts',
        'src/wallet/**/*.ts',
        'src/auth/**/*.ts',
        'src/kyc/**/*.ts',
        'src/lib/**/*.ts',
      ],
      exclude: ['src/**/__tests__/**', 'src/**/__mocks__/**', 'src/**/*.tsx'],
      thresholds: {
        lines: 70,
        functions: 70,
        branches: 70,
        statements: 70,
      },
    },
  },
});
